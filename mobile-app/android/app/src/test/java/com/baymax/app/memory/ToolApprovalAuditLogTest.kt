package com.baymax.app.memory

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolApprovalAuditLogTest {

    @Test
    fun `argsHash is 32 hex chars and stable`() {
        val h1 = ToolApprovalAuditLog.argsHash("""{"to":"+15551234"}""")
        val h2 = ToolApprovalAuditLog.argsHash("""{"to":"+15551234"}""")
        assertEquals(32, h1.length)
        assertEquals(h1, h2)
        assertTrue(h1.all { it in '0'..'9' || it in 'a'..'f' })
    }

    @Test
    fun `argsHash differs for different inputs`() {
        val a = ToolApprovalAuditLog.argsHash("A")
        val b = ToolApprovalAuditLog.argsHash("B")
        assertTrue(a != b)
    }
}
