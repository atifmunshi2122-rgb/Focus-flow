package com.focusflow.guardian.live

import android.content.Context
import android.content.Intent

/**
 * Coordinates starting and stopping the GuardianScreenCaptureService foreground service
 * and holding the one-shot MediaProjection result Intent for the active session only.
 */
object ScreenShareSessionManager {

    @Volatile
    private var pendingSession: LiveSessionInfo? = null

    @Volatile
    private var pendingIceServers: List<IceServerConfig> = emptyList()

    @Volatile
    private var pendingProjectionData: Intent? = null

    fun stageStart(
        context: Context,
        session: LiveSessionInfo,
        iceServers: List<IceServerConfig>,
        mediaProjectionResultData: Intent
    ) {
        pendingSession = session
        pendingIceServers = iceServers
        pendingProjectionData = mediaProjectionResultData

        val intent = Intent(context, GuardianScreenCaptureService::class.java)
        context.startForegroundService(intent)
    }

    internal fun consumeStagedPayload(): Triple<LiveSessionInfo, List<IceServerConfig>, Intent>? {
        val s = pendingSession ?: return null
        val ice = pendingIceServers
        val data = pendingProjectionData ?: return null
        pendingSession = null
        pendingIceServers = emptyList()
        pendingProjectionData = null
        return Triple(s, ice, data)
    }

    fun requestStop(context: Context) {
        pendingSession = null
        pendingProjectionData = null
        val stopIntent = Intent(context, GuardianScreenCaptureService::class.java).apply {
            action = ScreenShareForegroundNotification.ACTION_STOP_LIVE_SHARE
        }
        context.startService(stopIntent)
    }
}
