package com.baymax.app.tools.selection

import android.content.Context

interface ToolSelector {
    val selectorId: String

    fun select(request: ToolSelectionRequest, context: Context): ToolSelectionResult
}
