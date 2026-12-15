package com.baymax.app.tools

import android.content.Context
import android.content.ContextWrapper
import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Tests that [ToolPermissions.checkPermission] honors per-tool overrides set
 * via [ToolSafetyPolicy.setToolOverride], taking precedence over the
 * risk-bucket mode. Also covers the session-grant reset when an override
 * turns stricter.
 */
class ToolPermissionsOverrideTest {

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
        override val parametersSchema: JSONObject =
            JSONObject("""{"type":"object","properties":{},"required":[]}""")
        override suspend fun execute(params: JSONObject, context: Context): ToolResult =
            ToolResult.Success("ok")
    }

    private fun permsWith(policy: ToolSafetyPolicy): ToolPermissions {
        val p = ToolPermissions()
        p.setSafetyPolicy(policy)
        return p
    }

    @Test
    fun `override ALWAYS_ALLOW beats risk-bucket ALWAYS_ASK`() {
        val policy = ToolSafetyPolicy()
        // HIGH defaults to ALWAYS_ASK.
        policy.setToolOverride("send_sms", ToolSafetyMode.ALWAYS_ALLOW)
        val perms = permsWith(policy)

        val result = perms.checkPermission(StubTool("send_sms"), StubContext(), "sess-A")
        assertTrue("expected Approved, got $result", result is PermissionResult.Approved)
    }

    @Test
    fun `override ALWAYS_DENY beats risk-bucket ALWAYS_ALLOW`() {
        val policy = ToolSafetyPolicy()
        // LOW defaults to ALWAYS_ALLOW.
        policy.setToolOverride("calculator", ToolSafetyMode.ALWAYS_DENY)
        val perms = permsWith(policy)

        val result = perms.checkPermission(StubTool("calculator"), StubContext(), "sess-A")
        assertTrue("expected DeniedByPolicy, got $result", result is PermissionResult.DeniedByPolicy)
    }

    @Test
    fun `override ALWAYS_ASK beats risk-bucket ASK_ONCE_PER_SESSION`() {
        val policy = ToolSafetyPolicy()
        // MEDIUM default is ASK_ONCE_PER_SESSION.
        policy.setToolOverride("web_fetch", ToolSafetyMode.ALWAYS_ASK)
        val perms = permsWith(policy)
        perms.grantSession("web_fetch", "sess-A")

        val result = perms.checkPermission(StubTool("web_fetch"), StubContext(), "sess-A")
        assertTrue(
            "override ALWAYS_ASK must ignore session grant, got $result",
            result is PermissionResult.NeedsApproval
        )
    }

    @Test
    fun `clearing override falls back to risk-bucket mode`() {
        val policy = ToolSafetyPolicy()
        policy.setToolOverride("calculator", ToolSafetyMode.ALWAYS_DENY)
        val perms = permsWith(policy)

        // With override present: denied.
        assertTrue(
            perms.checkPermission(StubTool("calculator"), StubContext(), "sess-A")
                is PermissionResult.DeniedByPolicy
        )

        // Clear override → back to LOW bucket default (ALWAYS_ALLOW).
        policy.setToolOverride("calculator", null)
        assertTrue(
            perms.checkPermission(StubTool("calculator"), StubContext(), "sess-A")
                is PermissionResult.Approved
        )
    }

    @Test
    fun `setting override to stricter mode drops the session grant`() {
        val policy = ToolSafetyPolicy()
        val perms = permsWith(policy)
        // Bucket is MEDIUM default = ASK_ONCE_PER_SESSION; grant web_fetch first.
        perms.grantSession("web_fetch", "sess-A")
        assertTrue(perms.isSessionGranted("web_fetch", "sess-A"))

        policy.setToolOverride("web_fetch", ToolSafetyMode.ALWAYS_ASK)

        assertFalse(
            "override flipping to ALWAYS_ASK must drop the session grant",
            perms.isSessionGranted("web_fetch", "sess-A")
        )
    }

    @Test
    fun `setting override to stricter mode only affects the targeted tool`() {
        val policy = ToolSafetyPolicy()
        val perms = permsWith(policy)
        perms.grantSession("web_fetch", "sess-A")
        perms.grantSession("read_file", "sess-A")

        policy.setToolOverride("web_fetch", ToolSafetyMode.ALWAYS_DENY)

        assertFalse(perms.isSessionGranted("web_fetch", "sess-A"))
        assertTrue(
            "other tools' session grants must be untouched",
            perms.isSessionGranted("read_file", "sess-A")
        )
    }

    @Test
    fun `loosening an override does NOT drop session grants`() {
        val policy = ToolSafetyPolicy()
        val perms = permsWith(policy)
        perms.grantSession("web_fetch", "sess-A")

        policy.setToolOverride("web_fetch", ToolSafetyMode.ALWAYS_ALLOW)

        assertTrue(
            "loosening to ALWAYS_ALLOW must NOT clear the grant (no need to)",
            perms.isSessionGranted("web_fetch", "sess-A")
        )
    }
}
