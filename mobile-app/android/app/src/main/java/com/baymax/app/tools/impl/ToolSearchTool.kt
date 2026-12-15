package com.baymax.app.tools.impl

import android.content.Context
import android.util.Log
import com.baymax.app.tools.AndroidPermissionUtils
import com.baymax.app.tools.BM25ToolSearch
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolRegistry
import com.baymax.app.tools.ToolResult
import java.util.concurrent.ConcurrentHashMap
import org.json.JSONArray
import org.json.JSONObject

/**
 * The single gateway tool exposed to the agent.
 *
 * The agent ALWAYS starts with exactly this one tool. It calls tools_search(query) to discover
 * other tools on demand. The orchestrator accumulates returned schemas and makes them available for
 * subsequent tool calls — preserving the KV-cache by never changing the system prompt.
 *
 * Design invariants:
 * - Swarm tools are NEVER returned, NEVER mentioned in descriptions.
 * - GUI Agent tools are returned only when [guiAgentEnabled] returns true.
 * - Exact tool name match returns just that one tool.
 * - Generic query returns top 3 BM25 results.
 */
class ToolSearchTool(
        private val registry: ToolRegistry,
        private val bm25: BM25ToolSearch,
        private val guiAgentEnabled: () -> Boolean,
) : Tool {

  override val name = NAME
  override val requiredPermissions = emptyList<String>()
  override val searchKeywords = ""
  // This tool itself should not be discoverable via search
  override val hiddenFromSearch = true

  override val parametersSchema: JSONObject =
          JSONObject(
                  """
        {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Multi-phrase query describing the capability you need. Combine 6-10 different formulations on one line, separated by ' | ': the user-style request, 1-2 paraphrases, the action verb + object, plausible synonyms, and any concrete keywords (e.g. file names, app names, API terms). Avoid single-word queries — they retrieve poorly. Example: 'check the weather | weather forecast for today | what's the temperature outside | rain chance | search the web for weather in <city>'. To fetch a specific tool by id, pass only its exact snake_case name."
                }
            },
            "required": ["query"]
        }
    """.trimIndent()
          )

  /**
   * Dynamic description — includes GUI Agent section only when it is enabled. Evaluated fresh each
   * call so config changes take effect without restart.
   */
  override val description: String
    get() = buildDescription()

  override suspend fun execute(params: JSONObject, context: Context): ToolResult {
    val query = params.optString("query", "").trim()
    if (query.isBlank()) {
      return ToolResult.Error("query parameter is required", "INVALID_PARAMS")
    }

    // Exact tool name match — skip BM25 and return just this one tool.
    // NOTE: we intentionally do NOT require `isAvailable(context)` here.
    // Android runtime permissions are volatile: the user may not have
    // granted them yet but the LLM must still be able to discover the tool
    // so it can attempt to use it and surface a clear PERMISSION_DENIED
    // error from ToolEngine, which prompts the user to grant access.
    val exactTool = registry.getTool(query)
    if (exactTool != null && !isHidden(exactTool.name) && !isUnreachable(exactTool, context)) {
      val schema = registry.schemaFor(exactTool)
      Log.d(TAG, "Exact match: $query")
      return ToolResult.Success(
              content = "Found tool: ${exactTool.name}. Schema is in the 'tools' field.",
              data =
                      JSONObject().apply {
                        put("tools", JSONArray().put(schema))
                        put("count", 1)
                        put("match_type", "exact")
                      }
      )
    }

    // BM25 search — over-fetch then filter hidden tools, return top 3.
    // Same rationale as above: do not filter by `isAvailable` here. The
    // BM25 index itself includes tools with ungranted permissions so the
    // LLM can discover them; ToolEngine enforces permissions at execute
    // time.
    //
    // Uses searchDetailed() so we can (a) respect hard-route matches even
    // when the tool is flagged unreachable — the author's strong opinion
    // beats our cautious reachability heuristic, and (b) emit a structured
    // telemetry log distinguishing "kept" from "filtered out, with reason".
    val detailed = bm25.searchDetailed(query, context, overrideTopK = 20)
    val hardRouteSet: Set<String> = detailed.hardRouteMatches.flatMap { it.toolNames }.toSet()
    val dropped = mutableListOf<Pair<String, String>>() // (toolName, reason)
    val filtered =
            detailed.schemas
                    .filter { schema ->
                      val toolName = schema.optJSONObject("function")?.optString("name") ?: ""
                      if (toolName.isEmpty()) return@filter false
                      if (isHidden(toolName)) {
                        dropped += toolName to "hidden"
                        return@filter false
                      }
                      val tool = registry.getTool(toolName)
                      if (tool == null) {
                        dropped += toolName to "not_registered"
                        return@filter false
                      }
                      // Hard-routed tools survive the reachability check: the
                      // LLM's attempt to use them will surface a clear
                      // PERMISSION_DENIED, which is a much better failure mode
                      // than silently swapping in an unrelated tool.
                      if (toolName !in hardRouteSet && isUnreachable(tool, context)) {
                        dropped += toolName to "unreachable"
                        return@filter false
                      }
                      true
                    }
                    .take(3)

    // Structured telemetry so tool-selection problems are debuggable without
    // re-instrumenting. Format: selected (with reason + score), then dropped.
    if (Log.isLoggable(TAG, Log.DEBUG) || filtered.size < 3) {
      val scoreByName = detailed.toolScores.associate { it.toolName to it }
      val keptSummary = filtered.joinToString { schema ->
        val n = schema.optJSONObject("function")?.optString("name") ?: "?"
        val s = scoreByName[n]
        "$n(${s?.reason ?: "?"},${"%.2f".format(s?.score ?: 0.0)})"
      }
      val dropSummary = if (dropped.isEmpty()) "" else " dropped=[${dropped.joinToString { "${it.first}(${it.second})" }}]"
      Log.d(TAG, "tools_search \"${query.take(80)}\" → [$keptSummary]$dropSummary")
    }

    if (filtered.isEmpty()) {
      return ToolResult.Success(
              content = "No tools found matching \"$query\". Try a different description.",
              data =
                      JSONObject().apply {
                        put("tools", JSONArray())
                        put("count", 0)
                      }
      )
    }

    val toolsArray = JSONArray()
    filtered.forEach { toolsArray.put(it) }

    return ToolResult.Success(
            content =
                    "Found ${filtered.size} tool(s) for \"$query\". Schemas are in the 'tools' field. You can now call any of the returned tools.",
            data =
                    JSONObject().apply {
                      put("tools", toolsArray)
                      put("count", filtered.size)
                      put("match_type", "search")
                    }
    )
  }

  /**
   * True iff [tool] requires one or more Android runtime permissions that are not declared in the
   * app's manifest. Such tools can never be granted, so pointing the LLM at them would loop on
   * PERMISSION_DENIED without a recovery path (review M7). Warn once per tool.
   *
   * Synthetic "special access" sentinels (notification listener, write settings,
   * system alert window, manage external storage) are intentionally skipped: they
   * are not `<uses-permission>` entries — they are granted via a Settings intent.
   * Treating their sentinel strings as missing manifest permissions would silently
   * hide every tool that uses one (this was exactly why `app_notifications` was
   * invisible to `tools_search`).
   */
  private fun isUnreachable(tool: Tool, context: Context): Boolean {
    if (tool.requiredPermissions.isEmpty()) return false
    for (perm in tool.requiredPermissions) {
      // Special-access sentinels are not backed by manifest <uses-permission>
      // entries; skip the manifest-declared check for them.
      if (AndroidPermissionUtils.isSpecialPermission(perm)) continue
      // Only gate on strings that look like real Android permissions — either
      // fully-qualified (`android.permission.FOO`) or bare uppercase names
      // (`READ_CONTACTS`). Anything else is treated as opaque and left alone
      // so novel permission schemes cannot accidentally mask tools.
      val looksLikePermission = perm.startsWith("android.permission.") ||
              perm.matches(Regex("^[A-Z][A-Z0-9_]*$"))
      if (!looksLikePermission) continue
      val full = if (perm.startsWith("android.permission.")) perm else "android.permission.$perm"
      if (!AndroidPermissionUtils.isDeclaredInManifest(context, full)) {
        if (warnedUnreachableTools.add(tool.name)) {
          Log.w(
                  TAG,
                  "Tool '${tool.name}' requires $full which is not declared in the manifest — hiding from search."
          )
        }
        return true
      }
    }
    return false
  }

  /**
   * Whether a tool is hidden from the agent (excluded from search results). Called at query time so
   * it always reflects current config state.
   */
  internal fun isHidden(toolName: String): Boolean {
    if (toolName == name) return true // never self-reference
    if (toolName in SWARM_TOOL_NAMES) return true
    if (toolName.startsWith("gui_") || toolName == "shell_unrestricted") {
      return !guiAgentEnabled()
    }
    return false
  }

  private fun buildDescription(): String {
    val guiLine =
            if (guiAgentEnabled()) {
              "\n• GUI Agent: full cross-app visual control via ADB bridge (tap, swipe, type, screenshot, UI automation)"
            } else ""

    return """
Search for tools by describing what you want to do. Returns up to 3 matching tool schemas.
Pass an exact snake_case tool name to get just that tool's schema.
The returned tools are immediately available for your next call.

HOW TO QUERY (this matters — single words rarely work):
The search is keyword-based (BM25) over each tool's name, description, synonyms
and example user prompts. Give it MULTIPLE different formulations of what you
want in ONE query, separated by " | ". Include:
  1. The user's request as-is (or paraphrased).
  2. 1-2 reworded versions using different vocabulary.
  3. The core action verb + object ("send sms", "open url", "take photo").
  4. Likely synonyms / domain terms the tool's description might use
     ("weather" -> also try "forecast", "temperature", "web search weather").
  5. Any concrete nouns from the task (app names, file types, API names).
Good:  "check the weather | weather forecast today | temperature outside | rain chance | search web for weather in Paris"
Bad:   "weather"   (one word — almost always misses the right tool)
Bad:   "can you help me"   (no action keywords)

You have access to these capabilities (grouped by category):
• Phone hardware: camera, flashlight, sensors, volume, brightness, Bluetooth, WiFi, NFC, battery
• Communication: SMS, phone calls, contacts, Telegram, WhatsApp, email
• Files & storage: read, write, search, download, PDF, media gallery
• Web & info: web search, fetch URLs, web scrape, RSS feeds, translate, maps
• Productivity: calendar, alarms, timers, reminders, cron jobs (scheduled tasks)
• AI tools: image analysis, OCR (text from images), summarize, code interpreter, generate images
• System: shell commands, app management, system info, notifications, settings navigation
• Memory: save and recall facts about the user$guiLine

When the user asks "what can you do?" or "what are your capabilities?", summarise the categories
above directly — you do NOT need to call tools_search first.
        """.trimIndent()
  }

  companion object {
    private const val TAG = "ToolSearchTool"
    const val NAME = "tools_search"

    /** Warn-once cache so unreachable-tool logs don't spam logcat. */
    private val warnedUnreachableTools: MutableSet<String> =
            java.util.Collections.newSetFromMap(ConcurrentHashMap())

    /** Swarm tool names permanently hidden from the agent. */
    val SWARM_TOOL_NAMES: Set<String> =
            setOf(
                    "swarm_inject_task",
                    "swarm_send_message",
                    "swarm_submit_result",
            )

    /** GUI Agent tool names (hidden when GUI Agent feature is disabled). */
    val GUI_TOOL_NAMES: Set<String> =
            setOf(
                    "shell_unrestricted",
                    "gui_screenshot",
                    "gui_dump_ui",
                    "gui_get_elements",
                    "gui_annotate",
                    "gui_tap",
                    "gui_type_text",
                    "gui_swipe",
                    "gui_key",
                    "gui_start_app",
                    "gui_find_and_tap",
                    "gui_wait_for",
                    "gui_scroll_to_find",
                    "gui_replay_task",
                    "gui_agent",
            )
  }
}
