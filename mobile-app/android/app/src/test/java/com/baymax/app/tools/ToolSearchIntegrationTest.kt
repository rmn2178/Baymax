package com.baymax.app.tools

import android.content.Context
import android.content.ContextWrapper
import com.baymax.app.agent.ToolCallStreamAccumulator
import com.baymax.app.providers.StreamDelta
import com.baymax.app.tools.impl.ToolSearchTool
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolSearchIntegrationTest {
    private val context: Context = ContextWrapper(null)

    private fun fakeTool(
        toolName: String,
        toolDescription: String,
        keywords: String = toolDescription,
    ): Tool = object : Tool {
        override val name = toolName
        override val description = toolDescription
        override val parametersSchema = JSONObject("""{"type":"object","properties":{}}""")
        override val requiredPermissions = emptyList<String>()
        override val searchKeywords = keywords
        override fun isAvailable(context: Context) = true
        override suspend fun execute(params: JSONObject, context: Context) = ToolResult.Success("ok")
    }

    @Test
    fun `tools search executes successfully with arguments reconstructed from streaming deltas`() {
        val registry = ToolRegistry()
        registry.register(fakeTool("flashlight", "Toggle the flashlight", "flashlight torch light"))
        registry.register(fakeTool("send_sms", "Send an SMS message", "sms text message send"))

        val bm25 = BM25ToolSearch(registry)
        bm25.buildIndex(context)
        val searchTool = ToolSearchTool(registry, bm25) { false }

        val accumulator = ToolCallStreamAccumulator()
        accumulator.onToolCallDelta(StreamDelta.ToolCallDelta(0, "call_search", "tools_search", ""))
        accumulator.onToolCallDelta(StreamDelta.ToolCallDelta(0, null, null, "{\"query\":"))
        accumulator.onToolCallDelta(StreamDelta.ToolCallDelta(0, null, null, "\"flashlight\"}"))

        val reconstructedArgs = accumulator.values().single().args.toString()
        val result = runBlocking {
            searchTool.execute(JSONObject(reconstructedArgs), context)
        }

        assertTrue(result is ToolResult.Success)
        val data = (result as ToolResult.Success).data!!
        assertEquals(1, data.getInt("count"))
        val firstTool = data.getJSONArray("tools").getJSONObject(0)
            .getJSONObject("function").getString("name")
        assertEquals("flashlight", firstTool)
    }
}
