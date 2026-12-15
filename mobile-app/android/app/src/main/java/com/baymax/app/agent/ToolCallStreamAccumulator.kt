package com.baymax.app.agent

import com.baymax.app.providers.StreamDelta

/**
 * Accumulates structured tool-call deltas from streaming providers while preserving
 * stable ordering and IDs across providers that emit either full tool calls or
 * incremental fragments keyed by an index.
 */
internal class ToolCallStreamAccumulator {
    data class AccumulatedToolCall(
        var id: String,
        var name: String,
        val args: StringBuilder = StringBuilder(),
        var announced: Boolean = false,
    )

    private val callsBySlot = linkedMapOf<Int, AccumulatedToolCall>()
    private val callIdToSlot = mutableMapOf<String, Int>()
    private var nextSyntheticSlot = 0

    fun onToolCall(delta: StreamDelta.ToolCall): AccumulatedToolCall {
        val slot = callIdToSlot.getOrPut(delta.id) { nextSyntheticSlot++ }
        val accum = callsBySlot.getOrPut(slot) {
            AccumulatedToolCall(id = delta.id, name = delta.functionName)
        }
        accum.id = delta.id
        accum.name = delta.functionName
        accum.args.clear()
        accum.args.append(delta.argumentsJson)
        return accum
    }

    fun onToolCallDelta(delta: StreamDelta.ToolCallDelta): AccumulatedToolCall {
        val slot = when {
            delta.id != null -> callIdToSlot.getOrPut(delta.id) { delta.index }
            else -> delta.index
        }
        val accum = callsBySlot.getOrPut(slot) {
            AccumulatedToolCall(
                id = delta.id ?: "call_${delta.index}",
                name = delta.functionName ?: ""
            )
        }
        if (delta.id != null) {
            accum.id = delta.id
            callIdToSlot[delta.id] = slot
        }
        if (!delta.functionName.isNullOrEmpty()) {
            accum.name = delta.functionName
        }
        if (delta.argumentsDelta.isNotEmpty()) {
            accum.args.append(delta.argumentsDelta)
        }
        return accum
    }

    fun isNotEmpty(): Boolean = callsBySlot.isNotEmpty()

    fun isEmpty(): Boolean = callsBySlot.isEmpty()

    fun clear() {
        callsBySlot.clear()
        callIdToSlot.clear()
        nextSyntheticSlot = 0
    }

    fun values(): List<AccumulatedToolCall> = callsBySlot.values.toList()
}
