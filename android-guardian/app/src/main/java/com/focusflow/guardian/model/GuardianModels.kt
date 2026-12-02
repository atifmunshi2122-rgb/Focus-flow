package com.focusflow.guardian.model

enum class UsageAccessStatus(val wireValue: String) {
    GRANTED("granted"),
    DENIED("denied"),
    UNKNOWN("unknown"),
    UNSUPPORTED("unsupported")
}

enum class UsageCategory(val wireValue: String) {
    PRODUCTIVITY("productivity"),
    SOCIAL("social"),
    VIDEO("video"),
    GAMES("games"),
    EDUCATION("education"),
    COMMUNICATION("communication"),
    OTHER("other"),
    UNKNOWN("unknown")
}

enum class ConnectionState(val label: String) {
    UNPAIRED("Not Paired"),
    PERMISSION_REQUIRED("Permission Required"),
    WAITING_FOR_FIRST_SYNC("Waiting for First Sync"),
    SYNCING("Syncing"),
    CONNECTED("Connected"),
    OFFLINE("Offline"),
    REVOKED("Revoked"),
    AUTH_EXPIRED("Sign-In Required")
}

data class AppUsageSummary(
    val packageName: String,
    val appName: String,
    val foregroundMs: Long,
    val category: UsageCategory = UsageCategory.UNKNOWN,
    val lastUsedAt: String? = null
)

data class DailyUsageSummary(
    val dateStr: String,
    val timezone: String,
    val totalForegroundMs: Long,
    val firstObservedAt: String?,
    val lastObservedAt: String?,
    val apps: List<AppUsageSummary>,
    val idempotencyKey: String,
    val aggregatedAt: String
)

data class DeviceCredentials(
    val deviceId: String,
    val familyId: String,
    val devicePublicId: String,
    val deviceNickname: String,
    val deviceSessionSecret: String,
    val consentAccepted: Boolean,
    val pairedAt: String,
    val revoked: Boolean = false
)

data class SyncMetadata(
    val lastSyncAt: String? = null,
    val lastSyncError: String? = null,
    val lastPermissionStatus: UsageAccessStatus = UsageAccessStatus.UNKNOWN
)
