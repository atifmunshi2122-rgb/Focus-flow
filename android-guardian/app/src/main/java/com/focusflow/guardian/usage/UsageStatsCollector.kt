package com.focusflow.guardian.usage

import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import com.focusflow.guardian.model.AppUsageSummary
import com.focusflow.guardian.model.DailyUsageSummary
import com.focusflow.guardian.model.UsageAccessStatus
import com.focusflow.guardian.model.UsageCategory
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

data class RawUsageEvent(
    val packageName: String,
    val eventType: EventKind,
    val timestampMs: Long
) {
    enum class EventKind {
        FOREGROUND,
        BACKGROUND,
        SYSTEM_SHUTDOWN
    }
}

data class PackageMetadata(
    val appName: String,
    val category: UsageCategory
)

fun interface UsageDataProvider {
    fun collectDailySummary(deviceId: String, date: LocalDate = LocalDate.now()): DailyUsageSummary?
}

/**
 * Pure Kotlin aggregator for foreground/background UsageEvents.
 * Deterministic and unit-testable on the JVM without Android framework dependencies.
 */
object UsageStatsAggregator {

    private const val MAX_DAILY_MS = 24L * 60L * 60L * 1000L

    fun aggregateDay(
        deviceId: String,
        date: LocalDate,
        zoneId: ZoneId,
        events: List<RawUsageEvent>,
        metadataLookup: (String) -> PackageMetadata,
        windowEndMs: Long,
        aggregatedAtMs: Long
    ): DailyUsageSummary {
        val dayStartMs = date.atStartOfDay(zoneId).toInstant().toEpochMilli()
        val dayEndMs = minOf(
            date.plusDays(1).atStartOfDay(zoneId).toInstant().toEpochMilli(),
            windowEndMs
        )

        val sorted = events
            .filter { it.packageName.isNotBlank() && it.timestampMs in dayStartMs..dayEndMs }
            .sortedBy { it.timestampMs }

        val activeStarts = mutableMapOf<String, Long>()
        val foregroundTotals = mutableMapOf<String, Long>()
        val lastUsedMap = mutableMapOf<String, Long>()
        var firstObservedMs: Long? = null
        var lastObservedMs: Long? = null

        for (ev in sorted) {
            when (ev.eventType) {
                RawUsageEvent.EventKind.FOREGROUND -> {
                    if (firstObservedMs == null || ev.timestampMs < firstObservedMs) {
                        firstObservedMs = ev.timestampMs
                    }
                    if (!activeStarts.containsKey(ev.packageName)) {
                        activeStarts[ev.packageName] = ev.timestampMs
                    }
                    lastUsedMap[ev.packageName] = maxOf(lastUsedMap[ev.packageName] ?: 0L, ev.timestampMs)
                    lastObservedMs = maxOf(lastObservedMs ?: 0L, ev.timestampMs)
                }
                RawUsageEvent.EventKind.BACKGROUND -> {
                    val start = activeStarts.remove(ev.packageName)
                    if (start != null && ev.timestampMs >= start) {
                        val delta = (ev.timestampMs - start).coerceAtMost(MAX_DAILY_MS)
                        foregroundTotals[ev.packageName] = (foregroundTotals[ev.packageName] ?: 0L) + delta
                        lastUsedMap[ev.packageName] = maxOf(lastUsedMap[ev.packageName] ?: 0L, ev.timestampMs)
                        lastObservedMs = maxOf(lastObservedMs ?: 0L, ev.timestampMs)
                    }
                }
                RawUsageEvent.EventKind.SYSTEM_SHUTDOWN -> {
                    // Close all open foreground sessions at reboot/shutdown to prevent over-counting
                    for ((pkg, start) in activeStarts) {
                        if (ev.timestampMs >= start) {
                            val delta = (ev.timestampMs - start).coerceAtMost(MAX_DAILY_MS)
                            foregroundTotals[pkg] = (foregroundTotals[pkg] ?: 0L) + delta
                            lastUsedMap[pkg] = maxOf(lastUsedMap[pkg] ?: 0L, ev.timestampMs)
                            lastObservedMs = maxOf(lastObservedMs ?: 0L, ev.timestampMs)
                        }
                    }
                    activeStarts.clear()
                }
            }
        }

        // Close any still-foregrounded app at dayEndMs
        for ((pkg, start) in activeStarts) {
            if (dayEndMs > start) {
                val delta = (dayEndMs - start).coerceAtMost(MAX_DAILY_MS)
                foregroundTotals[pkg] = (foregroundTotals[pkg] ?: 0L) + delta
                lastUsedMap[pkg] = maxOf(lastUsedMap[pkg] ?: 0L, dayEndMs)
                lastObservedMs = maxOf(lastObservedMs ?: 0L, dayEndMs)
            }
        }

        val apps = foregroundTotals.entries
            .filter { it.value > 0L }
            .map { (pkg, totalMs) ->
                val meta = metadataLookup(pkg)
                val lastUsed = lastUsedMap[pkg]?.let { Instant.ofEpochMilli(it).toString() }
                AppUsageSummary(
                    packageName = pkg,
                    appName = meta.appName,
                    foregroundMs = totalMs.coerceIn(0L, MAX_DAILY_MS),
                    category = meta.category,
                    lastUsedAt = lastUsed
                )
            }
            .sortedByDescending { it.foregroundMs }
            .take(50)

        val totalForegroundMs = apps.sumOf { it.foregroundMs }.coerceIn(0L, MAX_DAILY_MS)
        val dateStr = date.format(DateTimeFormatter.ISO_LOCAL_DATE)
        val idempotencyKey = "$deviceId:$dateStr:$totalForegroundMs:${apps.size}"

        return DailyUsageSummary(
            dateStr = dateStr,
            timezone = zoneId.id,
            totalForegroundMs = totalForegroundMs,
            firstObservedAt = firstObservedMs?.let { Instant.ofEpochMilli(it).toString() },
            lastObservedAt = lastObservedMs?.let { Instant.ofEpochMilli(it).toString() },
            apps = apps,
            idempotencyKey = idempotencyKey,
            aggregatedAt = Instant.ofEpochMilli(aggregatedAtMs).toString()
        )
    }
}

class AndroidUsageStatsCollector(
    private val context: Context,
    private val accessVerifier: UsageAccessVerifier
) : UsageDataProvider {

    override fun collectDailySummary(deviceId: String, date: LocalDate): DailyUsageSummary? {
        if (accessVerifier.checkUsageAccess() != UsageAccessStatus.GRANTED) {
            return null
        }
        val usageStatsManager = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
            ?: return null

        val zone = ZoneId.systemDefault()
        val nowMs = System.currentTimeMillis()
        val dayStartMs = date.atStartOfDay(zone).toInstant().toEpochMilli()
        val dayEndMs = minOf(date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli(), nowMs)
        if (dayEndMs <= dayStartMs) return null

        val events = mutableListOf<RawUsageEvent>()
        val usageEvents = usageStatsManager.queryEvents(dayStartMs, dayEndMs)
        val event = UsageEvents.Event()
        while (usageEvents.hasNextEvent()) {
            usageEvents.getNextEvent(event)
            val kind = when (event.eventType) {
                UsageEvents.Event.ACTIVITY_RESUMED,
                UsageEvents.Event.MOVE_TO_FOREGROUND -> RawUsageEvent.EventKind.FOREGROUND
                UsageEvents.Event.ACTIVITY_PAUSED,
                UsageEvents.Event.MOVE_TO_BACKGROUND -> RawUsageEvent.EventKind.BACKGROUND
                UsageEvents.Event.DEVICE_SHUTDOWN -> RawUsageEvent.EventKind.SYSTEM_SHUTDOWN
                else -> null
            }
            if (kind == RawUsageEvent.EventKind.SYSTEM_SHUTDOWN) {
                events.add(RawUsageEvent("android", kind, event.timeStamp))
            } else if (kind != null && !event.packageName.isNullOrBlank()) {
                events.add(RawUsageEvent(event.packageName, kind, event.timeStamp))
            }
        }

        val pm = context.packageManager
        val metaCache = mutableMapOf<String, PackageMetadata>()
        val lookup: (String) -> PackageMetadata = { pkg ->
            metaCache.getOrPut(pkg) { resolvePackageMetadata(pm, pkg) }
        }

        return UsageStatsAggregator.aggregateDay(
            deviceId = deviceId,
            date = date,
            zoneId = zone,
            events = events,
            metadataLookup = lookup,
            windowEndMs = nowMs,
            aggregatedAtMs = nowMs
        )
    }

    private fun resolvePackageMetadata(pm: PackageManager, packageName: String): PackageMetadata {
        return try {
            val appInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getApplicationInfo(packageName, PackageManager.ApplicationInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getApplicationInfo(packageName, 0)
            }
            val label = pm.getApplicationLabel(appInfo)?.toString()?.takeIf { it.isNotBlank() } ?: packageName
            val category = mapAndroidCategory(appInfo)
            PackageMetadata(appName = label, category = category)
        } catch (_: PackageManager.NameNotFoundException) {
            PackageMetadata(appName = packageName, category = UsageCategory.UNKNOWN)
        } catch (_: SecurityException) {
            PackageMetadata(appName = packageName, category = UsageCategory.UNKNOWN)
        }
    }

    private fun mapAndroidCategory(appInfo: ApplicationInfo): UsageCategory {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return UsageCategory.UNKNOWN
        return when (appInfo.category) {
            ApplicationInfo.CATEGORY_PRODUCTIVITY -> UsageCategory.PRODUCTIVITY
            ApplicationInfo.CATEGORY_SOCIAL -> UsageCategory.SOCIAL
            ApplicationInfo.CATEGORY_VIDEO -> UsageCategory.VIDEO
            ApplicationInfo.CATEGORY_GAME -> UsageCategory.GAMES
            ApplicationInfo.CATEGORY_NEWS,
            ApplicationInfo.CATEGORY_AUDIO -> UsageCategory.OTHER
            else -> UsageCategory.UNKNOWN
        }
    }
}
