package com.baymax.app.tools.selection

import org.json.JSONObject

data class ToolSelectionCandidate(
    val toolName: String,
    val schema: JSONObject,
    val rank: Int,
    val score: Double,
    val scoreType: String,
    val reason: String,
    val rawScore: Double? = null,
    val metadata: Map<String, String> = emptyMap(),
)
