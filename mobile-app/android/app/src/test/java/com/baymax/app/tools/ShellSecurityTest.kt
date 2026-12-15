package com.baymax.app.tools

import com.baymax.app.tools.impl.ShellTool
import org.junit.Assert.assertEquals
import org.junit.Test

class ShellSecurityTest {

    @Test
    fun `restricted shell rejects shell metacharacters`() {
        assertEquals(null, ShellTool.parseCommand("ls /tmp && whoami"))
        assertEquals(null, ShellTool.parseCommand("cat file.txt | grep foo"))
        assertEquals(null, ShellTool.parseCommand("echo hi > out.txt"))
    }

}
