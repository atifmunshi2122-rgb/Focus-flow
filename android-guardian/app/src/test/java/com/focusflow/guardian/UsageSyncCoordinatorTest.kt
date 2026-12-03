package com.focusflow.guardian

import com.focusflow.guardian.auth.TokenProvider
import com.focusflow.guardian.model.AppUsageSummary
import com.focusflow.guardian.model.DailyUsageSummary
import com.focusflow.guardian.model.DeviceCredentials
import com.focusflow.guardian.model.UsageAccessStatus
import com.focusflow.guardian.model.UsageCategory
import com.focusflow.guardian.network.ApiResult
import com.focusflow.guardian.network.GuardianApiGateway
import com.focusflow.guardian.network.UsageSyncAck
import com.focusflow.guardian.security.InMemoryCredentialStore
import com.focusflow.guardian.sync.PendingSyncQueue
import com.focusflow.guardian.sync.SyncOutcome
import com.focusflow.guardian.sync.UsageSyncCoordinator
import com.focusflow.guardian.usage.UsageAccessVerifier
import com.focusflow.guardian.usage.UsageDataProvider
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

private class FakeTokenProvider(
    var initialToken: String? = "valid_firebase_token",
    var refreshedToken: String? = "refreshed_firebase_token"
) : TokenProvider {
    var refreshCalls = 0
    override suspend fun getIdToken(forceRefresh: Boolean): String? {
        if (forceRefresh) {
            refreshCalls++
            return refreshedToken
        }
        return initialToken
    }
}

private class FakeGateway : GuardianApiGateway {
    var capabilitiesCalls = 0
    var syncCalls = 0
    var syncHandler: ((String) -> ApiResult<UsageSyncAck>)? = null
    var nextSyncResult: ApiResult<UsageSyncAck> = ApiResult.Success(UsageSyncAck(1, 0, "2026-12-02T10:00:00Z"))
    var nextCapResult: ApiResult<Unit> = ApiResult.Success(Unit)

    override suspend fun approvePairing(
        firebaseIdToken: String,
        pairingToken: String?,
        manualCode: String?,
        devicePublicId: String,
        deviceNickname: String,
        osVersion: String,
        consentAccepted: Boolean
    ): ApiResult<DeviceCredentials> = ApiResult.NetworkError("unused")

    override suspend fun registerCapabilities(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        osVersion: String,
        appVersion: String,
        sdkInt: Int
    ): ApiResult<Unit> {
        capabilitiesCalls++
        return nextCapResult
    }

    override suspend fun sendHeartbeat(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        osVersion: String
    ): ApiResult<Unit> = ApiResult.Success(Unit)

    override suspend fun syncUsageSummaries(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        summaries: List<DailyUsageSummary>
    ): ApiResult<UsageSyncAck> {
        syncCalls++
        return syncHandler?.invoke(firebaseIdToken) ?: nextSyncResult
    }

    override suspend fun revokeDevice(firebaseIdToken: String, deviceId: String): ApiResult<Unit> =
        ApiResult.Success(Unit)

    override suspend fun deleteUsageHistory(firebaseIdToken: String, deviceId: String): ApiResult<Int> =
        ApiResult.Success(0)
}

class UsageSyncCoordinatorTest {

    private fun seedStore(): InMemoryCredentialStore {
        return InMemoryCredentialStore().apply {
            saveCredentials(
                DeviceCredentials(
                    deviceId = "gdev_android_1",
                    familyId = "gfam_1",
                    devicePublicId = "android_pub_1",
                    deviceNickname = "Pixel 9",
                    deviceSessionSecret = "secret_abc",
                    consentAccepted = true,
                    pairedAt = "2026-12-02T08:00:00Z"
                )
            )
        }
    }

    private fun sampleSummary(date: LocalDate = LocalDate.of(2026, 12, 2)) = DailyUsageSummary(
        dateStr = date.toString(),
        timezone = "UTC",
        totalForegroundMs = 1_800_000L,
        firstObservedAt = "2026-12-02T07:00:00Z",
        lastObservedAt = "2026-12-02T09:00:00Z",
        apps = listOf(AppUsageSummary("com.example.app", "Example", 1_800_000L, UsageCategory.PRODUCTIVITY)),
        idempotencyKey = "gdev_android_1:$date:1800000:1",
        aggregatedAt = "2026-12-02T09:05:00Z"
    )

    @Test
    fun `permission denied reports capability status and never uploads usage`() = runTest {
        val store = seedStore()
        val api = FakeGateway()
        val coordinator = UsageSyncCoordinator(
            store = store,
            tokenProvider = FakeTokenProvider(),
            accessVerifier = UsageAccessVerifier { UsageAccessStatus.DENIED },
            usageProvider = UsageDataProvider { _, _ -> sampleSummary() },
            api = api
        )

        val report = coordinator.runSync("Android 15", "1.0.0", 35)
        assertEquals(SyncOutcome.PERMISSION_REQUIRED_REPORTED, report.outcome)
        assertEquals(1, api.capabilitiesCalls)
        assertEquals(0, api.syncCalls)
    }

    @Test
    fun `offline failure retains queue across process restart and replays on next sync`() = runTest {
        val store = seedStore()
        val api = FakeGateway().apply {
            nextSyncResult = ApiResult.NetworkError("No internet")
        }
        val queue = PendingSyncQueue(store)
        val coordinator = UsageSyncCoordinator(
            store = store,
            tokenProvider = FakeTokenProvider(),
            accessVerifier = UsageAccessVerifier { UsageAccessStatus.GRANTED },
            usageProvider = UsageDataProvider { _, d -> sampleSummary(d) },
            api = api,
            queue = queue
        )

        val first = coordinator.runSync("Android 15", "1.0.0", 35, LocalDate.of(2026, 12, 2))
        assertEquals(SyncOutcome.RETRY_LATER, first.outcome)
        assertEquals(1, queue.size())

        // Simulate process restart by constructing a new PendingSyncQueue and Coordinator over the same store
        val restartedQueue = PendingSyncQueue(store)
        assertEquals(1, restartedQueue.size())
        restartedQueue.enqueue(sampleSummary(LocalDate.of(2026, 12, 2)))
        assertEquals(1, restartedQueue.size())

        api.nextSyncResult = ApiResult.Success(UsageSyncAck(1, 0, "2026-12-02T10:00:00Z"))
        val restartedCoordinator = UsageSyncCoordinator(
            store = store,
            tokenProvider = FakeTokenProvider(),
            accessVerifier = UsageAccessVerifier { UsageAccessStatus.GRANTED },
            usageProvider = UsageDataProvider { _, d -> sampleSummary(d) },
            api = api,
            queue = restartedQueue
        )
        val second = restartedCoordinator.runSync("Android 15", "1.0.0", 35, LocalDate.of(2026, 12, 2))
        assertEquals(SyncOutcome.SUCCESS, second.outcome)
        assertEquals(0, restartedQueue.size())
    }

    @Test
    fun `expired ID token triggers single refresh retry and persistent 401 does not loop`() = runTest {
        val store = seedStore()
        val tokenProvider = FakeTokenProvider(initialToken = "expired_tok", refreshedToken = "fresh_tok")
        val api = FakeGateway().apply {
            syncHandler = { tok ->
                if (tok == "fresh_tok") {
                    ApiResult.Success(UsageSyncAck(1, 0, "2026-12-02T10:00:00Z"))
                } else {
                    ApiResult.HttpError(401, "AUTH_EXPIRED", "Token expired")
                }
            }
        }
        val coordinator = UsageSyncCoordinator(
            store = store,
            tokenProvider = tokenProvider,
            accessVerifier = UsageAccessVerifier { UsageAccessStatus.GRANTED },
            usageProvider = UsageDataProvider { _, d -> sampleSummary(d) },
            api = api
        )

        val okReport = coordinator.runSync("Android 15", "1.0.0", 35, LocalDate.of(2026, 12, 2))
        assertEquals(SyncOutcome.SUCCESS, okReport.outcome)
        assertEquals(1, tokenProvider.refreshCalls)
        assertEquals(2, api.syncCalls)

        // Persistent 401 stops after 1 refresh attempt (no infinite loop)
        val failingTokenProvider = FakeTokenProvider(initialToken = "bad_1", refreshedToken = "bad_2")
        val failingApi = FakeGateway().apply {
            nextSyncResult = ApiResult.HttpError(401, "AUTH_EXPIRED", "Still invalid")
        }
        val failingCoordinator = UsageSyncCoordinator(
            store = store,
            tokenProvider = failingTokenProvider,
            accessVerifier = UsageAccessVerifier { UsageAccessStatus.GRANTED },
            usageProvider = UsageDataProvider { _, d -> sampleSummary(d) },
            api = failingApi
        )
        val failReport = failingCoordinator.runSync("Android 15", "1.0.0", 35, LocalDate.of(2026, 12, 2))
        assertEquals(SyncOutcome.AUTH_REQUIRED, failReport.outcome)
        assertEquals(1, failingTokenProvider.refreshCalls)
        assertEquals(2, failingApi.syncCalls)
    }

    @Test
    fun `revoked device clears queue and marks local credentials revoked`() = runTest {
        val store = seedStore()
        val api = FakeGateway().apply {
            nextSyncResult = ApiResult.HttpError(403, "DEVICE_REVOKED", "Device revoked")
        }
        val queue = PendingSyncQueue(store)
        val coordinator = UsageSyncCoordinator(
            store = store,
            tokenProvider = FakeTokenProvider(),
            accessVerifier = UsageAccessVerifier { UsageAccessStatus.GRANTED },
            usageProvider = UsageDataProvider { _, d -> sampleSummary(d) },
            api = api,
            queue = queue
        )

        val report = coordinator.runSync("Android 15", "1.0.0", 35, LocalDate.of(2026, 12, 2))
        assertEquals(SyncOutcome.REVOKED, report.outcome)
        assertEquals(0, queue.size())
        assertTrue(store.loadCredentials()?.revoked == true)

        // Logout cleanup clears credentials
        store.clearCredentials()
        assertNull(store.loadCredentials())
    }
}
