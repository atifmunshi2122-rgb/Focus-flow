package com.focusflow.guardian.live

/**
 * Pure Kotlin state & policy controller for Live Screen Share and Live Camera View.
 * Enforces explicit per-session consent, single-use MediaProjection tokens,
 * foreground-only camera start, and immediate teardown on stop/lock/revocation.
 */
class LiveSessionController {

    enum class TerminationTrigger(val wireReason: String) {
        USER_STOPPED("device_user_stopped"),
        GUARDIAN_ENDED("guardian_ended"),
        PROJECTION_STOPPED("media_projection_stopped"),
        SCREEN_LOCKED("screen_locked"),
        PERMISSION_REVOKED("permission_revoked"),
        DEVICE_REVOKED("device_revoked"),
        WEBRTC_FAILED("webrtc_failed"),
        PROCESS_CLEANUP("process_cleanup")
    }

    var activeSession: LiveSessionInfo? = null
        private set

    var hasConsentedCurrentSession: Boolean = false
        private set

    var hasConsumedProjectionToken: Boolean = false
        private set

    var currentCameraFacing: CameraFacing = CameraFacing.BACK
        private set

    var isForegroundActivityVisible: Boolean = false
        private set

    fun setForegroundVisibility(visible: Boolean) {
        isForegroundActivityVisible = visible
    }

    fun canAcceptIncomingRequest(session: LiveSessionInfo, isDeviceRevoked: Boolean): Boolean {
        if (isDeviceRevoked) return false
        if (session.status != LiveSessionStatus.REQUESTED) return false
        val current = activeSession
        if (current != null && current.sessionId != session.sessionId && current.status.isActive()) {
            return false
        }
        return true
    }

    fun beginScreenShareConsent(session: LiveSessionInfo): Boolean {
        if (session.sessionType != LiveSessionType.SCREEN_SHARE) return false
        activeSession = session
        hasConsentedCurrentSession = true
        hasConsumedProjectionToken = false
        return true
    }

    /**
     * Enforces single-use MediaProjection consent token (Android 14+ requirement).
     */
    fun consumeProjectionConsentToken(sessionId: String): Boolean {
        val current = activeSession ?: return false
        if (current.sessionId != sessionId || !hasConsentedCurrentSession || hasConsumedProjectionToken) {
            return false
        }
        hasConsumedProjectionToken = true
        return true
    }

    fun beginCameraSession(session: LiveSessionInfo, hasCameraPermission: Boolean): Boolean {
        if (session.sessionType != LiveSessionType.CAMERA_VIEW) return false
        if (!hasCameraPermission || !isForegroundActivityVisible) return false
        activeSession = session
        hasConsentedCurrentSession = true
        currentCameraFacing = session.cameraFacing
        return true
    }

    fun switchCameraFacing(): CameraFacing? {
        val current = activeSession ?: return null
        if (current.sessionType != LiveSessionType.CAMERA_VIEW || !current.status.isActive()) {
            return null
        }
        currentCameraFacing = if (currentCameraFacing == CameraFacing.BACK) CameraFacing.FRONT else CameraFacing.BACK
        return currentCameraFacing
    }

    fun terminateActiveSession(trigger: TerminationTrigger): String? {
        val endedId = activeSession?.sessionId
        activeSession = null
        hasConsentedCurrentSession = false
        hasConsumedProjectionToken = false
        return endedId
    }
}
