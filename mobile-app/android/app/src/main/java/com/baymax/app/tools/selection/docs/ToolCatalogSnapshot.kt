package com.baymax.app.tools.selection.docs

import android.content.Context
import com.baymax.app.tools.ToolRegistry

data class ToolCatalogSnapshot(
    val tools: List<ToolDocument>,
) {
    companion object {
        fun fromRegistry(context: Context, registry: ToolRegistry): ToolCatalogSnapshot {
            val toolDocs = registry.getAvailableToolsSorted(context).map { ToolDocumentFormatter.fromTool(it, context) }
            return ToolCatalogSnapshot(
                tools = (toolDocs + SyntheticNoToolDocument.create()).sortedBy { it.toolName }
            )
        }
    }
}
