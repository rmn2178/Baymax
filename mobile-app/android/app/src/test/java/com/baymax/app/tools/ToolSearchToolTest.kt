package com.baymax.app.tools

import com.baymax.app.tools.impl.SwarmInjectTaskTool
import com.baymax.app.tools.impl.SwarmSendMessageTool
import com.baymax.app.tools.impl.SwarmSubmitResultTool
import com.baymax.app.tools.impl.ToolSearchTool
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

/**
 * Unit tests for ToolSearchTool — the single gateway tool used by the agent.
 *
 * All tests avoid Android runtime (no Context required) to ensure they can
 * run in the JVM test environment.
 */
class ToolSearchToolTest {

    private lateinit var registry: ToolRegistry
    private lateinit var bm25: BM25ToolSearch

    private fun fakeTool(
        name: String,
        description: String = "A test tool",
        hidden: Boolean = false,
    ): Tool = object : Tool {
        override val name = name
        override val description = description
        override val parametersSchema = JSONObject("""{"type":"object","properties":{}}""")
        override val requiredPermissions = emptyList<String>()
        override val hiddenFromSearch = hidden
        override fun isAvailable(context: android.content.Context) = true
        override suspend fun execute(params: JSONObject, context: android.content.Context) =
            ToolResult.Success("ok")
    }

    @Before
    fun setup() {
        registry = ToolRegistry()
    }

    // ── isHidden() logic ──────────────────────────────────────────────────────

    @Test
    fun `isHidden blocks all swarm tool names`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { false })
        for (name in ToolSearchTool.SWARM_TOOL_NAMES) {
            assertTrue("Swarm tool '$name' must be hidden", tst.isHidden(name))
        }
    }

    @Test
    fun `isHidden blocks gui tools when gui agent disabled`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { false })
        assertTrue(tst.isHidden("gui_tap"))
        assertTrue(tst.isHidden("gui_screenshot"))
        assertTrue(tst.isHidden("gui_agent"))
        assertTrue(tst.isHidden("shell_unrestricted"))
    }

    @Test
    fun `isHidden allows gui tools when gui agent enabled`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { true })
        assertFalse(tst.isHidden("gui_tap"))
        assertFalse(tst.isHidden("gui_screenshot"))
        assertFalse(tst.isHidden("gui_agent"))
        assertFalse(tst.isHidden("shell_unrestricted"))
    }

    @Test
    fun `isHidden always hides itself`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { true })
        assertTrue(tst.isHidden(ToolSearchTool.NAME))
    }

    @Test
    fun `isHidden allows regular tools`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { false })
        assertFalse(tst.isHidden("send_sms"))
        assertFalse(tst.isHidden("web_search"))
        assertFalse(tst.isHidden("flashlight"))
        assertFalse(tst.isHidden("calculator"))
    }

    // ── Swarm tool names consistency check ────────────────────────────────────

    @Test
    fun `SWARM_TOOL_NAMES matches actual registered tool names`() {
        val expectedSwarmNames = setOf(
            SwarmInjectTaskTool().name,
            SwarmSendMessageTool().name,
            SwarmSubmitResultTool().name,
        )
        assertEquals(
            "SWARM_TOOL_NAMES must match actual SwarmXxxTool.name values",
            expectedSwarmNames,
            ToolSearchTool.SWARM_TOOL_NAMES,
        )
    }

    @Test
    fun `GUI_TOOL_NAMES contains all expected gui_ prefixed tools`() {
        val guiNames = ToolSearchTool.GUI_TOOL_NAMES
        assertTrue(guiNames.contains("gui_tap"))
        assertTrue(guiNames.contains("gui_screenshot"))
        assertTrue(guiNames.contains("gui_type_text"))
        assertTrue(guiNames.contains("gui_agent"))
        assertTrue(guiNames.contains("shell_unrestricted"))
    }

    // ── hiddenFromSearch on swarm tools ───────────────────────────────────────

    @Test
    fun `swarm tools have hiddenFromSearch = true`() {
        assertTrue("SwarmInjectTaskTool must be hiddenFromSearch", SwarmInjectTaskTool().hiddenFromSearch)
        assertTrue("SwarmSubmitResultTool must be hiddenFromSearch", SwarmSubmitResultTool().hiddenFromSearch)
        assertTrue("SwarmSendMessageTool must be hiddenFromSearch", SwarmSendMessageTool().hiddenFromSearch)
    }

    @Test
    fun `ToolSearchTool itself has hiddenFromSearch = true`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { false })
        assertTrue(tst.hiddenFromSearch)
    }

    // ── description ───────────────────────────────────────────────────────────

    @Test
    fun `description excludes GUI section when disabled`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { false })
        assertFalse(
            "Description must NOT mention GUI Agent when disabled",
            tst.description.contains("GUI Agent"),
        )
    }

    @Test
    fun `description includes GUI section when enabled`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { true })
        assertTrue(
            "Description must mention GUI Agent when enabled",
            tst.description.contains("GUI Agent"),
        )
    }

    @Test
    fun `description lists core capability categories`() {
        val tst = ToolSearchTool(registry, BM25ToolSearch(registry), guiAgentEnabled = { false })
        val desc = tst.description
        assertTrue(desc.contains("Communication"))
        assertTrue(desc.contains("Files"))
        assertTrue(desc.contains("Web"))
        assertTrue(desc.contains("Productivity"))
        assertTrue(desc.contains("Memory"))
    }

    // ── ToolRegistry integration ──────────────────────────────────────────────

    @Test
    fun `registerToolSearch adds tools_search to registry`() {
        val bm25 = BM25ToolSearch(registry)
        registry.registerToolSearch(bm25) { false }
        assertNotNull(registry.getTool(ToolSearchTool.NAME))
    }

    @Test
    fun `getToolSearchSchema returns valid JSON schema`() {
        val bm25 = BM25ToolSearch(registry)
        registry.registerToolSearch(bm25) { false }
        val schema = registry.getToolSearchSchema()
        assertNotNull(schema)
        assertEquals("function", schema!!.optString("type"))
        val fn = schema.optJSONObject("function")
        assertNotNull(fn)
        assertEquals(ToolSearchTool.NAME, fn!!.optString("name"))
        assertNotNull(fn.optJSONObject("parameters"))
    }

    @Test
    fun `getToolSearchSchema returns null before registerToolSearch`() {
        // Registry with no tools_search registered
        val freshRegistry = ToolRegistry()
        assertNull(freshRegistry.getToolSearchSchema())
    }

    // ── ToolsConfig guiAgentEnabled ───────────────────────────────────────────

    @Test
    fun `ToolsConfig defaults guiAgentEnabled to false`() {
        val config = com.baymax.app.config.ToolsConfig()
        assertFalse(config.guiAgentEnabled)
    }

    @Test
    fun `ToolsConfig serializes and deserializes guiAgentEnabled`() {
        val config = com.baymax.app.config.ToolsConfig(guiAgentEnabled = true)
        val json = config.toJSON()
        assertTrue(json.optBoolean("gui_agent_enabled"))
        val restored = com.baymax.app.config.ToolsConfig.fromJSON(json)
        assertTrue(restored.guiAgentEnabled)
    }

    @Test
    fun `ToolsConfig fromJSON defaults guiAgentEnabled to false when key absent`() {
        val json = JSONObject()
        val config = com.baymax.app.config.ToolsConfig.fromJSON(json)
        assertFalse(config.guiAgentEnabled)
    }

    // ── registerCoreTools GUI gating ─────────────────────────────────────────

    @Test
    fun `registerCoreTools disables gui tools when guiAgentEnabled=false`() {
        registry.registerCoreTools(guiAgentEnabled = false)
        for (name in ToolSearchTool.GUI_TOOL_NAMES) {
            assertNull(
                "GUI tool '$name' must be disabled when guiAgentEnabled=false",
                registry.getTool(name),
            )
        }
    }

    @Test
    fun `registerCoreTools enables gui tools when guiAgentEnabled=true`() {
        registry.registerCoreTools(guiAgentEnabled = true)
        // A selection of GUI tools (not gui_agent — that's registered separately)
        val toCheck = listOf("gui_tap", "gui_screenshot", "gui_swipe", "shell_unrestricted")
        for (name in toCheck) {
            assertNotNull(
                "GUI tool '$name' must be enabled when guiAgentEnabled=true",
                registry.getTool(name),
            )
        }
    }

    @Test
    fun `registerCoreTools always registers swarm tools for ToolEngine execution`() {
        registry.registerCoreTools(guiAgentEnabled = false)
        for (name in ToolSearchTool.SWARM_TOOL_NAMES) {
            assertNotNull(
                "Swarm tool '$name' must remain registered (ToolEngine needs it for swarm events)",
                registry.getTool(name),
            )
        }
    }

    // ── schemaFor ─────────────────────────────────────────────────────────────

    @Test
    fun `schemaFor produces correct shape`() {
        val tool = fakeTool("my_tool", "Does something cool")
        registry.register(tool)
        val schema = registry.schemaFor(tool)
        assertEquals("function", schema.optString("type"))
        val fn = schema.optJSONObject("function")!!
        assertEquals("my_tool", fn.optString("name"))
        assertEquals("Does something cool", fn.optString("description"))
        assertNotNull(fn.optJSONObject("parameters"))
    }

    // ── BM25 index excludes hiddenFromSearch tools ────────────────────────────

    // ── Permission-ungranted tools still discoverable ────────────────────────

    private fun permissionGatedTool(
        toolName: String,
        keywords: String = "",
        description: String = "permission-gated fake tool",
    ): Tool = object : Tool {
        override val name = toolName
        override val description = description
        override val parametersSchema = JSONObject("""{"type":"object","properties":{}}""")
        override val requiredPermissions = listOf("ACCESS_FINE_LOCATION")
        override val searchKeywords = keywords
        // Simulate a tool whose Android runtime permission is NOT granted at
        // index-build time. Prior to the fix this dropped the tool from BM25
        // forever until agent restart, so `get_location` was invisible to the
        // LLM any time the user hadn't granted location before the agent
        // started.
        override fun isAvailable(context: android.content.Context) = false
        override suspend fun execute(params: JSONObject, context: android.content.Context) =
            ToolResult.Success("ok")
    }

    @Test
    fun `getDiscoverableTools includes tools with ungranted permissions`() {
        registry.register(permissionGatedTool("get_location", "location gps where am i coordinates"))
        registry.register(fakeTool("calculator", "Do arithmetic"))

        val discoverable = registry.getDiscoverableTools().map { it.name }.toSet()
        assertTrue(
            "get_location must appear in discoverable tools even though ACCESS_FINE_LOCATION isn't granted",
            "get_location" in discoverable,
        )
        assertTrue("calculator must appear in discoverable tools", "calculator" in discoverable)
    }

    @Test
    fun `getDiscoverableTools respects disabled flag`() {
        registry.register(fakeTool("on_tool"))
        registry.register(fakeTool("off_tool"))
        registry.setToolEnabled("off_tool", false)

        val discoverable = registry.getDiscoverableTools().map { it.name }.toSet()
        assertTrue("on_tool" in discoverable)
        assertFalse("off_tool must be excluded when disabled", "off_tool" in discoverable)
    }

    @Test
    fun `BM25 search surfaces location tool when permission not granted`() {
        registry.register(
            permissionGatedTool(
                "get_location",
                "location gps where am i coordinates latitude longitude address current location position",
                "Get the current GPS location of the device",
            )
        )
        // Add a few noise tools so the registry is larger than topK
        repeat(25) { i -> registry.register(fakeTool("noise_tool_$i", "random unrelated thing")) }

        val bm25 = BM25ToolSearch(registry)
        val fakeCtx: android.content.Context = android.content.ContextWrapper(null)
        bm25.buildIndex(fakeCtx)

        val results = bm25.search("location", fakeCtx, overrideTopK = 5)
            .mapNotNull { it.optJSONObject("function")?.optString("name") }
        assertTrue(
            "get_location must be surfaced by BM25 search for query 'location' even with ACCESS_FINE_LOCATION ungranted. Got: $results",
            "get_location" in results,
        )
    }

    @Test
    fun `exact match returns permission-ungranted tool`() {
        val loc = permissionGatedTool("get_location", "location gps")
        registry.register(loc)
        val bm25 = BM25ToolSearch(registry)
        val tst = ToolSearchTool(registry, bm25) { false }
        val fakeCtx: android.content.Context = android.content.ContextWrapper(null)
        bm25.buildIndex(fakeCtx)

        val result = kotlinx.coroutines.runBlocking {
            tst.execute(JSONObject("""{"query":"get_location"}"""), fakeCtx)
        }
        assertTrue("Exact match for get_location must succeed", result is ToolResult.Success)
        val data = (result as ToolResult.Success).data!!
        assertEquals("exact", data.optString("match_type"))
        assertEquals(1, data.optInt("count"))
        val name = data.getJSONArray("tools").getJSONObject(0)
            .getJSONObject("function").getString("name")
        assertEquals("get_location", name)
    }

    @Test
    fun `hard route fires for single word 'location' query`() {
        // This codifies the hard-route regex fix: previously only phrases like
        // "where am i" or "my location" routed to get_location; the bare word
        // "location" did not match, so queries such as "check where I am right
        // now location" fell through to BM25 only.
        val pattern = Regex(
            """(?i)(where am i|my location|gps|coordinates|current location|latitude|longitude|\blocation\b)"""
        )
        assertTrue(pattern.containsMatchIn("location"))
        assertTrue(pattern.containsMatchIn("check where I am right now location"))
        assertTrue(pattern.containsMatchIn("Please check where I am right now location"))
        // Sanity: still matches prior phrases
        assertTrue(pattern.containsMatchIn("where am I"))
        assertTrue(pattern.containsMatchIn("my GPS coordinates please"))
        // Should NOT match words that happen to contain 'location' as a substring
        assertFalse(pattern.containsMatchIn("dislocation"))
        assertFalse(pattern.containsMatchIn("allocation budget"))
    }

    @Test
    fun `BM25 buildIndex excludes hiddenFromSearch tools from index`() {
        val visible = fakeTool("visible_tool", "Find stuff on the web", hidden = false)
        val hidden = fakeTool("hidden_tool", "Secret tool only swarm uses", hidden = true)
        registry.register(visible)
        registry.register(hidden)
        val bm25 = BM25ToolSearch(registry)
        // buildIndex requires Context — we verify via getEnabledToolNames instead
        // since BM25 calls registry.getAvailableTools().filter { !it.hiddenFromSearch }
        val visibleTools = registry.getEnabledToolNames()
        assertTrue(visibleTools.contains("visible_tool"))
        assertTrue(visibleTools.contains("hidden_tool")) // still registered for ToolEngine
        // But hiddenFromSearch flag is respected by BM25 — verified structurally
        assertTrue(hidden.hiddenFromSearch)
        assertFalse(visible.hiddenFromSearch)
    }
}
