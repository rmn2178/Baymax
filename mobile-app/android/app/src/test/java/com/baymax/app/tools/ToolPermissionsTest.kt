package com.baymax.app.tools

import android.content.Context
import android.content.ContextWrapper
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ToolPermissionsTest {

    private class StubContext : ContextWrapper(null) {
        override fun checkSelfPermission(permission: String): Int =
            android.content.pm.PackageManager.PERMISSION_GRANTED

        override fun getPackageName(): String = "com.baymax.app"
    }

    private class StubTool(
        override val name: String,
        override val requiredPermissions: List<String> = emptyList()
    ) : Tool {
        override val description: String = "stub"
        override val parametersSchema: JSONObject = JSONObject("""{"type":"object","properties":{},"required":[]}""")
        override suspend fun execute(params: JSONObject, context: Context): ToolResult =
            ToolResult.Success("ok")
    }

    private fun newPolicy(
        vararg overrides: Pair<ToolRiskLevel, ToolSafetyMode>
    ): ToolSafetyPolicy {
        val p = ToolSafetyPolicy()
        for ((risk, mode) in overrides) p.setMode(risk, mode)
        return p
    }

    private fun permsWith(policy: ToolSafetyPolicy): ToolPermissions {
        val p = ToolPermissions()
        p.setSafetyPolicy(policy)
        return p
    }

    @Test
    fun `grant in session A is not observed in session B`() {
        val perms = ToolPermissions()
        perms.grantSession("camera", "sess-A")

        assertTrue(perms.isSessionGranted("camera", "sess-A"))
        assertFalse(
            "grant must not leak across sessions",
            perms.isSessionGranted("camera", "sess-B")
        )
    }

    @Test
    fun `clearSessionGrants(sessionA) removes only session A grants`() {
        val perms = ToolPermissions()
        perms.grantSession("camera", "sess-A")
        perms.grantSession("read_file", "sess-A")
        perms.grantSession("camera", "sess-B")

        perms.clearSessionGrants("sess-A")

        assertFalse(perms.isSessionGranted("camera", "sess-A"))
        assertFalse(perms.isSessionGranted("read_file", "sess-A"))
        // Session B grants survive.
        assertTrue(perms.isSessionGranted("camera", "sess-B"))
    }

    @Test
    fun `clearSessionGrants(null) removes all session grants`() {
        val perms = ToolPermissions()
        perms.grantSession("camera", "sess-A")
        perms.grantSession("camera", "sess-B")

        perms.clearSessionGrants(null)

        assertFalse(perms.isSessionGranted("camera", "sess-A"))
        assertFalse(perms.isSessionGranted("camera", "sess-B"))
    }

    @Test
    fun `ALWAYS_ALLOW on HIGH returns Approved without session grant`() {
        val perms = permsWith(newPolicy(ToolRiskLevel.HIGH to ToolSafetyMode.ALWAYS_ALLOW))
        val result = perms.checkPermission(StubTool("send_sms"), StubContext(), "sess-A")
        assertTrue("expected Approved, got $result", result is PermissionResult.Approved)
    }

    @Test
    fun `ALWAYS_DENY on LOW returns DeniedByPolicy`() {
        val perms = permsWith(newPolicy(ToolRiskLevel.LOW to ToolSafetyMode.ALWAYS_DENY))
        val result = perms.checkPermission(StubTool("calculator"), StubContext(), "sess-A")
        assertTrue("expected DeniedByPolicy, got $result", result is PermissionResult.DeniedByPolicy)
        val reason = (result as PermissionResult.DeniedByPolicy).reason
        assertTrue("reason should mention tool name", reason.contains("calculator"))
    }

    @Test
    fun `ASK_ONCE_PER_SESSION honors session grants then forgets them across sessions`() {
        val perms = permsWith(newPolicy(ToolRiskLevel.HIGH to ToolSafetyMode.ASK_ONCE_PER_SESSION))
        val tool = StubTool("send_sms")
        val first = perms.checkPermission(tool, StubContext(), "sess-A")
        assertTrue(first is PermissionResult.NeedsApproval)

        perms.grantSession("send_sms", "sess-A")
        val second = perms.checkPermission(tool, StubContext(), "sess-A")
        assertTrue(second is PermissionResult.Approved)

        val otherSession = perms.checkPermission(tool, StubContext(), "sess-B")
        assertTrue(otherSession is PermissionResult.NeedsApproval)
    }

    @Test
    fun `ALWAYS_ASK ignores session grants`() {
        val perms = permsWith(newPolicy(ToolRiskLevel.HIGH to ToolSafetyMode.ALWAYS_ASK))
        perms.grantSession("send_sms", "sess-A")
        val result = perms.checkPermission(StubTool("send_sms"), StubContext(), "sess-A")
        assertTrue("ALWAYS_ASK must re-prompt even with session grant, got $result",
            result is PermissionResult.NeedsApproval)
    }

    @Test
    fun `switching mode to ALWAYS_ASK clears grants for that risk only`() {
        val policy = newPolicy(
            ToolRiskLevel.HIGH to ToolSafetyMode.ASK_ONCE_PER_SESSION,
            ToolRiskLevel.MEDIUM to ToolSafetyMode.ASK_ONCE_PER_SESSION,
        )
        val perms = permsWith(policy)
        perms.grantSession("send_sms", "sess-A")     // HIGH
        perms.grantSession("web_fetch", "sess-A")    // MEDIUM
        assertTrue(perms.isSessionGranted("send_sms", "sess-A"))
        assertTrue(perms.isSessionGranted("web_fetch", "sess-A"))

        policy.setMode(ToolRiskLevel.HIGH, ToolSafetyMode.ALWAYS_ASK)

        assertFalse("HIGH grant should have been dropped",
            perms.isSessionGranted("send_sms", "sess-A"))
        assertTrue("MEDIUM grant should survive",
            perms.isSessionGranted("web_fetch", "sess-A"))
    }

    @Test
    fun `switching to ALWAYS_DENY triggers DeniedByPolicy on next call`() {
        val policy = newPolicy(ToolRiskLevel.LOW to ToolSafetyMode.ALWAYS_ALLOW)
        val perms = permsWith(policy)
        val tool = StubTool("calculator")
        assertTrue(perms.checkPermission(tool, StubContext(), "sess-A") is PermissionResult.Approved)

        policy.setMode(ToolRiskLevel.LOW, ToolSafetyMode.ALWAYS_DENY)
        val result = perms.checkPermission(tool, StubContext(), "sess-A")
        assertTrue(result is PermissionResult.DeniedByPolicy)
    }

    @Test
    fun `unknown tool uses MEDIUM policy`() {
        val policy = newPolicy(ToolRiskLevel.MEDIUM to ToolSafetyMode.ALWAYS_DENY)
        val perms = permsWith(policy)
        val result = perms.checkPermission(StubTool("totally_unknown_tool"), StubContext(), "sess-A")
        assertTrue("unknown tools should inherit MEDIUM policy, got $result",
            result is PermissionResult.DeniedByPolicy)
    }

    @Test
    fun `concurrent policy change and checkPermission do not throw`() {
        val policy = ToolSafetyPolicy()
        val perms = permsWith(policy)
        val tool = StubTool("send_sms")
        val ctx = StubContext()
        val failures = java.util.concurrent.atomic.AtomicInteger(0)
        val pool = Executors.newFixedThreadPool(8)
        val start = CountDownLatch(1)
        val done = CountDownLatch(8)
        val modes = ToolSafetyMode.values()
        repeat(4) { t ->
            pool.submit {
                try {
                    start.await()
                    repeat(500) { i ->
                        policy.setMode(ToolRiskLevel.HIGH, modes[(t + i) % modes.size])
                    }
                } catch (e: Throwable) { failures.incrementAndGet() }
                finally { done.countDown() }
            }
        }
        repeat(4) {
            pool.submit {
                try {
                    start.await()
                    repeat(500) {
                        val result = perms.checkPermission(tool, ctx, "sess")
                        // Partially-initialised state would return something
                        // outside the expected sealed subtypes — fail loudly.
                        assertTrue(
                            "unexpected result type: $result",
                            result is PermissionResult.Approved ||
                                result is PermissionResult.NeedsApproval ||
                                result is PermissionResult.DeniedByPolicy
                        )
                    }
                } catch (e: Throwable) { failures.incrementAndGet() }
                finally { done.countDown() }
            }
        }
        start.countDown()
        val finished = done.await(30, TimeUnit.SECONDS)
        pool.shutdownNow()
        assertTrue(finished)
        assertEquals(0, failures.get())
    }

    @Test
    fun `toolsByRisk returns sorted lists covering all registered tools`() {
        val perms = ToolPermissions()
        val grouped = perms.toolsByRisk()
        // Every bucket exists.
        for (risk in ToolRiskLevel.values()) {
            assertTrue("bucket ${risk.name} missing", grouped.containsKey(risk))
        }
        // Lists are sorted alphabetically.
        for ((_, list) in grouped) {
            assertEquals(list.sorted(), list)
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // Special permissions (NOTIFICATION_LISTENER, WRITE_SETTINGS, etc.) must
    // flow through the same NeedsAndroidPermission handshake as runtime
    // permissions — not be checked via isAvailable() which bypasses the
    // approval machinery.
    // ─────────────────────────────────────────────────────────────────────

    @Test
    fun `tool requiring NOTIFICATION_LISTENER when not granted returns AndroidPermissionNeeded`() {
        // StubContext.contentResolver is null -> isNotificationListenerGranted
        // returns false via the catch block — exactly what we want to simulate
        // a device where the user hasn't enabled notification access yet.
        val perms = ToolPermissions()
        val tool = StubTool(
            name = "app_notifications",
            requiredPermissions = listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        val result = perms.checkPermission(tool, StubContext(), "s")
        assertTrue("expected AndroidPermissionNeeded, got $result",
            result is PermissionResult.AndroidPermissionNeeded)
        val needed = (result as PermissionResult.AndroidPermissionNeeded).permissions
        assertTrue(
            "notification listener sentinel should be returned as-is, got $needed",
            needed.contains(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
    }

    @Test
    fun `special permission sentinel is NOT prefixed with android dot permission`() {
        // Regression: bare names like "READ_SMS" get prefixed with
        // "android.permission." for the Android check. Our "baymax.special.*"
        // sentinel must NOT be prefixed — that would break the dispatch in
        // AndroidPermissionUtils.isGranted.
        val perms = ToolPermissions()
        val tool = StubTool(
            name = "app_notifications",
            requiredPermissions = listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        val result = perms.checkPermission(tool, StubContext(), "s")
        val needed = (result as PermissionResult.AndroidPermissionNeeded).permissions
        assertTrue(needed.none { it.startsWith("android.permission.baymax.") })
        assertTrue(needed.any { it == AndroidPermissionUtils.NOTIFICATION_LISTENER })
    }

    @Test
    fun `fully-qualified android permission is not double-prefixed`() {
        // Regression for names already starting with "android.permission."
        // e.g. AndroidPermissionUtils.MANAGE_EXTERNAL_STORAGE.
        val perms = ToolPermissions()
        val tool = StubTool(
            name = "read_file",
            requiredPermissions = listOf(AndroidPermissionUtils.MANAGE_EXTERNAL_STORAGE),
        )
        // On JVM unit tests, MANAGE_EXTERNAL_STORAGE check returns true by
        // default (Build.VERSION.SDK_INT < R path returns true). So this
        // tool should not be blocked by Android permission. But our StubTool
        // risk defaults to MEDIUM → will need approval.
        val result = perms.checkPermission(tool, StubContext(), "s")
        // Either Approved, NeedsApproval or similar — but NOT
        // AndroidPermissionNeeded referencing a double-prefixed string.
        if (result is PermissionResult.AndroidPermissionNeeded) {
            assertTrue(
                "must not be double-prefixed: ${result.permissions}",
                result.permissions.none { it.startsWith("android.permission.android.") },
            )
        }
    }

    @Test
    fun `denied special permission stays denied (no re-prompt)`() {
        // User denies notification access — orchestrator calls markAndroidDenied.
        // Subsequent checkPermission returns AndroidPermissionDenied so we fail
        // fast instead of re-prompting.
        val perms = ToolPermissions()
        val tool = StubTool(
            name = "app_notifications",
            requiredPermissions = listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        perms.markAndroidDenied(listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER))

        val result = perms.checkPermission(tool, StubContext(), "s")
        assertTrue("expected AndroidPermissionDenied, got $result",
            result is PermissionResult.AndroidPermissionDenied)
    }

    @Test
    fun `clearAndroidDenial allows re-prompting after previous denial`() {
        val perms = ToolPermissions()
        val tool = StubTool(
            name = "app_notifications",
            requiredPermissions = listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        perms.markAndroidDenied(listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER))
        assertTrue(
            perms.checkPermission(tool, StubContext(), "s") is PermissionResult.AndroidPermissionDenied,
        )

        perms.clearAndroidDenial(listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER))

        val afterClear = perms.checkPermission(tool, StubContext(), "s")
        assertTrue(
            "after clearing denial, must prompt again, got $afterClear",
            afterClear is PermissionResult.AndroidPermissionNeeded,
        )
    }

    @Test
    fun `concurrent grants from multiple threads do not throw`() {
        val perms = ToolPermissions()
        val threads = 16
        val perThread = 500
        val pool = Executors.newFixedThreadPool(threads)
        val start = CountDownLatch(1)
        val done = CountDownLatch(threads)
        val failures = java.util.concurrent.atomic.AtomicInteger(0)

        repeat(threads) { t ->
            pool.submit {
                try {
                    start.await()
                    repeat(perThread) { i ->
                        val sid = "sess-${i % 4}"
                        val tool = "tool-${(t + i) % 8}"
                        when (i % 4) {
                            0 -> perms.grantSession(tool, sid)
                            1 -> perms.isSessionGranted(tool, sid)
                            2 -> perms.revokeSession(tool, sid)
                            3 -> perms.markAndroidDenied(listOf("android.permission.P$t"))
                        }
                    }
                } catch (t: Throwable) {
                    failures.incrementAndGet()
                } finally {
                    done.countDown()
                }
            }
        }

        start.countDown()
        val finished = done.await(30, TimeUnit.SECONDS)
        pool.shutdownNow()
        assertTrue("concurrent permission ops timed out", finished)
        assertTrue("concurrent permission ops threw: ${failures.get()}", failures.get() == 0)
    }
}
