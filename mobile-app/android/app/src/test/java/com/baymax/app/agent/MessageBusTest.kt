package com.baymax.app.agent

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.yield
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList

@OptIn(ExperimentalCoroutinesApi::class)
class MessageBusTest {

    @Test
    fun `BusMessage subtypes have correct defaults`() {
        val user = BusMessage.UserMessage(text = "hi")
        assertEquals(MessagePriority.NORMAL, user.priority)
        assertTrue(user.timestamp > 0)
        assertTrue(user.imageAttachments.isEmpty())

        val agent = BusMessage.AgentMessage(text = "hello")
        assertFalse(agent.isStreaming)
        assertFalse(agent.isComplete)

        val tool = BusMessage.ToolResult(toolName = "calc", result = "42", success = true)
        assertEquals(MessagePriority.NORMAL, tool.priority)

        val trigger = BusMessage.TriggerEvent(trigger = "sms")
        assertEquals(MessagePriority.URGENT, trigger.priority)
    }

    @Test
    fun `SystemEvent has correct type`() {
        val event = BusMessage.SystemEvent(type = "network_changed", data = mapOf("state" to "wifi"))
        assertEquals("network_changed", event.type)
        assertEquals(MessagePriority.NORMAL, event.priority)
        assertEquals("wifi", event.data["state"])
    }

    @Test
    fun `UserMessage supports image attachments`() {
        val msg = BusMessage.UserMessage(
            text = "look at this",
            imageAttachments = listOf("/path/img1.jpg", "/path/img2.jpg")
        )
        assertEquals(2, msg.imageAttachments.size)
    }

    @Test
    fun `AgentMessage streaming state`() {
        val streaming = BusMessage.AgentMessage(text = "chunk", isStreaming = true, isComplete = false)
        assertTrue(streaming.isStreaming)
        assertFalse(streaming.isComplete)

        val complete = BusMessage.AgentMessage(text = "done", isStreaming = false, isComplete = true)
        assertFalse(complete.isStreaming)
        assertTrue(complete.isComplete)
    }

    @Test
    fun `MessageBus routes normal and urgent messages without dropping`() = runTest {
        val bus = MessageBus()

        val subscribed = CompletableDeferred<Unit>()
        val normalDeferred = async {
            val first = async { bus.messages.first() }
            subscribed.complete(Unit)
            first.await()
        }
        val urgentDeferred = async { bus.urgentMessages.first() }

        subscribed.await()
        // Make sure both `first()` collectors are actually subscribed before publishing.
        advanceUntilIdle()

        val normal = BusMessage.UserMessage(text = "hello")
        val urgent = BusMessage.TriggerEvent(trigger = "alarm")

        bus.publish(normal)
        bus.publish(urgent)

        assertEquals(normal, normalDeferred.await())
        assertEquals(urgent, urgentDeferred.await())
    }

    @Test
    fun `urgent messages fan out to every subscriber`() = runTest {
        val bus = MessageBus()

        val subA = CopyOnWriteArrayList<BusMessage>()
        val subB = CopyOnWriteArrayList<BusMessage>()
        val subC = CopyOnWriteArrayList<BusMessage>()

        val jobA = launch { bus.urgentMessages.collect { subA += it } }
        val jobB = launch { bus.urgentMessages.collect { subB += it } }
        val jobC = launch { bus.urgentMessages.collect { subC += it } }

        // Wait for all collectors to subscribe.
        advanceUntilIdle()
        yield()

        val evt = BusMessage.SystemEvent(
            type = "tool_approval_required",
            data = mapOf("tool" to "maps"),
            priority = MessagePriority.URGENT
        )
        bus.publish(evt)
        advanceUntilIdle()

        assertEquals("subA missed the urgent event", listOf(evt), subA.toList())
        assertEquals("subB missed the urgent event", listOf(evt), subB.toList())
        assertEquals("subC missed the urgent event", listOf(evt), subC.toList())

        jobA.cancel(); jobB.cancel(); jobC.cancel()
    }

    @Test
    fun `normal messages fan out to every subscriber`() = runTest {
        val bus = MessageBus()

        val subA = CopyOnWriteArrayList<BusMessage>()
        val subB = CopyOnWriteArrayList<BusMessage>()
        val jobA = launch { bus.messages.collect { subA += it } }
        val jobB = launch { bus.messages.collect { subB += it } }
        advanceUntilIdle()
        yield()

        val m1 = BusMessage.AgentMessage(text = "one", sessionId = "s")
        val m2 = BusMessage.AgentMessage(text = "two", sessionId = "s", isComplete = true)
        bus.publish(m1)
        bus.publish(m2)
        advanceUntilIdle()

        assertEquals(listOf(m1, m2), subA.toList())
        assertEquals(listOf(m1, m2), subB.toList())

        jobA.cancel(); jobB.cancel()
    }

    /**
     * Regression for review C2: with replay=16 on the SharedFlow, a subscriber
     * that attaches AFTER the publish still observes the recent message. The
     * previous SharedFlow(replay=0) implementation silently dropped it.
     */
    @Test
    fun `approval-style event emitted before subscriber sees replay`() = runTest {
        val bus = MessageBus()

        val earlyEvent = BusMessage.SystemEvent(
            type = "tool_approval_required",
            data = mapOf("tool" to "send_sms", "session_id" to "s1"),
            priority = MessagePriority.NORMAL
        )

        // Publish BEFORE anyone subscribes. With replay=16 this must still be
        // observable on the next collect.
        bus.publish(earlyEvent)
        advanceUntilIdle()

        val collected = async { bus.messages.take(1).toList() }
        advanceUntilIdle()

        assertEquals(listOf(earlyEvent), collected.await())
    }
}
