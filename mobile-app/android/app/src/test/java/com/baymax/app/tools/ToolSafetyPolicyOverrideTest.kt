package com.baymax.app.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

/**
 * Per-tool override tests for [ToolSafetyPolicy]. Covers:
 *   - get/set/clear override
 *   - persistence round-trip alongside existing risk modes
 *   - schema v=2 (modes + toolOverrides) written, v=1 (modes only) still read
 *   - listener notification (onToolOverrideChanged) on add/change/clear
 */
class ToolSafetyPolicyOverrideTest {

    private class InMemoryStore(initial: String? = null) : ToolSafetyPolicy.PolicyStore {
        @Volatile var blob: String? = initial
        override fun read(): String? = blob
        override fun write(json: String) { blob = json }
    }

    @Test
    fun `override starts empty`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        assertNull(policy.overrideFor("calculator"))
        assertTrue(policy.allToolOverrides().isEmpty())
    }

    @Test
    fun `setToolOverride stores and returns the value`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        policy.setToolOverride("calculator", ToolSafetyMode.ALWAYS_DENY)
        assertEquals(ToolSafetyMode.ALWAYS_DENY, policy.overrideFor("calculator"))
    }

    @Test
    fun `setToolOverride null clears the value`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        policy.setToolOverride("calculator", ToolSafetyMode.ALWAYS_DENY)
        assertEquals(ToolSafetyMode.ALWAYS_DENY, policy.overrideFor("calculator"))

        policy.setToolOverride("calculator", null)
        assertNull(policy.overrideFor("calculator"))
        assertFalse(policy.allToolOverrides().containsKey("calculator"))
    }

    @Test
    fun `override persists and round-trips via the store`() {
        val store = InMemoryStore()
        val p1 = ToolSafetyPolicy(store)
        p1.setToolOverride("send_sms", ToolSafetyMode.ALWAYS_ALLOW)
        p1.setToolOverride("calculator", ToolSafetyMode.ALWAYS_DENY)
        p1.setMode(ToolRiskLevel.HIGH, ToolSafetyMode.ALWAYS_DENY)

        val p2 = ToolSafetyPolicy(store)
        assertEquals(ToolSafetyMode.ALWAYS_ALLOW, p2.overrideFor("send_sms"))
        assertEquals(ToolSafetyMode.ALWAYS_DENY, p2.overrideFor("calculator"))
        assertEquals(ToolSafetyMode.ALWAYS_DENY, p2.modeFor(ToolRiskLevel.HIGH))
    }

    @Test
    fun `persisted JSON uses schema v2 with toolOverrides key`() {
        val store = InMemoryStore()
        val policy = ToolSafetyPolicy(store)
        policy.setToolOverride("foo", ToolSafetyMode.ALWAYS_DENY)
        val blob = store.blob!!
        assertTrue("must write v=2, got: $blob", blob.contains("\"v\":2"))
        assertTrue("must contain toolOverrides key, got: $blob", blob.contains("toolOverrides"))
        assertTrue("must contain the override value, got: $blob", blob.contains("ALWAYS_DENY"))
    }

    @Test
    fun `v1 JSON still loads (backward compat) but no overrides`() {
        val v1 = """{"v":1,"modes":{"HIGH":"ALWAYS_DENY","LOW":"ALWAYS_ALLOW","MEDIUM":"ALWAYS_ASK","CRITICAL":"ALWAYS_ASK"}}"""
        val policy = ToolSafetyPolicy(InMemoryStore(v1))
        assertEquals(ToolSafetyMode.ALWAYS_DENY, policy.modeFor(ToolRiskLevel.HIGH))
        assertTrue(policy.allToolOverrides().isEmpty())
    }

    @Test
    fun `v2 JSON with invalid override mode skips that entry`() {
        val v2 = """{"v":2,"modes":{},"toolOverrides":{"foo":"BOGUS","bar":"ALWAYS_DENY"}}"""
        val policy = ToolSafetyPolicy(InMemoryStore(v2))
        assertNull(policy.overrideFor("foo"))
        assertEquals(ToolSafetyMode.ALWAYS_DENY, policy.overrideFor("bar"))
    }

    @Test
    fun `listener receives onToolOverrideChanged with old and new values`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        data class Event(val tool: String, val old: ToolSafetyMode?, val new: ToolSafetyMode?)
        val events = mutableListOf<Event>()
        policy.addListener(object : ToolSafetyPolicy.Listener {
            override fun onPolicyChanged(
                risk: ToolRiskLevel,
                oldMode: ToolSafetyMode,
                newMode: ToolSafetyMode
            ) {}
            override fun onToolOverrideChanged(
                toolName: String,
                oldOverride: ToolSafetyMode?,
                newOverride: ToolSafetyMode?
            ) {
                events += Event(toolName, oldOverride, newOverride)
            }
        })

        policy.setToolOverride("calc", ToolSafetyMode.ALWAYS_DENY)   // add
        policy.setToolOverride("calc", ToolSafetyMode.ALWAYS_ALLOW)  // change
        policy.setToolOverride("calc", null)                         // clear

        assertEquals(3, events.size)
        assertEquals(Event("calc", null, ToolSafetyMode.ALWAYS_DENY), events[0])
        assertEquals(Event("calc", ToolSafetyMode.ALWAYS_DENY, ToolSafetyMode.ALWAYS_ALLOW), events[1])
        assertEquals(Event("calc", ToolSafetyMode.ALWAYS_ALLOW, null), events[2])
    }

    @Test
    fun `setting same override value is a no-op`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        val calls = AtomicInteger(0)
        policy.addListener(object : ToolSafetyPolicy.Listener {
            override fun onPolicyChanged(
                risk: ToolRiskLevel,
                oldMode: ToolSafetyMode,
                newMode: ToolSafetyMode
            ) {}
            override fun onToolOverrideChanged(
                toolName: String,
                oldOverride: ToolSafetyMode?,
                newOverride: ToolSafetyMode?
            ) {
                calls.incrementAndGet()
            }
        })
        policy.setToolOverride("calc", ToolSafetyMode.ALWAYS_DENY)
        policy.setToolOverride("calc", ToolSafetyMode.ALWAYS_DENY) // same
        assertEquals("second identical set must be a no-op", 1, calls.get())
    }

    @Test
    fun `clearing a non-existent override is a no-op`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        val calls = AtomicInteger(0)
        policy.addListener(object : ToolSafetyPolicy.Listener {
            override fun onPolicyChanged(
                risk: ToolRiskLevel,
                oldMode: ToolSafetyMode,
                newMode: ToolSafetyMode
            ) {}
            override fun onToolOverrideChanged(
                toolName: String,
                oldOverride: ToolSafetyMode?,
                newOverride: ToolSafetyMode?
            ) {
                calls.incrementAndGet()
            }
        })
        policy.setToolOverride("calc", null)
        assertEquals(0, calls.get())
    }

    @Test
    fun `allToolOverrides returns an independent snapshot`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        policy.setToolOverride("a", ToolSafetyMode.ALWAYS_DENY)
        val snap1 = policy.allToolOverrides()
        policy.setToolOverride("b", ToolSafetyMode.ALWAYS_ALLOW)
        val snap2 = policy.allToolOverrides()

        assertFalse("snap1 must not see later additions", snap1.containsKey("b"))
        assertTrue(snap2.containsKey("b"))
    }
}
