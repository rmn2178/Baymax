package com.baymax.app.tools.selection.benchmark

import android.content.Context
import org.json.JSONArray

object ToolSelectionBenchmarkCorpus {
    fun load(context: Context, assetPath: String = "tool_selection/benchmark_corpus.v1.json"): List<ToolSelectionBenchmarkCase> {
        val json = context.assets.open(assetPath).bufferedReader().use { it.readText() }
        val arr = JSONArray(json)
        return buildList {
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                add(
                    ToolSelectionBenchmarkCase(
                        id = obj.getString("id"),
                        prompt = obj.getString("prompt"),
                        category = obj.getString("category"),
                        language = obj.optString("language", "en"),
                        lengthBucket = obj.optString("lengthBucket", "medium"),
                        shouldUseTools = obj.optBoolean("shouldUseTools", true),
                        goldToolsPrimary = jsonArrayToList(obj.optJSONArray("goldToolsPrimary")),
                        goldToolsSecondary = jsonArrayToList(obj.optJSONArray("goldToolsSecondary")),
                        notes = obj.optString("notes", ""),
                    )
                )
            }
        }
    }

    private fun jsonArrayToList(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        return buildList {
            for (i in 0 until arr.length()) add(arr.getString(i))
        }
    }
}
