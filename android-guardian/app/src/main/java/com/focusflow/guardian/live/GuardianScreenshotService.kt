package com.focusflow.guardian.live

import android.app.Activity
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.util.Base64
import com.focusflow.guardian.BuildConfig
import com.focusflow.guardian.auth.FirebaseAuthManager
import com.focusflow.guardian.network.ApiResult
import com.focusflow.guardian.network.HttpGuardianApiClient
import com.focusflow.guardian.security.EncryptedCredentialStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream

object ScreenshotSessionBridge {
    @Volatile
    private var pendingSession: LiveSessionInfo? = null

    @Volatile
    private var pendingProjectionData: Intent? = null

    fun stageOneShot(context: Context, session: LiveSessionInfo, projectionResultData: Intent) {
        pendingSession = session
        pendingProjectionData = projectionResultData
        context.startForegroundService(Intent(context, GuardianScreenshotService::class.java))
    }

    internal fun consume(): Pair<LiveSessionInfo, Intent>? {
        val s = pendingSession ?: return null
        val d = pendingProjectionData ?: return null
        pendingSession = null
        pendingProjectionData = null
        return s to d
    }
}

/**
 * One-shot foreground service (FOREGROUND_SERVICE_MEDIA_PROJECTION) for on-demand screenshots.
 * Captures a single frame, delivers it securely, and immediately releases all resources.
 * Never bypasses FLAG_SECURE or protected content.
 */
class GuardianScreenshotService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var handlerThread: HandlerThread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val staged = ScreenshotSessionBridge.consume()
        if (staged == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        val (session, projectionData) = staged

        val notification = ScreenShareForegroundNotification.build(
            context = this,
            sessionType = LiveSessionType.SCREENSHOT,
            requesterName = session.requesterName,
            stopServiceIntent = Intent(this, GuardianScreenshotService::class.java)
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                ScreenShareForegroundNotification.NOTIFICATION_ID_SCREENSHOT,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(ScreenShareForegroundNotification.NOTIFICATION_ID_SCREENSHOT, notification)
        }

        captureSingleFrame(session, projectionData)
        return START_NOT_STICKY
    }

    private fun captureSingleFrame(session: LiveSessionInfo, projectionData: Intent) {
        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val projection = try {
            mgr.getMediaProjection(Activity.RESULT_OK, projectionData)
        } catch (_: SecurityException) {
            reportBlockedAndStop(session.sessionId, "permission_revoked")
            return
        }

        if (projection == null) {
            reportBlockedAndStop(session.sessionId, "media_projection_unavailable")
            return
        }
        mediaProjection = projection

        val thread = HandlerThread("GuardianScreenshotThread").apply { start() }
        handlerThread = thread
        val handler = Handler(thread.looper)

        projection.registerCallback(
            object : MediaProjection.Callback() {
                override fun onStop() {
                    releaseCaptureResources()
                }
            },
            handler
        )

        val metrics = resources.displayMetrics
        val width = (metrics.widthPixels / 2).coerceIn(480, 1080)
        val height = (metrics.heightPixels / 2).coerceIn(640, 1920)
        val density = metrics.densityDpi

        val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        imageReader = reader

        var handled = false
        val timeoutRunnable = Runnable {
            if (!handled) {
                handled = true
                reportBlockedAndStop(session.sessionId, "capture_timeout")
            }
        }
        handler.postDelayed(timeoutRunnable, 12_000L)

        reader.setOnImageAvailableListener({ r ->
            if (handled) return@setOnImageAvailableListener
            val image = try {
                r.acquireLatestImage()
            } catch (_: SecurityException) {
                handled = true
                handler.removeCallbacks(timeoutRunnable)
                reportBlockedAndStop(session.sessionId, "flag_secure_or_protected")
                return@setOnImageAvailableListener
            } ?: return@setOnImageAvailableListener

            handled = true
            handler.removeCallbacks(timeoutRunnable)
            try {
                val plane = image.planes[0]
                val rowStride = plane.rowStride
                val pixelStride = plane.pixelStride.coerceAtLeast(4)
                val buffer = plane.buffer
                val cropped = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                val rowBytes = width * pixelStride
                if (rowStride == rowBytes && buffer.remaining() >= height * rowBytes) {
                    cropped.copyPixelsFromBuffer(buffer)
                } else {
                    // Copy row-by-row to avoid BufferUnderflowException when final row omits trailing rowPadding
                    val pixels = IntArray(width * height)
                    val rowBuf = ByteArray(rowBytes)
                    for (y in 0 until height) {
                        val rowOffset = y * rowStride
                        if (rowOffset + rowBytes > buffer.limit()) break
                        buffer.position(rowOffset)
                        buffer.get(rowBuf, 0, rowBytes)
                        val pixelOffset = y * width
                        for (x in 0 until width) {
                            val bIdx = x * pixelStride
                            val rCh = rowBuf[bIdx].toInt() and 0xFF
                            val gCh = rowBuf[bIdx + 1].toInt() and 0xFF
                            val bCh = rowBuf[bIdx + 2].toInt() and 0xFF
                            val aCh = rowBuf[bIdx + 3].toInt() and 0xFF
                            pixels[pixelOffset + x] = (aCh shl 24) or (rCh shl 16) or (gCh shl 8) or bCh
                        }
                    }
                    cropped.setPixels(pixels, 0, width, 0, 0, width, height)
                }

                val out = ByteArrayOutputStream()
                cropped.compress(Bitmap.CompressFormat.JPEG, 82, out)
                cropped.recycle()

                val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                uploadScreenshotAndStop(session.sessionId, b64)
            } catch (_: Exception) {
                reportBlockedAndStop(session.sessionId, "screenshot_encode_failed")
            } finally {
                image.close()
            }
        }, handler)

        try {
            virtualDisplay = projection.createVirtualDisplay(
                "FocusFlowGuardianScreenshot",
                width,
                height,
                density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                handler
            )
        } catch (_: SecurityException) {
            reportBlockedAndStop(session.sessionId, "flag_secure_or_protected")
        }
    }

    private fun uploadScreenshotAndStop(sessionId: String, imageBase64: String) {
        releaseCaptureResources()
        serviceScope.launch {
            val store = EncryptedCredentialStore(applicationContext)
            val auth = FirebaseAuthManager(applicationContext)
            val api = HttpGuardianApiClient(BuildConfig.GUARDIAN_API_BASE_URL)
            val creds = store.loadCredentials()
            var token = auth.getIdToken(false)
            if (creds != null && !token.isNullOrBlank()) {
                var res = api.submitScreenshot(
                    firebaseIdToken = token,
                    credentials = creds,
                    sessionId = sessionId,
                    captureBlocked = false,
                    blockReason = null,
                    mimeType = "image/jpeg",
                    imageBase64 = imageBase64
                )
                if (res !is ApiResult.Success) {
                    token = auth.getIdToken(true)
                    if (!token.isNullOrBlank()) {
                        res = api.submitScreenshot(
                            firebaseIdToken = token,
                            credentials = creds,
                            sessionId = sessionId,
                            captureBlocked = false,
                            blockReason = null,
                            mimeType = "image/jpeg",
                            imageBase64 = imageBase64
                        )
                    }
                }
                if (res !is ApiResult.Success && !token.isNullOrBlank()) {
                    api.submitScreenshot(
                        firebaseIdToken = token,
                        credentials = creds,
                        sessionId = sessionId,
                        captureBlocked = true,
                        blockReason = "screenshot_upload_failed",
                        mimeType = null,
                        imageBase64 = null
                    )
                }
            }
            stopSelf()
        }
    }

    private fun reportBlockedAndStop(sessionId: String, reason: String) {
        releaseCaptureResources()
        serviceScope.launch {
            val store = EncryptedCredentialStore(applicationContext)
            val auth = FirebaseAuthManager(applicationContext)
            val api = HttpGuardianApiClient(BuildConfig.GUARDIAN_API_BASE_URL)
            val creds = store.loadCredentials()
            val token = auth.getIdToken(false)
            if (creds != null && !token.isNullOrBlank()) {
                api.submitScreenshot(
                    firebaseIdToken = token,
                    credentials = creds,
                    sessionId = sessionId,
                    captureBlocked = true,
                    blockReason = reason,
                    mimeType = null,
                    imageBase64 = null
                )
            }
            stopSelf()
        }
    }

    private fun releaseCaptureResources() {
        try {
            virtualDisplay?.release()
        } catch (_: Exception) {}
        virtualDisplay = null
        try {
            imageReader?.close()
        } catch (_: Exception) {}
        imageReader = null
        try {
            mediaProjection?.stop()
        } catch (_: Exception) {}
        mediaProjection = null
        try {
            handlerThread?.quitSafely()
        } catch (_: Exception) {}
        handlerThread = null
    }

    override fun onDestroy() {
        releaseCaptureResources()
        serviceScope.cancel()
        super.onDestroy()
    }
}
