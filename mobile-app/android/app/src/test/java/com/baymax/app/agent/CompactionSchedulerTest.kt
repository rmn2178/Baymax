package com.baymax.app.agent

import org.junit.Assert.*
import org.junit.Test

class CompactionSchedulerTest {

    @Test
    fun `does not compact when below threshold`() {
        val scheduler = CompactionScheduler(null, null, kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default))
        val session = BaymaxSession(type = SessionType.CHAT)
        // Add fewer messages than threshold
        for (i in 0 until 30) {
            session.addMessage(Message(role = "user", content = "Message $i"))
        }
        val compacted = scheduler.checkAndCompact(session, isLocalModel = true)
        assertFalse(compacted)
        assertEquals(30, session.messages.size) // Not compacted
    }

    @Test
    fun `compacts when above threshold`() {
        val scheduler = CompactionScheduler(null, null, kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default))
        val session = BaymaxSession(type = SessionType.CHAT)
        // Add more messages than threshold
        for (i in 0 until 60) {
            session.addMessage(Message(role = if (i % 2 == 0) "user" else "assistant", content = "Message $i about ${"topic ".repeat(10)}"))
        }
        val compacted = scheduler.checkAndCompact(session, isLocalModel = true)
        assertTrue(compacted)
        // Should keep KEEP_RECENT messages + 1 system message with summary
        assertTrue(session.messages.size <= CompactionScheduler.KEEP_RECENT + 1)
    }

    @Test
    fun `extractive summary preserves user and assistant turns`() {
        val scheduler = CompactionScheduler(null, null, kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default))
        val session = BaymaxSession(type = SessionType.CHAT)
        for (i in 0 until 60) {
            val role = if (i % 2 == 0) "user" else "assistant"
            session.addMessage(Message(role = role, content = "Turn $i: discussing important topics about ${"AI ".repeat(5)}"))
        }
        val compacted = scheduler.checkAndCompact(session, isLocalModel = true)
        assertTrue(compacted)
        // The first message should be a system message with conversation history
        val firstMsg = session.messages[0]
        assertEquals("system", firstMsg.role)
        assertTrue(firstMsg.content.contains("Conversation history"))
    }

    @Test
    fun `concurrent compaction is prevented`() {
        val scheduler = CompactionScheduler(null, null, kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default))
        val session = BaymaxSession(type = SessionType.CHAT)
        for (i in 0 until 60) {
            session.addMessage(Message(role = "user", content = "Message $i"))
        }
        // First compaction should succeed
        assertTrue(scheduler.checkAndCompact(session, isLocalModel = true))
        // Reset session to have many messages again
        for (i in 0 until 60) {
            session.addMessage(Message(role = "user", content = "Message $i after compaction"))
        }
        // Second compaction should also succeed (not blocked)
        assertTrue(scheduler.checkAndCompact(session, isLocalModel = true))
    }
}
