package com.baymax.app.tools.selection.benchmark

data class ToolSelectionBenchmarkCase(
    val id: String,
    val prompt: String,
    val category: String,
    val language: String,
    val lengthBucket: String,
    val shouldUseTools: Boolean,
    val goldToolsPrimary: List<String>,
    val goldToolsSecondary: List<String>,
    val notes: String = "",
)
