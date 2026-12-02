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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.focusflow.guardian.model.ConnectionState
import com.focusflow.guardian.model.DailyUsageSummary
import com.focusflow.guardian.model.DeviceCredentials
import com.focusflow.guardian.model.SyncMetadata
import com.focusflow.guardian.model.UsageAccessStatus
import java.util.concurrent.TimeUnit

@Composable
fun GuardianAppScreen(
    credentials: DeviceCredentials?,
    usageAccessStatus: UsageAccessStatus,
    connectionState: ConnectionState,
    syncMetadata: SyncMetadata,
    pendingQueueSize: Int,
    todaySummary: DailyUsageSummary?,
    statusBannerMessage: String?,
    isBusy: Boolean,
    onPairDevice: (manualCode: String, nickname: String, firebaseToken: String, consentAccepted: Boolean) -> Unit,
    onOpenUsageAccessSettings: () -> Unit,
    onManualSync: () -> Unit,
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

            if (credentials == null || credentials.revoked) {
                if (credentials?.revoked == true) {
                    RevokedNoticeCard(onResetLocal = onRevokeAndDisconnect)
                }
                PrivacyAndPairingCard(
                    isBusy = isBusy,
                    onPairDevice = onPairDevice
                )
            } else {
                VisibleMonitoringBanner(nickname = credentials.deviceNickname)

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
    isBusy: Boolean,
    onPairDevice: (manualCode: String, nickname: String, firebaseToken: String, consentAccepted: Boolean) -> Unit
) {
    var manualCode by remember { mutableStateOf("") }
    var nickname by remember { mutableStateOf("My Android Phone") }
    var firebaseToken by remember { mutableStateOf("") }
    var consentChecked by remember { mutableStateOf(false) }

    Card(
        colors = CardDefaults.cardColors(containerColor = FocusSlateCard),
        border = BorderStroke(1.dp, FocusSlateBorder)
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Privacy & Consent", color = FocusTextPrimary, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Text(
                "• Collected: Daily total screen time, per-app foreground duration, and app names.\n" +
                    "• Visible to: Your verified FocusFlow Family Circle Guardians/Owner.\n" +
                    "• Never collected: Messages, passwords, URLs, screenshots, mic, camera, or GPS.\n" +
                    "• Control: You can pause Usage Access in Android Settings, delete synced usage history, or revoke this device at any time.",
                color = FocusTextMuted,
                fontSize = 12.sp
            )

            OutlinedTextField(
                value = manualCode,
                onValueChange = { manualCode = it },
                label = { Text("Guardian Pairing Code (e.g. FG-XXXX-YYYY)") },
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
            OutlinedTextField(
                value = firebaseToken,
                onValueChange = { firebaseToken = it },
                label = { Text("FocusFlow Account ID Token") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )

            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = consentChecked, onCheckedChange = { consentChecked = it })
                Text(
                    text = "I understand and consent to sharing aggregated app usage insights with my FocusFlow Family Circle.",
                    color = FocusTextPrimary,
                    fontSize = 12.sp
                )
            }

            Button(
                onClick = { onPairDevice(manualCode, nickname, firebaseToken, consentChecked) },
                enabled = !isBusy && consentChecked && manualCode.isNotBlank() && firebaseToken.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = FocusEmerald)
            ) {
                Text(if (isBusy) "Pairing..." else "Approve & Pair Device")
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

private fun formatDuration(ms: Long): String {
    val totalMinutes = TimeUnit.MILLISECONDS.toMinutes(ms)
    val hours = totalMinutes / 60
    val minutes = totalMinutes % 60
    return if (hours > 0) "${hours}h ${minutes}m" else "${minutes}m"
}
