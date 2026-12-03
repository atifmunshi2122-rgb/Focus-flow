package com.focusflow.guardian

import com.focusflow.guardian.model.UsageCategory
import com.focusflow.guardian.usage.PackageMetadata
import com.focusflow.guardian.usage.RawUsageEvent
import com.focusflow.guardian.usage.UsageStatsAggregator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class UsageStatsAggregatorTest {

    @Test
    fun `aggregates daily totals, per-app totals, and first and last observed times`() {
        val zone = ZoneId.of("UTC")
        val date = LocalDate.of(2026, 12, 2)
        val dayStart = date.atStartOfDay(zone).toInstant().toEpochMilli()

        val events = listOf(
            RawUsageEvent("com.example.study", RawUsageEvent.EventKind.FOREGROUND, dayStart + 60_000L),
            RawUsageEvent("com.example.study", RawUsageEvent.EventKind.BACKGROUND, dayStart + 660_000L), // 10m
            RawUsageEvent("com.example.video", RawUsageEvent.EventKind.FOREGROUND, dayStart + 1_000_000L),
            RawUsageEvent("com.example.video", RawUsageEvent.EventKind.BACKGROUND, dayStart + 2_200_000L), // 20m
            RawUsageEvent("com.example.study", RawUsageEvent.EventKind.FOREGROUND, dayStart + 3_000_000L),
            RawUsageEvent("com.example.study", RawUsageEvent.EventKind.BACKGROUND, dayStart + 3_300_000L) // +5m = 15m
        )

        val summary = UsageStatsAggregator.aggregateDay(
            deviceId = "gdev_1",
            date = date,
            zoneId = zone,
            events = events,
            metadataLookup = { pkg ->
                when (pkg) {
                    "com.example.study" -> PackageMetadata("Study App", UsageCategory.EDUCATION)
                    "com.example.video" -> PackageMetadata("Video App", UsageCategory.VIDEO)
                    else -> PackageMetadata(pkg, UsageCategory.UNKNOWN)
                }
            },
            windowEndMs = dayStart + 4_000_000L,
            aggregatedAtMs = dayStart + 4_000_000L
        )

        assertEquals("2026-12-02", summary.dateStr)
        assertEquals(2_100_000L, summary.totalForegroundMs) // 35 minutes
        assertEquals(2, summary.apps.size)
        assertEquals("com.example.video", summary.apps[0].packageName)
        assertEquals(1_200_000L, summary.apps[0].foregroundMs)
        assertEquals("com.example.study", summary.apps[1].packageName)
        assertEquals(900_000L, summary.apps[1].foregroundMs)
        assertNotNull(summary.firstObservedAt)
        assertNotNull(summary.lastObservedAt)
    }

    @Test
    fun `empty events produce zero duration and null observed timestamps`() {
        val zone = ZoneId.of("UTC")
        val date = LocalDate.of(2026, 12, 2)
        val dayStart = date.atStartOfDay(zone).toInstant().toEpochMilli()

        val summary = UsageStatsAggregator.aggregateDay(
            deviceId = "gdev_1",
            date = date,
            zoneId = zone,
            events = emptyList(),
            metadataLookup = { PackageMetadata(it, UsageCategory.UNKNOWN) },
            windowEndMs = dayStart + 100_000L,
            aggregatedAtMs = dayStart + 100_000L
        )

        assertEquals(0L, summary.totalForegroundMs)
        assertEquals(0, summary.apps.size)
        assertNull(summary.firstObservedAt)
        assertNull(summary.lastObservedAt)
    }

    @Test
    fun `system shutdown closes open foreground session without overcounting`() {
        val zone = ZoneId.of("UTC")
        val date = LocalDate.of(2026, 12, 2)
        val dayStart = date.atStartOfDay(zone).toInstant().toEpochMilli()

        val events = listOf(
            RawUsageEvent("com.example.study", RawUsageEvent.EventKind.FOREGROUND, dayStart + 100_000L),
            RawUsageEvent("android", RawUsageEvent.EventKind.SYSTEM_SHUTDOWN, dayStart + 400_000L)
        )

        val summary = UsageStatsAggregator.aggregateDay(
            deviceId = "gdev_1",
            date = date,
            zoneId = zone,
            events = events,
            metadataLookup = { PackageMetadata("Study App", UsageCategory.EDUCATION) },
            windowEndMs = dayStart + 3_600_000L,
            aggregatedAtMs = dayStart + 3_600_000L
        )

        assertEquals(300_000L, summary.totalForegroundMs)
        assertEquals(1, summary.apps.size)
    }
}
