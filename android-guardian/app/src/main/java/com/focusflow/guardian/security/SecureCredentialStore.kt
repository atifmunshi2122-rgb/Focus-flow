package com.focusflow.guardian.security

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.focusflow.guardian.model.DeviceCredentials
import com.focusflow.guardian.model.SyncMetadata
import com.focusflow.guardian.model.UsageAccessStatus
import java.util.UUID

interface CredentialStore {
    fun getOrCreateDevicePublicId(): String
    fun saveCredentials(credentials: DeviceCredentials)
    fun loadCredentials(): DeviceCredentials?
    fun markRevoked()
    fun clearCredentials()

    fun saveFirebaseIdToken(token: String)
    fun loadFirebaseIdToken(): String?

    fun saveSyncMetadata(meta: SyncMetadata)
    fun loadSyncMetadata(): SyncMetadata

    fun savePendingQueueJson(json: String)
    fun loadPendingQueueJson(): String?
}

/**
 * Android Keystore-backed encrypted credential storage using AES256-GCM MasterKey.
 */
class EncryptedCredentialStore(context: Context) : CredentialStore {
    private val prefs: SharedPreferences

    init {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        prefs = EncryptedSharedPreferences.create(
            context,
            PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    override fun getOrCreateDevicePublicId(): String {
        val existing = prefs.getString(KEY_PUBLIC_ID, null)
        if (!existing.isNullOrBlank()) return existing
        val created = "android_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        prefs.edit().putString(KEY_PUBLIC_ID, created).apply()
        return created
    }

    override fun saveCredentials(credentials: DeviceCredentials) {
        prefs.edit()
            .putString(KEY_DEVICE_ID, credentials.deviceId)
            .putString(KEY_FAMILY_ID, credentials.familyId)
            .putString(KEY_PUBLIC_ID, credentials.devicePublicId)
            .putString(KEY_NICKNAME, credentials.deviceNickname)
            .putString(KEY_SESSION_SECRET, credentials.deviceSessionSecret)
            .putBoolean(KEY_CONSENT, credentials.consentAccepted)
            .putString(KEY_PAIRED_AT, credentials.pairedAt)
            .putBoolean(KEY_REVOKED, credentials.revoked)
            .apply()
    }

    override fun loadCredentials(): DeviceCredentials? {
        val deviceId = prefs.getString(KEY_DEVICE_ID, null) ?: return null
        val familyId = prefs.getString(KEY_FAMILY_ID, null) ?: return null
        val publicId = prefs.getString(KEY_PUBLIC_ID, null) ?: return null
        val nickname = prefs.getString(KEY_NICKNAME, null) ?: "Android Device"
        val secret = prefs.getString(KEY_SESSION_SECRET, null) ?: return null
        val consent = prefs.getBoolean(KEY_CONSENT, false)
        val pairedAt = prefs.getString(KEY_PAIRED_AT, null) ?: ""
        val revoked = prefs.getBoolean(KEY_REVOKED, false)
        return DeviceCredentials(
            deviceId = deviceId,
            familyId = familyId,
            devicePublicId = publicId,
            deviceNickname = nickname,
            deviceSessionSecret = secret,
            consentAccepted = consent,
            pairedAt = pairedAt,
            revoked = revoked
        )
    }

    override fun markRevoked() {
        prefs.edit().putBoolean(KEY_REVOKED, true).apply()
    }

    override fun clearCredentials() {
        prefs.edit()
            .remove(KEY_DEVICE_ID)
            .remove(KEY_FAMILY_ID)
            .remove(KEY_NICKNAME)
            .remove(KEY_SESSION_SECRET)
            .remove(KEY_CONSENT)
            .remove(KEY_PAIRED_AT)
            .remove(KEY_REVOKED)
            .remove(KEY_PENDING_QUEUE)
            .remove(KEY_LAST_SYNC_AT)
            .remove(KEY_LAST_SYNC_ERROR)
            .apply()
    }

    override fun saveFirebaseIdToken(token: String) {
        prefs.edit().putString(KEY_ID_TOKEN, token.trim()).apply()
    }

    override fun loadFirebaseIdToken(): String? = prefs.getString(KEY_ID_TOKEN, null)

    override fun saveSyncMetadata(meta: SyncMetadata) {
        prefs.edit()
            .putString(KEY_LAST_SYNC_AT, meta.lastSyncAt)
            .putString(KEY_LAST_SYNC_ERROR, meta.lastSyncError)
            .putString(KEY_LAST_PERM_STATUS, meta.lastPermissionStatus.wireValue)
            .apply()
    }

    override fun loadSyncMetadata(): SyncMetadata {
        val statusWire = prefs.getString(KEY_LAST_PERM_STATUS, null)
        val status = UsageAccessStatus.entries.firstOrNull { it.wireValue == statusWire }
            ?: UsageAccessStatus.UNKNOWN
        return SyncMetadata(
            lastSyncAt = prefs.getString(KEY_LAST_SYNC_AT, null),
            lastSyncError = prefs.getString(KEY_LAST_SYNC_ERROR, null),
            lastPermissionStatus = status
        )
    }

    override fun savePendingQueueJson(json: String) {
        prefs.edit().putString(KEY_PENDING_QUEUE, json).apply()
    }

    override fun loadPendingQueueJson(): String? = prefs.getString(KEY_PENDING_QUEUE, null)

    companion object {
        private const val PREFS_NAME = "focusflow_guardian_secure_prefs"
        private const val KEY_PUBLIC_ID = "device_public_id"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_FAMILY_ID = "family_id"
        private const val KEY_NICKNAME = "device_nickname"
        private const val KEY_SESSION_SECRET = "device_session_secret"
        private const val KEY_CONSENT = "consent_accepted"
        private const val KEY_PAIRED_AT = "paired_at"
        private const val KEY_REVOKED = "revoked"
        private const val KEY_ID_TOKEN = "firebase_id_token"
        private const val KEY_LAST_SYNC_AT = "last_sync_at"
        private const val KEY_LAST_SYNC_ERROR = "last_sync_error"
        private const val KEY_LAST_PERM_STATUS = "last_perm_status"
        private const val KEY_PENDING_QUEUE = "pending_sync_queue"
    }
}

/**
 * Pure JVM in-memory store for unit tests.
 */
class InMemoryCredentialStore : CredentialStore {
    private var publicId = "android_test_device_01"
    private var creds: DeviceCredentials? = null
    private var idToken: String? = null
    private var syncMeta = SyncMetadata()
    private var pendingQueueJson: String? = null

    override fun getOrCreateDevicePublicId(): String = publicId
    override fun saveCredentials(credentials: DeviceCredentials) { creds = credentials }
    override fun loadCredentials(): DeviceCredentials? = creds
    override fun markRevoked() { creds = creds?.copy(revoked = true) }
    override fun clearCredentials() {
        creds = null
        pendingQueueJson = null
        syncMeta = SyncMetadata()
    }
    override fun saveFirebaseIdToken(token: String) { idToken = token }
    override fun loadFirebaseIdToken(): String? = idToken
    override fun saveSyncMetadata(meta: SyncMetadata) { syncMeta = meta }
    override fun loadSyncMetadata(): SyncMetadata = syncMeta
    override fun savePendingQueueJson(json: String) { pendingQueueJson = json }
    override fun loadPendingQueueJson(): String? = pendingQueueJson
}
