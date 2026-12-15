package com.baymax.app.tools.impl

import android.content.Context
import android.util.Log
import com.baymax.app.memory.BaymaxDatabase
import com.baymax.app.memory.MemoryFactEntity
import com.baymax.app.memory.MemoryManager
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Tool for the agent to save, recall, and manage memories (facts).
 *
 * Actions:
 *   - save: Store a fact (key-value) with category and tier
 *   - recall: Search for memories matching a query
 *   - list: List all memories, optionally filtered by category/tier
 *   - delete: Remove a fact by key
 *
 * Tiers:
 *   - short_term: Temporary facts, auto-expire after 24h if not accessed
 *   - long_term: Permanent facts, important information to remember forever
 *
 * Categories: preference, fact, relationship, routine, date
 */
class ManageMemoryTool : Tool {
    override val name = "manage_memory"
    override val description = "Save, recall, list, or delete memories/facts about the user. " +
        "Use this to remember important information the user shares (names, preferences, relationships, dates). " +
        "Actions: 'save' (store a new fact), 'recall' (search for facts by query), " +
        "'list' (show all facts), 'delete' (remove a fact by key). " +
        "Tiers: 'short_term' (temporary) or 'long_term' (permanent). " +
        "Categories: 'preference', 'fact', 'relationship', 'routine', 'date'."
    override val requiredPermissions = listOf<String>()
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["save", "recall", "list", "delete"],
                    "description": "Action to perform"
                },
                "key": {
                    "type": "string",
                    "description": "Short descriptive key for the memory (e.g. 'wife_name', 'favorite_color')"
                },
                "value": {
                    "type": "string",
                    "description": "The content/value of the memory"
                },
                "category": {
                    "type": "string",
                    "enum": ["preference", "fact", "relationship", "routine", "date"],
                    "description": "Category of the memory (default: 'fact')"
                },
                "tier": {
                    "type": "string",
                    "enum": ["short_term", "long_term"],
                    "description": "Storage tier (default: 'long_term' for important facts)"
                },
                "query": {
                    "type": "string",
                    "description": "Search query for recall action"
                },
                "importance": {
                    "type": "number",
                    "description": "Importance score 0.0-1.0 (default: 0.7)"
                }
            },
            "required": ["action"]
        }
    """.trimIndent())

    private val TAG = "ManageMemoryTool"

    override suspend fun execute(params: JSONObject, context: Context): ToolResult = withContext(Dispatchers.IO) {
        val action = params.optString("action", "")
        val memoryManager = MemoryManager.getInstance(context)

        when (action) {
            "save" -> {
                val key = params.optString("key", "")
                val value = params.optString("value", "")
                if (key.isBlank() || value.isBlank()) {
                    return@withContext ToolResult.Error("Both 'key' and 'value' are required for save.", "INVALID_PARAMS")
                }
                val category = params.optString("category", "fact")
                val tier = params.optString("tier", "long_term")
                val importance = params.optDouble("importance", 0.7).toFloat()

                try {
                    val fact = memoryManager.addFact(
                        key = key,
                        value = value,
                        category = category,
                        tier = tier,
                        importance = importance
                    )
                    Log.i(TAG, "Saved memory: $key = ${value.take(50)} (tier=$tier, cat=$category)")
                    ToolResult.Success(
                        content = "Memory saved: \"$key\" = \"$value\" (tier: $tier, category: $category, importance: $importance)",
                        data = JSONObject().apply {
                            put("id", fact.id)
                            put("key", fact.key)
                            put("value", fact.value)
                            put("tier", fact.tier)
                            put("category", fact.category)
                        }
                    )
                } catch (e: Exception) {
                    ToolResult.Error("Failed to save memory: ${e.message}", "EXECUTION_ERROR")
                }
            }

            "recall" -> {
                val query = params.optString("query", params.optString("key", ""))
                if (query.isBlank()) {
                    return@withContext ToolResult.Error("'query' is required for recall.", "INVALID_PARAMS")
                }
                try {
                    val facts = memoryManager.searchMemories(query)
                    if (facts.isEmpty()) {
                        ToolResult.Success(
                            content = "No memories found matching \"$query\".",
                            data = JSONObject().put("count", 0).put("memories", JSONArray())
                        )
                    } else {
                        val arr = JSONArray()
                        facts.forEach { f ->
                            arr.put(JSONObject().apply {
                                put("key", f.key)
                                put("value", f.value)
                                put("category", f.category)
                                put("tier", f.tier)
                                put("importance", f.importance)
                            })
                        }
                        val summary = facts.joinToString("\n") { "• ${it.key}: ${it.value}" }
                        ToolResult.Success(
                            content = "Found ${facts.size} memories:\n$summary",
                            data = JSONObject().put("count", facts.size).put("memories", arr)
                        )
                    }
                } catch (e: Exception) {
                    ToolResult.Error("Failed to recall memories: ${e.message}", "EXECUTION_ERROR")
                }
            }

            "list" -> {
                try {
                    val category = params.optString("category", "").takeIf { it.isNotBlank() }
                    val tier = params.optString("tier", "").takeIf { it.isNotBlank() }
                    val facts = memoryManager.getMemories(category, tier)
                    if (facts.isEmpty()) {
                        ToolResult.Success(
                            content = "No memories stored${category?.let { " in category '$it'" } ?: ""}${tier?.let { " ($it)" } ?: ""}.",
                            data = JSONObject().put("count", 0)
                        )
                    } else {
                        val summary = facts.take(20).joinToString("\n") { "• [${it.category}/${it.tier}] ${it.key}: ${it.value}" }
                        val suffix = if (facts.size > 20) "\n... and ${facts.size - 20} more" else ""
                        ToolResult.Success(
                            content = "${facts.size} memories found:\n$summary$suffix",
                            data = JSONObject().put("count", facts.size)
                        )
                    }
                } catch (e: Exception) {
                    ToolResult.Error("Failed to list memories: ${e.message}", "EXECUTION_ERROR")
                }
            }

            "delete" -> {
                val key = params.optString("key", "")
                if (key.isBlank()) {
                    return@withContext ToolResult.Error("'key' is required for delete.", "INVALID_PARAMS")
                }
                try {
                    // Find fact by key first
                    val facts = memoryManager.searchMemories(key)
                    val match = facts.firstOrNull { it.key.equals(key, ignoreCase = true) }
                    if (match != null) {
                        memoryManager.deleteFact(match.id)
                        Log.i(TAG, "Deleted memory: $key")
                        ToolResult.Success(content = "Memory \"$key\" deleted.")
                    } else {
                        ToolResult.Success(content = "No memory found with key \"$key\".")
                    }
                } catch (e: Exception) {
                    ToolResult.Error("Failed to delete memory: ${e.message}", "EXECUTION_ERROR")
                }
            }

            else -> ToolResult.Error("Unknown action: $action. Use 'save', 'recall', 'list', or 'delete'.", "INVALID_PARAMS")
        }
    }
}
