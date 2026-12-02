package com.focusflow.guardian.sync

import com.focusflow.guardian.auth.TokenProvider
import com.focusflow.guardian.model.SyncMetadata
import com.focusflow.guardian.model.UsageAccessStatus
import com.focusflow.guardian.network.ApiResult
import com.focusflow.guardian.network.GuardianApiGateway
import com.focusflow.guardian.security.CredentialStore
import com.focusflow.guardian.usage.UsageAccessVerifier
import com.focusflow.guardian.usage.UsageDataProvider
import java.time.LocalDate

enum class SyncOutcome {
    SUCCESS,
    PERMISSION_REQUIRED_REPORTED,
    UNPAIRED,
    REVOKED,
    AUTH_REQUIRED,
    RETRY_LATER
}

data class SyncReport(
    val outcome: SyncOutcome,
    val syncedCount: Int = 0,
    val deduplicatedCount: Int = 0,
    val pendingQueueSize: Int = 0,
    val message: String = ""
)

/**
 * Coordinates permission checks, Firebase ID token retrieval (with single-retry refresh),
 * local aggregation, offline queuing, and idempotent upload.
 */
class UsageSyncCoordinator(
    private val store: CredentialStore,
    private val tokenProvider: TokenProvider,
    private val accessVerifier: UsageAccessVerifier,
    private val usageProvider: UsageDataProvider,
    private val api: GuardianApiGateway,
    private val queue: PendingSyncQueue = PendingSyncQueue(store)
) {
    suspend fun runSync(
        osVersion: String,
        appVersion: String,
        sdkInt: Int,
        today: LocalDate = LocalDate.now()
    ): SyncReport {
        val creds = store.loadCredentials()
            ?: return SyncReport(SyncOutcome.UNPAIRED, message = "Device is not paired.")

        if (creds.revoked) {
            queue.clear()
            return SyncReport(SyncOutcome.REVOKED, message = "Device has been revoked.")
        }

        val initialToken = tokenProvider.getIdToken(forceRefresh = false)
        if (initialToken.isNullOrBlank()) {
            return SyncReport(
                SyncOutcome.AUTH_REQUIRED,
                pendingQueueSize = queue.size(),
                message = "Sign in with your FocusFlow account to sync usage."
            )
        }

        val permStatus = accessVerifier.checkUsageAccess()
        val prevMeta = store.loadSyncMetadata()

        // If Usage Access is not granted, report capability status and never fabricate usage.
        if (permStatus != UsageAccessStatus.GRANTED) {
            return when (
                val capRes = executeWithSingleTokenRefresh(initialToken) { token ->
                    api.registerCapabilities(token, creds, permStatus, osVersion, appVersion, sdkInt)
                }
            ) {
                is ApiResult.Success -> {
                    store.saveSyncMetadata(
                        prevMeta.copy(lastPermissionStatus = permStatus, lastSyncError = null)
                    )
                    SyncReport(
                        outcome = SyncOutcome.PERMISSION_REQUIRED_REPORTED,
                        pendingQueueSize = queue.size(),
                        message = "Usage Access permission is not granted."
                    )
                }
                is ApiResult.HttpError -> handleHttpFailure(capRes, permStatus, prevMeta)
                is ApiResult.NetworkError -> {
                    store.saveSyncMetadata(prevMeta.copy(lastPermissionStatus = permStatus, lastSyncError = capRes.message))
                    SyncReport(SyncOutcome.RETRY_LATER, pendingQueueSize = queue.size(), message = capRes.message)
                }
            }
        }

        // Collect today's aggregated summary and enqueue it (deduplicated by idempotencyKey).
        val todaySummary = usageProvider.collectDailySummary(creds.deviceId, today)
        if (todaySummary != null) {
            queue.enqueue(todaySummary)
        }

        val batch = queue.peekBatch(limit = 14)
        if (batch.isEmpty()) {
            return when (
                val hb = executeWithSingleTokenRefresh(initialToken) { token ->
                    api.sendHeartbeat(token, creds, permStatus, osVersion)
                }
            ) {
                is ApiResult.Success -> {
                    store.saveSyncMetadata(prevMeta.copy(lastPermissionStatus = permStatus, lastSyncError = null))
                    SyncReport(SyncOutcome.SUCCESS, message = "Heartbeat sent; no new usage intervals.")
                }
                is ApiResult.HttpError -> handleHttpFailure(hb, permStatus, prevMeta)
                is ApiResult.NetworkError -> SyncReport(SyncOutcome.RETRY_LATER, message = hb.message)
            }
        }

        return when (
            val syncRes = executeWithSingleTokenRefresh(initialToken) { token ->
                api.syncUsageSummaries(token, creds, permStatus, batch)
            }
        ) {
            is ApiResult.Success -> {
                queue.removeAcked(batch.map { it.dateStr })
                val syncedAt = syncRes.data.lastUsageSyncAt.ifBlank { prevMeta.lastSyncAt }
                store.saveSyncMetadata(
                    SyncMetadata(
                        lastSyncAt = syncedAt,
                        lastSyncError = null,
                        lastPermissionStatus = permStatus
                    )
                )
                SyncReport(
                    outcome = SyncOutcome.SUCCESS,
                    syncedCount = syncRes.data.syncedCount,
                    deduplicatedCount = syncRes.data.deduplicatedCount,
                    pendingQueueSize = queue.size(),
                    message = "Synced ${syncRes.data.syncedCount} daily summary(ies)."
                )
            }
            is ApiResult.HttpError -> handleHttpFailure(syncRes, permStatus, prevMeta)
            is ApiResult.NetworkError -> {
                store.saveSyncMetadata(prevMeta.copy(lastPermissionStatus = permStatus, lastSyncError = syncRes.message))
                SyncReport(
                    outcome = SyncOutcome.RETRY_LATER,
                    pendingQueueSize = queue.size(),
                    message = "Offline: ${queue.size()} daily summary(ies) queued for retry."
                )
            }
        }
    }

    /**
     * Retries at most once with forceRefresh=true on 401 (excluding INVALID_DEVICE_SECRET),
     * preventing infinite refresh loops.
     */
    private suspend fun <T> executeWithSingleTokenRefresh(
        initialToken: String,
        call: suspend (String) -> ApiResult<T>
    ): ApiResult<T> {
        val first = call(initialToken)
        if (first is ApiResult.HttpError && first.statusCode == 401 && first.code != "INVALID_DEVICE_SECRET") {
            val refreshed = tokenProvider.getIdToken(forceRefresh = true)
            if (!refreshed.isNullOrBlank() && refreshed != initialToken) {
                return call(refreshed)
            }
        }
        return first
    }

    private fun handleHttpFailure(
        err: ApiResult.HttpError,
        permStatus: UsageAccessStatus,
        prevMeta: SyncMetadata
    ): SyncReport {
        if (err.code == "DEVICE_REVOKED" || (err.statusCode == 403 && err.code == "NOT_FAMILY_MEMBER")) {
            store.markRevoked()
            queue.clear()
            store.saveSyncMetadata(prevMeta.copy(lastPermissionStatus = permStatus, lastSyncError = err.message))
            return SyncReport(SyncOutcome.REVOKED, pendingQueueSize = 0, message = err.message)
        }
        if (err.statusCode == 401) {
            store.saveSyncMetadata(prevMeta.copy(lastPermissionStatus = permStatus, lastSyncError = err.message))
            return SyncReport(SyncOutcome.AUTH_REQUIRED, pendingQueueSize = queue.size(), message = err.message)
        }
        store.saveSyncMetadata(prevMeta.copy(lastPermissionStatus = permStatus, lastSyncError = err.message))
        return SyncReport(SyncOutcome.RETRY_LATER, pendingQueueSize = queue.size(), message = err.message)
    }
}
