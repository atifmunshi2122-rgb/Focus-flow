package com.focusflow.guardian

import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.lifecycleScope
import com.focusflow.guardian.model.ConnectionState
import com.focusflow.guardian.model.DailyUsageSummary
import com.focusflow.guardian.model.DeviceCredentials
import com.focusflow.guardian.model.SyncMetadata
import com.focusflow.guardian.model.UsageAccessStatus
import com.focusflow.guardian.network.ApiResult
import com.focusflow.guardian.network.HttpGuardianApiClient
import com.focusflow.guardian.security.EncryptedCredentialStore
import com.focusflow.guardian.sync.PendingSyncQueue
import com.focusflow.guardian.sync.SyncOutcome
import com.focusflow.guardian.sync.UsageSyncCoordinator
import com.focusflow.guardian.sync.UsageSyncWorker
import com.focusflow.guardian.ui.GuardianAppScreen
import com.focusflow.guardian.ui.GuardianTheme
import com.focusflow.guardian.usage.AndroidUsageAccessChecker
import com.focusflow.guardian.usage.AndroidUsageStatsCollector
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private lateinit var store: EncryptedCredentialStore
    private lateinit var accessChecker: AndroidUsageAccessChecker
    private lateinit var collector: AndroidUsageStatsCollector
    private lateinit var api: HttpGuardianApiClient
    private lateinit var queue: PendingSyncQueue
    private lateinit var coordinator: UsageSyncCoordinator

    private var credentialsState by mutableStateOf<DeviceCredentials?>(null)
    private var permissionState by mutableStateOf(UsageAccessStatus.UNKNOWN)
    private var connectionState by mutableStateOf(ConnectionState.UNPAIRED)
    private var syncMetaState by mutableStateOf(SyncMetadata())
    private var pendingSizeState by mutableIntStateOf(0)
    private var todaySummaryState by mutableStateOf<DailyUsageSummary?>(null)
    private var bannerMessage by mutableStateOf<String?>(null)
    private var isBusyState by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        store = EncryptedCredentialStore(applicationContext)
        accessChecker = AndroidUsageAccessChecker(applicationContext)
        collector = AndroidUsageStatsCollector(applicationContext, accessChecker)
        api = HttpGuardianApiClient(BuildConfig.GUARDIAN_API_BASE_URL)
        queue = PendingSyncQueue(store)
        coordinator = UsageSyncCoordinator(store, accessChecker, collector, api, queue)

        refreshLocalState()

        setContent {
            GuardianTheme {
                GuardianAppScreen(
                    credentials = credentialsState,
                    usageAccessStatus = permissionState,
                    connectionState = connectionState,
                    syncMetadata = syncMetaState,
                    pendingQueueSize = pendingSizeState,
                    todaySummary = todaySummaryState,
                    statusBannerMessage = bannerMessage,
                    isBusy = isBusyState,
                    onPairDevice = ::handlePairDevice,
                    onOpenUsageAccessSettings = ::openUsageAccessSettings,
                    onManualSync = ::handleManualSync,
                    onDeleteUsageData = ::handleDeleteUsageData,
                    onRevokeAndDisconnect = ::handleRevokeAndDisconnect
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshLocalState()
    }

    private fun refreshLocalState() {
        val creds = store.loadCredentials()
        val perm = accessChecker.checkUsageAccess()
        val meta = store.loadSyncMetadata()
        val pending = queue.size()

        credentialsState = creds
        permissionState = perm
        syncMetaState = meta
        pendingSizeState = pending

        todaySummaryState = if (creds != null && !creds.revoked && perm == UsageAccessStatus.GRANTED) {
            collector.collectDailySummary(creds.deviceId)
        } else {
            null
        }

        connectionState = when {
            creds == null -> ConnectionState.UNPAIRED
            creds.revoked -> ConnectionState.REVOKED
            perm != UsageAccessStatus.GRANTED -> ConnectionState.PERMISSION_REQUIRED
            meta.lastSyncAt == null -> ConnectionState.WAITING_FOR_FIRST_SYNC
            !meta.lastSyncError.isNullOrBlank() -> ConnectionState.OFFLINE
            else -> ConnectionState.CONNECTED
        }
    }

    private fun handlePairDevice(
        manualCode: String,
        nickname: String,
        firebaseToken: String,
        consentAccepted: Boolean
    ) {
        if (!consentAccepted) {
            bannerMessage = "Explicit consent is required before pairing."
            return
        }
        isBusyState = true
        bannerMessage = null
        lifecycleScope.launch {
            store.saveFirebaseIdToken(firebaseToken)
            val publicId = store.getOrCreateDevicePublicId()
            val res = api.approvePairing(
                firebaseIdToken = firebaseToken.trim(),
                manualCode = manualCode.trim(),
                devicePublicId = publicId,
                deviceNickname = nickname.trim().ifBlank { Build.MODEL ?: "Android Device" },
                osVersion = "Android ${Build.VERSION.RELEASE}",
                consentAccepted = true
            )
            when (res) {
                is ApiResult.Success -> {
                    store.saveCredentials(res.data)
                    UsageSyncWorker.schedulePeriodicSync(applicationContext)
                    bannerMessage = "Paired successfully as \"${res.data.deviceNickname}\"."
                }
                is ApiResult.HttpError -> {
                    bannerMessage = "Pairing failed: ${res.message}"
                }
                is ApiResult.NetworkError -> {
                    bannerMessage = "Network error: ${res.message}"
                }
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
                UsageSyncWorker.cancelAllSync(applicationContext)
            }
            isBusyState = false
            refreshLocalState()
        }
    }

    private fun handleDeleteUsageData() {
        val creds = store.loadCredentials() ?: return
        val token = store.loadFirebaseIdToken()
        if (token.isNullOrBlank()) {
            bannerMessage = "Sign-in token required to delete remote usage data."
            return
        }
        isBusyState = true
        lifecycleScope.launch {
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
        val creds = store.loadCredentials()
        val token = store.loadFirebaseIdToken()
        isBusyState = true
        lifecycleScope.launch {
            if (creds != null && !creds.revoked && !token.isNullOrBlank()) {
                api.revokeDevice(token, creds.deviceId)
            }
            UsageSyncWorker.cancelAllSync(applicationContext)
            store.clearCredentials()
            bannerMessage = "Device disconnected and local credentials cleared."
            isBusyState = false
            refreshLocalState()
        }
    }
}
