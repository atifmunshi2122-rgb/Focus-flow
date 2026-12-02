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
}
