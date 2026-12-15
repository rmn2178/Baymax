package com.baymax.app.agent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test
import com.baymax.app.providers.TokenCounter
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class BaymaxOrchestratorConcurrencyTest {

    @Test
    fun `getOrCreateDefaultSession returns same session under concurrent access`() {
        val orchestrator = BaymaxOrchestrator(MessageBus(), BaymaxConfig())
        val executor = Executors.newFixedThreadPool(16)
        val ready = CountDownLatch(16)
        val start = CountDownLatch(1)
        val done = CountDownLatch(16)
        val sessionIds = Collections.synchronizedSet(mutableSetOf<String>())

        repeat(16) {
            executor.execute {
                ready.countDown()
                start.await(2, TimeUnit.SECONDS)
                sessionIds += orchestrator.getOrCreateDefaultSession().id
                done.countDown()
            }
        }

        assertTrue(ready.await(2, TimeUnit.SECONDS))
        start.countDown()
        assertTrue(done.await(2, TimeUnit.SECONDS))
        executor.shutdownNow()

        assertEquals(1, sessionIds.size)
        assertEquals(1, orchestrator.activeSessionCountForTest())
    }

    @Test
    fun `startNewConversation retires the old default session so prior messages are not leaked`() {
        val orchestrator = BaymaxOrchestrator(MessageBus(), BaymaxConfig())

        val first = orchestrator.getOrCreateDefaultSession()
        val hello = "hi there, I like cats"
        first.addMessage(Message(role = "user", content = hello, tokenCount = TokenCounter.count(hello)))
        assertEquals(1, first.messages.size)

        val newId = orchestrator.startNewConversation()

        // Brand-new session id
        assertNotEquals(first.id, newId)

        // The retired session is closed and dropped from the active map,
        // so resolveSessionId(oldId) falls back to the new default.
        assertEquals(SessionState.CLOSED, first.state.value)
        assertEquals(newId, orchestrator.resolveSessionId(first.id))

        // Default session is now the fresh one, with zero messages. This is
        // the exact path that handleMessage() hits for a null-session send,
        // so a new chat can never inherit the previous transcript.
        val fresh = orchestrator.getOrCreateDefaultSession()
        assertEquals(newId, fresh.id)
        assertEquals(0, fresh.messages.size)
    }

    @Test
    fun `startNewConversation is idempotent and each call yields a fresh default`() {
        val orchestrator = BaymaxOrchestrator(MessageBus(), BaymaxConfig())
        val a = orchestrator.startNewConversation()
        val b = orchestrator.startNewConversation()
        assertNotEquals(a, b)
        // Only the latest default is kept active; the retired one is closed.
        assertEquals(1, orchestrator.activeSessionCountForTest())
        assertEquals(b, orchestrator.getOrCreateDefaultSession().id)
    }

    @Test
    fun `currentMaxIterations follows config and enforces minimum of one`() {
        val config = BaymaxConfig()
        val orchestrator = BaymaxOrchestrator(MessageBus(), config)

        assertEquals(20, orchestrator.currentMaxIterations())
        assertTrue(orchestrator.buildIterationLimitMessage().contains("20 tool calls"))

        config.update { copy(maxReActIterations = 3) }
        assertEquals(3, orchestrator.currentMaxIterations())
        assertTrue(orchestrator.buildIterationLimitMessage().contains("3 tool calls"))

        config.update { copy(maxReActIterations = 0) }
        assertEquals(1, orchestrator.currentMaxIterations())
        assertTrue(orchestrator.buildIterationLimitMessage().contains("1 tool calls"))
    }
}
