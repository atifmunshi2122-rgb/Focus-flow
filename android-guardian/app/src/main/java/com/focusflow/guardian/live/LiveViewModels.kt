package com.focusflow.guardian.live

enum class LiveSessionType(val wireValue: String, val displayName: String) {
    SCREEN_SHARE("screen_share", "Live Screen Share"),
    CAMERA_VIEW("camera_view", "Live Camera View"),
    MICROPHONE_AUDIO("microphone_audio", "Live Microphone"),
    SCREENSHOT("screenshot", "On-Demand Screenshot");

    companion object {
        fun fromWire(value: String): LiveSessionType? = entries.firstOrNull { it.wireValue == value }
    }
}

enum class LiveSessionStatus(val wireValue: String) {
    REQUESTED("requested"),
    ACCEPTED("accepted"),
    REJECTED("rejected"),
    PERMISSION_REQUIRED("permission_required"),
    CONNECTING("connecting"),
    LIVE("live"),
    CAPTURE_BLOCKED("capture_blocked"),
    ENDED("ended"),
    EXPIRED("expired"),
    FAILED("failed"),
    REVOKED("revoked");

    fun isActive(): Boolean = this == REQUESTED || this == ACCEPTED || this == CONNECTING || this == LIVE

    companion object {
        fun fromWire(value: String): LiveSessionStatus =
            entries.firstOrNull { it.wireValue == value } ?: FAILED
    }
}

enum class CameraFacing(val wireValue: String) {
    FRONT("front"),
    BACK("back");

    companion object {
        fun fromWire(value: String?): CameraFacing =
            if (value == "front") FRONT else BACK
    }
}

data class StreamQualityConfig(
    val width: Int,
    val height: Int,
    val fps: Int,
    val maxBitrateKbps: Int
) {
    companion object {
        val CAMERA_DEFAULT = StreamQualityConfig(width = 640, height = 480, fps = 15, maxBitrateKbps = 450)
        val SCREEN_DEFAULT = StreamQualityConfig(width = 720, height = 1280, fps = 15, maxBitrateKbps = 1200)
    }
}

data class IceServerConfig(
    val urls: List<String>,
    val username: String? = null,
    val credential: String? = null
)

data class LiveSignalMessage(
    val id: String,
    val senderRole: String,
    val kind: String,
    val payload: String,
    val createdAt: String
)

data class LiveSessionInfo(
    val sessionId: String,
    val familyId: String,
    val deviceId: String,
    val requesterUid: String,
    val requesterName: String,
    val deviceNickname: String,
    val sessionType: LiveSessionType,
    val cameraFacing: CameraFacing,
    val status: LiveSessionStatus,
    val requestedAt: String,
    val expiresAt: String,
    val signals: List<LiveSignalMessage> = emptyList()
)
