package com.focusflow.guardian.network

import com.focusflow.guardian.live.CameraFacing
import com.focusflow.guardian.live.IceServerConfig
import com.focusflow.guardian.live.LiveSessionInfo
import com.focusflow.guardian.live.LiveSessionStatus
import com.focusflow.guardian.live.LiveSessionType
import com.focusflow.guardian.live.LiveSignalMessage
import com.focusflow.guardian.model.DailyUsageSummary
import com.focusflow.guardian.model.DeviceCredentials
import com.focusflow.guardian.model.UsageAccessStatus
import com.focusflow.guardian.sync.PendingSyncQueue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

sealed class ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>()
    data class HttpError(val statusCode: Int, val code: String, val message: String) : ApiResult<Nothing>()
    data class NetworkError(val message: String) : ApiResult<Nothing>()
}

data class UsageSyncAck(
    val syncedCount: Int,
    val deduplicatedCount: Int,
    val lastUsageSyncAt: String
)

interface GuardianApiGateway {
    suspend fun verifyWorkspaceAccess(
        firebaseIdToken: String
    ): ApiResult<Unit> = ApiResult.Success(Unit)

    suspend fun approvePairing(
        firebaseIdToken: String,
        pairingToken: String?,
        manualCode: String?,
        devicePublicId: String,
        deviceNickname: String,
        osVersion: String,
        consentAccepted: Boolean
    ): ApiResult<DeviceCredentials>

    suspend fun registerCapabilities(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        osVersion: String,
        appVersion: String,
        sdkInt: Int
    ): ApiResult<Unit>

    suspend fun sendHeartbeat(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        osVersion: String
    ): ApiResult<Unit>

    suspend fun syncUsageSummaries(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        summaries: List<DailyUsageSummary>
    ): ApiResult<UsageSyncAck>

    suspend fun revokeDevice(
        firebaseIdToken: String,
        deviceId: String
    ): ApiResult<Unit>

    suspend fun deleteUsageHistory(
        firebaseIdToken: String,
        deviceId: String
    ): ApiResult<Int>

    suspend fun listIncomingLiveSessions(
        firebaseIdToken: String,
        credentials: DeviceCredentials
    ): ApiResult<List<LiveSessionInfo>> = ApiResult.Success(emptyList())

    suspend fun getLiveSession(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String
    ): ApiResult<Pair<LiveSessionInfo, List<IceServerConfig>>> = ApiResult.NetworkError("not implemented")

    suspend fun respondLiveSession(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        action: String,
        cameraFacing: CameraFacing? = null
    ): ApiResult<Pair<LiveSessionInfo, List<IceServerConfig>>> = ApiResult.NetworkError("not implemented")

    suspend fun postLiveSignal(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        kind: String,
        payload: String
    ): ApiResult<Unit> = ApiResult.Success(Unit)

    suspend fun heartbeatLiveSession(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        markLive: Boolean
    ): ApiResult<Unit> = ApiResult.Success(Unit)

    suspend fun endLiveSession(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        reason: String
    ): ApiResult<Unit> = ApiResult.Success(Unit)

    suspend fun submitScreenshot(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        captureBlocked: Boolean,
        blockReason: String?,
        mimeType: String?,
        imageBase64: String?
    ): ApiResult<Unit> = ApiResult.Success(Unit)
}

class HttpGuardianApiClient(
    private val baseUrl: String,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build()
) : GuardianApiGateway {

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val cleanBase = baseUrl.trimEnd('/')

    override suspend fun verifyWorkspaceAccess(
        firebaseIdToken: String
    ): ApiResult<Unit> {
        return executeJson("GET", "/api/guardian/workspace", firebaseIdToken, null) { }
    }

    override suspend fun approvePairing(
        firebaseIdToken: String,
        pairingToken: String?,
        manualCode: String?,
        devicePublicId: String,
        deviceNickname: String,
        osVersion: String,
        consentAccepted: Boolean
    ): ApiResult<DeviceCredentials> {
        val payload = JSONObject().apply {
            if (!pairingToken.isNullOrBlank()) put("pairingToken", pairingToken.trim())
            if (!manualCode.isNullOrBlank()) put("manualCode", manualCode.trim())
            put("devicePublicId", devicePublicId)
            put("deviceNickname", deviceNickname.trim())
            put("platform", "android")
            put("osVersion", osVersion)
            put("consentAccepted", consentAccepted)
        }
        return executeJson("POST", "/api/guardian/pairing/approve", firebaseIdToken, payload) { body ->
            val dev = body.getJSONObject("device")
            DeviceCredentials(
                deviceId = dev.getString("id"),
                familyId = dev.getString("familyId"),
                devicePublicId = dev.getString("devicePublicId"),
                deviceNickname = dev.getString("nickname"),
                deviceSessionSecret = body.getString("deviceSessionSecret"),
                consentAccepted = dev.optBoolean("consentAccepted", true),
                pairedAt = dev.optString("pairedAt", ""),
                revoked = false
            )
        }
    }

    override suspend fun registerCapabilities(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        osVersion: String,
        appVersion: String,
        sdkInt: Int
    ): ApiResult<Unit> {
        val payload = JSONObject().apply {
            put("deviceSessionSecret", credentials.deviceSessionSecret)
            put("usageAccessStatus", usageAccessStatus.wireValue)
            put("capabilities", JSONArray(listOf("usage_stats", "workmanager_sync", "keystore_storage")))
            put("osVersion", osVersion)
            put("appVersion", appVersion)
            put("sdkInt", sdkInt)
        }
        return executeJson("POST", "/api/guardian/devices/${credentials.deviceId}/capabilities", firebaseIdToken, payload) { }
    }

    override suspend fun sendHeartbeat(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        osVersion: String
    ): ApiResult<Unit> {
        val payload = JSONObject().apply {
            put("deviceSessionSecret", credentials.deviceSessionSecret)
            put("osVersion", osVersion)
            put("usageAccessStatus", usageAccessStatus.wireValue)
        }
        return executeJson("POST", "/api/guardian/devices/${credentials.deviceId}/heartbeat", firebaseIdToken, payload) { }
    }

    override suspend fun syncUsageSummaries(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        usageAccessStatus: UsageAccessStatus,
        summaries: List<DailyUsageSummary>
    ): ApiResult<UsageSyncAck> {
        val summariesArr = JSONArray()
        summaries.forEach { summariesArr.put(PendingSyncQueue.toJson(it)) }
        val payload = JSONObject().apply {
            put("deviceSessionSecret", credentials.deviceSessionSecret)
            put("usageAccessStatus", usageAccessStatus.wireValue)
            put("summaries", summariesArr)
        }
        return executeJson("POST", "/api/guardian/devices/${credentials.deviceId}/usage-sync", firebaseIdToken, payload) { body ->
            UsageSyncAck(
                syncedCount = body.optInt("syncedCount", 0),
                deduplicatedCount = body.optInt("deduplicatedCount", 0),
                lastUsageSyncAt = body.optString("lastUsageSyncAt", "")
            )
        }
    }

    override suspend fun revokeDevice(firebaseIdToken: String, deviceId: String): ApiResult<Unit> {
        return executeJson("POST", "/api/guardian/devices/$deviceId/revoke", firebaseIdToken, JSONObject()) { }
    }

    override suspend fun deleteUsageHistory(firebaseIdToken: String, deviceId: String): ApiResult<Int> {
        return executeJson("DELETE", "/api/guardian/devices/$deviceId/usage", firebaseIdToken, null) { body ->
            body.optInt("deletedCount", 0)
        }
    }

    override suspend fun listIncomingLiveSessions(
        firebaseIdToken: String,
        credentials: DeviceCredentials
    ): ApiResult<List<LiveSessionInfo>> {
        val path = "/api/guardian/live-sessions?familyId=${credentials.familyId}&deviceId=${credentials.deviceId}"
        return executeJson("GET", path, firebaseIdToken, null) { body ->
            val arr = body.optJSONArray("sessions") ?: JSONArray()
            val out = mutableListOf<LiveSessionInfo>()
            for (i in 0 until arr.length()) {
                parseLiveSession(arr.getJSONObject(i))?.let { out.add(it) }
            }
            out
        }
    }

    override suspend fun getLiveSession(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String
    ): ApiResult<Pair<LiveSessionInfo, List<IceServerConfig>>> {
        return executeJson(
            method = "GET",
            path = "/api/guardian/live-sessions/$sessionId",
            firebaseIdToken = firebaseIdToken,
            payload = null,
            extraHeaders = mapOf("X-Guardian-Device-Secret" to credentials.deviceSessionSecret)
        ) { body ->
            val session = parseLiveSession(body.getJSONObject("session"))
                ?: throw IOException("Invalid live session payload")
            val ice = parseIceServers(body.optJSONArray("iceServers"))
            session to ice
        }
    }

    override suspend fun respondLiveSession(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        action: String,
        cameraFacing: CameraFacing?
    ): ApiResult<Pair<LiveSessionInfo, List<IceServerConfig>>> {
        val payload = JSONObject().apply {
            put("deviceSessionSecret", credentials.deviceSessionSecret)
            put("action", action)
            if (cameraFacing != null) put("cameraFacing", cameraFacing.wireValue)
        }
        return executeJson("POST", "/api/guardian/live-sessions/$sessionId/respond", firebaseIdToken, payload) { body ->
            val session = parseLiveSession(body.getJSONObject("session"))
                ?: throw IOException("Invalid live session payload")
            val ice = parseIceServers(body.optJSONArray("iceServers"))
            session to ice
        }
    }

    override suspend fun postLiveSignal(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        kind: String,
        payload: String
    ): ApiResult<Unit> {
        val body = JSONObject().apply {
            put("deviceSessionSecret", credentials.deviceSessionSecret)
            put("kind", kind)
            put("payload", payload)
        }
        return executeJson("POST", "/api/guardian/live-sessions/$sessionId/signal", firebaseIdToken, body) { }
    }

    override suspend fun heartbeatLiveSession(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        markLive: Boolean
    ): ApiResult<Unit> {
        val body = JSONObject().apply {
            put("deviceSessionSecret", credentials.deviceSessionSecret)
            put("markLive", markLive)
        }
        return executeJson("POST", "/api/guardian/live-sessions/$sessionId/heartbeat", firebaseIdToken, body) { }
    }

    override suspend fun endLiveSession(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        reason: String
    ): ApiResult<Unit> {
        val body = JSONObject().apply {
            put("deviceSessionSecret", credentials.deviceSessionSecret)
            put("reason", reason)
        }
        return executeJson("POST", "/api/guardian/live-sessions/$sessionId/end", firebaseIdToken, body) { }
    }

    override suspend fun submitScreenshot(
        firebaseIdToken: String,
        credentials: DeviceCredentials,
        sessionId: String,
        captureBlocked: Boolean,
        blockReason: String?,
        mimeType: String?,
        imageBase64: String?
    ): ApiResult<Unit> {
        val body = JSONObject().apply {
            put("deviceSessionSecret", credentials.deviceSessionSecret)
            put("captureBlocked", captureBlocked)
            if (!blockReason.isNullOrBlank()) put("blockReason", blockReason)
            if (!mimeType.isNullOrBlank()) put("mimeType", mimeType)
            if (!imageBase64.isNullOrBlank()) put("imageBase64", imageBase64)
        }
        return executeJson("POST", "/api/guardian/live-sessions/$sessionId/screenshot", firebaseIdToken, body) { }
    }

    private fun parseLiveSession(obj: JSONObject): LiveSessionInfo? {
        val type = LiveSessionType.fromWire(obj.optString("sessionType", "")) ?: return null
        val signalsArr = obj.optJSONArray("signals") ?: JSONArray()
        val signals = mutableListOf<LiveSignalMessage>()
        for (i in 0 until signalsArr.length()) {
            val s = signalsArr.getJSONObject(i)
            signals.add(
                LiveSignalMessage(
                    id = s.optString("id", ""),
                    senderRole = s.optString("senderRole", ""),
                    kind = s.optString("kind", ""),
                    payload = s.optString("payload", ""),
                    createdAt = s.optString("createdAt", "")
                )
            )
        }
        return LiveSessionInfo(
            sessionId = obj.getString("sessionId"),
            familyId = obj.getString("familyId"),
            deviceId = obj.getString("deviceId"),
            requesterUid = obj.optString("requesterUid", ""),
            requesterName = obj.optString("requesterName", "Guardian"),
            deviceNickname = obj.optString("deviceNickname", "Android Device"),
            sessionType = type,
            cameraFacing = CameraFacing.fromWire(obj.optString("cameraFacing", "back")),
            status = LiveSessionStatus.fromWire(obj.optString("status", "failed")),
            requestedAt = obj.optString("requestedAt", ""),
            expiresAt = obj.optString("expiresAt", ""),
            signals = signals
        )
    }

    private fun parseIceServers(arr: JSONArray?): List<IceServerConfig> {
        if (arr == null) return listOf(IceServerConfig(listOf("stun:stun.l.google.com:19302")))
        val out = mutableListOf<IceServerConfig>()
        for (i in 0 until arr.length()) {
            val item = arr.getJSONObject(i)
            val urlsVal = item.opt("urls")
            val urls = when (urlsVal) {
                is JSONArray -> (0 until urlsVal.length()).map { urlsVal.getString(it) }
                is String -> listOf(urlsVal)
                else -> emptyList()
            }
            if (urls.isNotEmpty()) {
                out.add(
                    IceServerConfig(
                        urls = urls,
                        username = item.optString("username", "").takeIf { it.isNotBlank() },
                        credential = item.optString("credential", "").takeIf { it.isNotBlank() }
                    )
                )
            }
        }
        return out.ifEmpty { listOf(IceServerConfig(listOf("stun:stun.l.google.com:19302"))) }
    }

    private suspend fun <T> executeJson(
        method: String,
        path: String,
        firebaseIdToken: String,
        payload: JSONObject?,
        extraHeaders: Map<String, String> = emptyMap(),
        parse: (JSONObject) -> T
    ): ApiResult<T> = withContext(Dispatchers.IO) {
        try {
            val builder = Request.Builder()
                .url("$cleanBase$path")
                .header("Authorization", "Bearer $firebaseIdToken")
                .header("Accept", "application/json")
            extraHeaders.forEach { (k, v) -> builder.header(k, v) }

            when (method) {
                "POST" -> builder.post((payload ?: JSONObject()).toString().toRequestBody(jsonMediaType))
                "DELETE" -> if (payload != null) {
                    builder.delete(payload.toString().toRequestBody(jsonMediaType))
                } else {
                    builder.delete()
                }
                else -> builder.get()
            }

            client.newCall(builder.build()).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                val json = try {
                    if (rawBody.isNotBlank()) JSONObject(rawBody) else JSONObject()
                } catch (_: Exception) {
                    JSONObject()
                }
                if (response.isSuccessful) {
                    ApiResult.Success(parse(json))
                } else {
                    ApiResult.HttpError(
                        statusCode = response.code,
                        code = json.optString("code", "HTTP_${response.code}"),
                        message = json.optString("error", "Request failed with HTTP ${response.code}")
                    )
                }
            }
        } catch (e: IOException) {
            ApiResult.NetworkError(e.message ?: "Network unavailable")
        }
    }
}
