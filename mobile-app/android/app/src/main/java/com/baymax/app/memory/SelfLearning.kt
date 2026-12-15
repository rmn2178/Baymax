package com.baymax.app.memory

import android.util.Log

/**
 * Self-learning memory system.
 *
 * Extracts and persists knowledge from conversations without LLM calls:
 *   - Session retrospective: summarize what happened
 *   - Mistake journal: record tool failures and user corrections
 *   - Skill cache: save successful task recipes
 *   - Preference tracker: learn communication style
 *   - Knowledge base: cache tool results
 */
class SelfLearning(private val memoryManager: MemoryManager) {

    companion object {
        private const val TAG = "SelfLearning"
        private const val MISTAKE_PREFIX = "mistake_"
        private const val SKILL_PREFIX = "skill_"
        private const val KB_PREFIX = "kb_"
        private const val PREF_PREFIX = "pref_"
    }

    // ================================================================
    //  Mistake Journal
    // ================================================================

    data class MistakeEntry(
        val tool: String,
        val error: String,
        val context: String,
        val timestamp: Long = System.currentTimeMillis()
    )

    // Error patterns that are config-dependent or transient — not learnable
    private val TRANSIENT_ERROR_PATTERNS = listOf(
        "not configured", "no.*token", "no.*api.?key", "not installed",
        "not found", "timed out", "timeout", "network", "connection"
    ).map { Regex(it, RegexOption.IGNORE_CASE) }

    /**
     * Record a tool failure for future reference.
     * Next time the same tool is called, the agent can check for known issues.
     * Skips config-dependent and transient errors.
     */
    suspend fun recordMistake(tool: String, args: String, error: String) {
        // Skip transient/config errors — they're not learnable
        if (TRANSIENT_ERROR_PATTERNS.any { it.containsMatchIn(error) }) {
            Log.d(TAG, "Skipping transient mistake for $tool: ${error.take(60)}")
            return
        }

        try {
            val key = "${MISTAKE_PREFIX}${tool}_${error.hashCode().toUInt()}"
            val value = "Tool '$tool' failed: $error (args: ${args.take(100)})"
            memoryManager.addFact(key, value, "mistake", "short_term", 0.7f)
            Log.d(TAG, "Recorded mistake: $key")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to record mistake: ${e.message}")
        }
    }

    /**
     * Check if there are known issues with a tool before calling it.
     */
    suspend fun getKnownIssues(tool: String): List<String> {
        return try {
            memoryManager.getRelevantFacts("$MISTAKE_PREFIX$tool", limit = 5)
                .filter { it.key.startsWith(MISTAKE_PREFIX) && it.key.contains(tool) }
                .map { it.value }
        } catch (_: Exception) { emptyList() }
    }

    // ================================================================
    //  Skill Cache
    // ================================================================

    data class SkillRecipe(
        val taskDescription: String,
        val steps: List<String>,
        val toolsUsed: List<String>,
        val outcome: String
    )

    /**
     * Save a successful task completion as a skill recipe.
     */
    suspend fun saveSkill(taskDescription: String, steps: List<String>, tools: List<String>, outcome: String) {
        try {
            val key = "${SKILL_PREFIX}${taskDescription.take(50).hashCode().toUInt()}"
            val value = buildString {
                appendLine("Task: $taskDescription")
                appendLine("Steps: ${steps.joinToString(" → ")}")
                appendLine("Tools: ${tools.joinToString(", ")}")
                appendLine("Outcome: $outcome")
            }
            memoryManager.addFact(key, value, "skill", "long_term", 0.8f)
            Log.d(TAG, "Saved skill: ${taskDescription.take(50)}")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to save skill: ${e.message}")
        }
    }

    /**
     * Search for similar skills before planning a new task.
     */
    suspend fun findSimilarSkills(taskDescription: String): List<String> {
        return try {
            // Use the embedding service for semantic search if available
            val results = memoryManager.embeddingService.searchSimilar(taskDescription, limit = 3)
            results.filter { it.id.startsWith(SKILL_PREFIX) }.map { it.content }
        } catch (_: Exception) {
            // Fallback to keyword search
            memoryManager.getRelevantFacts(taskDescription, limit = 3)
                .filter { it.key.startsWith(SKILL_PREFIX) }
                .map { it.value }
        }
    }

    // ================================================================
    //  Knowledge Base (tool result caching)
    // ================================================================

    // Tools whose results are not worth caching (side-effects, ephemeral, or meta)
    private val NON_CACHEABLE_TOOLS = setOf(
        "manage_memory", "list_apps", "fire_intent", "launch_app", "open_settings",
        "process_list", "take_screenshot", "clipboard", "set_reminder", "set_alarm",
        "music_control", "volume_control", "clear_app_data", "uninstall_app",
        "install_app", "download_file", "send_notification"
    )

    /**
     * Cache a tool result for reuse. TTL varies by tool type.
     * Skips tools whose results are ephemeral or side-effect-only.
     * Skips empty results.
     */
    suspend fun cacheToolResult(tool: String, query: String, result: String) {
        // Don't cache empty results or non-cacheable tools
        if (result.isBlank()) return
        if (tool in NON_CACHEABLE_TOOLS) return

        try {
            val key = "${KB_PREFIX}${tool}_${query.take(60).hashCode().toUInt()}"
            val value = result.take(500)  // Keep results concise
            val importance = getTtlImportance(tool)
            memoryManager.addFact(key, value, "knowledge", "short_term", importance)
            Log.d(TAG, "Cached tool result: $tool/${query.take(30)}")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to cache tool result: ${e.message}")
        }
    }

    /**
     * Check if we have a cached result for this tool call.
     */
    suspend fun getCachedResult(tool: String, query: String): String? {
        return try {
            val key = "${KB_PREFIX}${tool}_${query.take(60).hashCode().toUInt()}"
            val fact = memoryManager.getFactByKey(key)
            if (fact != null) {
                Log.d(TAG, "Cache hit for $tool/${query.take(30)}")
                fact.value
            } else null
        } catch (_: Exception) { null }
    }

    private fun getTtlImportance(tool: String): Float {
        // Higher importance = longer TTL in memory promotion logic
        return when (tool) {
            "get_contacts", "calendar", "list_apps" -> 0.4f  // Changes slowly
            "system_info", "battery_info", "network_info" -> 0.2f  // Changes often
            "web_search", "web_fetch" -> 0.3f  // Moderate TTL
            else -> 0.3f
        }
    }

    // ================================================================
    //  Preference Tracker
    // ================================================================

    /**
     * Track user preferences from conversation patterns.
     * Called after each user message — lightweight heuristics only.
     */
    suspend fun trackPreferences(userMessage: String, assistantResponse: String) {
        try {
            val userLen = userMessage.length
            val assistantLen = assistantResponse.length

            // Verbosity preference
            if (userLen < 20 && assistantLen > 500) {
                // User sends short messages but gets long responses — might prefer concise
                incrementPreferenceScore("concise_responses")
            }

            // Detail request detection
            val wantsMore = userMessage.lowercase().let {
                it.contains("more detail") || it.contains("elaborate") ||
                it.contains("explain more") || it.contains("tell me more")
            }
            if (wantsMore) {
                incrementPreferenceScore("detailed_responses")
            }

            // Language detection (simple)
            val hasNonLatin = userMessage.any { it.code > 127 }
            if (hasNonLatin) {
                incrementPreferenceScore("multilingual")
            }

        } catch (e: Exception) {
            Log.w(TAG, "Preference tracking failed: ${e.message}")
        }
    }

    private suspend fun incrementPreferenceScore(preference: String) {
        val key = "${PREF_PREFIX}$preference"
        val existing = memoryManager.getFactByKey(key)
        val currentCount = existing?.value?.toIntOrNull() ?: 0
        memoryManager.addFact(key, (currentCount + 1).toString(), "preference", "long_term", 0.5f)
    }

    // ================================================================
    //  Session Retrospective
    // ================================================================

    /**
     * Generate a structured session retrospective when the session ends.
     * Called when app goes to background or session is explicitly closed.
     */
    suspend fun generateRetrospective(
        sessionId: String,
        messages: List<com.baymax.app.agent.Message>,
        toolCallCount: Int,
        errorCount: Int
    ) {
        if (messages.size < 3) return // Not enough to retrospect

        try {
            val userMessages = messages.filter { it.role == "user" }
            val assistantMessages = messages.filter { it.role == "assistant" && it.toolCallId == null }

            val summary = buildString {
                appendLine("Session retrospective ($sessionId):")
                appendLine("- ${userMessages.size} user messages, ${assistantMessages.size} responses")
                appendLine("- $toolCallCount tool calls, $errorCount errors")

                // Key topics (most common words from user messages)
                val words = userMessages.flatMap { it.content.lowercase().split(Regex("\\W+")) }
                    .filter { it.length > 3 }
                    .groupBy { it }
                    .mapValues { it.value.size }
                    .entries
                    .sortedByDescending { it.value }
                    .take(5)
                    .map { it.key }
                if (words.isNotEmpty()) {
                    appendLine("- Key topics: ${words.joinToString(", ")}")
                }

                // Last user intent
                userMessages.lastOrNull()?.let {
                    appendLine("- Last request: ${it.content.take(100)}")
                }
            }

            memoryManager.addEpisode(sessionId, summary, "neutral", "retrospective")
            Log.i(TAG, "Session retrospective saved for $sessionId")
        } catch (e: Exception) {
            Log.w(TAG, "Retrospective failed: ${e.message}")
        }
    }
}
