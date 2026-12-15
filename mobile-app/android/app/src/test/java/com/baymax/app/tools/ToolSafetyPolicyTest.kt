package com.baymax.app.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class ToolSafetyPolicyTest {

    /** Simple controllable PolicyStore for tests. */
    private class InMemoryStore(initial: String? = null) : ToolSafetyPolicy.PolicyStore {
        @Volatile var blob: String? = initial
        val writes = AtomicInteger(0)
        override fun read(): String? = blob
        override fun write(json: String) { blob = json; writes.incrementAndGet() }
    }

    @Test
    fun `defaults when store is empty`() {
        val policy = ToolSafetyPolicy(InMemoryStore(null))
        assertEquals(ToolSafetyMode.ALWAYS_ALLOW, policy.modeFor(ToolRiskLevel.LOW))
        assertEquals(ToolSafetyMode.ASK_ONCE_PER_SESSION, policy.modeFor(ToolRiskLevel.MEDIUM))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, policy.modeFor(ToolRiskLevel.HIGH))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, policy.modeFor(ToolRiskLevel.CRITICAL))
    }

    @Test
    fun `setMode updates and persists`() {
        val store = InMemoryStore()
        val policy = ToolSafetyPolicy(store)
        policy.setMode(ToolRiskLevel.HIGH, ToolSafetyMode.ALWAYS_ALLOW)

        assertEquals(ToolSafetyMode.ALWAYS_ALLOW, policy.modeFor(ToolRiskLevel.HIGH))
        assertNotNull("policy JSON should be persisted", store.blob)
        assertTrue(store.blob!!.contains("ALWAYS_ALLOW"))
    }

    @Test
    fun `round trip with same store returns prior values`() {
        val store = InMemoryStore()
        val p1 = ToolSafetyPolicy(store)
        p1.setMode(ToolRiskLevel.MEDIUM, ToolSafetyMode.ALWAYS_DENY)
        p1.setMode(ToolRiskLevel.CRITICAL, ToolSafetyMode.ALWAYS_ALLOW)

        val p2 = ToolSafetyPolicy(store)
        assertEquals(ToolSafetyMode.ALWAYS_DENY, p2.modeFor(ToolRiskLevel.MEDIUM))
        assertEquals(ToolSafetyMode.ALWAYS_ALLOW, p2.modeFor(ToolRiskLevel.CRITICAL))
        // Untouched levels stay at defaults.
        assertEquals(ToolSafetyMode.ALWAYS_ALLOW, p2.modeFor(ToolRiskLevel.LOW))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, p2.modeFor(ToolRiskLevel.HIGH))
    }

    @Test
    fun `invalid enum string falls back to default for that risk`() {
        val store = InMemoryStore("""{"v":1,"modes":{"HIGH":"NOT_A_MODE","LOW":"ALWAYS_DENY"}}""")
        val policy = ToolSafetyPolicy(store)
        assertEquals(ToolSafetyMode.ALWAYS_DENY, policy.modeFor(ToolRiskLevel.LOW))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, policy.modeFor(ToolRiskLevel.HIGH)) // default
    }

    @Test
    fun `corrupted JSON falls back to all defaults`() {
        val store = InMemoryStore("not-actually-json")
        val policy = ToolSafetyPolicy(store)
        assertEquals(ToolSafetyMode.ALWAYS_ALLOW, policy.modeFor(ToolRiskLevel.LOW))
        assertEquals(ToolSafetyMode.ASK_ONCE_PER_SESSION, policy.modeFor(ToolRiskLevel.MEDIUM))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, policy.modeFor(ToolRiskLevel.HIGH))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, policy.modeFor(ToolRiskLevel.CRITICAL))
    }

    @Test
    fun `listener receives old and new mode on change`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        var observed: Triple<ToolRiskLevel, ToolSafetyMode, ToolSafetyMode>? = null
        policy.addListener(object : ToolSafetyPolicy.Listener {
            override fun onPolicyChanged(
                risk: ToolRiskLevel,
                oldMode: ToolSafetyMode,
                newMode: ToolSafetyMode
            ) {
                observed = Triple(risk, oldMode, newMode)
            }
        })
        policy.setMode(ToolRiskLevel.HIGH, ToolSafetyMode.ALWAYS_DENY)
        assertEquals(
            Triple(ToolRiskLevel.HIGH, ToolSafetyMode.ALWAYS_ASK, ToolSafetyMode.ALWAYS_DENY),
            observed
        )
    }

    @Test
    fun `listener not notified when new mode equals old mode`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        val calls = AtomicInteger(0)
        policy.addListener(object : ToolSafetyPolicy.Listener {
            override fun onPolicyChanged(
                risk: ToolRiskLevel,
                oldMode: ToolSafetyMode,
                newMode: ToolSafetyMode
            ) {
                calls.incrementAndGet()
            }
        })
        // LOW is ALWAYS_ALLOW by default. Setting the same mode must be a no-op.
        policy.setMode(ToolRiskLevel.LOW, ToolSafetyMode.ALWAYS_ALLOW)
        assertEquals(0, calls.get())
    }

    @Test
    fun `thread safety under stress`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        val threadCount = 32
        val perThread = 1000
        val pool = Executors.newFixedThreadPool(threadCount)
        val start = CountDownLatch(1)
        val done = CountDownLatch(threadCount)
        val failures = AtomicInteger(0)

        val modes = ToolSafetyMode.values()
        val risks = ToolRiskLevel.values()

        repeat(threadCount) { t ->
            pool.submit {
                try {
                    start.await()
                    repeat(perThread) { i ->
                        val r = risks[(t + i) % risks.size]
                        if (i % 3 == 0) {
                            policy.setMode(r, modes[(t + i) % modes.size])
                        } else {
                            policy.modeFor(r)
                        }
                    }
                } catch (e: Throwable) {
                    failures.incrementAndGet()
                } finally {
                    done.countDown()
                }
            }
        }
        start.countDown()
        val finished = done.await(30, TimeUnit.SECONDS)
        pool.shutdownNow()
        assertTrue("stress test timed out", finished)
        assertEquals("threads threw exceptions", 0, failures.get())

        // Final state consistent — every risk has a mode.
        for (r in risks) {
            assertNotNull(policy.modeFor(r))
        }
    }

    @Test
    fun `allModes returns an independent snapshot`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        val snap1 = policy.allModes()
        policy.setMode(ToolRiskLevel.HIGH, ToolSafetyMode.ALWAYS_DENY)
        val snap2 = policy.allModes()

        assertEquals(ToolSafetyMode.ALWAYS_ASK, snap1[ToolRiskLevel.HIGH])
        assertEquals(ToolSafetyMode.ALWAYS_DENY, snap2[ToolRiskLevel.HIGH])
    }

    @Test
    fun `missing risk key falls back to default without crashing`() {
        val store = InMemoryStore("""{"v":1,"modes":{"LOW":"ALWAYS_DENY"}}""")
        val policy = ToolSafetyPolicy(store)
        assertEquals(ToolSafetyMode.ALWAYS_DENY, policy.modeFor(ToolRiskLevel.LOW))
        assertEquals(ToolSafetyMode.ASK_ONCE_PER_SESSION, policy.modeFor(ToolRiskLevel.MEDIUM))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, policy.modeFor(ToolRiskLevel.HIGH))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, policy.modeFor(ToolRiskLevel.CRITICAL))
    }

    @Test
    fun `empty string in store is treated as absent`() {
        val store = InMemoryStore("")
        val policy = ToolSafetyPolicy(store)
        assertEquals(ToolSafetyMode.ALWAYS_ALLOW, policy.modeFor(ToolRiskLevel.LOW))
    }

    @Test
    fun `removeListener is idempotent`() {
        val policy = ToolSafetyPolicy(InMemoryStore())
        val calls = AtomicInteger(0)
        val listener = object : ToolSafetyPolicy.Listener {
            override fun onPolicyChanged(
                risk: ToolRiskLevel,
                oldMode: ToolSafetyMode,
                newMode: ToolSafetyMode
            ) {
                calls.incrementAndGet()
            }
        }
        policy.addListener(listener)
        // Remove twice — second call must be a no-op (not throw).
        policy.removeListener(listener)
        policy.removeListener(listener)
        policy.setMode(ToolRiskLevel.HIGH, ToolSafetyMode.ALWAYS_DENY)
        assertEquals("removed listener must not fire", 0, calls.get())
    }

    @Test
    fun `unknown schema version falls back to defaults`() {
        val store = InMemoryStore("""{"v":99,"modes":{"LOW":"ALWAYS_DENY"}}""")
        val policy = ToolSafetyPolicy(store)
        // v≪1 → parser returns null → defaults are used.
        assertEquals(ToolSafetyMode.ALWAYS_ALLOW, policy.modeFor(ToolRiskLevel.LOW))
        assertEquals(ToolSafetyMode.ASK_ONCE_PER_SESSION, policy.modeFor(ToolRiskLevel.MEDIUM))
        assertEquals(ToolSafetyMode.ALWAYS_ASK, policy.modeFor(ToolRiskLevel.HIGH))
    }

    @Test
    fun `fromStringOrNull handles unknown input`() {
        assertNull(ToolSafetyMode.fromStringOrNull(null))
        assertNull(ToolSafetyMode.fromStringOrNull(""))
        assertNull(ToolSafetyMode.fromStringOrNull("BOGUS"))
        assertEquals(ToolSafetyMode.ALWAYS_DENY, ToolSafetyMode.fromStringOrNull("ALWAYS_DENY"))
    }
}
