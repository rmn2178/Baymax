package com.baymax.app.tools.selection.docs

import org.json.JSONObject

data class ToolDocument(
    val toolName: String,
    val description: String,
    val searchKeywords: String,
    val parameterNames: List<String>,
    val parameterDescriptions: List<String>,
    val examplePrompts: List<String>,
    val schema: JSONObject,
    val documentText: String,
)
