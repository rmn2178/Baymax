package com.baymax.app.tools.gui

import com.baymax.app.tools.impl.gui.GuiKeyTool
import org.junit.Assert.*
import org.junit.Test

class GuiKeyToolTest {

    @Test
    fun `KEY_MAP contains common keys`() {
        val map = GuiKeyTool.KEY_MAP
        assertEquals(4, map["BACK"])
        assertEquals(3, map["HOME"])
        assertEquals(66, map["ENTER"])
        assertEquals(66, map["RETURN"])
        assertEquals(67, map["DELETE"])
        assertEquals(67, map["BACKSPACE"])
        assertEquals(187, map["RECENTS"])
        assertEquals(187, map["APP_SWITCH"])
        assertEquals(111, map["ESCAPE"])
        assertEquals(111, map["ESC"])
        assertEquals(62, map["SPACE"])
    }

    @Test
    fun `KEY_MAP has no duplicates with wrong codes`() {
        val map = GuiKeyTool.KEY_MAP
        // ENTER and RETURN should both be 66
        assertEquals(map["ENTER"], map["RETURN"])
        // DELETE, BACKSPACE, DEL should all be 67
        assertEquals(map["DELETE"], map["BACKSPACE"])
        assertEquals(map["DELETE"], map["DEL"])
    }

    @Test
    fun `tool has correct name and schema`() {
        val tool = GuiKeyTool()
        assertEquals("gui_key", tool.name)
        assertTrue(tool.parametersSchema.toString().contains("key"))
    }
}
