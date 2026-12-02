package com.focusflow.guardian

import com.focusflow.guardian.live.CameraFacing
import com.focusflow.guardian.live.LiveSessionController
import com.focusflow.guardian.live.LiveSessionInfo
import com.focusflow.guardian.live.LiveSessionStatus
import com.focusflow.guardian.live.LiveSessionType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveSessionControllerTest {

    private fun sampleSession(
        id: String = "glive_1",
        type: LiveSessionType = LiveSessionType.SCREEN_SHARE,
        status: LiveSessionStatus = LiveSessionStatus.REQUESTED
    ) = LiveSessionInfo(
        sessionId = id,
        familyId = "gfam_1",
        deviceId = "gdev_1",
        requesterUid = "uid_guardian",
        requesterName = "Atif",
        deviceNickname = "Pixel 9",
        sessionType = type,
        cameraFacing = CameraFacing.BACK,
        status = status,
        requestedAt = "2026-12-02T16:00:00Z",
        expiresAt = "2026-12-02T16:02:00Z"
    )

    @Test
    fun `screen share enforces single-use MediaProjection token and cleans up on lock or stop`() {
        val controller = LiveSessionController()
        val s1 = sampleSession("glive_screen_1", LiveSessionType.SCREEN_SHARE)

        assertTrue(controller.canAcceptIncomingRequest(s1, isDeviceRevoked = false))
        assertTrue(controller.beginScreenShareConsent(s1))

        // First consumption succeeds; second reuse is rejected (Android 14+ single-use)
        assertTrue(controller.consumeProjectionConsentToken("glive_screen_1"))
        assertFalse(controller.consumeProjectionConsentToken("glive_screen_1"))

        val ended = controller.terminateActiveSession(LiveSessionController.TerminationTrigger.SCREEN_LOCKED)
        assertEquals("glive_screen_1", ended)
        assertNull(controller.activeSession)
        assertFalse(controller.hasConsentedCurrentSession)
    }

    @Test
    fun `camera view requires runtime permission and foreground activity visibility`() {
        val controller = LiveSessionController()
        val cam = sampleSession("glive_cam_1", LiveSessionType.CAMERA_VIEW)

        // Backgrounded -> cannot start camera covertly
        controller.setForegroundVisibility(false)
        assertFalse(controller.beginCameraSession(cam, hasCameraPermission = true))

        // Foregrounded without permission -> rejected
        controller.setForegroundVisibility(true)
        assertFalse(controller.beginCameraSession(cam, hasCameraPermission = false))

        // Foregrounded + permission granted -> starts and allows front/back switching
        assertTrue(controller.beginCameraSession(cam, hasCameraPermission = true))
        assertEquals(CameraFacing.FRONT, controller.switchCameraFacing())
        assertEquals(CameraFacing.BACK, controller.switchCameraFacing())

        controller.terminateActiveSession(LiveSessionController.TerminationTrigger.PERMISSION_REVOKED)
        assertNull(controller.switchCameraFacing())
    }

    @Test
    fun `revoked device cannot accept incoming live session requests`() {
        val controller = LiveSessionController()
        val req = sampleSession("glive_revoked", LiveSessionType.SCREEN_SHARE)
        assertFalse(controller.canAcceptIncomingRequest(req, isDeviceRevoked = true))
    }

    @Test
    fun `microphone defaults OFF, requires foreground and permission, and is independent of camera`() {
        val controller = LiveSessionController()
        assertTrue(controller.isMicrophoneMuted)

        val cam = sampleSession("glive_cam", LiveSessionType.CAMERA_VIEW)
        val mic = sampleSession("glive_mic", LiveSessionType.MICROPHONE_AUDIO)

        // Camera alone does not enable microphone
        controller.setForegroundVisibility(true)
        assertTrue(controller.beginCameraSession(cam, hasCameraPermission = true))
        assertNull(controller.activeMicrophoneSession)
        assertTrue(controller.isMicrophoneMuted)

        // Background microphone start is rejected (Android 14+ while-in-use)
        controller.setForegroundVisibility(false)
        assertFalse(controller.beginMicrophoneSession(mic, hasAudioPermission = true))

        // Foreground without permission is rejected
        controller.setForegroundVisibility(true)
        assertFalse(controller.beginMicrophoneSession(mic, hasAudioPermission = false))

        // Separately approved microphone runs alongside camera and mutes/stops independently
        assertTrue(controller.canAcceptIncomingRequest(mic, isDeviceRevoked = false))
        assertTrue(controller.beginMicrophoneSession(mic, hasAudioPermission = true))
        assertFalse(controller.isMicrophoneMuted)

        assertTrue(controller.setMicrophoneMuted(true))
        assertTrue(controller.isMicrophoneMuted)

        controller.terminateMicrophoneSession(LiveSessionController.TerminationTrigger.PERMISSION_REVOKED)
        assertNull(controller.activeMicrophoneSession)
        assertTrue(controller.isMicrophoneMuted)
        // Camera session remains unaffected until stopped separately
        assertEquals("glive_cam", controller.activeSession?.sessionId)
    }

    @Test
    fun `screenshot enforces single-use projection token and cleanup`() {
        val controller = LiveSessionController()
        val shot = sampleSession("glive_shot_1", LiveSessionType.SCREENSHOT)

        assertTrue(controller.canAcceptIncomingRequest(shot, isDeviceRevoked = false))
        assertTrue(controller.beginScreenshotConsent(shot))
        assertTrue(controller.consumeScreenshotProjectionToken("glive_shot_1"))
        assertFalse(controller.consumeScreenshotProjectionToken("glive_shot_1"))

        controller.completeScreenshotSession()
        assertNull(controller.activeScreenshotSession)
        assertFalse(controller.hasConsentedScreenshotSession)
    }
}
