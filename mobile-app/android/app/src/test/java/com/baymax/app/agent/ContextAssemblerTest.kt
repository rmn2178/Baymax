package com.baymax.app.agent

import org.junit.Assert.*
import org.junit.Test

class ContextAssemblerTest {

    private val assembler = ContextAssembler()

    private fun makeSession(messageCount: Int): BaymaxSession {
        val session = BaymaxSession(type = SessionType.CHAT)
        for (i in 0 until messageCount) {
            val role = if (i % 2 == 0) "user" else "assistant"
            session.addMessage(Message(role = role, content = "Message $i " + "x".repeat(50), tokenCount = 20))
        }
        return session
    }

    @Test
    fun `assemble includes system prompt`() {
        val session = makeSession(4)
        val result = assembler.assemble(session, "You are Baymax.", contextBudget = 10000, maxGenTokens = 2000)
        assertTrue(result.messages.isNotEmpty())
        assertEquals("system", result.messages[0].role)
        assertTrue(result.messages[0].content.contains("You are Baymax"))
    }

    @Test
    fun `assemble respects token budget`() {
        val session = makeSession(100)
        val result = assembler.assemble(session, "System prompt", contextBudget = 500, maxGenTokens = 100)
        // Should not include all 100 messages — budget is only 400 tokens
        assertTrue(result.recentMessageCount < 100)
        assertTrue(result.totalTokens <= 500)
    }

    @Test
    fun `assemble always includes minimum messages`() {
        val session = makeSession(10)
        // Very tiny budget — should still include MIN_RECENT_MESSAGES
        val result = assembler.assemble(session, "System", contextBudget = 50, maxGenTokens = 10)
        assertTrue(result.recentMessageCount >= 4) // MIN_RECENT_MESSAGES = 4
    }

    @Test
    fun `assemble includes core memory block`() {
        val session = makeSession(4)
        val result = assembler.assemble(
            session, "System", contextBudget = 10000, maxGenTokens = 2000,
            coreMemoryBlock = "User name: Alex\nLocation: Berlin"
        )
        assertTrue(result.hasCorememory)
        assertTrue(result.messages[0].content.contains("<core_memory>"))
        assertTrue(result.messages[0].content.contains("Alex"))
    }

    @Test
    fun `assemble includes session summary`() {
        val session = makeSession(4)
        val result = assembler.assemble(
            session, "System", contextBudget = 10000, maxGenTokens = 2000,
            sessionSummary = "Previously discussed weather in Berlin"
        )
        assertTrue(result.hasSummary)
        assertTrue(result.messages[0].content.contains("<session_summary>"))
    }

    @Test
    fun `assemble includes relevant memories`() {
        val session = makeSession(4)
        val result = assembler.assemble(
            session, "System", contextBudget = 10000, maxGenTokens = 2000,
            relevantMemoriesBlock = "User prefers concise answers"
        )
        assertTrue(result.hasRelevantMemories)
        assertTrue(result.messages[0].content.contains("<relevant_memories>"))
    }

    @Test
    fun `assemble includes active task context`() {
        val session = makeSession(4)
        val result = assembler.assemble(
            session, "System", contextBudget = 10000, maxGenTokens = 2000,
            activeTaskContext = "Step 2 of 3: Fetch weather data"
        )
        assertTrue(result.hasTaskContext)
        assertTrue(result.messages[0].content.contains("<active_task>"))
    }

    @Test
    fun `assemble fills messages newest-first`() {
        val session = makeSession(10)
        val result = assembler.assemble(session, "System", contextBudget = 300, maxGenTokens = 50)
        // The last messages should be included, not the first ones
        val lastMsg = result.messages.last()
        assertTrue(lastMsg.content.contains("Message 9"))
    }

    @Test
    fun `assemble handles empty session`() {
        val session = BaymaxSession(type = SessionType.CHAT)
        val result = assembler.assemble(session, "System", contextBudget = 10000, maxGenTokens = 2000)
        assertEquals(1, result.messages.size) // Only system message
        assertEquals(0, result.recentMessageCount)
    }

    @Test
    fun `assemble handles zero available budget gracefully`() {
        val session = makeSession(5)
        val result = assembler.assemble(session, "System", contextBudget = 100, maxGenTokens = 200)
        // Budget is negative, should return minimal context
        assertTrue(result.messages.isNotEmpty())
    }
}
