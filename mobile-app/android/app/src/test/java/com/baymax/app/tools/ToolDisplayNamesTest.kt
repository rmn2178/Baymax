package com.baymax.app.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Guards against drift between the static risk catalog in
 * [ToolPermissions.toolRiskLevels] and the curated display names in
 * [ToolDisplayNames]. When a new tool is added to the risk map without a
 * matching display-name entry, this test fails loudly instead of silently
 * falling back to the `humanize` path.
 */
class ToolDisplayNamesTest {

    @Test
    fun `every risk-mapped tool has a curated display name`() {
        val all = ToolPermissions().toolsByRisk().values.flatten()
        val missing = all.filterNot { ToolDisplayNames.hasEntry(it) }
        assertTrue("Missing display names: $missing", missing.isEmpty())
    }

    @Test
    fun `displayNameFor falls back to humanize for unknown tools`() {
        // Preserves the documented fallback behaviour so a missing curated
        // entry never crashes the UI.
        assertEquals("Totally Unknown Tool", ToolDisplayNames.displayNameFor("totally_unknown_tool"))
    }
}
