package com.baymax.app.tools.gui

import com.baymax.app.tools.impl.gui.UiHierarchyParser
import org.junit.Assert.*
import org.junit.Test

class UiHierarchyParserTest {

    private val sampleXml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <hierarchy rotation="0">
          <node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.android.launcher3" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,1920]">
            <node index="0" text="Search" resource-id="com.google.android.googlequicksearchbox:id/search_edit_frame" class="android.widget.EditText" package="com.google.android.googlequicksearchbox" content-desc="Search" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[50,100][1030,200]" />
            <node index="1" text="Settings" resource-id="" class="android.widget.Button" package="com.android.settings" content-desc="Open Settings" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,300][400,400]" />
            <node index="2" text="" resource-id="com.android.launcher3:id/workspace" class="android.widget.LinearLayout" package="com.android.launcher3" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="true" long-clickable="false" password="false" selected="false" bounds="[0,400][1080,1800]" />
            <node index="3" text="Disabled button" resource-id="" class="android.widget.Button" package="com.test" content-desc="" checkable="false" checked="false" clickable="true" enabled="false" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,1800][400,1900]" />
          </node>
        </hierarchy>
    """.trimIndent()

    @Test
    fun `parse returns all nodes`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        // FrameLayout + EditText + Button + LinearLayout + disabled Button = 5
        assertEquals(5, elements.size)
    }

    @Test
    fun `parse extracts text and resourceId`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val searchBox = elements.find { it.text == "Search" }
        assertNotNull(searchBox)
        assertEquals("com.google.android.googlequicksearchbox:id/search_edit_frame", searchBox!!.resourceId)
        assertTrue(searchBox.clickable)
        assertTrue(searchBox.focusable)
    }

    @Test
    fun `parse computes center correctly`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val button = elements.find { it.text == "Settings" }!!
        // bounds [100,300][400,400] → center (250, 350)
        assertEquals(250, button.centerX)
        assertEquals(350, button.centerY)
    }

    @Test
    fun `filterInteractable excludes non-interactive and disabled elements`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val interactable = UiHierarchyParser.filterInteractable(elements)
        // Search (clickable+focusable), Settings (clickable+focusable), workspace (scrollable)
        // Disabled button is excluded (enabled=false)
        // FrameLayout is excluded (not clickable/focusable/scrollable)
        assertEquals(3, interactable.size)
        assertTrue(interactable.any { it.text == "Search" })
        assertTrue(interactable.any { it.text == "Settings" })
        assertTrue(interactable.any { it.scrollable })
        assertFalse(interactable.any { it.text == "Disabled button" })
    }

    @Test
    fun `toCompactText generates expected format`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val interactable = UiHierarchyParser.filterInteractable(elements)
        val text = UiHierarchyParser.toCompactText(interactable)
        assertTrue(text.contains("[1]"))
        assertTrue(text.contains("\"Search\""))
        assertTrue(text.contains("clickable"))
    }

    @Test
    fun `findElement finds by text`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val found = UiHierarchyParser.findElement(elements, text = "Settings")
        assertNotNull(found)
        assertEquals("Settings", found!!.text)
    }

    @Test
    fun `findElement finds by resourceId`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val found = UiHierarchyParser.findElement(elements, resourceId = "search_edit_frame")
        assertNotNull(found)
        assertEquals("Search", found!!.text)
    }

    @Test
    fun `findElement finds by contentDesc`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val found = UiHierarchyParser.findElement(elements, contentDesc = "Open Settings")
        assertNotNull(found)
        assertEquals("Settings", found!!.text)
    }

    @Test
    fun `findElement returns null when not found`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val found = UiHierarchyParser.findElement(elements, text = "nonexistent")
        assertNull(found)
    }

    @Test
    fun `parse handles empty XML`() {
        val elements = UiHierarchyParser.parse("")
        assertTrue(elements.isEmpty())
    }

    @Test
    fun `parse handles malformed XML gracefully`() {
        val elements = UiHierarchyParser.parse("<broken xml <<<<")
        // Should not throw, just return empty or partial
        assertNotNull(elements)
    }

    @Test
    fun `toJSON produces valid JSONObject`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val json = elements.first().toJSON(1)
        assertEquals(1, json.getInt("id"))
        assertTrue(json.has("class"))
        assertTrue(json.has("bounds"))
        assertTrue(json.has("center"))
    }

    @Test
    fun `bounds parsing handles standard format`() {
        val elements = UiHierarchyParser.parse(sampleXml)
        val el = elements.find { it.text == "Settings" }!!
        assertArrayEquals(intArrayOf(100, 300, 400, 400), el.bounds)
    }
}
