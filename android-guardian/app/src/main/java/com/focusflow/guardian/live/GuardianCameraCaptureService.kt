package com.focusflow.guardian.live

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import com.focusflow.guardian.BuildConfig
import com.focusflow.guardian.auth.FirebaseAuthManager
import com.focusflow.guardian.network.ApiResult
import com.focusflow.guardian.network.HttpGuardianApiClient
import com.focusflow.guardian.security.EncryptedCredentialStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.webrtc.PeerConnection
import org.webrtc.VideoSink

object CameraSessionBridge {
    @Volatile
    private var pendingSession: LiveSessionInfo? = null

    @Volatile
    private var pendingIceServers: List<IceServerConfig> = emptyList()

    @Volatile
    var localPreviewSink: VideoSink? = null

    @Volatile
    private var activeSwitchHandler: (((Boolean) -> Unit) -> Unit)? = null

    fun stageStart(context: Context, session: LiveSessionInfo, iceServers: List<IceServerConfig>) {
        pendingSession = session
        pendingIceServers = iceServers
        context.startForegroundService(Intent(context, GuardianCameraCaptureService::class.java))
    }

    internal fun consumeStagedPayload(): Pair<LiveSessionInfo, List<IceServerConfig>>? {
        val s = pendingSession ?: return null
        val ice = pendingIceServers
        pendingSession = null
        pendingIceServers = emptyList()
        return s to ice
    }

    internal fun registerSwitchHandler(handler: (((Boolean) -> Unit) -> Unit)?) {
        activeSwitchHandler = handler
    }

    fun switchCamera(onDone: (Boolean) -> Unit) {
        activeSwitchHandler?.invoke(onDone) ?: onDone(false)
    }

    fun requestStop(context: Context) {
        pendingSession = null
        val stopIntent = Intent(context, GuardianCameraCaptureService::class.java).apply {
            action = ScreenShareForegroundNotification.ACTION_STOP_LIVE_SHARE
        }
        context.startService(stopIntent)
    }
}

/**
 * Foreground service (FOREGROUND_SERVICE_CAMERA) for video-only live camera view.
 * Started strictly from visible user acceptance inside MainActivity.
 */
class GuardianCameraCaptureService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var pollingJob: Job? = null
    private var cameraManager: CameraCaptureManager? = null
    private var peerClient: WebRtcLivePeerClient? = null
    private var activeSessionId: String? = null
    private val seenSignalIds = mutableSetOf<String>()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ScreenShareForegroundNotification.ACTION_STOP_LIVE_SHARE) {
            stopAndReport("device_user_stopped")
            return START_NOT_STICKY
        }

        val staged = CameraSessionBridge.consumeStagedPayload()
        if (staged == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        val (session, iceServers) = staged
        activeSessionId = session.sessionId

        val notification = ScreenShareForegroundNotification.build(
            context = this,
            sessionType = LiveSessionType.CAMERA_VIEW,
            requesterName = session.requesterName,
            stopServiceIntent = Intent(this, GuardianCameraCaptureService::class.java)
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            startForeground(
                ScreenShareForegroundNotification.NOTIFICATION_ID_CAMERA,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
            )
        } else {
            startForeground(ScreenShareForegroundNotification.NOTIFICATION_ID_CAMERA, notification)
        }

        val mgr = CameraCaptureManager(applicationContext)
        cameraManager = mgr
        if (!mgr.hasCameraPermission()) {
            stopAndReport("permission_revoked")
            return START_NOT_STICKY
        }

        val store = EncryptedCredentialStore(applicationContext)
        val auth = FirebaseAuthManager(applicationContext)
        val api = HttpGuardianApiClient(BuildConfig.GUARDIAN_API_BASE_URL)
        val creds = store.loadCredentials()
        if (creds == null || creds.revoked) {
            stopAndReport("device_revoked")
            return START_NOT_STICKY
        }

        val client = WebRtcLivePeerClient(
            context = applicationContext,
            iceServers = iceServers,
            onLocalOfferSdp = { offerJson ->
                serviceScope.launch {
                    val token = auth.getIdToken(false) ?: return@launch
                    api.postLiveSignal(token, creds, session.sessionId, "offer", offerJson)
                }
            },
            onLocalIceCandidate = { iceJson ->
                serviceScope.launch {
                    val token = auth.getIdToken(false) ?: return@launch
                    api.postLiveSignal(token, creds, session.sessionId, "ice_candidate", iceJson)
                }
            },
            onConnectionStateChanged = { state ->
                if (state == PeerConnection.PeerConnectionState.CONNECTED) {
                    serviceScope.launch {
                        val token = auth.getIdToken(false) ?: return@launch
                        api.heartbeatLiveSession(token, creds, session.sessionId, markLive = true)
                    }
                } else if (state == PeerConnection.PeerConnectionState.FAILED) {
                    stopAndReport("webrtc_failed")
                }
            }
        )
        peerClient = client

        try {
            val capturer = mgr.createCameraCapturer(session.cameraFacing)
            if (capturer == null) {
                stopAndReport("camera_unavailable")
                return START_NOT_STICKY
            }
            CameraSessionBridge.registerSwitchHandler { cb -> mgr.switchCamera(cb) }
            client.startVideoCapture(
                capturer = capturer,
                quality = StreamQualityConfig.CAMERA_DEFAULT,
                isScreencast = false,
                localPreviewSink = CameraSessionBridge.localPreviewSink
            )
            client.createAndSendOffer()
        } catch (_: SecurityException) {
            stopAndReport("permission_revoked")
            return START_NOT_STICKY
        } catch (_: Exception) {
            stopAndReport("camera_init_failed")
            return START_NOT_STICKY
        }

        startSignalingLoop(session.sessionId)
        return START_NOT_STICKY
    }

    private fun startSignalingLoop(sessionId: String) {
        val store = EncryptedCredentialStore(applicationContext)
        val auth = FirebaseAuthManager(applicationContext)
        val api = HttpGuardianApiClient(BuildConfig.GUARDIAN_API_BASE_URL)

        pollingJob?.cancel()
        pollingJob = serviceScope.launch {
            var tick = 0
            while (isActive) {
                val creds = store.loadCredentials()
                val token = auth.getIdToken(false)
                if (creds == null || creds.revoked || token.isNullOrBlank()) {
                    stopAndReport("device_revoked")
                    break
                }
                if (cameraManager?.hasCameraPermission() != true) {
                    stopAndReport("permission_revoked")
                    break
                }

                when (val res = api.getLiveSession(token, creds, sessionId)) {
                    is ApiResult.Success -> {
                        val latest = res.data.first
                        if (!latest.status.isActive()) {
                            cleanupResources()
                            stopSelf()
                            break
                        }
                        for (sig in latest.signals) {
                            if (sig.senderRole == "requester" && seenSignalIds.add(sig.id)) {
                                handleRemoteSignal(sig)
                            }
                        }
                    }
                    is ApiResult.HttpError -> {
                        if (res.statusCode == 403 || res.statusCode == 404) {
                            cleanupResources()
                            stopSelf()
                            break
                        }
                    }
                    is ApiResult.NetworkError -> {}
                }

                tick++
                if (tick % 6 == 0) {
                    api.heartbeatLiveSession(token, creds, sessionId, markLive = false)
                }
                delay(2000L)
            }
        }
    }

    private fun handleRemoteSignal(sig: LiveSignalMessage) {
        val pc = peerClient ?: return
        try {
            val json = JSONObject(sig.payload)
            when (sig.kind) {
                "answer" -> pc.applyRemoteAnswer(json.getString("sdp"))
                "ice_candidate" -> pc.addRemoteIceCandidate(
                    json.optString("sdpMid", "0"),
                    json.optInt("sdpMLineIndex", 0),
                    json.getString("candidate")
                )
            }
        } catch (_: Exception) {}
    }

    private fun stopAndReport(reason: String) {
        val sessionId = activeSessionId
        activeSessionId = null
        pollingJob?.cancel()
        cleanupResources()

        if (sessionId != null) {
            serviceScope.launch {
                val store = EncryptedCredentialStore(applicationContext)
                val auth = FirebaseAuthManager(applicationContext)
                val api = HttpGuardianApiClient(BuildConfig.GUARDIAN_API_BASE_URL)
                val creds = store.loadCredentials()
                val token = auth.getIdToken(false)
                if (creds != null && !token.isNullOrBlank()) {
                    api.endLiveSession(token, creds, sessionId, reason)
                }
                stopSelf()
            }
        } else {
            stopSelf()
        }
    }

    private fun cleanupResources() {
        CameraSessionBridge.registerSwitchHandler(null)
        peerClient?.dispose()
        peerClient = null
        cameraManager?.release()
        cameraManager = null
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        stopAndReport("process_cleanup")
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        pollingJob?.cancel()
        cleanupResources()
        serviceScope.cancel()
        super.onDestroy()
    }
}
