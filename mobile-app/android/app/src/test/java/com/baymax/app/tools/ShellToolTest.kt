package com.baymax.app.tools

import com.baymax.app.tools.impl.ShellTool
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ShellToolTest {
    @Test
    fun `parseCommand splits plain arguments`() {
        assertEquals(listOf("ls", "/sdcard/Download"), ShellTool.parseCommand("ls /sdcard/Download"))
    }

    @Test
    fun `parseCommand preserves quoted arguments`() {
        assertEquals(
            listOf("grep", "error warning", "/sdcard/log.txt"),
            ShellTool.parseCommand("grep \"error warning\" /sdcard/log.txt")
        )
    }

    @Test
    fun `parseCommand rejects shell control operators`() {
        assertNull(ShellTool.parseCommand("ls | grep foo"))
        assertNull(ShellTool.parseCommand("ls; whoami"))
        assertNull(ShellTool.parseCommand("cat file > out.txt"))
    }

    @Test
    fun `parseCommand rejects unterminated quotes`() {
        assertNull(ShellTool.parseCommand("grep \"oops /sdcard/log.txt"))
    }
}
