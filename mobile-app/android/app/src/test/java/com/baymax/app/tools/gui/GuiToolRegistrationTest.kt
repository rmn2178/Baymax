package com.baymax.app.tools.gui

import com.baymax.app.tools.ToolPermissions
import com.baymax.app.tools.ToolRegistry
import com.baymax.app.tools.ToolRiskLevel
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class GuiToolRegistrationTest {
    private lateinit var registry: ToolRegistry
    private lateinit var permissions: ToolPermissions

    @Before
    fun setup() {
        registry = ToolRegistry()
        // Enable GUI Agent so all GUI tools are active for these tests
        registry.registerCoreTools(guiAgentEnabled = true)
        permissions = ToolPermissions()
    }

    @Test
    fun `all GUI tools are registered`() {
        val names = registry.getAllToolNames()
        val guiTools = listOf(
            "shell_unrestricted",
            "gui_screenshot",
            "gui_dump_ui",
            "gui_get_elements",
            "gui_annotate",
            "gui_tap",
            "gui_type_text",
            "gui_swipe",
            "gui_key",
            "gui_start_app",
            "gui_find_and_tap",
            "gui_wait_for",
            "gui_scroll_to_find",
            "gui_replay_task",
        )
        for (tool in guiTools) {
            assertTrue("Tool '$tool' should be registered", names.contains(tool))
        }
    }

    @Test
    fun `GUI tools have risk levels assigned`() {
        val guiTools = listOf(
            "shell_unrestricted",
            "gui_screenshot",
            "gui_dump_ui",
            "gui_get_elements",
            "gui_annotate",
            "gui_tap",
            "gui_type_text",
            "gui_swipe",
            "gui_key",
            "gui_start_app",
            "gui_find_and_tap",
            "gui_wait_for",
            "gui_scroll_to_find",
            "gui_agent",
        )
        for (tool in guiTools) {
            val risk = permissions.getRiskLevel(tool)
            assertNotNull("Tool '$tool' should have a risk level", risk)
        }
    }

    @Test
    fun `action tools have CRITICAL or HIGH risk`() {
        assertEquals(ToolRiskLevel.CRITICAL, permissions.getRiskLevel("shell_unrestricted"))
        assertEquals(ToolRiskLevel.CRITICAL, permissions.getRiskLevel("gui_tap"))
        assertEquals(ToolRiskLevel.CRITICAL, permissions.getRiskLevel("gui_type_text"))
        assertEquals(ToolRiskLevel.CRITICAL, permissions.getRiskLevel("gui_find_and_tap"))
        assertEquals(ToolRiskLevel.HIGH, permissions.getRiskLevel("gui_swipe"))
        assertEquals(ToolRiskLevel.HIGH, permissions.getRiskLevel("gui_key"))
        assertEquals(ToolRiskLevel.HIGH, permissions.getRiskLevel("gui_scroll_to_find"))
    }

    @Test
    fun `observation tools have LOW or MEDIUM risk`() {
        assertEquals(ToolRiskLevel.MEDIUM, permissions.getRiskLevel("gui_screenshot"))
        assertEquals(ToolRiskLevel.MEDIUM, permissions.getRiskLevel("gui_dump_ui"))
        assertEquals(ToolRiskLevel.LOW, permissions.getRiskLevel("gui_get_elements"))
        assertEquals(ToolRiskLevel.LOW, permissions.getRiskLevel("gui_wait_for"))
        assertEquals(ToolRiskLevel.MEDIUM, permissions.getRiskLevel("gui_start_app"))
    }

    @Test
    fun `GUI tools can be disabled and re-enabled`() {
        assertTrue(registry.getEnabledToolNames().contains("gui_tap"))
        registry.setToolEnabled("gui_tap", false)
        assertFalse(registry.getEnabledToolNames().contains("gui_tap"))
        assertNull(registry.getTool("gui_tap"))
        registry.setToolEnabled("gui_tap", true)
        assertTrue(registry.getEnabledToolNames().contains("gui_tap"))
        assertNotNull(registry.getTool("gui_tap"))
    }

    @Test
    fun `total tool count increased with GUI tools`() {
        val names = registry.getAllToolNames()
        // We added 12 GUI tools
        assertTrue("Expected at least 90 tools, got ${names.size}", names.size >= 90)
    }
}
