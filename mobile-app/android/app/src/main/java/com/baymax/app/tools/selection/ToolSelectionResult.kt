package com.baymax.app.tools.selection

data class ToolSelectionResult(
    val selectorId: String,
    val selectedCandidates: List<ToolSelectionCandidate>,
    val fullRankedList: List<ToolSelectionCandidate>,
    val latencyMs: Long,
    val trace: ToolSelectionTrace = ToolSelectionTrace(),
)
