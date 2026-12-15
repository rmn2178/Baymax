package com.baymax.app.tools.impl.gui

import android.content.Context
import android.graphics.BitmapFactory
import android.util.Base64
import android.util.Log
import com.baymax.app.memory.*
import com.baymax.app.providers.*
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.delay
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.security.MessageDigest

/**
 * Autonomous GUI agent — the observe→reason→act→verify loop.
 * Given a task in natural language, it reads the screen, decides actions,
 * and executes them until the task is complete or max steps reached.
 *
 * Uses the user's configured provider (no automatic switching).
 * If the provider supports vision, screenshots are included.
 * Otherwise, only the structured element list is sent.
 */
class GuiAgentTool(
    private val providerRouter: ProviderRouter?,
    private val knowledgeDao: AppKnowledgeDao? = null,
    private val blockFinancialApps: Boolean = true,
    private val maxStepsDefault: Int = 20,
    private val blurMessages: Boolean = true,
) : Tool {
    override val name = "gui_agent"
    override val description = "Autonomous GUI agent. Operates any Android app by observing " +
        "the screen, reasoning about what to do, and executing actions (tap, type, swipe). " +
        "Give it a task in natural language. Use ONLY when no other tool can do the job."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui agent autonomous app control operate navigate " +
        "cross-app interact automate task complete multi-step workflow"
    override val timeoutMs: Long = 300_000L // 5 min max

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "task": {
                    "type": "string",
                    "description": "Natural language description of what to do. Be specific."
                },
                "app_package": {
                    "type": "string",
                    "description": "Optional: package name of app to operate (e.g. com.twitter.android). Agent will launch it first."
                },
                "max_steps": {
                    "type": "integer",
                    "description": "Maximum action steps. Default 20."
                }
            },
            "required": ["task"]
        }
    """.trimIndent())

    companion object {
        private const val TAG = "GuiAgent"
    }

    data class TrajectoryStep(
        val step: Int,
        val observation: String,
        val reasoning: String,
        val action: String,
        val result: String,
        val screenSignature: String = "",
        val shellCommand: String = "",  // the raw shell command executed (for FSM compilation)
        val elementDesc: String = ""    // human-readable description of element acted on
    )

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val task = params.optString("task", "")
        if (task.isBlank()) {
            return ToolResult.Error("Task description is required.", "INVALID_PARAMS")
        }

        val appPackage = params.optString("app_package", "").takeIf { it.isNotBlank() }
        val maxSteps = params.optInt("max_steps", maxStepsDefault).coerceIn(1, 50)

        val router = providerRouter
            ?: return ToolResult.Error("No provider configured. Set up a provider first.", "NO_PROVIDER")

        val provider = router.getProviderForCapability(CapabilityType.TEXT_CHAT)
            ?: return ToolResult.Error("No text chat provider available.", "NO_PROVIDER")

        val hasVision = CapabilityType.VISION in provider.capabilities

        // ── TRY COMPILED REPLAY FIRST ──
        if (knowledgeDao != null) {
            try {
                val existingFsm = TaskStateMachineCompiler.find(knowledgeDao, task)
                if (existingFsm != null && existingFsm.successCount > 0) {
                    Log.i(TAG, "Found compiled replay for task (${existingFsm.successCount} successes), trying replay first")
                    val replayResult = existingFsm.replay()
                    if (replayResult is TaskStateMachine.ReplayResult.Success) {
                        existingFsm.successCount++
                        TaskStateMachineCompiler.save(knowledgeDao, existingFsm)
                        return ToolResult.Success(
                            content = "✅ Task replayed from memory in ${replayResult.stepsExecuted} steps (no LLM used).\n" +
                                "Task: $task\nTotal replays: ${existingFsm.successCount}",
                            data = JSONObject().apply {
                                put("task", task)
                                put("steps", replayResult.stepsExecuted)
                                put("summary", "Replayed from compiled task")
                                put("replay", true)
                            }
                        )
                    } else {
                        Log.i(TAG, "Compiled replay failed ($replayResult), falling back to full agent loop")
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Replay lookup failed: ${e.message}")
            }
        }

        // Launch target app if specified
        if (appPackage != null) {
            Log.i(TAG, "Launching $appPackage")
            GuiShellHelper.exec("monkey -p $appPackage -c android.intent.category.LAUNCHER 1")
            // Wait for target app to come to foreground
            for (waitAttempt in 1..10) {
                delay(1000)
                val fg = GuiShellHelper.exec("dumpsys activity activities | grep -i resumed")
                if (fg.stdout.contains(appPackage)) {
                    Log.i(TAG, "Target app $appPackage is in foreground after ${waitAttempt}s")
                    break
                }
                if (waitAttempt == 10) {
                    Log.w(TAG, "Target app $appPackage not in foreground after 10s, proceeding anyway")
                }
            }
            delay(1000) // extra settle time
        }

        val trajectory = mutableListOf<TrajectoryStep>()
        var lastError: String? = null
        var prevScreenSig: String? = null
        val detectedPackage = appPackage ?: "unknown"

        for (step in 1..maxSteps) {
            Log.i(TAG, "Step $step/$maxSteps for task: ${task.take(80)}")

            // ── OBSERVE ──
            var elements = GuiDumpUiTool.dump(context)
            if (elements.isEmpty()) {
                // Retry after brief wait — UI might still be settling
                delay(2000)
                elements = GuiDumpUiTool.dump(context)
            }
            val interactable = UiHierarchyParser.filterInteractable(elements)
            val elementText = if (interactable.isNotEmpty()) {
                UiHierarchyParser.toCompactText(interactable)
            } else {
                "No interactable elements found (screen may be loading or have animations)"
            }

            // Compute screen signature for App Knowledge Graph
            // Skip if no elements — empty hash is noise
            val screenSig = if (interactable.isNotEmpty()) computeScreenSignature(interactable) else ""

            // Screenshot for vision-capable providers
            var screenshotBase64: String? = null
            if (hasVision) {
                val screenshotPath = GuiScreenshotTool.capture(context)
                if (screenshotPath != null) {
                    try {
                        val bitmap = BitmapFactory.decodeFile(screenshotPath)
                        if (bitmap != null) {
                            // Annotate with numbered elements
                            val annotated = if (interactable.isNotEmpty()) {
                                GuiAnnotateTool.annotate(bitmap, interactable)
                            } else bitmap

                            // Privacy filter
                            val filtered = ScreenshotPrivacyFilter.anonymize(
                                annotated, elements, blurMessages
                            )

                            // Encode to base64
                            val stream = ByteArrayOutputStream()
                            filtered.compress(android.graphics.Bitmap.CompressFormat.JPEG, 75, stream)
                            screenshotBase64 = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)

                            if (filtered !== annotated) filtered.recycle()
                            if (annotated !== bitmap) annotated.recycle()
                            bitmap.recycle()
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Screenshot encode failed: ${e.message}")
                    }
                }
            }

            // ── BUILD PROMPT ──
            val historyText = if (trajectory.isNotEmpty()) {
                trajectory.takeLast(8).joinToString("\n") { t ->
                    "Step ${t.step}: ${t.action} → ${t.result}"
                }
            } else "No previous actions."

            // Loop detection: check if last 3 actions repeat
            val loopDetected = trajectory.size >= 3 && run {
                val last3 = trajectory.takeLast(3).map { it.action.substringBefore("(") }
                last3.size == 3 && (last3[0] == last3[2] || last3.distinct().size == 1)
            }

            // ── KNOWLEDGE HINTS ──
            val knowledgeHints = buildKnowledgeHints(screenSig, detectedPackage)
            if (knowledgeHints != null) {
                Log.i(TAG, "Injecting knowledge hints for screen $screenSig: ${knowledgeHints.take(150)}")
            }

            val systemPrompt = buildSystemPrompt()
            val userPrompt = buildUserPrompt(task, elementText, historyText, lastError, loopDetected, knowledgeHints)

            val messages = mutableListOf(
                ChatMessage(role = "system", content = systemPrompt)
            )

            // Add user message with optional screenshot
            if (screenshotBase64 != null) {
                val parts = listOf(
                    ContentPart.TextPart(userPrompt),
                    ContentPart.ImagePart(base64 = screenshotBase64, mimeType = "image/jpeg")
                )
                messages.add(ChatMessage(role = "user", content = userPrompt, contentParts = parts))
            } else {
                messages.add(ChatMessage(role = "user", content = userPrompt))
            }

            // ── REASON ──
            val response = try {
                router.chat(messages, CapabilityType.TEXT_CHAT, temperature = 0.2)
            } catch (e: Exception) {
                Log.e(TAG, "LLM call failed: ${e.message}")
                lastError = "LLM call failed: ${e.message}"
                continue
            }

            val llmOutput = response.content ?: ""
            Log.i(TAG, "LLM response: ${llmOutput.take(200)}")

            // ── PARSE ACTION ──
            val parsed = parseAction(llmOutput)
            Log.i(TAG, "Parsed action: ${parsed.action} args=${parsed.args}")

            // ── CHECK FOR COMPLETION ──
            if (parsed.action == "DONE") {
                trajectory.add(TrajectoryStep(step, elementText.take(200), llmOutput.take(200), "DONE", parsed.args.optString("summary", "Task complete"), screenSig))
                // Persist knowledge on success
                persistKnowledge(detectedPackage, trajectory, task)
                return buildSuccessResult(task, trajectory, parsed.args.optString("summary", "Task complete"))
            }

            if (parsed.action == "FAIL") {
                trajectory.add(TrajectoryStep(step, elementText.take(200), llmOutput.take(200), "FAIL", parsed.args.optString("reason", "Cannot complete")))
                return ToolResult.Error(
                    "GUI Agent could not complete: ${parsed.args.optString("reason", "Unknown reason")}\n" +
                        "Steps taken: ${trajectory.size}",
                    "TASK_FAILED"
                )
            }

            // ── SAFETY CHECK ──
            if (parsed.action == "TAP" && parsed.args.has("element_id")) {
                val elId = parsed.args.optInt("element_id", -1)
                val element = interactable.getOrNull(elId - 1)
                if (element != null) {
                    val safety = ActionVerifier.checkTapSafety(element, blockFinancialApps)
                    if (!safety.safe) {
                        trajectory.add(TrajectoryStep(step, elementText.take(200), llmOutput.take(200), "BLOCKED", safety.reason ?: "Unsafe"))
                        return ToolResult.Error(
                            "GUI Agent halted: ${safety.reason}\nSteps taken: ${trajectory.size}",
                            "SAFETY_HALT"
                        )
                    }
                }
            }

            // ── ACT ──
            val actionResult = executeAction(parsed, interactable, context)
            lastError = if (!actionResult.success) actionResult.message else null

            // Build a human-readable description of the element acted on
            val elementDesc = if (parsed.action == "TAP") {
                val elId = parsed.args.optInt("element_id", -1)
                val el = interactable.getOrNull(elId - 1)
                if (el != null) {
                    val label = el.contentDesc.ifEmpty { el.text.ifEmpty { el.resourceId.substringAfterLast("/") } }
                    "${el.className.substringAfterLast(".")}${if (label.isNotEmpty()) ": $label" else ""}"
                } else ""
            } else if (parsed.action == "TYPE") {
                "typed: ${parsed.args.optString("text", "").take(40)}"
            } else ""

            trajectory.add(TrajectoryStep(
                step = step,
                observation = elementText.take(200),
                reasoning = llmOutput.take(200),
                action = "${parsed.action}(${parsed.args})",
                result = actionResult.message,
                screenSignature = screenSig,
                shellCommand = actionResult.shellCommand,
                elementDesc = elementDesc
            ))

            // ── RECORD SCREEN TRANSITION ──
            if (knowledgeDao != null && screenSig.isNotEmpty() && prevScreenSig != null && prevScreenSig.isNotEmpty() && prevScreenSig != screenSig) {
                try {
                    recordTransition(detectedPackage, prevScreenSig!!, screenSig, "${parsed.action}(${parsed.args})")
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to record transition: ${e.message}")
                }
            }

            // Record screen (skip empty)
            if (knowledgeDao != null && screenSig.isNotEmpty()) {
                try {
                    recordScreen(detectedPackage, screenSig, interactable)
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to record screen: ${e.message}")
                }
            }

            if (screenSig.isNotEmpty()) prevScreenSig = screenSig

            // Wait for UI to settle
            delay(800)
        }

        return ToolResult.Error(
            "GUI Agent reached max steps ($maxSteps) without completing.\n" +
                "Last steps:\n" + trajectory.takeLast(3).joinToString("\n") { "- ${it.action}: ${it.result}" },
            "MAX_STEPS"
        )
    }

    private fun buildSystemPrompt(): String = """
You are a GUI automation agent operating an Android device. You observe the screen and decide actions.

RESPONSE FORMAT — always respond with exactly one JSON block:
{"action": "ACTION_NAME", "args": {...}, "reasoning": "why"}

AVAILABLE ACTIONS:
- TAP: {"action":"TAP","args":{"element_id":N},"reasoning":"..."}  — tap element #N from the list
- TAP_XY: {"action":"TAP_XY","args":{"x":N,"y":N},"reasoning":"..."}  — tap raw coordinates
- TYPE: {"action":"TYPE","args":{"text":"..."},"reasoning":"..."}  — type text into the currently focused input
- SWIPE: {"action":"SWIPE","args":{"direction":"up|down|left|right"},"reasoning":"..."}
- KEY: {"action":"KEY","args":{"key":"BACK|HOME|ENTER"},"reasoning":"..."}
- WAIT: {"action":"WAIT","args":{"seconds":2},"reasoning":"..."}
- DONE: {"action":"DONE","args":{"summary":"what was accomplished"},"reasoning":"..."}
- FAIL: {"action":"FAIL","args":{"reason":"why it cannot be done"},"reasoning":"..."}

CRITICAL RULES:
1. Use element IDs [N] from the element list when possible
2. Use TAP_XY for items visible on screen but not in the element list (e.g. custom views)
3. To type into an input field: first TAP the input field to focus it, then use TYPE
4. After typing a message, press ENTER to send (KEY with key=ENTER)
5. Report DONE as soon as the task is complete — do NOT continue once done
6. Report FAIL if task is impossible or you have been stuck for 3+ steps
7. NEVER undo your progress — do NOT press BACK if you already navigated to the right screen
8. NEVER interact with payment/purchase confirmation buttons
9. Be efficient — minimize steps, move forward always
""".trimIndent()

    private fun buildUserPrompt(
        task: String,
        elements: String,
        history: String,
        lastError: String?,
        loopWarning: Boolean,
        knowledgeHints: String? = null
    ): String = buildString {
        append("TASK: $task\n\n")
        append("SCREEN ELEMENTS:\n$elements\n\n")
        append("ACTION HISTORY:\n$history\n")
        if (lastError != null) {
            append("\nLAST ERROR: $lastError\n")
        }
        if (loopWarning) {
            append("\n⚠️ WARNING: You are repeating the same actions. You MUST try a different approach NOW or report DONE/FAIL.\n")
        }
        if (!knowledgeHints.isNullOrBlank()) {
            append("\nMEMORY (from previous visits to this screen):\n$knowledgeHints\n")
        }
        append("\nDecide the next action (JSON):")
    }

    data class ParsedAction(val action: String, val args: JSONObject, val reasoning: String)

    private fun parseAction(llmOutput: String): ParsedAction {
        // Try to extract JSON from response
        val jsonMatch = Regex("""\{[^{}]*"action"\s*:\s*"[^"]+"""").find(llmOutput)
        if (jsonMatch != null) {
            // Find the full JSON object
            val start = jsonMatch.range.first
            var depth = 0
            var end = start
            for (i in start until llmOutput.length) {
                when (llmOutput[i]) {
                    '{' -> depth++
                    '}' -> {
                        depth--
                        if (depth == 0) { end = i + 1; break }
                    }
                }
            }
            try {
                val json = JSONObject(llmOutput.substring(start, end))
                return ParsedAction(
                    action = json.optString("action", "FAIL").uppercase(),
                    args = json.optJSONObject("args") ?: JSONObject(),
                    reasoning = json.optString("reasoning", "")
                )
            } catch (_: Exception) {}
        }

        // Fallback: if LLM output mentions DONE
        if (llmOutput.contains("DONE", ignoreCase = true) && llmOutput.contains("complete", ignoreCase = true)) {
            return ParsedAction("DONE", JSONObject().put("summary", llmOutput.take(200)), "")
        }

        return ParsedAction("FAIL", JSONObject().put("reason", "Could not parse action from: ${llmOutput.take(200)}"), "")
    }

    data class ActionResult(val success: Boolean, val message: String, val shellCommand: String = "")

    private suspend fun executeAction(
        parsed: ParsedAction,
        elements: List<UiHierarchyParser.UiElement>,
        context: Context
    ): ActionResult {
        return when (parsed.action) {
            "TAP" -> {
                val elId = parsed.args.optInt("element_id", -1)
                val element = elements.getOrNull(elId - 1)
                    ?: return ActionResult(false, "Element #$elId not found (${elements.size} available)")
                val cmd = "input tap ${element.centerX} ${element.centerY}"
                val result = GuiShellHelper.exec(cmd)
                if (result.exitCode == 0) {
                    ActionResult(true, "Tapped [${elId}] \"${element.text.take(30)}\" at (${element.centerX},${element.centerY})", cmd)
                } else {
                    ActionResult(false, "Tap failed: ${result.stderr}", cmd)
                }
            }
            "TAP_XY" -> {
                val x = parsed.args.optInt("x", -1)
                val y = parsed.args.optInt("y", -1)
                if (x < 0 || y < 0) return ActionResult(false, "Invalid coordinates")
                val cmd = "input tap $x $y"
                val result = GuiShellHelper.exec(cmd)
                ActionResult(result.exitCode == 0, "Tapped ($x,$y)", cmd)
            }
            "TYPE" -> {
                val text = parsed.args.optString("text", "")
                if (text.isEmpty()) return ActionResult(false, "No text to type")
                val clearFirst = parsed.args.optBoolean("clear_first", false)
                if (clearFirst) {
                    GuiShellHelper.exec("input keyevent 123") // MOVE_END
                    delay(50)
                    // Select all and delete
                    for (i in 0..200) GuiShellHelper.exec("input keyevent 67") // DELETE chars
                    delay(100)
                }
                val escaped = text.replace(" ", "%s").replace("'", "'\\''")
                val cmd = "input text '$escaped'"
                val result = GuiShellHelper.exec(cmd)
                ActionResult(result.exitCode == 0, "Typed \"${text.take(30)}\"", cmd)
            }
            "SWIPE" -> {
                val dir = parsed.args.optString("direction", "down")
                val cx = 540; val dist = 500
                val (x1, y1, x2, y2) = when (dir) {
                    "up" -> listOf(cx, 960 + dist/2, cx, 960 - dist/2)
                    "down" -> listOf(cx, 960 - dist/2, cx, 960 + dist/2)
                    "left" -> listOf(cx + dist/2, 960, cx - dist/2, 960)
                    "right" -> listOf(cx - dist/2, 960, cx + dist/2, 960)
                    else -> return ActionResult(false, "Invalid direction: $dir")
                }
                val cmd = "input swipe $x1 $y1 $x2 $y2 300"
                val result = GuiShellHelper.exec(cmd)
                ActionResult(result.exitCode == 0, "Swiped $dir", cmd)
            }
            "KEY" -> {
                val key = parsed.args.optString("key", "").uppercase()
                val keycode = GuiKeyTool.KEY_MAP[key] ?: key.toIntOrNull()
                    ?: return ActionResult(false, "Unknown key: $key")
                val cmd = "input keyevent $keycode"
                val result = GuiShellHelper.exec(cmd)
                ActionResult(result.exitCode == 0, "Pressed $key", cmd)
            }
            "WAIT" -> {
                val seconds = parsed.args.optInt("seconds", 2).coerceIn(1, 10)
                delay(seconds * 1000L)
                ActionResult(true, "Waited ${seconds}s", "sleep $seconds")
            }
            else -> ActionResult(false, "Unknown action: ${parsed.action}")
        }
    }

    private fun buildSuccessResult(task: String, trajectory: List<TrajectoryStep>, summary: String): ToolResult {
        val stepsText = trajectory.joinToString("\n") { "Step ${it.step}: ${it.action} → ${it.result}" }
        return ToolResult.Success(
            content = "✅ Task complete: $summary\n\nSteps taken (${trajectory.size}):\n$stepsText",
            data = JSONObject().apply {
                put("task", task)
                put("steps", trajectory.size)
                put("summary", summary)
            }
        )
    }

    // ════════════════════════════════════════════════════════════════════
    //  App Knowledge Graph — read (inject hints into LLM prompt)
    // ════════════════════════════════════════════════════════════════════

    /**
     * Build context hints from stored knowledge about the current screen.
     * Returns null if no relevant knowledge exists.
     */
    private suspend fun buildKnowledgeHints(screenSig: String, packageName: String): String? {
        val dao = knowledgeDao ?: return null
        return try {
            val parts = mutableListOf<String>()

            // 1. Check if we've seen this screen before
            val screen = dao.getScreen(screenSig)
            if (screen != null && screen.visitCount > 1) {
                parts.add("• You have visited this screen ${screen.visitCount} times before.")
            }

            // 2. Known transitions FROM this screen (what actions worked here)
            val transitions = dao.getTransitionsFrom(screenSig)
            if (transitions.isNotEmpty()) {
                parts.add("• Actions that worked on this screen before:")
                for (t in transitions.take(5)) {
                    parts.add("  - ${t.actionDescription} → led to another screen (used ${t.successCount}×)")
                }
            }

            // 3. Element docs for this package
            val docs = dao.getElementDocs(packageName)
            if (docs.isNotEmpty()) {
                parts.add("• Known elements in ${packageName.substringAfterLast(".")}:")
                for (d in docs.take(5)) {
                    parts.add("  - ${d.elementText.take(60)} (${d.description.take(60)})")
                }
            }

            if (parts.isEmpty()) null else parts.joinToString("\n")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to build knowledge hints: ${e.message}")
            null
        }
    }

    // ════════════════════════════════════════════════════════════════════
    //  App Knowledge Graph — write (persist after actions)
    // ════════════════════════════════════════════════════════════════════

    /** Compute a stable signature for the current screen based on key elements. */
    private fun computeScreenSignature(elements: List<UiHierarchyParser.UiElement>): String {
        // Use top 10 most distinctive elements: class + text + resourceId
        val keyParts = elements.take(10).map { el ->
            "${el.className}|${el.text.take(30)}|${el.resourceId}"
        }
        val raw = keyParts.joinToString("\n")
        val digest = MessageDigest.getInstance("SHA-256")
        val hash = digest.digest(raw.toByteArray(Charsets.UTF_8))
        return hash.take(12).joinToString("") { "%02x".format(it) }
    }

    /** Record a screen observation in the App Knowledge Graph. */
    private suspend fun recordScreen(
        packageName: String,
        screenSig: String,
        elements: List<UiHierarchyParser.UiElement>
    ) {
        val dao = knowledgeDao ?: return
        val existing = dao.getScreen(screenSig)
        val keyElements = elements.take(8).map { el ->
            "${el.className}:${el.text.take(30)}"
        }.joinToString(", ")

        if (existing != null) {
            dao.upsertScreen(existing.copy(
                lastSeen = System.currentTimeMillis(),
                visitCount = existing.visitCount + 1
            ))
        } else {
            dao.upsertScreen(AppScreenEntity(
                signature = screenSig,
                packageName = packageName,
                keyElements = keyElements,
                lastSeen = System.currentTimeMillis(),
                visitCount = 1
            ))
            Log.d(TAG, "Recorded new screen: $screenSig ($packageName)")
        }
    }

    /** Record a transition between two screens. */
    private suspend fun recordTransition(
        packageName: String,
        fromSig: String,
        toSig: String,
        actionDesc: String
    ) {
        val dao = knowledgeDao ?: return
        val actionHash = MessageDigest.getInstance("SHA-256")
            .digest("$fromSig→$actionDesc".toByteArray(Charsets.UTF_8))
            .take(8).joinToString("") { "%02x".format(it) }

        val existing = dao.getTransitionsFrom(fromSig)
            .firstOrNull { it.actionHash == actionHash }

        if (existing != null) {
            dao.upsertTransition(existing.copy(
                successCount = existing.successCount + 1,
                lastUsed = System.currentTimeMillis()
            ))
        } else {
            dao.upsertTransition(AppTransitionEntity(
                fromScreen = fromSig,
                toScreen = toSig,
                actionHash = actionHash,
                actionDescription = actionDesc,
                successCount = 1,
                lastUsed = System.currentTimeMillis()
            ))
            Log.d(TAG, "Recorded transition: $fromSig → $toSig via $actionDesc")
        }
    }

    /** After a successful task, compile trajectory into FSM and persist everything. */
    private suspend fun persistKnowledge(
        packageName: String,
        trajectory: List<TrajectoryStep>,
        taskDescription: String
    ) {
        val dao = knowledgeDao ?: return
        try {
            // 1. Compile trajectory into state machine
            val compilerSteps = trajectory
                .filter { it.action != "DONE" && it.action != "FAIL" }
                .map { step ->
                    TaskStateMachineCompiler.TrajectoryStep(
                        stepIndex = step.step,
                        action = step.shellCommand.ifEmpty { step.action },
                        screenElements = step.observation
                    )
                }

            if (compilerSteps.isNotEmpty()) {
                val fsm = TaskStateMachineCompiler.compile(taskDescription, compilerSteps)
                if (fsm != null) {
                    fsm.successCount = 1
                    TaskStateMachineCompiler.save(dao, fsm)
                    Log.i(TAG, "✅ Compiled and saved task replay: '${taskDescription.take(50)}' (${compilerSteps.size} steps)")
                }
            }

            // 2. Record element docs for interacted elements
            val seenElements = mutableSetOf<String>()
            for (step in trajectory) {
                if (step.elementDesc.isNotBlank() && (step.action.startsWith("TAP(") || step.action.startsWith("TYPE("))) {
                    val sig = MessageDigest.getInstance("SHA-256")
                        .digest("$packageName|${step.elementDesc}".toByteArray(Charsets.UTF_8))
                        .take(8).joinToString("") { "%02x".format(it) }
                    if (sig !in seenElements) {
                        seenElements.add(sig)
                        dao.upsertElementDoc(AppElementDocEntity(
                            signature = sig,
                            packageName = packageName,
                            elementClass = step.action.substringBefore("("),
                            elementText = step.elementDesc,
                            description = "Used during: ${taskDescription.take(80)}",
                            lastConfirmed = System.currentTimeMillis()
                        ))
                    }
                }
            }

            // 3. Save checkpoints for each step (decision audit trail)
            for (step in trajectory) {
                dao.insertCheckpoint(AppCheckpointEntity(
                    taskDescription = taskDescription,
                    stepIndex = step.step,
                    screenSignature = step.screenSignature,
                    decisionReasoning = step.reasoning.take(200),
                    actionTaken = step.action.take(200),
                    succeeded = step.result.isNotEmpty() && !step.result.startsWith("Error"),
                    createdAt = System.currentTimeMillis()
                ))
            }

            Log.i(TAG, "✅ Persisted knowledge: ${trajectory.size} steps, " +
                "${seenElements.size} element docs for $packageName")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to persist knowledge: ${e.message}", e)
        }
    }
}
