package com.focusflow.guardian.live

/**
 * Pure Kotlin state & policy controller for Live Screen Share, Live Camera View,
 * Live Microphone Audio, and On-Demand Screenshot.
 * Enforces explicit per-session consent, independent camera/mic authorization,
 * single-use MediaProjection tokens, foreground-only capture start, and immediate teardown.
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
        PROCESS_CLEANUP("process_cleanup"),
        CAPTURE_BLOCKED("flag_secure_or_protected")
    }

    var activeSession: LiveSessionInfo? = null
        private set

    var activeMicrophoneSession: LiveSessionInfo? = null
        private set

    var activeScreenshotSession: LiveSessionInfo? = null
        private set

    var hasConsentedCurrentSession: Boolean = false
        private set

    var hasConsentedMicrophoneSession: Boolean = false
        private set

    var hasConsentedScreenshotSession: Boolean = false
        private set

    var hasConsumedProjectionToken: Boolean = false
        private set

    var hasConsumedScreenshotToken: Boolean = false
        private set

    // Default microphone state: OFF (muted) until explicitly started/unmuted
    var isMicrophoneMuted: Boolean = true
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
        return when (session.sessionType) {
            LiveSessionType.MICROPHONE_AUDIO -> {
                val curMic = activeMicrophoneSession
                curMic == null || curMic.sessionId == session.sessionId || !curMic.status.isActive()
            }
            LiveSessionType.SCREENSHOT -> {
                val curShot = activeScreenshotSession
                curShot == null || curShot.sessionId == session.sessionId || !curShot.status.isActive()
            }
            LiveSessionType.SCREEN_SHARE, LiveSessionType.CAMERA_VIEW -> {
                val current = activeSession
                current == null || current.sessionId == session.sessionId || !current.status.isActive()
            }
        }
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
        // Camera never auto-enables microphone
        return true
    }

    fun beginMicrophoneSession(session: LiveSessionInfo, hasAudioPermission: Boolean): Boolean {
        if (session.sessionType != LiveSessionType.MICROPHONE_AUDIO) return false
        if (!hasAudioPermission || !isForegroundActivityVisible) return false
        activeMicrophoneSession = session
        hasConsentedMicrophoneSession = true
        isMicrophoneMuted = false
        return true
    }

    fun setMicrophoneMuted(muted: Boolean): Boolean {
        if (activeMicrophoneSession == null || !hasConsentedMicrophoneSession) {
            isMicrophoneMuted = true
            return false
        }
        isMicrophoneMuted = muted
        return true
    }

    fun beginScreenshotConsent(session: LiveSessionInfo): Boolean {
        if (session.sessionType != LiveSessionType.SCREENSHOT) return false
        activeScreenshotSession = session
        hasConsentedScreenshotSession = true
        hasConsumedScreenshotToken = false
        return true
    }

    fun consumeScreenshotProjectionToken(sessionId: String): Boolean {
        val current = activeScreenshotSession ?: return false
        if (current.sessionId != sessionId || !hasConsentedScreenshotSession || hasConsumedScreenshotToken) {
            return false
        }
        hasConsumedScreenshotToken = true
        return true
    }

    fun completeScreenshotSession() {
        activeScreenshotSession = null
        hasConsentedScreenshotSession = false
        hasConsumedScreenshotToken = false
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

    fun terminateMicrophoneSession(trigger: TerminationTrigger): String? {
        val endedId = activeMicrophoneSession?.sessionId
        activeMicrophoneSession = null
        hasConsentedMicrophoneSession = false
        isMicrophoneMuted = true
        return endedId
    }
}
