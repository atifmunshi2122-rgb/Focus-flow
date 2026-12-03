package com.focusflow.guardian.sync

import com.focusflow.guardian.model.AppUsageSummary
import com.focusflow.guardian.model.DailyUsageSummary
import com.focusflow.guardian.model.UsageCategory
import com.focusflow.guardian.security.CredentialStore
import org.json.JSONArray
import org.json.JSONObject

/**
 * Bounded, persistent offline queue for daily usage summaries.
 * Deduplicates by (dateStr) keeping the latest idempotencyKey, capped at 30 days.
 */
class PendingSyncQueue(
    private val store: CredentialStore,
    private val maxEntries: Int = 30
) {
    fun enqueue(summary: DailyUsageSummary) {
        val current = loadAll().toMutableList()
        val existingIdx = current.indexOfFirst { it.dateStr == summary.dateStr }
        if (existingIdx >= 0) {
            if (current[existingIdx].idempotencyKey == summary.idempotencyKey) {
                return
            }
            current[existingIdx] = summary
        } else {
            current.add(summary)
        }
        val trimmed = current.sortedBy { it.dateStr }.takeLast(maxEntries)
        saveAll(trimmed)
    }

    fun peekBatch(limit: Int = 14): List<DailyUsageSummary> {
        return loadAll().take(limit.coerceIn(1, 14))
    }

    fun removeAcked(dateStrings: Collection<String>) {
        if (dateStrings.isEmpty()) return
        val remaining = loadAll().filterNot { it.dateStr in dateStrings }
        saveAll(remaining)
    }

    fun clear() {
        store.savePendingQueueJson("[]")
    }

    fun size(): Int = loadAll().size

    fun loadAll(): List<DailyUsageSummary> {
        val raw = store.loadPendingQueueJson() ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val list = mutableListOf<DailyUsageSummary>()
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                list.add(fromJson(obj))
            }
            list
        } catch (_: Exception) {
            store.savePendingQueueJson("[]")
            emptyList()
        }
    }

    private fun saveAll(items: List<DailyUsageSummary>) {
        val arr = JSONArray()
        items.forEach { arr.put(toJson(it)) }
        store.savePendingQueueJson(arr.toString())
    }

    companion object {
        fun toJson(summary: DailyUsageSummary): JSONObject {
            val appsArr = JSONArray()
            summary.apps.forEach { app ->
                appsArr.put(
                    JSONObject().apply {
                        put("packageName", app.packageName)
                        put("appName", app.appName)
                        put("foregroundMs", app.foregroundMs)
                        put("category", app.category.wireValue)
                        if (app.lastUsedAt != null) put("lastUsedAt", app.lastUsedAt) else put("lastUsedAt", JSONObject.NULL)
                    }
                )
            }
            return JSONObject().apply {
                put("dateStr", summary.dateStr)
                put("timezone", summary.timezone)
                put("totalForegroundMs", summary.totalForegroundMs)
                if (summary.firstObservedAt != null) put("firstObservedAt", summary.firstObservedAt) else put("firstObservedAt", JSONObject.NULL)
                if (summary.lastObservedAt != null) put("lastObservedAt", summary.lastObservedAt) else put("lastObservedAt", JSONObject.NULL)
                put("apps", appsArr)
                put("idempotencyKey", summary.idempotencyKey)
                put("aggregatedAt", summary.aggregatedAt)
            }
        }

        fun fromJson(obj: JSONObject): DailyUsageSummary {
            val appsArr = obj.optJSONArray("apps") ?: JSONArray()
            val apps = mutableListOf<AppUsageSummary>()
            for (i in 0 until appsArr.length()) {
                val a = appsArr.getJSONObject(i)
                val catWire = a.optString("category", "unknown")
                val cat = UsageCategory.entries.firstOrNull { it.wireValue == catWire } ?: UsageCategory.UNKNOWN
                apps.add(
                    AppUsageSummary(
                        packageName = a.getString("packageName"),
                        appName = a.optString("appName", a.getString("packageName")),
                        foregroundMs = a.getLong("foregroundMs"),
                        category = cat,
                        lastUsedAt = a.optString("lastUsedAt", "").takeIf { it.isNotBlank() && it != "null" }
                    )
                )
            }
            return DailyUsageSummary(
                dateStr = obj.getString("dateStr"),
                timezone = obj.optString("timezone", "UTC"),
                totalForegroundMs = obj.getLong("totalForegroundMs"),
                firstObservedAt = obj.optString("firstObservedAt", "").takeIf { it.isNotBlank() && it != "null" },
                lastObservedAt = obj.optString("lastObservedAt", "").takeIf { it.isNotBlank() && it != "null" },
                apps = apps,
                idempotencyKey = obj.getString("idempotencyKey"),
                aggregatedAt = obj.getString("aggregatedAt")
            )
        }
    }
}
