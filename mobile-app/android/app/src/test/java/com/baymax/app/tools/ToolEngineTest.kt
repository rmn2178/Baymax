package com.baymax.app.tools

import android.content.Context
import android.content.ContextWrapper
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

class ToolEngineTest {
    private class TestContext : ContextWrapper(null) {
        override fun checkSelfPermission(permission: String): Int =
            android.content.pm.PackageManager.PERMISSION_GRANTED

        override fun getPackageName(): String = "com.baymax.app"
    }

    /** Tool that advertises one or more required permissions. */
    private class PermissionedTool(
        override val name: String,
        override val requiredPermissions: List<String>,
    ) : Tool {
        val executions = java.util.concurrent.atomic.AtomicInteger(0)
        override val description: String = "perm"
        override val parametersSchema: JSONObject =
            JSONObject("""{"type":"object","properties":{},"required":[]}""")
        override suspend fun execute(params: JSONObject, context: Context): ToolResult {
            executions.incrementAndGet()
            return ToolResult.Success("ok")
        }
    }

    private class CountingTool(
        override val name: String,
    ) : Tool {
        val executions = AtomicInteger(0)

        override val description: String = "test tool"
        override val parametersSchema: JSONObject = JSONObject("""
            {
              "type": "object",
              "properties": {},
              "required": []
            }
        """.trimIndent())
        override val requiredPermissions: List<String> = emptyList()

        override suspend fun execute(params: JSONObject, context: Context): ToolResult {
            executions.incrementAndGet()
            return ToolResult.Success("ok")
        }
    }

    @Test
    fun `high risk tool requires approval before execution`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("shell")
        registry.register(tool)

        val engine = ToolEngine(registry)
        val result = engine.executeTool("shell", "{}", TestContext())

        assertTrue(result is ToolResult.NeedsApproval)
        assertEquals(0, tool.executions.get())
    }

    @Test
    fun `medium risk tool executes after explicit approval and becomes session-approved`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("camera")
        registry.register(tool)

        val engine = ToolEngine(registry)
        val context = TestContext()
        val sessionId = "sess-A"

        val first = engine.executeTool("camera", "{}", context, sessionId = sessionId)
        assertTrue(first is ToolResult.NeedsApproval)
        assertEquals(0, tool.executions.get())

        val approved = engine.executeTool("camera", "{}", context, forceApproval = true, sessionId = sessionId)
        assertTrue(approved is ToolResult.Success)
        assertEquals(1, tool.executions.get())

        val next = engine.executeTool("camera", "{}", context, sessionId = sessionId)
        assertTrue(next is ToolResult.Success)
        assertEquals(2, tool.executions.get())
    }

    @Test
    fun `session grant does NOT leak across sessions`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("camera")
        registry.register(tool)

        val engine = ToolEngine(registry)
        val context = TestContext()

        // Grant in session A via explicit approval.
        val approvedA = engine.executeTool("camera", "{}", context, forceApproval = true, sessionId = "sess-A")
        assertTrue(approvedA is ToolResult.Success)

        // Subsequent call in session A is auto-approved.
        val autoA = engine.executeTool("camera", "{}", context, sessionId = "sess-A")
        assertTrue(autoA is ToolResult.Success)

        // Session B must still require approval — grants are per-session.
        val needsB = engine.executeTool("camera", "{}", context, sessionId = "sess-B")
        assertTrue("expected NeedsApproval in fresh session B, got $needsB", needsB is ToolResult.NeedsApproval)
    }

    @Test
    fun `tools_search is low risk and executes without approval`() = runBlocking {
        val registry = ToolRegistry()
        val searchableTool = CountingTool("weather_lookup")
        registry.register(searchableTool)
        val bm25 = BM25ToolSearch(registry)
        registry.registerToolSearch(bm25) { false }

        val engine = ToolEngine(registry)
        val result = engine.executeTool("tools_search", "{\"query\":\"weather_lookup\"}", TestContext())

        assertTrue(result is ToolResult.Success)
        result as ToolResult.Success
        assertEquals(1, result.data?.optInt("count"))
        val tools = result.data?.optJSONArray("tools")
        assertNotNull(tools)
        assertEquals("weather_lookup", tools?.optJSONObject(0)?.optJSONObject("function")?.optString("name"))
    }

    @Test
    fun `tools_search supports non exact searches through ToolEngine`() = runBlocking {
        val registry = ToolRegistry()
        registry.register(CountingTool("weather_lookup").apply {
        })
        registry.register(CountingTool("web_search"))
        val bm25 = BM25ToolSearch(registry)
        bm25.buildIndex(TestContext())
        registry.registerToolSearch(bm25) { false }

        val engine = ToolEngine(registry)
        val result = engine.executeTool("tools_search", "{\"query\":\"weather\"}", TestContext())

        assertTrue(result is ToolResult.Success)
        result as ToolResult.Success
        assertTrue((result.data?.optInt("count") ?: 0) >= 1)
        val returnedNames = buildList {
            val tools = result.data?.optJSONArray("tools")
            if (tools != null) {
                for (i in 0 until tools.length()) {
                    add(tools.getJSONObject(i).getJSONObject("function").getString("name"))
                }
            }
        }
        assertTrue(returnedNames.contains("weather_lookup") || returnedNames.contains("web_search"))
    }

    @Test
    fun `web_search executes without approval`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("web_search")
        registry.register(tool)

        val engine = ToolEngine(registry)
        val result = engine.executeTool("web_search", "{}", TestContext())

        assertTrue(result is ToolResult.Success)
        assertEquals(1, tool.executions.get())
    }

    private fun engineWithPolicy(
        registry: ToolRegistry,
        overrides: Map<ToolRiskLevel, ToolSafetyMode>
    ): ToolEngine {
        val policy = ToolSafetyPolicy()
        overrides.forEach { (r, m) -> policy.setMode(r, m) }
        val permissions = ToolPermissions().also { it.setSafetyPolicy(policy) }
        return ToolEngine(registry, permissions = permissions)
    }

    @Test
    fun `ALWAYS_DENY returns DENIED_BY_POLICY and does not execute tool`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("calculator") // LOW risk
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ALWAYS_DENY)
        )
        val result = engine.executeTool("calculator", "{}", TestContext())

        assertTrue(result is ToolResult.Error)
        assertEquals("DENIED_BY_POLICY", (result as ToolResult.Error).code)
        assertEquals(0, tool.executions.get())
    }

    @Test
    fun `forceApproval cannot bypass ALWAYS_DENY`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("calculator")
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ALWAYS_DENY)
        )
        val result = engine.executeTool("calculator", "{}", TestContext(), forceApproval = true)

        assertTrue(result is ToolResult.Error)
        assertEquals("DENIED_BY_POLICY", (result as ToolResult.Error).code)
        assertEquals(0, tool.executions.get())
    }

    @Test
    fun `ALWAYS_ASK with forceApproval executes`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("send_sms") // HIGH
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.HIGH to ToolSafetyMode.ALWAYS_ASK)
        )
        val result = engine.executeTool("send_sms", "{}", TestContext(), forceApproval = true)

        assertTrue(result is ToolResult.Success)
        assertEquals(1, tool.executions.get())
    }

    @Test
    fun `ALWAYS_ALLOW on MEDIUM skips approval and executes`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("camera") // MEDIUM
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.MEDIUM to ToolSafetyMode.ALWAYS_ALLOW)
        )
        val sessionId = "sess"
        val result = engine.executeTool("camera", "{}", TestContext(), sessionId = sessionId)

        assertTrue("expected Success, got $result", result is ToolResult.Success)
        assertEquals(1, tool.executions.get())
        // ALWAYS_ALLOW must NOT implicitly grant a session: grant-on-success
        // only fires when force-approving a NeedsApproval, not when
        // ALWAYS_ALLOW short-circuits (design §7.3).
        assertFalse(
            "ALWAYS_ALLOW must not grant a session",
            engine.permissions.isSessionGranted("camera", sessionId)
        )
    }

    // ─────────────────────────────────────────────────────────────────────
    // ASK_ONCE_PER_SESSION — must grant-on-success for EVERY risk bucket,
    // not just MEDIUM. Regression guard for the bug where LOW tools set to
    // ASK_ONCE_PER_SESSION in the Tool Safety UI kept re-prompting after the
    // user approved them. (Root cause: ToolEngine checked a hardcoded
    // `riskLevel == MEDIUM` instead of the current policy mode.)
    // ─────────────────────────────────────────────────────────────────────

    @Test
    fun `LOW + ASK_ONCE_PER_SESSION grants session after successful approval`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("calculator") // LOW
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()
        val sessionId = "sess-A"

        // First call: prompt.
        val first = engine.executeTool("calculator", "{}", ctx, sessionId = sessionId)
        assertTrue("expected NeedsApproval, got $first", first is ToolResult.NeedsApproval)
        assertEquals(0, tool.executions.get())

        // User approves — execute with forceApproval.
        val approved = engine.executeTool(
            "calculator", "{}", ctx, forceApproval = true, sessionId = sessionId,
        )
        assertTrue("expected Success, got $approved", approved is ToolResult.Success)
        assertEquals(1, tool.executions.get())

        // Grant must be recorded.
        assertTrue(
            "after successful approval, LOW tool must be session-granted",
            engine.permissions.isSessionGranted("calculator", sessionId),
        )

        // Subsequent call in same session must auto-approve.
        val second = engine.executeTool("calculator", "{}", ctx, sessionId = sessionId)
        assertTrue("expected auto-approved Success, got $second", second is ToolResult.Success)
        assertEquals(2, tool.executions.get())

        // And a third one, for good measure.
        val third = engine.executeTool("calculator", "{}", ctx, sessionId = sessionId)
        assertTrue(third is ToolResult.Success)
        assertEquals(3, tool.executions.get())
    }

    @Test
    fun `HIGH + ASK_ONCE_PER_SESSION grants session after successful approval`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("send_sms") // HIGH
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.HIGH to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()
        val sid = "sess-H"

        assertTrue(engine.executeTool("send_sms", "{}", ctx, sessionId = sid) is ToolResult.NeedsApproval)
        assertTrue(
            engine.executeTool("send_sms", "{}", ctx, forceApproval = true, sessionId = sid)
                is ToolResult.Success,
        )
        assertTrue(engine.executeTool("send_sms", "{}", ctx, sessionId = sid) is ToolResult.Success)
        assertEquals(2, tool.executions.get())
    }

    @Test
    fun `CRITICAL + ASK_ONCE_PER_SESSION grants session after successful approval`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("shell") // CRITICAL
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.CRITICAL to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()
        val sid = "sess-C"

        assertTrue(engine.executeTool("shell", "{}", ctx, sessionId = sid) is ToolResult.NeedsApproval)
        assertTrue(
            engine.executeTool("shell", "{}", ctx, forceApproval = true, sessionId = sid)
                is ToolResult.Success,
        )
        assertTrue(engine.executeTool("shell", "{}", ctx, sessionId = sid) is ToolResult.Success)
        assertEquals(2, tool.executions.get())
    }

    @Test
    fun `ALWAYS_ASK never grants session, re-prompts every call`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("camera") // MEDIUM
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.MEDIUM to ToolSafetyMode.ALWAYS_ASK),
        )
        val ctx = TestContext()
        val sid = "sess"

        // Approve once.
        assertTrue(
            engine.executeTool("camera", "{}", ctx, forceApproval = true, sessionId = sid)
                is ToolResult.Success,
        )
        assertFalse(
            "ALWAYS_ASK must NOT implicitly grant a session",
            engine.permissions.isSessionGranted("camera", sid),
        )

        // Next call still prompts.
        val next = engine.executeTool("camera", "{}", ctx, sessionId = sid)
        assertTrue("expected NeedsApproval, got $next", next is ToolResult.NeedsApproval)
    }

    @Test
    fun `ASK_ONCE_PER_SESSION grant is scoped to sessionId`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("calculator") // LOW
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()

        // Approve in session A.
        assertTrue(
            engine.executeTool("calculator", "{}", ctx, forceApproval = true, sessionId = "A")
                is ToolResult.Success,
        )
        // Auto-approved in A.
        assertTrue(engine.executeTool("calculator", "{}", ctx, sessionId = "A") is ToolResult.Success)
        // Fresh session B must re-prompt.
        val b = engine.executeTool("calculator", "{}", ctx, sessionId = "B")
        assertTrue("grant must not leak across sessions, got $b", b is ToolResult.NeedsApproval)
    }

    @Test
    fun `clearSessionApprovals drops grants so next call re-prompts`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("calculator") // LOW
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()
        val sid = "sess-X"

        // Approve once.
        assertTrue(
            engine.executeTool("calculator", "{}", ctx, forceApproval = true, sessionId = sid)
                is ToolResult.Success,
        )
        assertTrue(engine.executeTool("calculator", "{}", ctx, sessionId = sid) is ToolResult.Success)

        // "New conversation" -> clear grants.
        engine.clearSessionApprovals(sid)

        val afterClear = engine.executeTool("calculator", "{}", ctx, sessionId = sid)
        assertTrue("expected NeedsApproval after clear, got $afterClear",
            afterClear is ToolResult.NeedsApproval)
    }

    @Test
    fun `clearSessionApprovals(null) drops grants for all sessions`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("calculator") // LOW
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()

        engine.executeTool("calculator", "{}", ctx, forceApproval = true, sessionId = "A")
        engine.executeTool("calculator", "{}", ctx, forceApproval = true, sessionId = "B")
        assertTrue(engine.permissions.isSessionGranted("calculator", "A"))
        assertTrue(engine.permissions.isSessionGranted("calculator", "B"))

        engine.clearSessionApprovals(null)

        assertFalse(engine.permissions.isSessionGranted("calculator", "A"))
        assertFalse(engine.permissions.isSessionGranted("calculator", "B"))
        assertTrue(engine.executeTool("calculator", "{}", ctx, sessionId = "A") is ToolResult.NeedsApproval)
        assertTrue(engine.executeTool("calculator", "{}", ctx, sessionId = "B") is ToolResult.NeedsApproval)
    }

    @Test
    fun `failed execution does NOT grant session`() = runBlocking {
        val registry = ToolRegistry()
        // Tool that always fails.
        val tool = object : Tool {
            override val name: String = "calculator" // LOW
            override val description: String = "failing"
            override val parametersSchema: JSONObject =
                JSONObject("""{"type":"object","properties":{},"required":[]}""")
            override val requiredPermissions: List<String> = emptyList()
            override suspend fun execute(params: JSONObject, context: Context): ToolResult =
                ToolResult.Error(message = "boom", code = "EXECUTION_ERROR")
        }
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()
        val sid = "s"

        val result = engine.executeTool("calculator", "{}", ctx, forceApproval = true, sessionId = sid)
        assertTrue(result is ToolResult.Error)
        assertFalse(
            "failed tools must NOT become session-granted",
            engine.permissions.isSessionGranted("calculator", sid),
        )

        // Next call must still prompt.
        assertTrue(
            engine.executeTool("calculator", "{}", ctx, sessionId = sid) is ToolResult.NeedsApproval,
        )
    }

    @Test
    fun `ASK_ONCE_PER_SESSION regression for list_apps scenario`() = runBlocking {
        // Exact reproduction of the user's bug report: list_apps (LOW risk),
        // user sets Everyday Helpers to ASK_ONCE_PER_SESSION, calls it twice.
        // Second call MUST NOT re-prompt.
        val registry = ToolRegistry()
        val tool = CountingTool("list_apps") // LOW (per ToolPermissions.toolRiskLevels)
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()
        val sid = "conv-1"

        // Turn 1: user asks about audio apps.
        val prompt1 = engine.executeTool("list_apps", "{}", ctx, sessionId = sid)
        assertTrue("first call must prompt, got $prompt1", prompt1 is ToolResult.NeedsApproval)
        val run1 = engine.executeTool("list_apps", "{}", ctx, forceApproval = true, sessionId = sid)
        assertTrue(run1 is ToolResult.Success)

        // Turn 2: same conversation, user asks about video apps.
        val run2 = engine.executeTool("list_apps", "{}", ctx, sessionId = sid)
        assertTrue(
            "same-conversation follow-up must NOT re-prompt, got $run2",
            run2 is ToolResult.Success,
        )

        // Turn 3 for good measure.
        val run3 = engine.executeTool("list_apps", "{}", ctx, sessionId = sid)
        assertTrue(run3 is ToolResult.Success)

        assertEquals(3, tool.executions.get())
    }

    @Test
    fun `new conversation resets ASK_ONCE_PER_SESSION grant`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("list_apps") // LOW
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()

        // Conversation 1.
        val conv1 = "conv-1"
        engine.executeTool("list_apps", "{}", ctx, forceApproval = true, sessionId = conv1)
        assertTrue(engine.executeTool("list_apps", "{}", ctx, sessionId = conv1) is ToolResult.Success)

        // User starts a NEW conversation — UI calls clearSessionApprovals(conv1)
        // and allocates a new session id.
        engine.clearSessionApprovals(conv1)
        val conv2 = "conv-2"

        val firstInConv2 = engine.executeTool("list_apps", "{}", ctx, sessionId = conv2)
        assertTrue(
            "new conversation must re-prompt, got $firstInConv2",
            firstInConv2 is ToolResult.NeedsApproval,
        )
    }

    @Test
    fun `switching policy mode to ALWAYS_ASK invalidates prior session grant`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("camera") // MEDIUM
        registry.register(tool)

        val policy = ToolSafetyPolicy()
        policy.setMode(ToolRiskLevel.MEDIUM, ToolSafetyMode.ASK_ONCE_PER_SESSION)
        val permissions = ToolPermissions().also { it.setSafetyPolicy(policy) }
        val engine = ToolEngine(registry, permissions = permissions)
        val ctx = TestContext()
        val sid = "s"

        engine.executeTool("camera", "{}", ctx, forceApproval = true, sessionId = sid)
        assertTrue(engine.permissions.isSessionGranted("camera", sid))

        // User flips the bucket to ALWAYS_ASK — prior grants must drop.
        policy.setMode(ToolRiskLevel.MEDIUM, ToolSafetyMode.ALWAYS_ASK)
        assertFalse(engine.permissions.isSessionGranted("camera", sid))

        assertTrue(
            engine.executeTool("camera", "{}", ctx, sessionId = sid) is ToolResult.NeedsApproval,
        )
    }

    @Test
    fun `switching policy mode to ALWAYS_ALLOW auto-approves without re-prompt`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("send_sms") // HIGH
        registry.register(tool)

        val policy = ToolSafetyPolicy()
        policy.setMode(ToolRiskLevel.HIGH, ToolSafetyMode.ASK_ONCE_PER_SESSION)
        val permissions = ToolPermissions().also { it.setSafetyPolicy(policy) }
        val engine = ToolEngine(registry, permissions = permissions)
        val ctx = TestContext()

        // Before change: prompts.
        assertTrue(engine.executeTool("send_sms", "{}", ctx, sessionId = "s") is ToolResult.NeedsApproval)

        // Flip to ALWAYS_ALLOW.
        policy.setMode(ToolRiskLevel.HIGH, ToolSafetyMode.ALWAYS_ALLOW)

        val after = engine.executeTool("send_sms", "{}", ctx, sessionId = "s")
        assertTrue("after flip, must Success without prompt, got $after", after is ToolResult.Success)
        assertEquals(1, tool.executions.get())
    }

    @Test
    fun `ALWAYS_DENY invalidates a prior session grant on next call`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("camera") // MEDIUM
        registry.register(tool)

        val policy = ToolSafetyPolicy()
        policy.setMode(ToolRiskLevel.MEDIUM, ToolSafetyMode.ASK_ONCE_PER_SESSION)
        val permissions = ToolPermissions().also { it.setSafetyPolicy(policy) }
        val engine = ToolEngine(registry, permissions = permissions)
        val ctx = TestContext()
        val sid = "s"

        engine.executeTool("camera", "{}", ctx, forceApproval = true, sessionId = sid)
        assertTrue(engine.permissions.isSessionGranted("camera", sid))

        policy.setMode(ToolRiskLevel.MEDIUM, ToolSafetyMode.ALWAYS_DENY)

        val result = engine.executeTool("camera", "{}", ctx, sessionId = sid)
        assertTrue(result is ToolResult.Error)
        assertEquals("DENIED_BY_POLICY", (result as ToolResult.Error).code)
    }

    @Test
    fun `empty sessionId behaves as its own bucket (does not pollute named sessions)`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("calculator") // LOW
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.LOW to ToolSafetyMode.ASK_ONCE_PER_SESSION),
        )
        val ctx = TestContext()

        // Approve under the empty session id (default).
        engine.executeTool("calculator", "{}", ctx, forceApproval = true, sessionId = "")
        assertTrue(engine.permissions.isSessionGranted("calculator", ""))

        // A named session must still re-prompt.
        val named = engine.executeTool("calculator", "{}", ctx, sessionId = "named")
        assertTrue("named session must not inherit empty-session grant, got $named",
            named is ToolResult.NeedsApproval)

        // Empty session should reuse its grant.
        assertTrue(engine.executeTool("calculator", "{}", ctx, sessionId = "") is ToolResult.Success)
    }

    // ─────────────────────────────────────────────────────────────────────
    // Android runtime permission handshake:
    //   1) checkPermission returns NeedsAndroidPermission — orchestrator
    //      opens the system dialog / Settings screen.
    //   2) Once the user grants, orchestrator retries with forceApproval=true.
    //      That call must NOT re-prompt via the in-chat modal — granting the
    //      Android permission is itself an explicit user decision.
    // ─────────────────────────────────────────────────────────────────────

    @Test
    fun `missing special permission returns NeedsAndroidPermission (not NeedsApproval)`() = runBlocking {
        // Simulate app_notifications: MEDIUM risk tool whose required permission
        // is the notification-listener sentinel. On a stock test Context the
        // permission check returns false, so we must surface the Android
        // permission need FIRST — not fall through to the in-chat approval
        // modal (which would produce a confused UX: user approves, tool fails).
        val registry = ToolRegistry()
        val tool = PermissionedTool(
            "app_notifications",
            listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        registry.register(tool)

        val engine = ToolEngine(registry)
        val result = engine.executeTool("app_notifications", "{}", TestContext())

        assertTrue("expected NeedsAndroidPermission, got $result",
            result is ToolResult.NeedsAndroidPermission)
        assertEquals(0, tool.executions.get())
    }

    @Test
    fun `special permission sentinel is returned unmodified in NeedsAndroidPermission`() = runBlocking {
        val registry = ToolRegistry()
        val tool = PermissionedTool(
            "app_notifications",
            listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        registry.register(tool)

        val engine = ToolEngine(registry)
        val result = engine.executeTool("app_notifications", "{}", TestContext())
                as ToolResult.NeedsAndroidPermission
        assertTrue(
            "sentinel must survive round-trip, got ${result.permissions}",
            result.permissions.contains(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        assertTrue(
            "sentinel must NOT be double-prefixed",
            result.permissions.none { it.startsWith("android.permission.baymax.") },
        )
    }

    @Test
    fun `denied Android permission fails fast without re-prompting`() = runBlocking {
        val registry = ToolRegistry()
        val tool = PermissionedTool(
            "app_notifications",
            listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        registry.register(tool)

        val engine = ToolEngine(registry)
        // User denied earlier in this session.
        engine.permissions.markAndroidDenied(listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER))

        val result = engine.executeTool("app_notifications", "{}", TestContext())
        assertTrue(result is ToolResult.Error)
        assertEquals("PERMISSION_DENIED", (result as ToolResult.Error).code)
        assertEquals(0, tool.executions.get())
    }

    @Test
    fun `ALWAYS_ASK with pending approval flow is shown AFTER Android permission is handled`() = runBlocking {
        // Regression guard for the user-reported bug: "app_notifications
        // asked me permission to run and then failed silently".
        //
        // Root cause: the tool had empty requiredPermissions and relied on
        // isAvailable() to gate notification-listener access. That bypassed
        // NeedsAndroidPermission and fell straight into NeedsApproval, so the
        // user approved the in-chat modal, then got TOOL_UNAVAILABLE.
        //
        // After the fix, NeedsAndroidPermission must appear FIRST so the UI
        // can prompt for the special permission before asking to run.
        val registry = ToolRegistry()
        val tool = PermissionedTool(
            "app_notifications",
            listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        registry.register(tool)

        // Force HIGH-like ALWAYS_ASK policy for this bucket; MEDIUM default
        // would produce NeedsApproval too, but this explicit-setup version
        // documents the intended ordering.
        val policy = ToolSafetyPolicy()
        policy.setMode(ToolRiskLevel.MEDIUM, ToolSafetyMode.ALWAYS_ASK)
        val permissions = ToolPermissions().also { it.setSafetyPolicy(policy) }
        val engine = ToolEngine(registry, permissions = permissions)

        val first = engine.executeTool("app_notifications", "{}", TestContext())
        assertTrue(
            "Android permission must be requested BEFORE in-chat approval, got $first",
            first is ToolResult.NeedsAndroidPermission,
        )
    }

    @Test
    fun `forceApproval after Android permission grant executes without re-prompt`() = runBlocking {
        // Simulates what the orchestrator does once the user grants the Android
        // permission: re-run with forceApproval=true. The tool must execute
        // straight through — no in-chat modal, no re-check of the Android
        // permission (we rely on the re-entrant checkPermission passing now).
        val registry = ToolRegistry()
        // Tool with an Android runtime permission the TestContext reports as
        // GRANTED (checkSelfPermission returns PERMISSION_GRANTED for all).
        val tool = PermissionedTool("camera", listOf("CAMERA"))
        registry.register(tool)

        val engine = engineWithPolicy(
            registry,
            mapOf(ToolRiskLevel.MEDIUM to ToolSafetyMode.ALWAYS_ASK),
        )
        val ctx = TestContext()

        val forced = engine.executeTool(
            "camera", "{}", ctx, forceApproval = true, sessionId = "s",
        )
        assertTrue("expected Success after forceApproval, got $forced",
            forced is ToolResult.Success)
        assertEquals(1, tool.executions.get())
    }

    @Test
    fun `requiredPermissions bare name is normalised to fully-qualified`() = runBlocking {
        // Tool authors often write "READ_SMS" instead of
        // "android.permission.READ_SMS". The check must still work.
        val registry = ToolRegistry()
        val tool = PermissionedTool("read_sms", listOf("READ_SMS"))
        registry.register(tool)

        val engine = ToolEngine(registry)
        // TestContext grants everything — so the check passes, we should see
        // an approval-gated result (MEDIUM default for read_sms is
        // ASK_ONCE_PER_SESSION) rather than NeedsAndroidPermission.
        val result = engine.executeTool("read_sms", "{}", TestContext(), sessionId = "s")
        assertTrue("bare-name permission must be normalised, got $result",
            result is ToolResult.NeedsApproval)
    }

    @Test
    fun `second call in same session does NOT spuriously fail with TOOL_UNAVAILABLE for special permissions`() = runBlocking {
        // Regression guard for: "Error: Tool app_notifications is not
        // available on this device right now. It may require hardware or a
        // system feature that isn't enabled" — reported after a successful
        // call in a previous turn of the same conversation.
        //
        // Root cause: the default Tool.isAvailable() implementation mis-
        // normalised "baymax.special.NOTIFICATION_LISTENER" by prepending
        // "android.permission.", so AndroidPermissionUtils.isGranted() looked
        // up the wrong key and returned false. The first call worked because
        // it ran under forceApproval=true (which skips isAvailable). On the
        // second call the session already held an approval grant, so the
        // orchestrator passed forceApproval=false — falling into the broken
        // isAvailable() check and returning TOOL_UNAVAILABLE.
        val registry = ToolRegistry()
        val tool = PermissionedTool(
            "app_notifications",
            listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER),
        )
        registry.register(tool)

        // Use a TestContext that pretends the notification-listener is granted.
        val ctx = object : ContextWrapper(null) {
            override fun checkSelfPermission(permission: String): Int =
                android.content.pm.PackageManager.PERMISSION_GRANTED
            override fun getPackageName(): String = "com.baymax.app"
            // AndroidPermissionUtils.isNotificationListenerGranted() reads
            // Settings.Secure; we can't override that directly from a stub.
            // Instead we exercise Tool.isAvailable() by forging a pair where
            // the default normalisation IS the only failure path.
        }

        // With the prefix-handling fix, Tool.isAvailable() must return the
        // same boolean as AndroidPermissionUtils.isGranted(ctx, <sentinel>)
        // — i.e. it must pass the sentinel through unchanged rather than
        // turning it into "android.permission.baymax.special.NOTIFICATION_LISTENER".
        //
        // We assert the two agree. On JVM unit tests Settings.Secure throws,
        // which AndroidPermissionUtils catches → false. The point is that
        // BOTH sides return the *same* false, instead of the old code's
        // "isGranted(sentinel)=false, isAvailable(sentinel)=false because of
        // a different bug" — which hid the real check.
        val sentinelGranted = AndroidPermissionUtils.isGranted(
            ctx, AndroidPermissionUtils.NOTIFICATION_LISTENER,
        )
        assertEquals(
            "isAvailable() must use the same sentinel-aware path as " +
                "AndroidPermissionUtils.isGranted, no extra android.permission. prefix",
            sentinelGranted,
            tool.isAvailable(ctx),
        )

        // And the double-prefixed form MUST NOT be what gets checked — if it
        // were, the test context (which reports PERMISSION_GRANTED for every
        // non-special string) would return true for isAvailable() while the
        // real sentinel path returned false. That would be the exact
        // pre-fix mismatch.
        val wronglyPrefixed = ctx.checkSelfPermission(
            "android.permission." + AndroidPermissionUtils.NOTIFICATION_LISTENER,
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        assertFalse(
            "isAvailable() must not fall back to an android.permission.baymax.* key",
            tool.isAvailable(ctx) && !sentinelGranted && wronglyPrefixed,
        )
    }

    @Test
    fun `rate limiter blocks execution after budget is exhausted`() = runBlocking {
        val registry = ToolRegistry()
        val tool = CountingTool("web_search")
        registry.register(tool)

        val engine = ToolEngine(registry)
        val context = TestContext()

        repeat(10) {
            val result = engine.executeTool("web_search", "{}", context)
            assertTrue("call $it should succeed", result is ToolResult.Success)
        }

        val blocked = engine.executeTool("web_search", "{}", context)
        assertTrue(blocked is ToolResult.Error)
        blocked as ToolResult.Error
        assertEquals("RATE_LIMITED", blocked.code)
        assertEquals(10, tool.executions.get())
    }
}
