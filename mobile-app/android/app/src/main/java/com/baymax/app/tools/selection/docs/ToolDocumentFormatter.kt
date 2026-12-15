package com.baymax.app.tools.selection.docs

import android.content.Context
import com.baymax.app.tools.BM25ToolSearch
import com.baymax.app.tools.Tool
import org.json.JSONObject

object ToolDocumentFormatter {
    /**
     * Build a [ToolDocument] for [tool]. Prompt examples are loaded from
     * `assets/tool_prompt_examples/<tool.name>.json` via
     * [BM25ToolSearch.loadPromptExamples] — they are no longer carried on the
     * Tool class. Pass [examples] explicitly only when callers need to override
     * (tests, synthetic documents).
     */
    fun fromTool(
        tool: Tool,
        context: Context? = null,
        examples: List<String>? = null,
    ): ToolDocument {
        val parameterNames = mutableListOf<String>()
        val parameterDescriptions = mutableListOf<String>()
        val params = tool.parametersSchema.optJSONObject("properties")
        if (params != null) {
            val keys = params.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                parameterNames += key
                val prop = params.optJSONObject(key)
                parameterDescriptions += prop?.optString("description", "") ?: ""
            }
        }

        val examplePrompts = examples
            ?: context?.let { BM25ToolSearch.loadPromptExamples(it, tool.name) }
            ?: emptyList()

        val schema = JSONObject().apply {
            put("type", "function")
            put("function", JSONObject().apply {
                put("name", tool.name)
                put("description", tool.description)
                put("parameters", tool.parametersSchema)
            })
        }

        val documentText = buildString {
            append("name: ").append(tool.name).append('\n')
            append("description: ").append(tool.description).append('\n')
            if (parameterNames.isNotEmpty()) {
                append("parameters: ")
                append(parameterNames.zip(parameterDescriptions).joinToString("; ") { (name, description) ->
                    if (description.isBlank()) name else "$name - $description"
                })
                append('\n')
            }
            if (tool.searchKeywords.isNotBlank()) {
                append("keywords: ").append(tool.searchKeywords.trim()).append('\n')
            }
            if (examplePrompts.isNotEmpty()) {
                append("examples:\n")
                examplePrompts.forEach { prompt ->
                    append("- ").append(prompt).append('\n')
                }
            }
        }.trim()

        return ToolDocument(
            toolName = tool.name,
            description = tool.description,
            searchKeywords = tool.searchKeywords,
            parameterNames = parameterNames,
            parameterDescriptions = parameterDescriptions,
            examplePrompts = examplePrompts,
            schema = schema,
            documentText = documentText,
        )
    }
}
