package com.baymax.app.tools.selection.docs

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolDocumentFormatterTest {
    @Test
    fun `formatter includes description params and keywords`() {
        val tool = object : Tool {
            override val name = "demo_tool"
            override val description = "Demo description"
            override val parametersSchema = JSONObject("""
                {"type":"object","properties":{"path":{"type":"string","description":"file path"}}}
            """)
            override val requiredPermissions = emptyList<String>()
            override val searchKeywords: String = "search lookup files"
            override suspend fun execute(params: JSONObject, context: Context): ToolResult {
                throw UnsupportedOperationException()
            }
        }

        // Prompt examples are now data-driven (loaded from
        // assets/tool_prompt_examples/<tool>.json by BM25ToolSearch). Pass
        // them explicitly here since this is a unit test without a Context.
        val doc = ToolDocumentFormatter.fromTool(
            tool,
            examples = listOf("find the demo file", "show me the demo path"),
        )
        assertTrue(doc.documentText.contains("Demo description"))
        assertTrue(doc.documentText.contains("path - file path"))
        assertTrue(doc.documentText.contains("search lookup files"))
        assertTrue(doc.documentText.contains("find the demo file"))
    }
}
