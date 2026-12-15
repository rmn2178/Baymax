package com.baymax.app.tools.impl.gui

import org.json.JSONArray
import org.json.JSONObject
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory
import java.io.StringReader

/**
 * Parses the XML output of `uiautomator dump` into structured JSON.
 * Each node becomes a JSON object with all relevant attributes.
 */
object UiHierarchyParser {

    data class UiElement(
        val index: Int,
        val className: String,
        val text: String,
        val resourceId: String,
        val contentDesc: String,
        val packageName: String,
        val bounds: IntArray,  // [left, top, right, bottom]
        val centerX: Int,
        val centerY: Int,
        val clickable: Boolean,
        val longClickable: Boolean,
        val scrollable: Boolean,
        val focusable: Boolean,
        val checkable: Boolean,
        val checked: Boolean,
        val enabled: Boolean,
        val selected: Boolean,
        val depth: Int
    ) {
        val isInteractable: Boolean
            get() = enabled && (clickable || longClickable || focusable || scrollable || checkable
                // Many apps (Telegram, etc.) use custom views that handle touch but
                // report clickable=false. Include views with meaningful content/desc.
                || (contentDesc.isNotBlank() && bounds.size == 4 && bounds[2] - bounds[0] > 20 && bounds[3] - bounds[1] > 20)
                || (text.isNotBlank() && className.contains("Text", true) && bounds.size == 4 && bounds[2] - bounds[0] > 20)
            )

        fun toJSON(numberedId: Int): JSONObject = JSONObject().apply {
            put("id", numberedId)
            put("class", className.substringAfterLast('.'))
            put("text", text)
            put("resourceId", resourceId)
            put("contentDesc", contentDesc)
            put("package", packageName)
            put("bounds", JSONArray(bounds.toList()))
            put("center", JSONArray(listOf(centerX, centerY)))
            put("clickable", clickable)
            put("longClickable", longClickable)
            put("scrollable", scrollable)
            put("focusable", focusable)
            put("checkable", checkable)
            put("checked", checked)
            put("enabled", enabled)
            put("selected", selected)
        }

        /**
         * Compact one-line representation for LLM prompts.
         * e.g.: [3] Button "Submit" (540,1180) clickable
         */
        fun toCompactString(numberedId: Int): String = buildString {
            append("[$numberedId] ")
            append(className.substringAfterLast('.'))
            if (text.isNotEmpty()) append(" \"${text.take(50)}\"")
            if (contentDesc.isNotEmpty() && contentDesc != text) append(" desc=\"${contentDesc.take(50)}\"")
            if (resourceId.isNotEmpty()) append(" id=${resourceId.substringAfterLast('/')}")
            append(" ($centerX,$centerY)")
            val attrs = mutableListOf<String>()
            if (clickable) attrs.add("clickable")
            if (longClickable) attrs.add("long-clickable")
            if (scrollable) attrs.add("scrollable")
            if (focusable) attrs.add("focusable")
            if (checkable) attrs.add("checkable")
            if (checked) attrs.add("checked")
            if (selected) attrs.add("selected")
            if (!enabled) attrs.add("disabled")
            if (attrs.isNotEmpty()) append(" ${attrs.joinToString(",")}")
        }
    }

    /**
     * Parse uiautomator dump XML into a flat list of UiElements.
     */
    fun parse(xml: String): List<UiElement> {
        if (xml.isBlank()) return emptyList()

        val elements = mutableListOf<UiElement>()
        var nodeIndex = 0
        var depth = 0

        try {
            val factory = XmlPullParserFactory.newInstance()
            factory.isNamespaceAware = false
            val parser = factory.newPullParser()
            parser.setInput(StringReader(xml))

            var eventType = parser.eventType
            while (eventType != XmlPullParser.END_DOCUMENT) {
                when (eventType) {
                    XmlPullParser.START_TAG -> {
                        if (parser.name == "node") {
                            val element = parseNode(parser, nodeIndex, depth)
                            if (element != null) {
                                elements.add(element)
                                nodeIndex++
                            }
                            depth++
                        }
                    }
                    XmlPullParser.END_TAG -> {
                        if (parser.name == "node") {
                            depth--
                        }
                    }
                }
                eventType = parser.next()
            }
        } catch (e: Exception) {
            // Fallback: try regex-based parsing for robustness
            try {
                return parseWithRegex(xml)
            } catch (_: Exception) {}
        }

        return elements
    }

    /**
     * Fallback regex-based parser for environments where XmlPullParser may not work
     * (e.g. unit tests without Android runtime).
     */
    private fun parseWithRegex(xml: String): List<UiElement> {
        val elements = mutableListOf<UiElement>()
        val nodePattern = Regex("""<node\s+([^>]+?)(?:/>|>)""")
        var index = 0

        for (match in nodePattern.findAll(xml)) {
            val attrs = match.groupValues[1]
            fun attr(name: String): String {
                val attrMatch = Regex("""$name="([^"]*?)"""").find(attrs)
                return attrMatch?.groupValues?.get(1) ?: ""
            }

            val className = attr("class")
            if (className.isEmpty()) continue

            val boundsStr = attr("bounds")
            val bounds = parseBounds(boundsStr)

            elements.add(UiElement(
                index = index,
                className = className,
                text = attr("text"),
                resourceId = attr("resource-id"),
                contentDesc = attr("content-desc"),
                packageName = attr("package"),
                bounds = bounds,
                centerX = (bounds[0] + bounds[2]) / 2,
                centerY = (bounds[1] + bounds[3]) / 2,
                clickable = attr("clickable") == "true",
                longClickable = attr("long-clickable") == "true",
                scrollable = attr("scrollable") == "true",
                focusable = attr("focusable") == "true",
                checkable = attr("checkable") == "true",
                checked = attr("checked") == "true",
                enabled = attr("enabled") != "false",
                selected = attr("selected") == "true",
                depth = 0 // depth not reliably tracked in regex mode
            ))
            index++
        }

        return elements
    }

    /**
     * Filter to only interactable elements and assign sequential IDs.
     */
    fun filterInteractable(elements: List<UiElement>): List<UiElement> {
        return elements.filter { it.isInteractable }
    }

    /**
     * Convert element list to compact text for LLM prompts.
     */
    fun toCompactText(elements: List<UiElement>): String {
        return elements.mapIndexed { idx, el ->
            el.toCompactString(idx + 1)
        }.joinToString("\n")
    }

    /**
     * Convert element list to JSON array.
     */
    fun toJSONArray(elements: List<UiElement>): JSONArray {
        val arr = JSONArray()
        elements.forEachIndexed { idx, el ->
            arr.put(el.toJSON(idx + 1))
        }
        return arr
    }

    /**
     * Find element by text, resourceId, or contentDesc.
     */
    fun findElement(
        elements: List<UiElement>,
        text: String? = null,
        resourceId: String? = null,
        contentDesc: String? = null
    ): UiElement? {
        return elements.find { el ->
            (text != null && el.text.contains(text, ignoreCase = true)) ||
            (resourceId != null && el.resourceId.contains(resourceId, ignoreCase = true)) ||
            (contentDesc != null && el.contentDesc.contains(contentDesc, ignoreCase = true))
        }
    }

    private fun parseNode(parser: XmlPullParser, index: Int, depth: Int): UiElement? {
        val className = parser.getAttributeValue(null, "class") ?: return null
        val text = parser.getAttributeValue(null, "text") ?: ""
        val resourceId = parser.getAttributeValue(null, "resource-id") ?: ""
        val contentDesc = parser.getAttributeValue(null, "content-desc") ?: ""
        val packageName = parser.getAttributeValue(null, "package") ?: ""
        val boundsStr = parser.getAttributeValue(null, "bounds") ?: ""

        val bounds = parseBounds(boundsStr)
        val centerX = (bounds[0] + bounds[2]) / 2
        val centerY = (bounds[1] + bounds[3]) / 2

        return UiElement(
            index = index,
            className = className,
            text = text,
            resourceId = resourceId,
            contentDesc = contentDesc,
            packageName = packageName,
            bounds = bounds,
            centerX = centerX,
            centerY = centerY,
            clickable = parser.getAttributeValue(null, "clickable") == "true",
            longClickable = parser.getAttributeValue(null, "long-clickable") == "true",
            scrollable = parser.getAttributeValue(null, "scrollable") == "true",
            focusable = parser.getAttributeValue(null, "focusable") == "true",
            checkable = parser.getAttributeValue(null, "checkable") == "true",
            checked = parser.getAttributeValue(null, "checked") == "true",
            enabled = parser.getAttributeValue(null, "enabled") != "false",
            selected = parser.getAttributeValue(null, "selected") == "true",
            depth = depth
        )
    }

    /**
     * Parse bounds string like "[0,0][1080,1920]" into [left, top, right, bottom].
     */
    private fun parseBounds(boundsStr: String): IntArray {
        try {
            val numbers = Regex("""\d+""").findAll(boundsStr).map { it.value.toInt() }.toList()
            if (numbers.size >= 4) {
                return intArrayOf(numbers[0], numbers[1], numbers[2], numbers[3])
            }
        } catch (_: Exception) {}
        return intArrayOf(0, 0, 0, 0)
    }
}
