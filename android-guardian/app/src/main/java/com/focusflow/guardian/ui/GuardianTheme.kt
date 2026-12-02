package com.focusflow.guardian.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val FocusSlateBg = Color(0xFF0A0F1A)
val FocusSlateCard = Color(0xFF121A2B)
val FocusSlateBorder = Color(0xFF1E293B)
val FocusEmerald = Color(0xFF10B981)
val FocusAmber = Color(0xFFF59E0B)
val FocusRose = Color(0xFFF43F5E)
val FocusTextPrimary = Color(0xFFF8FAFC)
val FocusTextMuted = Color(0xFF94A3B8)

private val GuardianColorScheme = darkColorScheme(
    primary = FocusEmerald,
    onPrimary = Color(0xFF042F2E),
    background = FocusSlateBg,
    onBackground = FocusTextPrimary,
    surface = FocusSlateCard,
    onSurface = FocusTextPrimary,
    error = FocusRose
)

@Composable
fun GuardianTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = GuardianColorScheme,
        content = content
    )
}
