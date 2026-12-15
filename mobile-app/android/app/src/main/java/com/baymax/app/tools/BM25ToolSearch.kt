package com.baymax.app.tools

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.ln

/**
 * Two-stage tool selection: Hard-route → BM25 fallback.
 *
 * Stage 1: Pattern-match user intent to specific tools with high confidence.
 *          If matched, those tools are GUARANTEED in the result.
 * Stage 2: BM25 scoring fills remaining slots from the full tool registry.
 *
 * References:
 * - https://www.anthropic.com/engineering/advanced-tool-use
 * - https://www.anthropic.com/engineering/contextual-retrieval
 */
class BM25ToolSearch(
    private val registry: ToolRegistry,
    private val topK: Int = 12,
    private val k1: Double = 1.5,
    private val b: Double = 0.75,
    private val syntheticDocuments: List<SyntheticDocument> = emptyList(),
) {
    private data class ToolDoc(
        val toolName: String,
        val schema: JSONObject,
        /**
         * Weighted term frequency. Each field (name / examples / keywords /
         * description / param descriptions) is tokenized separately and its
         * counts multiplied by the field weight before being folded in, so
         * BM25 scoring reflects *where* a term appeared, not just whether it
         * did. Param enum values are deliberately excluded — they are schema
         * vocabulary, not user-query vocabulary.
         */
        val terms: Map<String, Double>,
        val totalTerms: Double,
        /** Stemmed tokens derived from the snake_case tool name (for name-overlap boost). */
        val nameTokens: Set<String>,
    )

    data class SyntheticDocument(
        val toolName: String,
        val description: String,
        val searchKeywords: String,
        val examplePrompts: List<String>,
        val schema: JSONObject,
    )

    data class RouteMatch(
        val pattern: String,
        val toolNames: List<String>
    )

    data class ToolScore(
        val toolName: String,
        val score: Double,
        val selected: Boolean,
        val reason: String,
    )

    data class DetailedSearchResult(
        val schemas: List<JSONObject>,
        val selectedToolNames: List<String>,
        val queryTokens: List<String>,
        val expansionTerms: List<String>,
        val hardRouteMatches: List<RouteMatch>,
        val essentialToolFill: List<String>,
        val toolScores: List<ToolScore>,
    )

    private var cachedDocs: List<ToolDoc>? = null
    private var avgDocLength: Double = 0.0
    private var docFrequency: Map<String, Int> = emptyMap()
    private var totalDocs: Int = 0

    companion object {
        private const val TAG = "BM25ToolSearch"

        /** Folder under android assets/ that holds <tool_name>.json prompt example files. */
        const val PROMPT_EXAMPLES_ASSET_DIR = "tool_prompt_examples"

        /**
         * Load prompt examples for [toolName] from
         * `assets/tool_prompt_examples/<toolName>.json`. The file must contain a
         * JSON array of objects with at least a `"prompt"` string field. Returns
         * an empty list if the file is missing or malformed.
         */
        fun loadPromptExamples(context: Context, toolName: String): List<String> {
            val path = "$PROMPT_EXAMPLES_ASSET_DIR/$toolName.json"
            return try {
                val text = context.assets.open(path).bufferedReader().use { it.readText() }
                val arr = JSONArray(text)
                buildList {
                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        val prompt = obj.optString("prompt", "")
                        if (prompt.isNotBlank()) add(prompt)
                    }
                }
            } catch (_: Exception) {
                emptyList()
            }
        }

        /** Tools always included regardless of query */
        val ESSENTIAL_TOOLS = setOf(
            "get_date_time",
            "web_fetch",
            "web_search",
            "read_file",
            "write_file",
            "list_files",
            "vibrate",
        )

        /**
         * Stage 1: Hard routing table.
         *
         * Maps intent patterns to SPECIFIC tool names that MUST be included.
         * These are high-confidence matches — if the pattern fires, the tool
         * is guaranteed relevant. BM25 cannot miss these.
         */
        private val HARD_ROUTES: List<Pair<Regex, List<String>>> = listOf(
            // Math / calculation — careful not to match "percent" in non-math contexts
            Regex("""(?i)(\d+\s*[\+\-\*\/\^%x×]\s*\d+|calculate|compute|math|how much is|what is \d+\s*[\+\-\*\/x×]|sum of|multiply|divide|subtract|add \d|square root|factorial|power of|\d+\s*percent of \d)""")
                to listOf("calculator"),

            // Timer
            Regex("""(?i)(set.{0,10}timer|countdown|timer for|start.{0,6}timer)""")
                to listOf("set_timer"),

            // Alarm
            Regex("""(?i)(set.{0,10}alarm|wake me|alarm for|alarm at)""")
                to listOf("set_alarm"),

            // Date / time / day
            Regex("""(?i)(what time|current time|what.{0,6}date|today.{0,6}date|day of week|what day)""")
                to listOf("get_date_time"),

            // Battery
            Regex("""(?i)(battery|charge level|charging|power level|how much battery|battery percent)""")
                to listOf("get_battery", "battery_info"),

            // Storage / disk space
            Regex("""(?i)(storage|disk space|free space|how much space|disk usage|internal storage|external storage)""")
                to listOf("storage_info"),

            // System / device info
            Regex("""(?i)(system info|device info|phone model|android version|about.{0,6}(this|my) (phone|device)|cpu|ram|processor)""")
                to listOf("system_info"),

            // SMS
            Regex("""(?i)(send.{0,10}(sms|text|message)|text.{0,6}(him|her|them|to)|sms to|read.{0,6}(sms|text|message))""")
                to listOf("send_sms", "read_sms"),

            // Phone call
            Regex("""(?i)(call\s|phone\s|dial\s|ring\s|make.{0,6}call|place.{0,6}call)""")
                to listOf("place_call"),

            // Location / GPS
            Regex("""(?i)(where am i|my location|gps|coordinates|current location|latitude|longitude|\blocation\b)""")
                to listOf("get_location"),

            // Camera / photo
            Regex("""(?i)(take.{0,6}photo|take.{0,6}picture|camera|selfie|snap.{0,6}photo)""")
                to listOf("camera"),

            // Screenshot
            Regex("""(?i)(screenshot|screen capture|capture screen)""")
                to listOf("screenshot"),

            // Flashlight
            Regex("""(?i)(flashlight|torch|turn.{0,4}(on|off).{0,4}light)""")
                to listOf("flashlight"),

            // Volume / sound
            Regex("""(?i)(volume|sound level|turn (up|down)|mute|unmute|louder|quieter|silent mode|ringer)""")
                to listOf("volume_control"),

            // Brightness
            Regex("""(?i)(brightness|screen bright|dim screen|how bright)""")
                to listOf("screen_brightness"),

            // Bluetooth
            Regex("""(?i)(bluetooth|pair device|paired devices)""")
                to listOf("bluetooth"),

            // WiFi
            Regex("""(?i)(wifi|wi-fi|wireless network|internet connect)""")
                to listOf("wifi"),

            // Vibrate
            Regex("""(?i)(vibrat|buzz|haptic)""")
                to listOf("vibrate"),

            // Contacts
            Regex("""(?i)(contact|phone.{0,4}book|find.{0,6}number|who is|add contact)""")
                to listOf("get_contacts", "add_contact"),

            // Apps
            Regex("""(?i)(open.{0,4}app|launch.{0,4}app|start.{0,4}app|list.{0,4}app|installed.{0,4}app)""")
                to listOf("launch_app", "list_apps"),

            // Files
            Regex("""(?i)(list.{0,6}file|read.{0,6}file|write.{0,6}file|create.{0,6}file|delete.{0,6}file|find.{0,6}file|download)""")
                to listOf("list_files", "read_file", "write_file", "delete_file", "file_search", "download_file"),

            // Web / search
            Regex("""(?i)(search.{0,6}(for|web|online|google)|look up|find.{0,6}online|browse|open.{0,6}(url|website|link))""")
                to listOf("web_search", "web_fetch", "open_browser"),

            // Email
            Regex("""(?i)(send.{0,6}email|compose.{0,6}email|email to|write.{0,6}email)""")
                to listOf("email_compose"),

            // Calendar
            Regex("""(?i)(calendar|event|schedule|appointment|meeting)""")
                to listOf("calendar"),

            // Reminder
            Regex("""(?i)(remind|reminder|remind me)""")
                to listOf("set_reminder"),

            // Translation
            Regex("""(?i)(translat|how.{0,4}say|in.{0,4}(spanish|french|german|chinese|japanese|russian))""")
                to listOf("translate"),

            // Clipboard
            Regex("""(?i)(clipboard|copy|paste|copied)""")
                to listOf("clipboard"),

            // Network info
            Regex("""(?i)(network info|ip address|connection|signal strength)""")
                to listOf("network_info"),

            // QR / barcode
            Regex("""(?i)(qr|barcode|scan code)""")
                to listOf("qr_code", "barcode_scan"),

            // Music
            Regex("""(?i)(play music|pause music|next song|stop music|resume music)""")
                to listOf("music_control"),

            // Telegram / WhatsApp / social
            Regex("""(?i)(telegram|whatsapp|tweet|instagram|send.{0,6}(telegram|whatsapp))""")
                to listOf("telegram_bot_send", "whatsapp_send", "social_share"),

            // Maps / directions
            Regex("""(?i)(map|navigate|direction|route|how.{0,6}get.{0,6}to|distance)""")
                to listOf("maps"),

            // Notification
            Regex("""(?i)(notif|send.{0,6}notification|alert me)""")
                to listOf("app_notifications"),

            // Shell / command
            Regex("""(?i)(shell|terminal|run command|execute)""")
                to listOf("shell"),

            // Cron / schedule
            Regex("""(?i)(cron|schedule.{0,6}task|repeat every|run every|periodic)""")
                to listOf("cron_job"),

            // Geofence
            Regex("""(?i)(geofence|when.{0,6}(arrive|leave|near)|location trigger)""")
                to listOf("geofence"),

            // Image / OCR
            Regex("""(?i)(analyze image|ocr|read text from|extract text|describe image)""")
                to listOf("image_analyze", "ocr"),

            // Summarize
            Regex("""(?i)(summarize|summary|tldr|shorten)""")
                to listOf("summarize"),

            // Settings
            Regex("""(?i)(open setting|device setting|go to setting)""")
                to listOf("open_settings"),
        )
    }

    fun buildIndex(context: Context) {
        // Discovery index: include every registered tool that is not explicitly
        // disabled and not marked hiddenFromSearch, REGARDLESS of whether its
        // Android runtime permissions are currently granted. Runtime permission
        // state is volatile — the user may grant `ACCESS_FINE_LOCATION` or
        // `READ_CONTACTS` after the agent has already started, and filtering
        // here would permanently hide e.g. `get_location`, `calendar`,
        // `get_contacts`, `camera`, `send_sms` from search until a full
        // registry rebuild. [ToolEngine] still refuses to execute a tool whose
        // permissions are missing (returning a clear `PERMISSION_DENIED`
        // error), so including ungranted tools here is safe and lets the LLM
        // recover gracefully by asking the user to grant the permission.
        val allTools = registry.getDiscoverableToolsForSearch()
        val visibleNames = allTools.map { it.name }.toSet()
        val schemas = registry.getDiscoverableSchemasForSearch().filter { schema ->
            val toolName = schema.optJSONObject("function")?.optString("name") ?: ""
            toolName in visibleNames
        }
        val keywordsMap = allTools.associate { it.name to it.searchKeywords }
        // Prompt examples used to be inline in each Tool implementation
        // (`Tool.examplePrompts`). They now live as one JSON file per tool
        // under `assets/tool_prompt_examples/<tool_name>.json`. Loading at
        // index-build time keeps the search index aligned with the asset
        // catalog without coupling tool classes to disk I/O.
        val examplesMap = allTools.associate { tool ->
            tool.name to loadPromptExamples(context, tool.name).joinToString("\n")
        }

        val docs = buildList {
            schemas.map { schema ->
                val fn = schema.optJSONObject("function") ?: JSONObject()
                val name = fn.optString("name", "")
                val description = fn.optString("description", "")
                val params = fn.optJSONObject("parameters")
                // Use searchKeywords for BM25 indexing (rich synonyms), NOT just the short description
                val keywords = keywordsMap[name] ?: ""
                val examples = examplesMap[name] ?: ""
                if (examples.isBlank()) {
                    Log.w(TAG, "No prompt examples found for tool '$name' (expected assets/$PROMPT_EXAMPLES_ASSET_DIR/$name.json)")
                }
                add(buildWeightedDoc(
                    toolName = name,
                    schema = schema,
                    nameText = name.replace('_', ' '),
                    examplesText = examples,
                    keywordsText = keywords,
                    descriptionText = description,
                    paramDescriptionsText = extractParamDescriptions(params),
                ))
            }
            syntheticDocuments.forEach { synthetic ->
                add(buildWeightedDoc(
                    toolName = synthetic.toolName,
                    schema = synthetic.schema,
                    nameText = synthetic.toolName.replace('_', ' '),
                    examplesText = synthetic.examplePrompts.joinToString("\n"),
                    keywordsText = synthetic.searchKeywords,
                    descriptionText = synthetic.description,
                    paramDescriptionsText = "",
                ))
            }
        }
        cachedDocs = docs
        totalDocs = docs.size
        avgDocLength = if (docs.isNotEmpty()) docs.map { it.totalTerms }.average() else 1.0
        val df = mutableMapOf<String, Int>()
        for (doc in docs) for (term in doc.terms.keys) df[term] = (df[term] ?: 0) + 1
        docFrequency = df
        Log.d(TAG, "Built index: ${docs.size} tools, avgDocLen=${"%.1f".format(avgDocLength)}")
    }

    fun search(query: String, context: Context, overrideTopK: Int? = null): List<JSONObject> {
        return searchDetailed(query, context, overrideTopK).schemas
    }

    fun searchDetailed(query: String, context: Context, overrideTopK: Int? = null): DetailedSearchResult {
        val effectiveTopK = overrideTopK ?: topK
        val docs = cachedDocs ?: run {
            buildIndex(context)
            cachedDocs ?: return DetailedSearchResult(
                schemas = registry.getDiscoverableSchemas(),
                selectedToolNames = emptyList(),
                queryTokens = emptyList(),
                expansionTerms = emptyList(),
                hardRouteMatches = emptyList(),
                essentialToolFill = emptyList(),
                toolScores = emptyList(),
            )
        }
        if (docs.size <= effectiveTopK) {
            return DetailedSearchResult(
                schemas = docs.map { it.schema },
                selectedToolNames = docs.map { it.toolName },
                queryTokens = tokenize(query),
                expansionTerms = emptyList(),
                hardRouteMatches = emptyList(),
                essentialToolFill = emptyList(),
                toolScores = docs.map {
                    ToolScore(it.toolName, 0.0, selected = true, reason = "catalog_fits_topk")
                },
            )
        }

        val selected = mutableLinkedSetOf<String>()
        val docMap = docs.associateBy { it.toolName }
        val hardRouteMatches = mutableListOf<RouteMatch>()
        val queryTokens = tokenize(query)
        val expansionTerms = mutableListOf<String>()

        // ── Stage 1: Hard routing ──
        // Agents are instructed to send multi-phrase queries separated by ' | '.
        // Run each regex against every phrase (and the whole query as a fallback)
        // so a well-formed phrase like "check my notifications" still routes to
        // `app_notifications` even when buried between unrelated formulations.
        val phrases = buildSet {
            query.split('|').map { it.trim() }.filter { it.isNotEmpty() }.forEach { add(it) }
            add(query)
        }
        val routedPatterns = mutableSetOf<String>()
        for ((pattern, toolNames) in HARD_ROUTES) {
            if (phrases.any { pattern.containsMatchIn(it) }) {
                if (!routedPatterns.add(pattern.pattern)) continue
                val matched = toolNames.filter { it in docMap }
                if (matched.isNotEmpty()) {
                    hardRouteMatches += RouteMatch(pattern.pattern, matched)
                    for (name in matched) selected.add(name)
                    expansionTerms.addAll(matched.flatMap { tokenize(it) })
                }
            }
        }

        // ── Stage 2: BM25 scored fill ──
        val allTerms = queryTokens + expansionTerms
        val scored = docs
            .filter { it.toolName !in selected }
            .map { doc -> Pair(doc, bm25Score(allTerms, doc)) }
            .sortedWith(compareByDescending<Pair<ToolDoc, Double>> { it.second }.thenBy { it.first.toolName })

        if (selected.size < effectiveTopK) {
            for ((doc, _) in scored) {
                if (selected.size >= effectiveTopK) break
                selected.add(doc.toolName)
            }
        }

        // ── Stage 3: Essential tools fill any remaining slots ──
        val essentialToolFill = mutableListOf<String>()
        for (name in ESSENTIAL_TOOLS) {
            if (selected.size >= effectiveTopK) break
            if (name in docMap && selected.add(name)) {
                essentialToolFill += name
            }
        }

        val result = selected.mapNotNull { docMap[it]?.schema }
        val selectedReasons = buildMap<String, String> {
            hardRouteMatches.flatMap { it.toolNames }.forEach { put(it, "hard_route") }
            essentialToolFill.forEach { put(it, "essential_fill") }
            selected.filter { it !in keys }.forEach { put(it, "bm25") }
        }
        val scoreMap = scored.associate { it.first.toolName to it.second }
        val toolScores = docs.map { doc ->
            ToolScore(
                toolName = doc.toolName,
                score = scoreMap[doc.toolName] ?: 0.0,
                selected = doc.toolName in selected,
                reason = selectedReasons[doc.toolName] ?: "not_selected",
            )
        }.sortedWith(compareByDescending<ToolScore> { it.selected }.thenByDescending { it.score }.thenBy { it.toolName })

        Log.d(TAG, "Query \"${query.take(60)}\" → ${result.size} tools: ${selected.joinToString()}")
        return DetailedSearchResult(
            schemas = result,
            selectedToolNames = selected.toList(),
            queryTokens = queryTokens,
            expansionTerms = expansionTerms,
            hardRouteMatches = hardRouteMatches,
            essentialToolFill = essentialToolFill,
            toolScores = toolScores,
        )
    }

    /**
     * Compact schemas for local models — strip verbose descriptions.
     */
    fun compactSchemas(schemas: List<JSONObject>): List<JSONObject> {
        return schemas.map { schema ->
            val fn = schema.optJSONObject("function") ?: return@map schema
            val compact = JSONObject()
            compact.put("type", "function")
            val compactFn = JSONObject()
            compactFn.put("name", fn.optString("name"))
            val desc = fn.optString("description", "")
            compactFn.put("description", if (desc.length > 60) desc.take(60) + "…" else desc)
            val params = fn.optJSONObject("parameters")
            if (params != null) {
                val compactParams = JSONObject()
                compactParams.put("type", params.optString("type", "object"))
                val props = params.optJSONObject("properties")
                if (props != null) {
                    val compactProps = JSONObject()
                    val keys = props.keys()
                    while (keys.hasNext()) {
                        val key = keys.next()
                        val prop = props.optJSONObject(key)
                        if (prop != null) {
                            val compactProp = JSONObject()
                            compactProp.put("type", prop.optString("type", "string"))
                            val enumArr = prop.optJSONArray("enum")
                            if (enumArr != null) compactProp.put("enum", enumArr)
                            compactProps.put(key, compactProp)
                        }
                    }
                    compactParams.put("properties", compactProps)
                }
                val required = params.optJSONArray("required")
                if (required != null) compactParams.put("required", required)
                compactFn.put("parameters", compactParams)
            }
            compact.put("function", compactFn)
            compact
        }
    }

    // ── BM25 internals ──

    /**
     * Field weights used when composing the per-tool term-frequency table.
     * The rationale: a query term that appears in the tool's own name or in a
     * hand-written example prompt is a much stronger signal than a term that
     * happens to fall inside a params-description string.
     *
     *   name        ×3  – tool identity
     *   examples    ×3  – real user phrasings, highest-signal field
     *   keywords    ×2  – curated synonyms
     *   description ×1  – short LLM-facing description
     *   paramDesc   ×0.5 – incidental mentions (e.g. "notification" in a
     *                       `stream` enum for volume_control)
     */
    private object FieldWeight {
        const val NAME = 3.0
        const val EXAMPLES = 3.0
        const val KEYWORDS = 2.0
        const val DESCRIPTION = 1.0
        const val PARAM_DESC = 0.5
    }

    private fun buildWeightedDoc(
        toolName: String,
        schema: JSONObject,
        nameText: String,
        examplesText: String,
        keywordsText: String,
        descriptionText: String,
        paramDescriptionsText: String,
    ): ToolDoc {
        val termFreq = HashMap<String, Double>()
        fun fold(text: String, weight: Double) {
            if (text.isBlank() || weight <= 0.0) return
            for (tok in tokenize(text)) {
                termFreq[tok] = (termFreq[tok] ?: 0.0) + weight
            }
        }
        fold(nameText, FieldWeight.NAME)
        fold(examplesText, FieldWeight.EXAMPLES)
        fold(keywordsText, FieldWeight.KEYWORDS)
        fold(descriptionText, FieldWeight.DESCRIPTION)
        fold(paramDescriptionsText, FieldWeight.PARAM_DESC)
        val total = termFreq.values.sum()
        val nameTokens = tokenize(nameText).toSet()
        return ToolDoc(
            toolName = toolName,
            schema = schema,
            terms = termFreq,
            totalTerms = total,
            nameTokens = nameTokens,
        )
    }

    private fun bm25Score(queryTerms: List<String>, doc: ToolDoc): Double {
        var score = 0.0
        val docLen = doc.totalTerms
        for (term in queryTerms.toSet()) {
            val tf = doc.terms[term] ?: 0.0
            if (tf <= 0.0) continue
            val df = docFrequency[term] ?: 0
            val idf = ln((totalDocs - df + 0.5) / (df + 0.5) + 1.0)
            val tfNorm = (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * docLen / avgDocLength))
            score += idf * tfNorm
        }
        // Token-set name-match boost: the old substring check
        // (`query.contains("app notifications")`) almost never fired because
        // tokenised / stemmed queries don't preserve phrase contiguity. Give
        // +50% per name token the query shares with the tool, which rewards
        // e.g. a query containing "notif" for `app_notifications`.
        val querySet = queryTerms.toSet()
        val overlap = doc.nameTokens.count { it in querySet }
        if (overlap > 0) score *= (1.0 + 0.5 * overlap)
        return score
    }

    private fun tokenize(text: String): List<String> {
        return text.lowercase()
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .split(Regex("\\s+"))
            .filter { it.length > 1 }
            .map { stem(it) }
    }

    private fun stem(word: String): String {
        var w = word
        if (w.endsWith("ing") && w.length > 5) w = w.dropLast(3)
        else if (w.endsWith("tion") && w.length > 6) w = w.dropLast(4)
        else if (w.endsWith("ness") && w.length > 6) w = w.dropLast(4)
        else if (w.endsWith("ment") && w.length > 6) w = w.dropLast(4)
        else if (w.endsWith("able") && w.length > 6) w = w.dropLast(4)
        else if (w.endsWith("ous") && w.length > 5) w = w.dropLast(3)
        else if (w.endsWith("ies") && w.length > 4) w = w.dropLast(3) + "y"
        else if (w.endsWith("es") && w.length > 4) w = w.dropLast(2)
        else if (w.endsWith("ed") && w.length > 4) w = w.dropLast(2)
        else if (w.endsWith("ly") && w.length > 4) w = w.dropLast(2)
        else if (w.endsWith("er") && w.length > 4) w = w.dropLast(2)
        else if (w.endsWith("s") && w.length > 3 && !w.endsWith("ss")) w = w.dropLast(1)
        return w
    }

    /**
     * Extracts only the human-readable parts of the params schema: property
     * names and their `description` text. Enum values and other schema
     * metadata are intentionally skipped — they are machine-addressed
     * vocabulary (e.g. VolumeTool's `stream` enum contains `"notification"`,
     * which should NOT make volume_control look like a notifications tool).
     */
    private fun extractParamDescriptions(params: JSONObject?): String {
        if (params == null) return ""
        val props = params.optJSONObject("properties") ?: return ""
        val sb = StringBuilder()
        val keys = props.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            sb.append(key).append(' ')
            val prop = props.optJSONObject(key)
            if (prop != null) sb.append(prop.optString("description", "")).append(' ')
        }
        return sb.toString()
    }

    private fun <T> mutableLinkedSetOf(): MutableSet<T> = LinkedHashSet()
}
