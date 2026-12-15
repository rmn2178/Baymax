package com.baymax.app.agent

import android.util.Log
import com.baymax.app.memory.ContextCompactor
import com.baymax.app.memory.MemoryManager
import com.baymax.app.providers.ProviderRouter
import kotlinx.coroutines.*
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Non-blocking compaction scheduler.
 *
 * Instead of calling `router.chat()` synchronously in the inference path,
 * this scheduler:
 *   1. Immediately applies an extractive (no-LLM) summary
 *   2. Queues an async LLM refinement for when the model is idle
 *   3. Extracts facts from compacted messages in the background
 *
 * For local models, step 2 is skipped entirely (local serial queue is
 * single-threaded and any LLM call would block user messages).
 */
class CompactionScheduler(
    private val memoryManager: MemoryManager?,
    private val providerRouter: ProviderRouter?,
    private val scope: CoroutineScope
) {
    companion object {
        private const val TAG = "CompactionScheduler"
        const val COMPACTION_THRESHOLD = 50  // messages
        const val KEEP_RECENT = 20          // messages to keep verbatim
    }

    private val isCompacting = AtomicBoolean(false)
    private val pendingRefinements = mutableListOf<PendingRefinement>()

    data class PendingRefinement(
        val sessionId: String,
        val extractiveSummary: String,
        val originalMessages: List<Message>
    )

    /**
     * Check if session needs compaction and perform immediate extractive compaction.
     * Returns true if compaction was performed.
     */
    fun checkAndCompact(session: BaymaxSession, isLocalModel: Boolean): Boolean {
        if (session.messages.size <= COMPACTION_THRESHOLD) return false
        if (!isCompacting.compareAndSet(false, true)) return false // Already running

        return try {
            performExtractiveCompaction(session, isLocalModel)
            true
        } finally {
            isCompacting.set(false)
        }
    }

    /**
     * Immediate extractive compaction — no LLM call, runs in microseconds.
     */
    private fun performExtractiveCompaction(session: BaymaxSession, isLocalModel: Boolean) {
        val messages = session.messages
        if (messages.size <= KEEP_RECENT) return

        val toCompact = messages.dropLast(KEEP_RECENT)
        if (toCompact.isEmpty()) return

        Log.i(TAG, "Extractive compaction: ${messages.size} messages -> keep last $KEEP_RECENT")

        // Build extractive summary (fast, no LLM)
        val summary = buildExtractiveSummary(toCompact)

        // Apply immediately
        session.compactWith(summary, KEEP_RECENT)

        // Store episode
        scope.launch(Dispatchers.IO) {
            try {
                memoryManager?.addEpisode(session.id, summary, "neutral", "compaction")
            } catch (e: Exception) {
                Log.w(TAG, "Failed to store compaction episode: ${e.message}")
            }
        }

        // Extract facts from compacted messages (background, non-blocking)
        scope.launch(Dispatchers.IO) {
            extractFactsFromMessages(toCompact)
        }

        // Queue async LLM refinement for cloud models only
        if (!isLocalModel && providerRouter != null) {
            synchronized(pendingRefinements) {
                pendingRefinements.add(PendingRefinement(
                    sessionId = session.id,
                    extractiveSummary = summary,
                    originalMessages = toCompact.toList()
                ))
            }
            // Don't run refinement now — it will run when processIdleRefinements() is called
        }
    }

    /**
     * Build an extractive summary from messages without LLM.
     * Captures key user requests, assistant responses, and tool outcomes.
     */
    private fun buildExtractiveSummary(messages: List<Message>): String {
        val sb = StringBuilder()
        sb.appendLine("Conversation history (${messages.size} messages summarized):")

        // Group by conversation turns (user + assistant pairs)
        var turnCount = 0
        val maxTurns = 15  // Keep the most recent turns

        val turns = mutableListOf<Pair<String?, String?>>()
        var currentUser: String? = null
        var currentAssistant: String? = null

        for (msg in messages) {
            when (msg.role) {
                "user" -> {
                    if (currentUser != null || currentAssistant != null) {
                        turns.add(Pair(currentUser, currentAssistant))
                    }
                    currentUser = msg.content.take(150)
                    currentAssistant = null
                }
                "assistant" -> {
                    if (msg.toolCallId == null) {
                        currentAssistant = msg.content.take(150)
                    }
                }
                "tool" -> {
                    // Summarize tool result briefly
                    val toolSummary = msg.content.take(80)
                    if (currentAssistant != null) {
                        currentAssistant += " [Tool: $toolSummary]"
                    }
                }
            }
        }
        if (currentUser != null || currentAssistant != null) {
            turns.add(Pair(currentUser, currentAssistant))
        }

        // Take the last maxTurns turns
        for ((user, assistant) in turns.takeLast(maxTurns)) {
            turnCount++
            if (user != null) sb.appendLine("  User: $user")
            if (assistant != null) sb.appendLine("  Assistant: $assistant")
        }

        return sb.toString().trim()
    }

    /**
     * Extract persistent facts from compacted messages using heuristics (no LLM).
     * Detects: user corrections, stated preferences, names, locations.
     */
    private suspend fun extractFactsFromMessages(messages: List<Message>) {
        val mm = memoryManager ?: return

        for (msg in messages) {
            if (msg.role != "user") continue
            val text = msg.content.lowercase()

            // Detect corrections: "no, I meant...", "actually, ...", "I prefer..."
            val correctionPatterns = listOf(
                Regex("""(?:no|actually|i (?:meant|prefer|want|like|need))\s*[,:]?\s*(.{5,80})""", RegexOption.IGNORE_CASE)
            )
            for (pattern in correctionPatterns) {
                val match = pattern.find(text)
                if (match != null) {
                    val preference = match.groupValues.getOrElse(1) { match.value }.trim()
                    if (preference.length in 5..100) {
                        try {
                            mm.addFact(
                                key = "user_preference_${preference.hashCode().toUInt()}",
                                value = preference,
                                category = "preference",
                                tier = "short_term",
                                importance = 0.6f
                            )
                        } catch (_: Exception) {}
                    }
                }
            }

            // Detect "my name is...", "I'm ...", "I live in..."
            val nameMatch = Regex("""(?:my name is|i'm|i am|call me)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)""").find(msg.content)
            if (nameMatch != null) {
                try {
                    mm.addFact("user_name", nameMatch.groupValues[1], "fact", "long_term", 0.9f)
                } catch (_: Exception) {}
            }
        }
    }

    /**
     * Process pending LLM refinements when the model is idle.
     * Called by the orchestrator between user messages.
     */
    suspend fun processIdleRefinements(router: ProviderRouter, model: String) {
        val pending: List<PendingRefinement>
        synchronized(pendingRefinements) {
            if (pendingRefinements.isEmpty()) return
            pending = pendingRefinements.toList()
            pendingRefinements.clear()
        }

        for (refinement in pending) {
            try {
                val conversationText = refinement.originalMessages
                    .filter { it.role == "user" || (it.role == "assistant" && it.toolCallId == null) }
                    .takeLast(20)
                    .joinToString("\n") { "[${it.role}]: ${it.content.take(300)}" }

                val response = router.chat(
                    messages = listOf(
                        com.baymax.app.providers.ChatMessage(
                            role = "system",
                            content = "Summarize this conversation concisely. Preserve key facts, decisions, user preferences."
                        ),
                        com.baymax.app.providers.ChatMessage(
                            role = "user",
                            content = conversationText
                        )
                    ),
                    capability = com.baymax.app.providers.CapabilityType.TEXT_CHAT,
                    model = model,
                    temperature = 0.3
                )

                val refined = response.content?.trim()
                if (!refined.isNullOrBlank()) {
                    Log.i(TAG, "LLM refinement complete for session ${refinement.sessionId}")
                    // Store refined summary as a separate episode
                    memoryManager?.addEpisode(
                        refinement.sessionId, refined, "neutral", "llm_refined_compaction"
                    )
                }
            } catch (e: Exception) {
                Log.w(TAG, "LLM refinement failed: ${e.message}")
            }
        }
    }
}
