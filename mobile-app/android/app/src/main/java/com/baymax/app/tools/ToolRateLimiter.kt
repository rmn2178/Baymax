package com.baymax.app.tools

import java.util.concurrent.ConcurrentHashMap

data class RateLimit(
    val perMinute: Int,
    val perHour: Int
)

class ToolRateLimiter {
    private val callTimestamps = ConcurrentHashMap<String, MutableList<Long>>()
    private val concurrentCounts = ConcurrentHashMap<String, Int>()
    private val lock = Any()

    private val toolRateLimits = mapOf(
        "web_search" to RateLimit(perMinute = 10, perHour = 50),
        "send_sms" to RateLimit(perMinute = 5, perHour = 20),
        "place_call" to RateLimit(perMinute = 2, perHour = 10),
        "shell" to RateLimit(perMinute = 10, perHour = 50),
        "generate_image" to RateLimit(perMinute = 5, perHour = 20)
    )

    private val defaultRateLimit = RateLimit(perMinute = 30, perHour = 200)

    private val maxConcurrent = 5

    fun tryAcquire(toolName: String): Boolean = synchronized(lock) {
        val now = System.currentTimeMillis()
        val limit = toolRateLimits[toolName] ?: defaultRateLimit
        val timestamps = callTimestamps.getOrPut(toolName) { mutableListOf() }
        pruneOldEntriesLocked(timestamps, now)

        if (timestamps.size >= limit.perHour) return@synchronized false

        val oneMinuteAgo = now - 60_000L
        val recentCount = timestamps.count { it >= oneMinuteAgo }
        if (recentCount >= limit.perMinute) return@synchronized false

        val currentConcurrent = concurrentCounts.getOrDefault(toolName, 0)
        if (currentConcurrent >= maxConcurrent) return@synchronized false

        timestamps.add(now)
        concurrentCounts[toolName] = currentConcurrent + 1
        true
    }

    fun checkLimit(toolName: String): Boolean = synchronized(lock) {
        val now = System.currentTimeMillis()
        val limit = toolRateLimits[toolName] ?: defaultRateLimit
        val timestamps = callTimestamps.getOrPut(toolName) { mutableListOf() }
        pruneOldEntriesLocked(timestamps, now)

        if (timestamps.size >= limit.perHour) return@synchronized false

        val oneMinuteAgo = now - 60_000L
        val recentCount = timestamps.count { it >= oneMinuteAgo }
        if (recentCount >= limit.perMinute) return@synchronized false

        concurrentCounts.getOrDefault(toolName, 0) < maxConcurrent
    }

    fun markStarted(toolName: String) = synchronized(lock) {
        val now = System.currentTimeMillis()
        val timestamps = callTimestamps.getOrPut(toolName) { mutableListOf() }
        pruneOldEntriesLocked(timestamps, now)
        timestamps.add(now)
        concurrentCounts[toolName] = concurrentCounts.getOrDefault(toolName, 0) + 1
    }

    fun markCompleted(toolName: String) = synchronized(lock) {
        val updated = concurrentCounts.getOrDefault(toolName, 0) - 1
        if (updated <= 0) {
            concurrentCounts.remove(toolName)
        } else {
            concurrentCounts[toolName] = updated
        }
    }

    fun getRemainingCalls(toolName: String): Pair<Int, Int> = synchronized(lock) {
        val now = System.currentTimeMillis()
        val limit = toolRateLimits[toolName] ?: defaultRateLimit
        val timestamps = callTimestamps[toolName] ?: return@synchronized Pair(limit.perMinute, limit.perHour)

        pruneOldEntriesLocked(timestamps, now)

        val oneHourAgo = now - 3_600_000L
        val oneMinuteAgo = now - 60_000L

        val hourCount = timestamps.count { it >= oneHourAgo }
        val minuteCount = timestamps.count { it >= oneMinuteAgo }

        Pair(
            (limit.perMinute - minuteCount).coerceAtLeast(0),
            (limit.perHour - hourCount).coerceAtLeast(0)
        )
    }

    fun cleanup() = synchronized(lock) {
        val now = System.currentTimeMillis()
        val emptyKeys = mutableListOf<String>()
        callTimestamps.forEach { (toolName, timestamps) ->
            pruneOldEntriesLocked(timestamps, now)
            if (timestamps.isEmpty()) {
                emptyKeys.add(toolName)
            }
        }
        emptyKeys.forEach(callTimestamps::remove)
    }

    fun reset() = synchronized(lock) {
        callTimestamps.clear()
        concurrentCounts.clear()
    }

    private fun pruneOldEntriesLocked(timestamps: MutableList<Long>, now: Long) {
        val oneHourAgo = now - 3_600_000L
        timestamps.removeAll { it < oneHourAgo }
    }
}
