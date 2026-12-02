package com.focusflow.guardian.network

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

    private suspend fun <T> executeJson(
        method: String,
        path: String,
        firebaseIdToken: String,
        payload: JSONObject?,
        parse: (JSONObject) -> T
    ): ApiResult<T> = withContext(Dispatchers.IO) {
        try {
            val builder = Request.Builder()
                .url("$cleanBase$path")
                .header("Authorization", "Bearer $firebaseIdToken")
                .header("Accept", "application/json")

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
