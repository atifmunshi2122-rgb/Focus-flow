package com.focusflow.guardian.live

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.focusflow.guardian.MainActivity

/**
 * Visible foreground notification for active Screen Share and Camera View sessions.
 * No stealth mode: always shows who is viewing and provides a one-tap Stop action.
 */
object ScreenShareForegroundNotification {

    const val CHANNEL_ID = "focusflow_guardian_live_view"
    const val NOTIFICATION_ID_SCREEN = 3301
    const val NOTIFICATION_ID_CAMERA = 3302
    const val NOTIFICATION_ID_MICROPHONE = 3303
    const val NOTIFICATION_ID_SCREENSHOT = 3304
    const val ACTION_STOP_LIVE_SHARE = "com.focusflow.guardian.ACTION_STOP_LIVE_SHARE"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val existing = manager.getNotificationChannel(CHANNEL_ID)
            if (existing == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Guardian Live View Sharing",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "Visible indicator whenever screen sharing or camera view is active."
                    setShowBadge(true)
                }
                manager.createNotificationChannel(channel)
            }
        }
    }

    fun build(
        context: Context,
        sessionType: LiveSessionType,
        requesterName: String,
        stopServiceIntent: Intent
    ): Notification {
        ensureChannel(context)

        val openAppIntent = PendingIntent.getActivity(
            context,
            100,
            Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val stopPendingIntent = PendingIntent.getService(
            context,
            when (sessionType) {
                LiveSessionType.SCREEN_SHARE -> 201
                LiveSessionType.CAMERA_VIEW -> 202
                LiveSessionType.MICROPHONE_AUDIO -> 203
                LiveSessionType.SCREENSHOT -> 204
            },
            stopServiceIntent.apply { action = ACTION_STOP_LIVE_SHARE },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val title = when (sessionType) {
            LiveSessionType.SCREEN_SHARE -> "Screen sharing active"
            LiveSessionType.CAMERA_VIEW -> "Camera sharing active"
            LiveSessionType.MICROPHONE_AUDIO -> "Microphone sharing active"
            LiveSessionType.SCREENSHOT -> "Capturing approved screenshot"
        }
        val text = "Streaming to $requesterName via FocusFlow Guardian. Tap Stop to end immediately."

        return NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(openAppIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop Sharing", stopPendingIntent)
            .build()
    }
}
