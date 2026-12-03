package com.focusflow.guardian

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.focusflow.guardian.auth.AuthResult
import com.focusflow.guardian.auth.AuthUserSummary
import com.focusflow.guardian.auth.FirebaseAuthManager
import com.focusflow.guardian.live.CameraSessionBridge
import com.focusflow.guardian.live.LiveSessionController
import com.focusflow.guardian.live.LiveSessionInfo
import com.focusflow.guardian.live.LiveSessionStatus
import com.focusflow.guardian.live.LiveSessionType
import com.focusflow.guardian.live.MicrophoneSessionBridge
import com.focusflow.guardian.live.ScreenShareSessionManager
import com.focusflow.guardian.live.ScreenshotSessionBridge
import com.focusflow.guardian.model.ConnectionState
import com.focusflow.guardian.model.DailyUsageSummary
import com.focusflow.guardian.model.DeviceCredentials
import com.focusflow.guardian.model.SyncMetadata
import com.focusflow.guardian.model.UsageAccessStatus
import com.focusflow.guardian.network.ApiResult
import com.focusflow.guardian.network.HttpGuardianApiClient
import com.focusflow.guardian.pairing.ParsedPairingInput
import com.focusflow.guardian.pairing.PairingParseResult
import com.focusflow.guardian.pairing.PairingQrParser
import com.focusflow.guardian.security.EncryptedCredentialStore
import com.focusflow.guardian.sync.PendingSyncQueue
import com.focusflow.guardian.sync.SyncOutcome
import com.focusflow.guardian.sync.UsageSyncCoordinator
import com.focusflow.guardian.sync.UsageSyncWorker
import com.focusflow.guardian.ui.GuardianAppScreen
import com.focusflow.guardian.ui.GuardianTheme
import com.focusflow.guardian.usage.AndroidUsageAccessChecker
import com.focusflow.guardian.usage.AndroidUsageStatsCollector
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private lateinit var store: EncryptedCredentialStore
    private lateinit var authManager: FirebaseAuthManager
    private lateinit var accessChecker: AndroidUsageAccessChecker
    private lateinit var collector: AndroidUsageStatsCollector
    private lateinit var api: HttpGuardianApiClient
    private lateinit var queue: PendingSyncQueue
    private lateinit var coordinator: UsageSyncCoordinator
    private val liveController = LiveSessionController()

    private var firebaseConfiguredState by mutableStateOf(false)
    private var currentUserState by mutableStateOf<AuthUserSummary?>(null)
    private var credentialsState by mutableStateOf<DeviceCredentials?>(null)
    private var permissionState by mutableStateOf(UsageAccessStatus.UNKNOWN)
    private var connectionState by mutableStateOf(ConnectionState.UNPAIRED)
    private var syncMetaState by mutableStateOf(SyncMetadata())
    private var pendingSizeState by mutableIntStateOf(0)
    private var todaySummaryState by mutableStateOf<DailyUsageSummary?>(null)
    private var scannedPairingState by mutableStateOf<ParsedPairingInput?>(null)
    private var incomingLiveRequestState by mutableStateOf<LiveSessionInfo?>(null)
    private var activeLiveSessionState by mutableStateOf<LiveSessionInfo?>(null)
    private var activeMicSessionState by mutableStateOf<LiveSessionInfo?>(null)
    private var micMutedState by mutableStateOf(true)
    private var hasCameraPermState by mutableStateOf(false)
    private var hasAudioPermState by mutableStateOf(false)
    private var bannerMessage by mutableStateOf<String?>(null)
    private var isBusyState by mutableStateOf(false)

    private var pendingScreenShareSession: LiveSessionInfo? = null
    private var pendingScreenshotSession: LiveSessionInfo? = null
    private var pendingCameraSession: LiveSessionInfo? = null
    private var pendingMicSession: LiveSessionInfo? = null

    private val screenCaptureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val session = pendingScreenShareSession
        pendingScreenShareSession = null
        val data = result.data
        if (result.resultCode == Activity.RESULT_OK && data != null && session != null) {
            if (!liveController.consumeProjectionConsentToken(session.sessionId)) {
                bannerMessage = "MediaProjection consent token already consumed."
                return@registerForActivityResult
            }
            acceptAndStartScreenShare(session, data)
        } else if (session != null) {
            reportLivePermissionDenied(session)
        }
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermState = granted
        val session = pendingCameraSession
        pendingCameraSession = null
        if (granted && session != null) {
            acceptAndStartCamera(session)
        } else if (session != null) {
            reportLivePermissionDenied(session)
        }
    }

    private val audioPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasAudioPermState = granted
        val session = pendingMicSession
        pendingMicSession = null
        if (granted && session != null) {
            acceptAndStartMicrophone(session)
        } else if (session != null) {
            reportLivePermissionDenied(session)
        }
    }

    private val screenshotCaptureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val session = pendingScreenshotSession
        pendingScreenshotSession = null
        val data = result.data
        if (result.resultCode == Activity.RESULT_OK && data != null && session != null) {
            if (!liveController.consumeScreenshotProjectionToken(session.sessionId)) {
                bannerMessage = "Screenshot projection token already consumed."
                return@registerForActivityResult
            }
            acceptAndRunOneShotScreenshot(session, data)
        } else if (session != null) {
            liveController.completeScreenshotSession()
            reportLivePermissionDenied(session)
        }
    }

    private val googleSignInLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val task = GoogleSignIn.getSignedInAccountFromIntent(result.data)
        try {
            val account = task.getResult(ApiException::class.java)
            val idToken = account.idToken
            if (idToken.isNullOrBlank()) {
                bannerMessage = "Google Sign-In did not return an ID token. Ensure Web Client ID is configured in google-services.json."
                isBusyState = false
            } else {
                lifecycleScope.launch {
                    when (val authRes = authManager.signInWithGoogleIdToken(idToken)) {
                        is AuthResult.Success -> completeBackendSessionVerification(authRes.email ?: authRes.uid)
                        is AuthResult.Failure -> bannerMessage = authRes.message
                    }
                    isBusyState = false
                    refreshLocalState()
                }
            }
        } catch (e: ApiException) {
            bannerMessage = FirebaseAuthManager.mapGoogleSignInStatusCode(e.statusCode)
            isBusyState = false
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        store = EncryptedCredentialStore(applicationContext)
        authManager = FirebaseAuthManager(applicationContext)
        accessChecker = AndroidUsageAccessChecker(applicationContext)
        collector = AndroidUsageStatsCollector(applicationContext, accessChecker)
        api = HttpGuardianApiClient(BuildConfig.GUARDIAN_API_BASE_URL)
        queue = PendingSyncQueue(store)
        coordinator = UsageSyncCoordinator(store, authManager, accessChecker, collector, api, queue)

        refreshLocalState()

        setContent {
            GuardianTheme {
                GuardianAppScreen(
                    isFirebaseConfigured = firebaseConfiguredState,
                    currentUser = currentUserState,
                    credentials = credentialsState,
                    usageAccessStatus = permissionState,
                    connectionState = connectionState,
                    syncMetadata = syncMetaState,
                    pendingQueueSize = pendingSizeState,
                    todaySummary = todaySummaryState,
                    scannedPairingInput = scannedPairingState,
                    incomingLiveRequest = incomingLiveRequestState,
                    activeLiveSession = activeLiveSessionState,
                    activeMicrophoneSession = activeMicSessionState,
                    isMicrophoneMuted = micMutedState,
                    hasCameraPermission = hasCameraPermState,
                    hasAudioPermission = hasAudioPermState,
                    statusBannerMessage = bannerMessage,
                    isBusy = isBusyState,
                    onSignInWithEmail = ::handleEmailSignIn,
                    onSignInWithGoogle = ::handleGoogleSignIn,
                    onSignOut = ::handleSignOut,
                    onLaunchQrScanner = ::launchQrScanner,
                    onPairDevice = ::handlePairDevice,
                    onOpenUsageAccessSettings = ::openUsageAccessSettings,
                    onManualSync = ::handleManualSync,
                    onCheckLiveRequests = ::checkIncomingLiveRequests,
                    onAcceptLiveRequest = ::handleAcceptLiveRequest,
                    onRejectLiveRequest = ::handleRejectLiveRequest,
                    onSwitchLiveCamera = ::handleSwitchLiveCamera,
                    onStopLiveSession = ::handleStopLiveSession,
                    onToggleMicrophoneMute = ::handleToggleMicrophoneMute,
                    onStopMicrophoneSession = ::handleStopMicrophoneSession,
                    onDeleteUsageData = ::handleDeleteUsageData,
                    onRevokeAndDisconnect = ::handleRevokeAndDisconnect
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        liveController.setForegroundVisibility(true)
        refreshLocalState()
        checkIncomingLiveRequests()
    }

    override fun onPause() {
        liveController.setForegroundVisibility(false)
        super.onPause()
    }

    private fun refreshLocalState() {
        firebaseConfiguredState = authManager.isFirebaseConfigured
        currentUserState = authManager.currentUser()
        hasCameraPermState = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        hasAudioPermState = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED

        val creds = store.loadCredentials()
        val perm = accessChecker.checkUsageAccess()
        val meta = store.loadSyncMetadata()
        val pending = queue.size()

        credentialsState = creds
        permissionState = perm
        syncMetaState = meta
        pendingSizeState = pending

        todaySummaryState = if (creds != null && !creds.revoked && perm == UsageAccessStatus.GRANTED) {
            collector.collectDailySummary(creds.deviceId, java.time.LocalDate.now())
        } else {
            null
        }

        connectionState = when {
            currentUserState == null -> ConnectionState.AUTH_EXPIRED
            creds == null -> ConnectionState.UNPAIRED
            creds.revoked -> ConnectionState.REVOKED
            perm != UsageAccessStatus.GRANTED -> ConnectionState.PERMISSION_REQUIRED
            meta.lastSyncAt == null -> ConnectionState.WAITING_FOR_FIRST_SYNC
            !meta.lastSyncError.isNullOrBlank() -> ConnectionState.OFFLINE
            else -> ConnectionState.CONNECTED
        }
    }

    private fun checkIncomingLiveRequests() {
        val creds = store.loadCredentials()
        if (creds == null || creds.revoked) return
        lifecycleScope.launch {
            var token = authManager.getIdToken(false) ?: return@launch
            var res = api.listIncomingLiveSessions(token, creds)
            if (res is ApiResult.HttpError && res.statusCode == 401) {
                token = authManager.getIdToken(true) ?: return@launch
                res = api.listIncomingLiveSessions(token, creds)
            }
            when (res) {
                is ApiResult.Success -> {
                    val requested = res.data.firstOrNull {
                        it.status == LiveSessionStatus.REQUESTED &&
                            liveController.canAcceptIncomingRequest(it, creds.revoked)
                    }
                    incomingLiveRequestState = requested
                    val activeVideo = res.data.firstOrNull {
                        (it.sessionType == LiveSessionType.SCREEN_SHARE || it.sessionType == LiveSessionType.CAMERA_VIEW) &&
                            (it.status == LiveSessionStatus.ACCEPTED ||
                                it.status == LiveSessionStatus.CONNECTING ||
                                it.status == LiveSessionStatus.LIVE)
                    }
                    if (activeVideo == null && activeLiveSessionState != null) {
                        ScreenShareSessionManager.requestStop(applicationContext)
                        CameraSessionBridge.requestStop(applicationContext)
                        liveController.terminateActiveSession(LiveSessionController.TerminationTrigger.GUARDIAN_ENDED)
                    }
                    activeLiveSessionState = activeVideo

                    val activeMic = res.data.firstOrNull {
                        it.sessionType == LiveSessionType.MICROPHONE_AUDIO &&
                            (it.status == LiveSessionStatus.ACCEPTED ||
                                it.status == LiveSessionStatus.CONNECTING ||
                                it.status == LiveSessionStatus.LIVE)
                    }
                    if (activeMic == null && activeMicSessionState != null) {
                        MicrophoneSessionBridge.requestStop(applicationContext)
                        liveController.terminateMicrophoneSession(LiveSessionController.TerminationTrigger.GUARDIAN_ENDED)
                    }
                    activeMicSessionState = activeMic
                }
                else -> {}
            }
        }
    }

    private fun handleAcceptLiveRequest(session: LiveSessionInfo) {
        when (session.sessionType) {
            LiveSessionType.SCREEN_SHARE -> {
                if (!liveController.beginScreenShareConsent(session)) {
                    bannerMessage = "Unable to start screen-share consent."
                    return
                }
                pendingScreenShareSession = session
                val projectionMgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                screenCaptureLauncher.launch(projectionMgr.createScreenCaptureIntent())
            }
            LiveSessionType.CAMERA_VIEW -> {
                if (hasCameraPermState) {
                    acceptAndStartCamera(session)
                } else {
                    pendingCameraSession = session
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                }
            }
            LiveSessionType.MICROPHONE_AUDIO -> {
                if (hasAudioPermState) {
                    acceptAndStartMicrophone(session)
                } else {
                    pendingMicSession = session
                    audioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                }
            }
            LiveSessionType.SCREENSHOT -> {
                if (!liveController.beginScreenshotConsent(session)) {
                    bannerMessage = "Unable to start screenshot consent."
                    return
                }
                pendingScreenshotSession = session
                val projectionMgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                screenshotCaptureLauncher.launch(projectionMgr.createScreenCaptureIntent())
            }
        }
    }

    private fun acceptAndStartMicrophone(session: LiveSessionInfo) {
        if (!liveController.beginMicrophoneSession(session, hasAudioPermState)) {
            bannerMessage = "Microphone permission and foreground visibility are required."
            return
        }
        val creds = store.loadCredentials() ?: return
        isBusyState = true
        lifecycleScope.launch {
            val token = authManager.getIdToken(false)
            if (token.isNullOrBlank()) {
                bannerMessage = "Sign-in required to accept microphone session."
                isBusyState = false
                return@launch
            }
            when (val res = api.respondLiveSession(token, creds, session.sessionId, "accept")) {
                is ApiResult.Success -> {
                    val (updated, ice) = res.data
                    incomingLiveRequestState = null
                    activeMicSessionState = updated
                    micMutedState = false
                    MicrophoneSessionBridge.stageStart(applicationContext, updated, ice)
                    bannerMessage = "Live microphone session started."
                }
                is ApiResult.HttpError -> bannerMessage = "Unable to accept: ${res.message}"
                is ApiResult.NetworkError -> bannerMessage = "Network error: ${res.message}"
            }
            isBusyState = false
        }
    }

    private fun acceptAndRunOneShotScreenshot(session: LiveSessionInfo, projectionData: Intent) {
        val creds = store.loadCredentials() ?: return
        isBusyState = true
        lifecycleScope.launch {
            val token = authManager.getIdToken(false)
            if (token.isNullOrBlank()) {
                bannerMessage = "Sign-in required to deliver screenshot."
                isBusyState = false
                return@launch
            }
            when (val res = api.respondLiveSession(token, creds, session.sessionId, "accept")) {
                is ApiResult.Success -> {
                    incomingLiveRequestState = null
                    ScreenshotSessionBridge.stageOneShot(applicationContext, res.data.first, projectionData)
                    liveController.completeScreenshotSession()
                    bannerMessage = "Capturing approved one-shot screenshot..."
                }
                is ApiResult.HttpError -> bannerMessage = "Unable to accept: ${res.message}"
                is ApiResult.NetworkError -> bannerMessage = "Network error: ${res.message}"
            }
            isBusyState = false
        }
    }

    private fun handleToggleMicrophoneMute() {
        val nextMuted = !micMutedState
        if (liveController.setMicrophoneMuted(nextMuted)) {
            micMutedState = nextMuted
            MicrophoneSessionBridge.setMuted(nextMuted)
        }
    }

    private fun handleStopMicrophoneSession() {
        MicrophoneSessionBridge.requestStop(applicationContext)
        liveController.terminateMicrophoneSession(LiveSessionController.TerminationTrigger.USER_STOPPED)
        activeMicSessionState = null
        micMutedState = true
        bannerMessage = "Microphone sharing stopped."
    }

    private fun acceptAndStartScreenShare(session: LiveSessionInfo, projectionData: Intent) {
        val creds = store.loadCredentials() ?: return
        isBusyState = true
        lifecycleScope.launch {
            val token = authManager.getIdToken(false)
            if (token.isNullOrBlank()) {
                bannerMessage = "Sign-in required to accept Live View."
                isBusyState = false
                return@launch
            }
            when (val res = api.respondLiveSession(token, creds, session.sessionId, "accept")) {
                is ApiResult.Success -> {
                    val (updated, ice) = res.data
                    incomingLiveRequestState = null
                    activeLiveSessionState = updated
                    ScreenShareSessionManager.stageStart(applicationContext, updated, ice, projectionData)
                    bannerMessage = "Live screen sharing started."
                }
                is ApiResult.HttpError -> bannerMessage = "Unable to accept: ${res.message}"
                is ApiResult.NetworkError -> bannerMessage = "Network error: ${res.message}"
            }
            isBusyState = false
        }
    }

    private fun acceptAndStartCamera(session: LiveSessionInfo) {
        if (!liveController.beginCameraSession(session, hasCameraPermState)) {
            bannerMessage = "Camera permission and foreground app visibility are required."
            return
        }
        val creds = store.loadCredentials() ?: return
        isBusyState = true
        lifecycleScope.launch {
            val token = authManager.getIdToken(false)
            if (token.isNullOrBlank()) {
                bannerMessage = "Sign-in required to accept camera view."
                isBusyState = false
                return@launch
            }
            when (val res = api.respondLiveSession(token, creds, session.sessionId, "accept", session.cameraFacing)) {
                is ApiResult.Success -> {
                    val (updated, ice) = res.data
                    incomingLiveRequestState = null
                    activeLiveSessionState = updated
                    CameraSessionBridge.stageStart(applicationContext, updated, ice)
                    bannerMessage = "Live camera view started."
                }
                is ApiResult.HttpError -> bannerMessage = "Unable to accept: ${res.message}"
                is ApiResult.NetworkError -> bannerMessage = "Network error: ${res.message}"
            }
            isBusyState = false
        }
    }

    private fun handleRejectLiveRequest(session: LiveSessionInfo) {
        val creds = store.loadCredentials() ?: return
        isBusyState = true
        lifecycleScope.launch {
            val token = authManager.getIdToken(false) ?: return@launch
            api.respondLiveSession(token, creds, session.sessionId, "reject")
            incomingLiveRequestState = null
            bannerMessage = "Live View request rejected."
            isBusyState = false
        }
    }

    private fun reportLivePermissionDenied(session: LiveSessionInfo) {
        val creds = store.loadCredentials() ?: return
        lifecycleScope.launch {
            val token = authManager.getIdToken(false) ?: return@launch
            api.respondLiveSession(token, creds, session.sessionId, "permission_required")
            incomingLiveRequestState = null
            bannerMessage = "Permission denied; Live View request closed."
        }
    }

    private fun handleSwitchLiveCamera() {
        val nextFacing = liveController.switchCameraFacing() ?: return
        CameraSessionBridge.switchCamera { ok ->
            runOnUiThread {
                bannerMessage = if (ok) "Switched camera to ${nextFacing.wireValue}." else "Unable to switch camera."
            }
        }
    }

    private fun handleStopLiveSession() {
        ScreenShareSessionManager.requestStop(applicationContext)
        CameraSessionBridge.requestStop(applicationContext)
        liveController.terminateActiveSession(LiveSessionController.TerminationTrigger.USER_STOPPED)
        activeLiveSessionState = null
        bannerMessage = "Live sharing stopped."
    }

    private suspend fun completeBackendSessionVerification(accountLabel: String) {
        val token = authManager.getIdToken(forceRefresh = true)
        if (token.isNullOrBlank()) {
            authManager.signOut()
            bannerMessage = "Signed in to Firebase, but failed to retrieve an ID token. Please try again."
            return
        }
        when (val verify = api.verifyWorkspaceAccess(token)) {
            is ApiResult.Success -> {
                bannerMessage = "Signed in and verified as $accountLabel."
            }
            is ApiResult.HttpError -> {
                when (verify.statusCode) {
                    401 -> {
                        authManager.signOut()
                        bannerMessage = "Session token rejected by FocusFlow (401: ${verify.message}). Please sign in again."
                    }
                    403 -> {
                        authManager.signOut()
                        bannerMessage = "This account is not authorized for Guardian access (403: ${verify.message})."
                    }
                    else -> {
                        bannerMessage = "Signed in to Firebase ($accountLabel), but Guardian backend returned ${verify.statusCode}: ${verify.message}"
                    }
                }
            }
            is ApiResult.NetworkError -> {
                bannerMessage = "Signed in ($accountLabel), but backend verification is unreachable: ${verify.message}"
            }
        }
    }

    private fun handleEmailSignIn(email: String, password: String) {
        isBusyState = true
        bannerMessage = null
        lifecycleScope.launch {
            when (val res = authManager.signInWithEmail(email, password)) {
                is AuthResult.Success -> completeBackendSessionVerification(res.email ?: res.uid)
                is AuthResult.Failure -> bannerMessage = res.message
            }
            isBusyState = false
            refreshLocalState()
        }
    }

    private fun handleGoogleSignIn() {
        if (!authManager.isFirebaseConfigured) {
            bannerMessage = "Add google-services.json before using Google Sign-In."
            return
        }
        val clientIdRes = resources.getIdentifier("default_web_client_id", "string", packageName)
        if (clientIdRes == 0) {
            bannerMessage = "default_web_client_id not found. Re-download google-services.json with OAuth client configured."
            return
        }
        isBusyState = true
        bannerMessage = null
        try {
            val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(getString(clientIdRes))
                .requestEmail()
                .build()
            val client = GoogleSignIn.getClient(this, gso)
            val intent: Intent = client.signInIntent
            googleSignInLauncher.launch(intent)
        } catch (e: Exception) {
            isBusyState = false
            bannerMessage = e.localizedMessage ?: "Unable to launch Google Sign-In on this device."
        }
    }

    private fun handleSignOut() {
        handleStopLiveSession()
        UsageSyncWorker.cancelAllSync(applicationContext)
        store.clearCredentials()
        authManager.signOut()
        scannedPairingState = null
        bannerMessage = "Signed out and cleared local device credentials."
        refreshLocalState()
    }

    private fun launchQrScanner() {
        val options = GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build()
        val scanner = GmsBarcodeScanning.getClient(this, options)
        scanner.startScan()
            .addOnSuccessListener { barcode ->
                val raw = barcode.rawValue.orEmpty()
                when (val parsed = PairingQrParser.parseQrPayload(raw)) {
                    is PairingParseResult.Valid -> {
                        scannedPairingState = parsed.input
                        bannerMessage = "QR code scanned. Review consent and tap Confirm & Pair Device."
                    }
                    is PairingParseResult.Invalid -> {
                        bannerMessage = parsed.reason
                    }
                }
            }
            .addOnFailureListener { e ->
                bannerMessage = e.localizedMessage ?: "QR scanner unavailable on this device. Enter manual code instead."
            }
    }

    private fun handlePairDevice(
        pairing: ParsedPairingInput,
        nickname: String,
        consentAccepted: Boolean
    ) {
        if (!consentAccepted) {
            bannerMessage = "Explicit consent is required before pairing."
            return
        }
        isBusyState = true
        bannerMessage = null
        lifecycleScope.launch {
            val token = authManager.getIdToken(forceRefresh = false)
            if (token.isNullOrBlank()) {
                bannerMessage = "Please sign in again before pairing."
                isBusyState = false
                refreshLocalState()
                return@launch
            }
            val publicId = store.getOrCreateDevicePublicId()
            val res = api.approvePairing(
                firebaseIdToken = token,
                pairingToken = pairing.pairingToken,
                manualCode = pairing.manualCode,
                devicePublicId = publicId,
                deviceNickname = nickname.trim().ifBlank { Build.MODEL ?: "Android Device" },
                osVersion = "Android ${Build.VERSION.RELEASE}",
                consentAccepted = true
            )
            when (res) {
                is ApiResult.Success -> {
                    store.saveCredentials(res.data)
                    scannedPairingState = null
                    UsageSyncWorker.schedulePeriodicSync(applicationContext)
                    bannerMessage = "Paired successfully as \"${res.data.deviceNickname}\"."
                }
                is ApiResult.HttpError -> bannerMessage = "Pairing failed: ${res.message}"
                is ApiResult.NetworkError -> bannerMessage = "Network error: ${res.message}"
            }
            isBusyState = false
            refreshLocalState()
        }
    }

    private fun openUsageAccessSettings() {
        startActivity(AndroidUsageAccessChecker.buildUsageAccessSettingsIntent(packageName))
    }

    private fun handleManualSync() {
        isBusyState = true
        connectionState = ConnectionState.SYNCING
        bannerMessage = null
        lifecycleScope.launch {
            val report = coordinator.runSync(
                osVersion = "Android ${Build.VERSION.RELEASE}",
                appVersion = BuildConfig.VERSION_NAME,
                sdkInt = Build.VERSION.SDK_INT
            )
            bannerMessage = report.message
            if (report.outcome == SyncOutcome.REVOKED) {
                handleStopLiveSession()
                UsageSyncWorker.cancelAllSync(applicationContext)
            }
            isBusyState = false
            refreshLocalState()
        }
    }

    private fun handleDeleteUsageData() {
        val creds = store.loadCredentials() ?: return
        isBusyState = true
        lifecycleScope.launch {
            val token = authManager.getIdToken(forceRefresh = false)
            if (token.isNullOrBlank()) {
                bannerMessage = "Sign-in required to delete remote usage data."
                isBusyState = false
                return@launch
            }
            when (val res = api.deleteUsageHistory(token, creds.deviceId)) {
                is ApiResult.Success -> {
                    queue.clear()
                    store.saveSyncMetadata(syncMetaState.copy(lastSyncAt = null))
                    bannerMessage = "Deleted ${res.data} daily usage record(s)."
                }
                is ApiResult.HttpError -> bannerMessage = "Delete failed: ${res.message}"
                is ApiResult.NetworkError -> bannerMessage = "Network error: ${res.message}"
            }
            isBusyState = false
            refreshLocalState()
        }
    }

    private fun handleRevokeAndDisconnect() {
        handleStopLiveSession()
        val creds = store.loadCredentials()
        isBusyState = true
        lifecycleScope.launch {
            val token = authManager.getIdToken(forceRefresh = false)
            if (creds != null && !creds.revoked && !token.isNullOrBlank()) {
                api.revokeDevice(token, creds.deviceId)
            }
            UsageSyncWorker.cancelAllSync(applicationContext)
            store.clearCredentials()
            scannedPairingState = null
            bannerMessage = "Device disconnected and local credentials cleared."
            isBusyState = false
            refreshLocalState()
        }
    }
}
