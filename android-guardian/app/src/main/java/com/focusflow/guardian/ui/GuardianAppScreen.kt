package com.focusflow.guardian.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.focusflow.guardian.auth.AuthUserSummary
import com.focusflow.guardian.live.CameraFacing
import com.focusflow.guardian.live.LiveSessionInfo
import com.focusflow.guardian.live.LiveSessionType
import com.focusflow.guardian.model.ConnectionState
import com.focusflow.guardian.model.DailyUsageSummary
import com.focusflow.guardian.model.DeviceCredentials
import com.focusflow.guardian.model.SyncMetadata
import com.focusflow.guardian.model.UsageAccessStatus
import com.focusflow.guardian.pairing.ParsedPairingInput
import com.focusflow.guardian.pairing.PairingParseResult
import com.focusflow.guardian.pairing.PairingQrParser
import java.util.concurrent.TimeUnit

@Composable
fun GuardianAppScreen(
    isFirebaseConfigured: Boolean,
    currentUser: AuthUserSummary?,
    credentials: DeviceCredentials?,
    usageAccessStatus: UsageAccessStatus,
    connectionState: ConnectionState,
    syncMetadata: SyncMetadata,
    pendingQueueSize: Int,
    todaySummary: DailyUsageSummary?,
    scannedPairingInput: ParsedPairingInput?,
    incomingLiveRequest: LiveSessionInfo?,
    activeLiveSession: LiveSessionInfo?,
    activeMicrophoneSession: LiveSessionInfo?,
    isMicrophoneMuted: Boolean,
    hasCameraPermission: Boolean,
    hasAudioPermission: Boolean,
    statusBannerMessage: String?,
    isBusy: Boolean,
    onSignInWithEmail: (email: String, password: String) -> Unit,
    onSignInWithGoogle: () -> Unit,
    onSignOut: () -> Unit,
    onLaunchQrScanner: () -> Unit,
    onPairDevice: (pairing: ParsedPairingInput, nickname: String, consentAccepted: Boolean) -> Unit,
    onOpenUsageAccessSettings: () -> Unit,
    onManualSync: () -> Unit,
    onCheckLiveRequests: () -> Unit,
    onAcceptLiveRequest: (LiveSessionInfo) -> Unit,
    onRejectLiveRequest: (LiveSessionInfo) -> Unit,
    onSwitchLiveCamera: () -> Unit,
    onStopLiveSession: () -> Unit,
    onToggleMicrophoneMute: () -> Unit,
    onStopMicrophoneSession: () -> Unit,
    onDeleteUsageData: () -> Unit,
    onRevokeAndDisconnect: () -> Unit
) {
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = FocusSlateBg
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            HeaderSection(connectionState = connectionState)

            if (!statusBannerMessage.isNullOrBlank()) {
                Card(
                    colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
                    border = BorderStroke(1.dp, FocusSlateBorder)
                ) {
                    Text(
                        text = statusBannerMessage,
                        color = FocusTextPrimary,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(14.dp)
                    )
                }
            }

            if (currentUser == null) {
                AuthenticationCard(
                    isFirebaseConfigured = isFirebaseConfigured,
                    isBusy = isBusy,
                    onSignInWithEmail = onSignInWithEmail,
                    onSignInWithGoogle = onSignInWithGoogle
                )
            } else {
                SignedInAccountCard(
                    user = currentUser,
                    isBusy = isBusy,
                    onSignOut = onSignOut
                )

                if (credentials == null || credentials.revoked) {
                    if (credentials?.revoked == true) {
                        RevokedNoticeCard(onResetLocal = onRevokeAndDisconnect)
                    }
                    PrivacyAndPairingCard(
                        scannedPairingInput = scannedPairingInput,
                        isBusy = isBusy,
                        onLaunchQrScanner = onLaunchQrScanner,
                        onPairDevice = onPairDevice
                    )
                } else {
                    VisibleMonitoringBanner(nickname = credentials.deviceNickname)

                    LiveViewSectionCard(
                        incomingRequest = incomingLiveRequest,
                        activeSession = activeLiveSession,
                        activeMicrophoneSession = activeMicrophoneSession,
                        isMicrophoneMuted = isMicrophoneMuted,
                        hasCameraPermission = hasCameraPermission,
                        hasAudioPermission = hasAudioPermission,
                        isBusy = isBusy,
                        onCheckRequests = onCheckLiveRequests,
                        onAccept = onAcceptLiveRequest,
                        onReject = onRejectLiveRequest,
                        onSwitchCamera = onSwitchLiveCamera,
                        onStop = onStopLiveSession,
                        onToggleMicMute = onToggleMicrophoneMute,
                        onStopMic = onStopMicrophoneSession
                    )

                    PermissionCard(
                        status = usageAccessStatus,
                        onOpenSettings = onOpenUsageAccessSettings
                    )

                    SyncStatusCard(
                        credentials = credentials,
                        connectionState = connectionState,
                        syncMetadata = syncMetadata,
                        pendingQueueSize = pendingQueueSize,
                        isBusy = isBusy,
                        onManualSync = onManualSync
                    )

                    UsagePreviewCard(todaySummary = todaySummary)

                    PrivacyControlsCard(
                        isBusy = isBusy,
                        onDeleteUsageData = onDeleteUsageData,
                        onRevokeAndDisconnect = onRevokeAndDisconnect
                    )
                }
            }
        }
    }
}

@Composable
private fun HeaderSection(connectionState: ConnectionState) {
    val badgeColor = when (connectionState) {
        ConnectionState.CONNECTED -> FocusEmerald
        ConnectionState.PERMISSION_REQUIRED, ConnectionState.OFFLINE, ConnectionState.AUTH_EXPIRED -> FocusAmber
        ConnectionState.REVOKED -> FocusRose
        else -> FocusTextMuted
    }
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column {
            Text(
                text = "FocusFlow Guardian",
                color = FocusTextPrimary,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "Android Usage Insights Companion",
                color = FocusTextMuted,
                fontSize = 13.sp
            )
        }
        Text(
            text = connectionState.label,
            color = badgeColor,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier
                .background(badgeColor.copy(alpha = 0.14f), RoundedCornerShape(999.dp))
                .padding(horizontal = 12.dp, vertical = 6.dp)
        )
    }
}

@Composable
private fun AuthenticationCard(
    isFirebaseConfigured: Boolean,
    isBusy: Boolean,
    onSignInWithEmail: (email: String, password: String) -> Unit,
    onSignInWithGoogle: () -> Unit
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(1.dp, FocusSlateBorder)
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Sign In to FocusFlow", color = FocusTextPrimary, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Text(
                "Sign in with the same FocusFlow account used on the PWA dashboard.",
                color = FocusTextMuted,
                fontSize = 12.sp
            )

            if (!isFirebaseConfigured) {
                Card(
                    colors = CardDefaults.cardColors(containerColor = FocusAmber.copy(alpha = 0.12f)),
                    border = BorderStroke(1.dp, FocusAmber.copy(alpha = 0.4f))
                ) {
                    Text(
                        text = "Firebase Android config missing: Place google-services.json for project \"focus-flow-by-atif\" in android-guardian/app/google-services.json and rebuild.",
                        color = FocusAmber,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Email") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("Password") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth()
            )

            Button(
                onClick = { onSignInWithEmail(email, password) },
                enabled = !isBusy && isFirebaseConfigured && email.isNotBlank() && password.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = FocusEmerald)
            ) {
                Text(if (isBusy) "Signing In..." else "Sign In with Email")
            }

            OutlinedButton(
                onClick = onSignInWithGoogle,
                enabled = !isBusy && isFirebaseConfigured,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Continue with Google")
            }
        }
    }
}

@Composable
private fun SignedInAccountCard(
    user: AuthUserSummary,
    isBusy: Boolean,
    onSignOut: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(1.dp, FocusSlateBorder)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    text = user.displayName ?: "FocusFlow Account",
                    color = FocusTextPrimary,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 14.sp
                )
                Text(
                    text = user.email ?: user.uid,
                    color = FocusTextMuted,
                    fontSize = 12.sp
                )
            }
            OutlinedButton(onClick = onSignOut, enabled = !isBusy) {
                Text("Sign Out")
            }
        }
    }
}

@Composable
private fun VisibleMonitoringBanner(nickname: String) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Color(0xFF064E3B).copy(alpha = 0.35f)),
        border = BorderStroke(1.dp, FocusEmerald.copy(alpha = 0.45f))
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = "Visible Guardian Sharing Active",
                color = FocusEmerald,
                fontWeight = FontWeight.SemiBold,
                fontSize = 14.sp
            )
            Text(
                text = "\"$nickname\" shares aggregated daily app screen-time summaries with your FocusFlow Family Circle. No messages, passwords, browsing URLs, screenshots, camera, or location are ever collected.",
                color = FocusTextPrimary,
                fontSize = 12.sp
            )
        }
    }
}

@Composable
private fun RevokedNoticeCard(onResetLocal: () -> Unit) {
    Card(
        colors = CardDefaults.cardColors(containerColor = FocusRose.copy(alpha = 0.14f)),
        border = BorderStroke(1.dp, FocusRose.copy(alpha = 0.5f))
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("This device was revoked", color = FocusRose, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Text(
                "Usage synchronization has stopped and local pending queues were cleared. You can clear local credentials and pair again if authorized.",
                color = FocusTextPrimary,
                fontSize = 13.sp
            )
            OutlinedButton(onClick = onResetLocal) {
                Text("Clear Local Pairing")
            }
        }
    }
}

@Composable
private fun PrivacyAndPairingCard(
    scannedPairingInput: ParsedPairingInput?,
    isBusy: Boolean,
    onLaunchQrScanner: () -> Unit,
    onPairDevice: (pairing: ParsedPairingInput, nickname: String, consentAccepted: Boolean) -> Unit
) {
    var manualCode by remember(scannedPairingInput) {
        mutableStateOf(scannedPairingInput?.manualCode.orEmpty())
    }
    var nickname by remember { mutableStateOf("My Android Phone") }
    var consentChecked by remember { mutableStateOf(false) }
    var validationError by remember { mutableStateOf<String?>(null) }

    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(1.dp, FocusSlateBorder)
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Pair Device & Privacy Consent", color = FocusTextPrimary, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Text(
                "• Collected: Daily total screen time, per-app foreground duration, and app names.\n" +
                    "• Visible to: Your verified FocusFlow Family Circle Guardians/Owner.\n" +
                    "• Never collected: Messages, passwords, URLs, screenshots, mic, camera, or GPS.\n" +
                    "• Control: Pause Usage Access in Android Settings, delete synced usage history, or revoke anytime.",
                color = FocusTextMuted,
                fontSize = 12.sp
            )

            OutlinedButton(
                onClick = onLaunchQrScanner,
                enabled = !isBusy,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Scan Guardian QR Code")
            }

            if (scannedPairingInput?.pairingToken != null) {
                Text(
                    text = "QR pairing session scanned and ready for confirmation.",
                    color = FocusEmerald,
                    fontSize = 12.sp
                )
            }

            OutlinedTextField(
                value = manualCode,
                onValueChange = {
                    manualCode = it
                    validationError = null
                },
                label = { Text("Manual Pairing Code (e.g. FG-XXXX-YYYY)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = nickname,
                onValueChange = { nickname = it },
                label = { Text("Device Nickname") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )

            if (validationError != null) {
                Text(validationError!!, color = FocusRose, fontSize = 12.sp)
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = consentChecked, onCheckedChange = { consentChecked = it })
                Text(
                    text = "I understand and consent to sharing aggregated app usage insights with my FocusFlow Family Circle.",
                    color = FocusTextPrimary,
                    fontSize = 12.sp
                )
            }

            Button(
                onClick = {
                    val parsed = if (scannedPairingInput?.pairingToken != null) {
                        PairingParseResult.Valid(scannedPairingInput)
                    } else {
                        PairingQrParser.parseManualCode(manualCode)
                    }
                    when (parsed) {
                        is PairingParseResult.Valid -> onPairDevice(parsed.input, nickname, consentChecked)
                        is PairingParseResult.Invalid -> validationError = parsed.reason
                    }
                },
                enabled = !isBusy && consentChecked && (scannedPairingInput?.pairingToken != null || manualCode.isNotBlank()),
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = FocusEmerald)
            ) {
                Text(if (isBusy) "Pairing..." else "Confirm & Pair Device")
            }
        }
    }
}

@Composable
private fun PermissionCard(
    status: UsageAccessStatus,
    onOpenSettings: () -> Unit
) {
    val granted = status == UsageAccessStatus.GRANTED
    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(1.dp, if (granted) FocusEmerald.copy(alpha = 0.4f) else FocusAmber.copy(alpha = 0.5f))
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = if (granted) "Usage Access: Granted" else "Usage Access Required",
                color = if (granted) FocusEmerald else FocusAmber,
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp
            )
            Text(
                text = if (granted) {
                    "Android UsageStatsManager is authorized. FocusFlow reads only aggregated daily foreground durations."
                } else {
                    "Android requires explicit Usage Access permission in System Settings before FocusFlow Guardian can read daily app screen time."
                },
                color = FocusTextMuted,
                fontSize = 12.sp
            )
            if (!granted) {
                Button(
                    onClick = onOpenSettings,
                    colors = ButtonDefaults.buttonColors(containerColor = FocusAmber)
                ) {
                    Text("Open Usage Access Settings", color = Color.Black, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
private fun SyncStatusCard(
    credentials: DeviceCredentials,
    connectionState: ConnectionState,
    syncMetadata: SyncMetadata,
    pendingQueueSize: Int,
    isBusy: Boolean,
    onManualSync: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(1.dp, FocusSlateBorder)
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Synchronization Status", color = FocusTextPrimary, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Text("Device: ${credentials.deviceNickname} (${credentials.deviceId})", color = FocusTextMuted, fontSize = 12.sp)
            Text("Status: ${connectionState.label}", color = FocusTextPrimary, fontSize = 13.sp)
            Text(
                "Last Successful Sync: ${syncMetadata.lastSyncAt ?: "Waiting for first sync"}",
                color = FocusTextMuted,
                fontSize = 12.sp
            )
            Text("Pending Offline Queue: $pendingQueueSize day(s)", color = FocusTextMuted, fontSize = 12.sp)
            if (!syncMetadata.lastSyncError.isNullOrBlank()) {
                Text("Last Notice: ${syncMetadata.lastSyncError}", color = FocusAmber, fontSize = 12.sp)
            }
            Spacer(modifier = Modifier.height(4.dp))
            Button(
                onClick = onManualSync,
                enabled = !isBusy,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = FocusEmerald)
            ) {
                Text(if (isBusy) "Syncing..." else "Sync Now")
            }
        }
    }
}

@Composable
private fun UsagePreviewCard(todaySummary: DailyUsageSummary?) {
    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(1.dp, FocusSlateBorder)
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Today's Usage Preview", color = FocusTextPrimary, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            if (todaySummary == null) {
                Text(
                    "No usage summary collected yet. Grant Usage Access and tap Sync Now.",
                    color = FocusTextMuted,
                    fontSize = 12.sp
                )
            } else {
                Text(
                    "Total Screen Time (${todaySummary.dateStr}): ${formatDuration(todaySummary.totalForegroundMs)}",
                    color = FocusEmerald,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 14.sp
                )
                todaySummary.apps.take(5).forEach { app ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(app.appName, color = FocusTextPrimary, fontSize = 12.sp)
                        Text(formatDuration(app.foregroundMs), color = FocusTextMuted, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun PrivacyControlsCard(
    isBusy: Boolean,
    onDeleteUsageData: () -> Unit,
    onRevokeAndDisconnect: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(1.dp, FocusSlateBorder)
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Privacy & Device Controls", color = FocusTextPrimary, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            OutlinedButton(
                onClick = onDeleteUsageData,
                enabled = !isBusy,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Delete Collected Usage Data")
            }
            OutlinedButton(
                onClick = onRevokeAndDisconnect,
                enabled = !isBusy,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Disconnect & Revoke Device", color = FocusRose)
            }
        }
    }
}

@Composable
private fun LiveViewSectionCard(
    incomingRequest: LiveSessionInfo?,
    activeSession: LiveSessionInfo?,
    activeMicrophoneSession: LiveSessionInfo?,
    isMicrophoneMuted: Boolean,
    hasCameraPermission: Boolean,
    hasAudioPermission: Boolean,
    isBusy: Boolean,
    onCheckRequests: () -> Unit,
    onAccept: (LiveSessionInfo) -> Unit,
    onReject: (LiveSessionInfo) -> Unit,
    onSwitchCamera: () -> Unit,
    onStop: () -> Unit,
    onToggleMicMute: () -> Unit,
    onStopMic: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(
            1.dp,
            when {
                activeSession != null || activeMicrophoneSession != null -> FocusEmerald.copy(alpha = 0.6f)
                incomingRequest != null -> FocusAmber.copy(alpha = 0.7f)
                else -> FocusSlateBorder
            }
        )
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Live View (Screen, Camera, Mic & Screenshot)", color = FocusTextPrimary, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                OutlinedButton(onClick = onCheckRequests, enabled = !isBusy) {
                    Text("Check")
                }
            }

            if (activeMicrophoneSession != null) {
                Text(
                    text = if (isMicrophoneMuted) {
                        "Microphone session connected (MUTED) -> ${activeMicrophoneSession.requesterName}"
                    } else {
                        "Microphone sharing ACTIVE -> ${activeMicrophoneSession.requesterName}"
                    },
                    color = if (isMicrophoneMuted) FocusAmber else FocusEmerald,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 13.sp
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = onToggleMicMute, modifier = Modifier.weight(1f)) {
                        Text(if (isMicrophoneMuted) "Unmute Mic" else "Mute Mic")
                    }
                    Button(
                        onClick = onStopMic,
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = FocusRose)
                    ) {
                        Text("Stop Mic", color = Color.White, fontWeight = FontWeight.Bold)
                    }
                }
            }

            if (activeSession != null) {
                Text(
                    text = if (activeSession.sessionType == LiveSessionType.SCREEN_SHARE) {
                        "Screen sharing active -> ${activeSession.requesterName}"
                    } else {
                        "Camera sharing active (${activeSession.cameraFacing.wireValue}) -> ${activeSession.requesterName}"
                    },
                    color = FocusEmerald,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 13.sp
                )
                Text(
                    text = "Video-only WebRTC stream (DTLS-SRTP). Microphone requires separate explicit approval.",
                    color = FocusTextMuted,
                    fontSize = 12.sp
                )
                if (activeSession.sessionType == LiveSessionType.CAMERA_VIEW) {
                    OutlinedButton(onClick = onSwitchCamera, modifier = Modifier.fillMaxWidth()) {
                        Text("Switch Front / Back Camera")
                    }
                }
                Button(
                    onClick = onStop,
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = FocusRose)
                ) {
                    Text("Stop Sharing", color = Color.White, fontWeight = FontWeight.Bold)
                }
            }

            if (incomingRequest != null) {
                val permDetail = when (incomingRequest.sessionType) {
                    LiveSessionType.CAMERA_VIEW -> "Camera: ${incomingRequest.cameraFacing.wireValue} · Permission: ${if (hasCameraPermission) "Granted" else "Will prompt"}"
                    LiveSessionType.MICROPHONE_AUDIO -> "Microphone Audio · Permission: ${if (hasAudioPermission) "Granted" else "Will prompt"}"
                    LiveSessionType.SCREEN_SHARE -> "Requires explicit Android screen-capture consent dialog."
                    LiveSessionType.SCREENSHOT -> "One-shot screenshot · Requires explicit Android screen-capture consent."
                }
                Text(
                    text = "Incoming ${incomingRequest.sessionType.displayName} Request",
                    color = FocusAmber,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
                Text(
                    text = "Requested by: ${incomingRequest.requesterName}\n" +
                        "Device: ${incomingRequest.deviceNickname}\n" +
                        "Time: ${incomingRequest.requestedAt}\n" +
                        permDetail,
                    color = FocusTextPrimary,
                    fontSize = 12.sp
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = { onAccept(incomingRequest) },
                        enabled = !isBusy,
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = FocusEmerald)
                    ) {
                        Text("Accept & Share")
                    }
                    OutlinedButton(
                        onClick = { onReject(incomingRequest) },
                        enabled = !isBusy,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Reject", color = FocusRose)
                    }
                }
            } else if (activeSession == null && activeMicrophoneSession == null) {
                Text(
                    text = "No incoming Live View requests. Screen, camera, microphone, and screenshot each require separate explicit approval.",
                    color = FocusTextMuted,
                    fontSize = 12.sp
                )
            }
        }
    }
}

private fun formatDuration(ms: Long): String {
    val totalMinutes = TimeUnit.MILLISECONDS.toMinutes(ms)
    val hours = totalMinutes / 60
    val minutes = totalMinutes % 60
    return if (hours > 0) "${hours}h ${minutes}m" else "${minutes}m"
}
