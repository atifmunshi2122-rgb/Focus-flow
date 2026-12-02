package com.focusflow.guardian.live

import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjection
import org.webrtc.ScreenCapturerAndroid

/**
 * Manages Android MediaProjection ScreenCapturerAndroid and MediaProjection.Callback.
 * Never reuses a MediaProjection consent Intent across sessions (Android 14+ compliant).
 */
class ScreenCaptureManager(
    private val context: Context,
    private val onProjectionStopped: () -> Unit
) {
    private var capturer: ScreenCapturerAndroid? = null

    fun createScreenCapturer(permissionResultData: Intent): ScreenCapturerAndroid {
        val callback = object : MediaProjection.Callback() {
            override fun onStop() {
                onProjectionStopped()
            }
        }
        val created = ScreenCapturerAndroid(permissionResultData, callback)
        capturer = created
        return created
    }

    fun adaptDimensionsForDisplay(quality: StreamQualityConfig): StreamQualityConfig {
        val metrics = context.resources.displayMetrics
        val w = (metrics.widthPixels / 2).coerceIn(480, 1080)
        val h = (metrics.heightPixels / 2).coerceIn(640, 1920)
        return quality.copy(width = w, height = h)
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
