package com.baymax.app.tools

import android.content.Context
import org.json.JSONObject

interface Tool {
    val name: String
    /** Short description shown to the LLM in the tool schema (keep under 80 chars). */
    val description: String
    val parametersSchema: JSONObject
    val requiredPermissions: List<String>

    /**
     * Rich keywords for BM25 search indexing. Include synonyms, alternate phrasings,
     * and related concepts so the tool is found even when the user's query has zero
     * lexical overlap with the short [description].
     *
     * Example: StorageInfoTool might have description="Get storage usage breakdown"
     * but searchKeywords="storage disk space free space internal external sdcard
     * how much space available gigabytes megabytes usage breakdown"
     */
    val searchKeywords: String get() = ""

    /**
     * Prompt examples for tool-selection retrieval are loaded from
     * `assets/tool_prompt_examples/<tool_name>.json` (an array of
     * `{"prompt": "..."}` objects). They are NOT defined on the Tool class
     * itself — keeping them as data files lets us iterate on examples without
     * touching Kotlin source. See [BM25ToolSearch.loadPromptExamples].
     */

    /**
     * If true, this tool is excluded from BM25 index and ToolSearchTool results.
     * Use for internal tools that should be executable by ToolEngine but never
     * discovered or shown to the agent via tools_search.
     */
    val hiddenFromSearch: Boolean get() = false

    fun isAvailable(context: Context): Boolean {
        return requiredPermissions.all { perm ->
            // Normalise exactly the same way ToolPermissions.checkPermission()
            // does — otherwise "special" permissions like
            // `baymax.special.NOTIFICATION_LISTENER` get `android.permission.`
            // wrongly prepended and [AndroidPermissionUtils.isGranted] returns
            // false even when the user has actually granted access in system
            // Settings. That produced a spurious TOOL_UNAVAILABLE on the 2nd
            // and subsequent calls in the same session, after the one-shot
            // `forceApproval=true` retry had expired.
            val fullPerm = when {
                perm.startsWith("android.permission.") -> perm
                perm.startsWith("baymax.special.") -> perm
                else -> "android.permission.$perm"
            }
            AndroidPermissionUtils.isGranted(context, fullPerm)
        }
    }

    /** Per-tool timeout in ms. Override for slow tools like image generation. */
    val timeoutMs: Long get() = 30_000L

    suspend fun execute(params: JSONObject, context: Context): ToolResult
}
