package com.baymax.app.tools.selection

import com.baymax.app.tools.selection.docs.ToolDocument

data class ToolSelectionRequest(
    val prompt: String,
    val normalizedPrompt: String = prompt.trim(),
    val topK: Int = 12,
    val catalog: List<ToolDocument> = emptyList(),
    val metadata: Map<String, String> = emptyMap(),
)
