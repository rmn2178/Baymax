package com.baymax.app.config

import android.util.Log
import com.baymax.app.tools.ToolRegistry
import com.baymax.app.tools.impl.ToolSearchTool

/**
 * Applies ToolsConfig changes to the ToolRegistry without agent restart.
 *
 * Handles:
 * - enabled/disabled individual tool sets from user config
 * - guiAgentEnabled flag: enables or disables all GUI Agent tools at once
 *
 * Swarm tools are never touched here — they remain registered and enabled
 * at the registry level so ToolEngine can execute them for swarm events.
 * Their invisibility to the agent is enforced at the ToolSearchTool layer.
 */
class ToolHotSwap(
    private val getToolRegistry: () -> ToolRegistry?
) : ConfigChangeHandler {
    private val TAG = "ToolHotSwap"

    override val name: String = "ToolHotSwap"

    override fun handles(section: ConfigSection): Boolean =
        section == ConfigSection.TOOLS

    override suspend fun onConfigChanged(section: ConfigSection, config: Any) {
        val toolsConfig = config as? ToolsConfig ?: return
        applyToolConfig(toolsConfig)
    }

    /**
     * Apply the tools configuration to the registry.
     * Returns the list of currently enabled tool names after applying.
     */
    fun applyToolConfig(config: ToolsConfig): List<String> {
        val registry = getToolRegistry() ?: run {
            Log.w(TAG, "No tool registry available")
            return emptyList()
        }

        val disabledSet = config.disabledTools
        val enabledSet = config.enabledTools

        // Apply enable/disable state for all tools
        var enabledCount = 0
        var disabledCount = 0

        for (toolName in registry.getAllToolNames()) {
            // GUI Agent tools are governed separately by guiAgentEnabled flag.
            // Skip them in this loop — they are handled below.
            if (toolName in ToolSearchTool.GUI_TOOL_NAMES) continue

            when {
                toolName in disabledSet -> {
                    registry.setToolEnabled(toolName, false)
                    disabledCount++
                }
                enabledSet.isNotEmpty() && toolName !in enabledSet -> {
                    // Explicit enabled set provided — disable anything not listed
                    registry.setToolEnabled(toolName, false)
                    disabledCount++
                }
                else -> {
                    registry.setToolEnabled(toolName, true)
                    enabledCount++
                }
            }
        }

        // Apply GUI Agent enabled/disabled state as a block
        val guiEnabled = config.guiAgentEnabled
        for (guiToolName in ToolSearchTool.GUI_TOOL_NAMES) {
            registry.setToolEnabled(guiToolName, guiEnabled)
            if (guiEnabled) enabledCount++ else disabledCount++
        }

        Log.d(TAG, "Tool config applied: $enabledCount enabled, $disabledCount disabled, guiAgent=$guiEnabled")
        return registry.getEnabledToolNames()
    }
}
