package com.baymax.app.agent

import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow

enum class MessagePriority { NORMAL, URGENT }

sealed class BusMessage {
    abstract val priority: MessagePriority
    abstract val timestamp: Long

    data class UserMessage(
        val text: String,
        val sessionId: String = "",
        /** File paths of images attached by the user (from gallery, camera, or file picker). */
        val imageAttachments: List<String> = emptyList(),
        override val priority: MessagePriority = MessagePriority.NORMAL,
        override val timestamp: Long = System.currentTimeMillis()
    ) : BusMessage()

    data class AgentMessage(
        val text: String,
        val sessionId: String = "",
        val isStreaming: Boolean = false,
        val isComplete: Boolean = false,
        /**
         * Content type for differentiated chat rendering:
         * - "text"     : regular assistant response (default)
         * - "thinking" : reasoning / chain-of-thought (shown collapsed, secondary color)
         * - "tool_call": tool invocation announcement (shown with ⚡ icon)
         * - "tool_result": tool execution result
         */
        val contentType: String = "text",
        /** File paths of images the agent wants to show in chat (tool outputs, generated images). */
        val imageAttachments: List<String> = emptyList(),
        override val priority: MessagePriority = MessagePriority.NORMAL,
        override val timestamp: Long = System.currentTimeMillis()
    ) : BusMessage()

    data class SystemEvent(
        val type: String,
        val data: Map<String, Any?> = emptyMap(),
        override val priority: MessagePriority = MessagePriority.NORMAL,
        override val timestamp: Long = System.currentTimeMillis()
    ) : BusMessage()

    data class ToolResult(
        val toolName: String,
        val result: String,
        val success: Boolean,
        val sessionId: String = "",
        override val priority: MessagePriority = MessagePriority.NORMAL,
        override val timestamp: Long = System.currentTimeMillis()
    ) : BusMessage()

    data class TriggerEvent(
        val trigger: String,
        val data: Map<String, Any?> = emptyMap(),
        override val priority: MessagePriority = MessagePriority.URGENT,
        override val timestamp: Long = System.currentTimeMillis()
    ) : BusMessage()
}

/**
 * Fan-out message bus.
 *
 * Uses [MutableSharedFlow] (not a Channel) so that every subscriber sees every
 * message. A Channel-backed flow would round-robin messages to a single
 * winning collector, which silently dropped tool results and agent chunks
 * whenever more than one subsystem was listening.
 *
 * Semantics (see review C2/C3):
 * - `replay = 16`: new subscribers see the most recent 16 events. This
 *   makes the bus robust to the RN event relay (re)subscribing slightly
 *   after the orchestrator publishes an event — recent messages are still
 *   delivered. Note: approval-request RPC must NOT rely on this replay —
 *   use [BaymaxOrchestrator.ToolApprovalGateway] instead (telemetry only).
 * - `extraBufferCapacity = 1024`: a large per-bus buffer so slow
 *   subscribers don't block publishers during streaming bursts.
 * - `onBufferOverflow = DROP_OLDEST`: if the buffer overflows, drop the
 *   oldest messages rather than suspending the publisher. This trades
 *   absolute delivery for liveness — critical to prevent deadlocks when
 *   an orchestrator's own `messages.collect` handler re-publishes into
 *   the same flow (self-publishing deadlock).
 *
 * Publish tradeoff: NORMAL-priority messages use `tryEmit` so publishers
 * never suspend. URGENT may still use `emit` — urgent flows (triggers,
 * approvals-as-telemetry) are rate-limited in practice and benefit from
 * backpressure semantics if the buffer is full.
 */
class MessageBus {
    private val _messages = MutableSharedFlow<BusMessage>(
        replay = 16,
        extraBufferCapacity = 1024,
        onBufferOverflow = BufferOverflow.DROP_OLDEST
    )
    private val _urgentMessages = MutableSharedFlow<BusMessage>(
        replay = 16,
        extraBufferCapacity = 1024,
        onBufferOverflow = BufferOverflow.DROP_OLDEST
    )

    val messages: SharedFlow<BusMessage> = _messages.asSharedFlow()
    val urgentMessages: SharedFlow<BusMessage> = _urgentMessages.asSharedFlow()

    suspend fun publish(message: BusMessage) {
        when (message.priority) {
            MessagePriority.URGENT -> _urgentMessages.emit(message)
            // tryEmit is guaranteed non-suspending with DROP_OLDEST buffer
            // overflow; prevents self-publishing deadlocks inside collectors.
            MessagePriority.NORMAL -> _messages.tryEmit(message)
        }
    }
}
