package com.baymax.app.agent

import com.baymax.app.providers.StreamDelta
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolCallStreamAccumulatorTest {

    @Test
    fun `keeps a full tool call stable when later deltas for another tool arrive`() {
        val acc = ToolCallStreamAccumulator()

        acc.onToolCall(
            StreamDelta.ToolCall(
                id = "call_search",
                functionName = "tools_search",
                argumentsJson = "{\"query\":\"flashlight\"}"
            )
        )
        acc.onToolCallDelta(
            StreamDelta.ToolCallDelta(
                index = 1,
                id = "call_action",
                functionName = "flashlight",
                argumentsDelta = ""
            )
        )
        acc.onToolCallDelta(
            StreamDelta.ToolCallDelta(
                index = 1,
                id = null,
                functionName = null,
                argumentsDelta = "{\"enabled\":true}"
            )
        )

        val calls = acc.values()
        assertEquals(2, calls.size)
        assertEquals("tools_search", calls[0].name)
        assertEquals("{\"query\":\"flashlight\"}", calls[0].args.toString())
        assertEquals("flashlight", calls[1].name)
        assertEquals("{\"enabled\":true}", calls[1].args.toString())
    }

    @Test
    fun `merges indexed deltas into one tools_search call with complete query payload`() {
        val acc = ToolCallStreamAccumulator()

        acc.onToolCallDelta(
            StreamDelta.ToolCallDelta(
                index = 0,
                id = "call_1",
                functionName = "tools_search",
                argumentsDelta = ""
            )
        )
        acc.onToolCallDelta(
            StreamDelta.ToolCallDelta(
                index = 0,
                id = null,
                functionName = null,
                argumentsDelta = "{\"query\":"
            )
        )
        acc.onToolCallDelta(
            StreamDelta.ToolCallDelta(
                index = 0,
                id = null,
                functionName = null,
                argumentsDelta = "\"send sms\"}"
            )
        )

        val calls = acc.values()
        assertEquals(1, calls.size)
        assertEquals("tools_search", calls[0].name)
        assertEquals("call_1", calls[0].id)
        assertEquals("{\"query\":\"send sms\"}", calls[0].args.toString())
    }

    @Test
    fun `preserves insertion order across mixed provider event styles`() {
        val acc = ToolCallStreamAccumulator()

        acc.onToolCall(StreamDelta.ToolCall("call_a", "tools_search", "{\"query\":\"camera\"}"))
        acc.onToolCallDelta(StreamDelta.ToolCallDelta(1, "call_b", "camera", ""))
        acc.onToolCallDelta(StreamDelta.ToolCallDelta(1, null, null, "{\"mode\":\"photo\"}"))

        val orderedNames = acc.values().map { it.name }
        assertEquals(listOf("tools_search", "camera"), orderedNames)
        assertTrue(acc.isNotEmpty())
    }
}
