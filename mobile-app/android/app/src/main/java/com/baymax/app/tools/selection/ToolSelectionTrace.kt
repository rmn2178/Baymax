package com.baymax.app.tools.selection

data class ToolSelectionTrace(
    val queryTokens: List<String> = emptyList(),
    val hardRouteMatches: List<String> = emptyList(),
    val expansionTerms: List<String> = emptyList(),
    val thresholdDecision: String? = null,
    val notes: List<String> = emptyList(),
    val details: Map<String, String> = emptyMap(),
)
