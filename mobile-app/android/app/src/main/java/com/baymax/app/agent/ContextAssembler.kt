package com.baymax.app.agent

import android.util.Log
import com.baymax.app.memory.MemoryManager
import com.baymax.app.providers.TokenCounter

/**
 * Structured context assembly with token budgeting.
 *
 * Replaces the old `session.getContextMessages(systemPrompt)` which
 * blindly took the last 40 messages regardless of token budget.
 *
 * Budget allocation (from highest to lowest priority):
 * ```
 * ┌──────────────────────────────────────┐
 * │ System prompt + persona              │  ~500 tokens (fixed)
 * │ Core memory (user facts/prefs)       │  ~200 tokens (from Tier 3)
 * │ Session summary (if compacted)       │  ~300 tokens (from episodic)
 * │ Relevant memories (semantic search)  │  ~200 tokens (from Tier 5)
 * │ Active task context (plan state)     │  ~100 tokens (if in plan)
 * │ Recent messages (newest-first fill)  │  remaining budget
 * │ [reserved for generation]            │  maxGenTokens
 * └──────────────────────────────────────┘
 * ```
 */
class ContextAssembler {
    private val tokenCounter = TokenCounter
    companion object {
        private const val TAG = "ContextAssembler"
        // Minimum recent messages to always include (even if over budget)
        private const val MIN_RECENT_MESSAGES = 4
        // Maximum tokens for core memory block
        private const val MAX_CORE_MEMORY_TOKENS = 300
        // Maximum tokens for relevant memories block
        private const val MAX_RELEVANT_MEMORY_TOKENS = 250
        // Maximum tokens for session summary
        private const val MAX_SUMMARY_TOKENS = 400
        // Maximum tokens for active task context
        private const val MAX_TASK_CONTEXT_TOKENS = 150
    }

    data class AssembledContext(
        val messages: List<Message>,
        val totalTokens: Int,
        val recentMessageCount: Int,
        val hasCorememory: Boolean,
        val hasSummary: Boolean,
        val hasRelevantMemories: Boolean,
        val hasTaskContext: Boolean
    )

    /**
     * Assemble context for an LLM call, respecting the token budget.
     *
     * @param session Current session with message history
     * @param systemPrompt Base system prompt (persona, instructions)
     * @param contextBudget Total context window size in tokens
     * @param maxGenTokens Tokens reserved for generation
     * @param coreMemoryBlock Pre-built core memory string (user facts/preferences)
     * @param relevantMemoriesBlock Pre-built relevant memories string
     * @param sessionSummary Summary of compacted older messages (if any)
     * @param activeTaskContext Current plan step description (if in multi-step plan)
     */
    fun assemble(
        session: BaymaxSession,
        systemPrompt: String,
        contextBudget: Int = 65536,
        maxGenTokens: Int = 8192,
        coreMemoryBlock: String = "",
        relevantMemoriesBlock: String = "",
        sessionSummary: String = "",
        activeTaskContext: String = ""
    ): AssembledContext {
        val availableTokens = contextBudget - maxGenTokens
        if (availableTokens <= 0) {
            Log.w(TAG, "No available tokens after reserving $maxGenTokens for generation")
            return buildMinimalContext(session, systemPrompt)
        }

        var usedTokens = 0
        val resultMessages = mutableListOf<Message>()

        // 1. System prompt (always included)
        val fullSystemPrompt = buildSystemBlock(
            systemPrompt, coreMemoryBlock, relevantMemoriesBlock,
            sessionSummary, activeTaskContext
        )
        val systemTokens = tokenCounter.count(fullSystemPrompt)
        resultMessages.add(Message(role = "system", content = fullSystemPrompt, tokenCount = systemTokens))
        usedTokens += systemTokens

        // 2. Fill recent messages from newest to oldest
        val sessionMessages = session.messages.filter { it.role != "system" }
        val recentMessages = mutableListOf<Message>()
        var recentTokens = 0

        for (msg in sessionMessages.reversed()) {
            val msgTokens = if (msg.tokenCount > 0) msg.tokenCount else tokenCounter.count(msg.content)
            if (usedTokens + recentTokens + msgTokens > availableTokens && recentMessages.size >= MIN_RECENT_MESSAGES) {
                break // Budget exhausted, but we have minimum messages
            }
            recentMessages.add(msg.copy(tokenCount = msgTokens))
            recentTokens += msgTokens
        }

        // Add in chronological order
        recentMessages.reverse()
        resultMessages.addAll(recentMessages)
        usedTokens += recentTokens

        Log.d(TAG, "Assembled context: ${resultMessages.size} messages, ~$usedTokens tokens " +
                "(budget=$availableTokens, recent=${recentMessages.size}/${sessionMessages.size})")

        return AssembledContext(
            messages = resultMessages,
            totalTokens = usedTokens,
            recentMessageCount = recentMessages.size,
            hasCorememory = coreMemoryBlock.isNotBlank(),
            hasSummary = sessionSummary.isNotBlank(),
            hasRelevantMemories = relevantMemoriesBlock.isNotBlank(),
            hasTaskContext = activeTaskContext.isNotBlank()
        )
    }

    private fun buildSystemBlock(
        systemPrompt: String,
        coreMemory: String,
        relevantMemories: String,
        sessionSummary: String,
        taskContext: String
    ): String {
        val sb = StringBuilder(systemPrompt)

        if (coreMemory.isNotBlank()) {
            val trimmed = truncateToTokens(coreMemory, MAX_CORE_MEMORY_TOKENS)
            sb.append("\n\n<core_memory>\n").append(trimmed).append("\n</core_memory>")
        }

        if (sessionSummary.isNotBlank()) {
            val trimmed = truncateToTokens(sessionSummary, MAX_SUMMARY_TOKENS)
            sb.append("\n\n<session_summary>\n").append(trimmed).append("\n</session_summary>")
        }

        if (relevantMemories.isNotBlank()) {
            val trimmed = truncateToTokens(relevantMemories, MAX_RELEVANT_MEMORY_TOKENS)
            sb.append("\n\n<relevant_memories>\n").append(trimmed).append("\n</relevant_memories>")
        }

        if (taskContext.isNotBlank()) {
            val trimmed = truncateToTokens(taskContext, MAX_TASK_CONTEXT_TOKENS)
            sb.append("\n\n<active_task>\n").append(trimmed).append("\n</active_task>")
        }

        return sb.toString()
    }

    private fun truncateToTokens(text: String, maxTokens: Int): String {
        val tokens = tokenCounter.count(text)
        if (tokens <= maxTokens) return text
        // Approximate: cut proportionally
        val ratio = maxTokens.toFloat() / tokens
        val charLimit = (text.length * ratio).toInt().coerceAtLeast(10)
        return text.take(charLimit) + "..."
    }

    private fun buildMinimalContext(session: BaymaxSession, systemPrompt: String): AssembledContext {
        val messages = mutableListOf(Message(role = "system", content = systemPrompt))
        messages.addAll(session.messages.takeLast(MIN_RECENT_MESSAGES))
        return AssembledContext(
            messages = messages,
            totalTokens = messages.sumOf { tokenCounter.count(it.content) },
            recentMessageCount = messages.size - 1,
            hasCorememory = false,
            hasSummary = false,
            hasRelevantMemories = false,
            hasTaskContext = false
        )
    }
}
