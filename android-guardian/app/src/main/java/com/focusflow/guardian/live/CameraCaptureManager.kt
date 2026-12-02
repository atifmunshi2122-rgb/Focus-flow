package com.focusflow.guardian.live

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import org.webrtc.Camera2Capturer
import org.webrtc.Camera2Enumerator
import org.webrtc.CameraVideoCapturer

/**
 * Manages Camera2Capturer for video-only Guardian Live Camera View.
 * Checks runtime CAMERA permission explicitly and supports front/back switching.
 */
class CameraCaptureManager(private val context: Context) {

    private var capturer: Camera2Capturer? = null
    private var currentFacing: CameraFacing = CameraFacing.BACK

    fun hasCameraPermission(): Boolean {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun isAnyCameraAvailable(): Boolean {
        val enumerator = Camera2Enumerator(context)
        return enumerator.deviceNames.isNotEmpty()
    }

    fun createCameraCapturer(facing: CameraFacing): Camera2Capturer? {
        if (!hasCameraPermission()) return null
        val enumerator = Camera2Enumerator(context)
        val deviceNames = enumerator.deviceNames
        val preferred = deviceNames.firstOrNull { name ->
            if (facing == CameraFacing.FRONT) enumerator.isFrontFacing(name) else enumerator.isBackFacing(name)
        } ?: deviceNames.firstOrNull() ?: return null

        currentFacing = facing
        val created = enumerator.createCapturer(preferred, null) as? Camera2Capturer ?: return null
        capturer = created
        return created
    }

    fun switchCamera(onSwitched: (Boolean) -> Unit) {
        val active = capturer ?: run {
            onSwitched(false)
            return
        }
        active.switchCamera(object : CameraVideoCapturer.CameraSwitchHandler {
            override fun onCameraSwitchDone(isFrontCamera: Boolean) {
                currentFacing = if (isFrontCamera) CameraFacing.FRONT else CameraFacing.BACK
                onSwitched(true)
            }

            override fun onCameraSwitchError(errorDescription: String?) {
                onSwitched(false)
            }
        })
    }

    fun release() {
        try {
            capturer?.stopCapture()
        } catch (_: Exception) {}
        try {
            capturer?.dispose()
        } catch (_: Exception) {}
        capturer = null
    }
}
