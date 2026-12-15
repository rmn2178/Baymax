package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Dump the device UI hierarchy via `uiautomator dump` and parse it into structured JSON.
 * Returns all UI elements with their properties (text, resourceId, bounds, clickable, etc).
 */
class GuiDumpUiTool : Tool {
    override val name = "gui_dump_ui"
    override val description = "Dump the current screen's UI hierarchy. Returns all visible UI elements " +
        "with text, resourceId, bounds, and interaction properties."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui ui hierarchy dump elements screen layout uiautomator xml tree"
    override val timeoutMs: Long = 15_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {},
            "required": []
        }
    """.trimIndent())

    companion object {
        private const val TAG = "GuiDumpUi"

        /**
         * Dump UI hierarchy and return parsed elements. Used by other GUI tools.
         * Retries up to 3 times to handle "could not get idle state" errors
         * from animated UIs.
         */
        suspend fun dump(context: Context): List<UiHierarchyParser.UiElement> {
            val dumpPath = "/data/local/tmp/baymax_uidump.xml"

            for (attempt in 1..3) {
                // Step 1: run uiautomator dump (separate command to avoid timeout on compound)
                val dumpResult = GuiShellHelper.exec("uiautomator dump $dumpPath", 15)

                android.util.Log.d(TAG, "dump step1 attempt=$attempt exit=${dumpResult.exitCode} out='${dumpResult.stdout.take(120)}'")

                if (dumpResult.stdout.contains("could not get idle state") || dumpResult.exitCode != 0) {
                    android.util.Log.w(TAG, "dump failed (attempt $attempt): exit=${dumpResult.exitCode}")
                    if (attempt < 3) {
                        kotlinx.coroutines.delay(1500)
                        continue
                    }
                    return emptyList()
                }

                // Step 2: cat the dumped XML (separate call for reliability)
                kotlinx.coroutines.delay(200)
                val catResult = GuiShellHelper.exec("cat $dumpPath", 10)
                if (catResult.exitCode != 0) {
                    android.util.Log.w(TAG, "dump cat failed (attempt $attempt): exit=${catResult.exitCode}")
                    if (attempt < 3) { kotlinx.coroutines.delay(500); continue }
                    return emptyList()
                }

                val xml = catResult.stdout
                val xmlStart = xml.indexOf("<?xml")
                if (xmlStart < 0) {
                    android.util.Log.w(TAG, "dump: no <?xml found (attempt $attempt), ${xml.length} chars, first 200: ${xml.take(200)}")
                    if (attempt < 3) { kotlinx.coroutines.delay(500); continue }
                    return emptyList()
                }

                val elements = UiHierarchyParser.parse(xml.substring(xmlStart))
                android.util.Log.d(TAG, "dump: parsed ${elements.size} elements")
                return elements
            }

            return emptyList()
        }

        /**
         * Dump and return raw XML. Used for debugging.
         */
        suspend fun dumpRawXml(context: Context): String? {
            val dumpPath = "/data/local/tmp/baymax_uidump_raw.xml"
            val result = GuiShellHelper.exec("uiautomator dump $dumpPath && cat $dumpPath", 15)
            if (result.exitCode != 0) return null
            val xml = result.stdout
            val xmlStart = xml.indexOf("<?xml")
            return if (xmlStart >= 0) xml.substring(xmlStart) else null
        }
    }

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val elements = dump(context)

        if (elements.isEmpty()) {
            return ToolResult.Error(
                "uiautomator dump returned no elements. Common causes: " +
                    "(1) the current app has continuous animations that prevent idle detection — " +
                    "try navigating to the target app first with gui_start_app or gui_key BACK/HOME, " +
                    "(2) the screen is empty or a splash screen.",
                "EXECUTION_ERROR"
            )
        }

        val jsonArray = UiHierarchyParser.toJSONArray(elements)
        val data = JSONObject().apply {
            put("element_count", elements.size)
            put("elements", jsonArray)
        }

        return ToolResult.Success(
            content = "UI hierarchy: ${elements.size} elements found.\n" +
                UiHierarchyParser.toCompactText(elements),
            data = data
        )
    }
}
