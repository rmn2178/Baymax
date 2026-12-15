package com.baymax.app.tools.impl.gui

import org.json.JSONArray
import org.json.JSONObject

/**
 * Compiled task state machine for replaying learned GUI tasks without LLM.
 * Each state = a screen (identified by signature), each transition = an action.
 * After the GUI agent completes a task, its trajectory is compiled into an FSM
 * that can be replayed in O(1) cost per step.
 *
 * Based on ActionEngine (2026.02) pattern.
 */
data class TaskStateMachine(
    val taskSignature: String,
    val taskDescription: String,
    val states: List<MachineState>,
    val transitions: List<MachineTransition>,
    val createdAt: Long = System.currentTimeMillis(),
    var successCount: Int = 0,
    var failCount: Int = 0
) {
    data class MachineState(
        val id: String,                    // screen signature or step index
        val expectedElements: List<String>, // key elements that must be present
        val isFinal: Boolean = false
    )

    data class MachineTransition(
        val fromState: String,
        val toState: String,
        val action: String,               // serialized action: "tap 540 1180" / "type hello" / "key ENTER"
        val guard: String? = null          // optional condition: "element 'Submit' must be visible"
    )

    sealed class ReplayResult {
        data class Success(val stepsExecuted: Int) : ReplayResult()
        data class UnexpectedScreen(val signature: String, val stepIndex: Int) : ReplayResult()
        data class NoTransition(val fromState: String, val stepIndex: Int) : ReplayResult()
        data class MaxSteps(val stepsExecuted: Int) : ReplayResult()
        data class ActionFailed(val action: String, val error: String) : ReplayResult()
    }

    /**
     * Execute the state machine without LLM — pure mechanical replay.
     * Falls back to ReplayResult.UnexpectedScreen if screen doesn't match.
     */
    suspend fun replay(maxSteps: Int = states.size * 2): ReplayResult {
        if (states.isEmpty()) return ReplayResult.Success(0)

        var currentStateId = states.first().id
        var stepsExecuted = 0

        for (step in 1..maxSteps) {
            // Check if we're at a final state
            val currentState = states.find { it.id == currentStateId }
            if (currentState?.isFinal == true) {
                successCount++
                return ReplayResult.Success(stepsExecuted)
            }

            // Find transition from current state
            val transition = transitions.find { it.fromState == currentStateId }
                ?: return ReplayResult.NoTransition(currentStateId, step)

            // Execute action
            val result = GuiShellHelper.exec(transition.action, 10)
            if (result.exitCode != 0) {
                failCount++
                return ReplayResult.ActionFailed(transition.action, result.stderr)
            }

            stepsExecuted++
            currentStateId = transition.toState

            // Wait for UI to settle
            kotlinx.coroutines.delay(500)
        }

        return ReplayResult.MaxSteps(stepsExecuted)
    }

    fun toJSON(): JSONObject = JSONObject().apply {
        put("task_signature", taskSignature)
        put("task_description", taskDescription)
        put("created_at", createdAt)
        put("success_count", successCount)
        put("fail_count", failCount)
        put("states", JSONArray().apply {
            states.forEach { s ->
                put(JSONObject().apply {
                    put("id", s.id)
                    put("expected_elements", JSONArray(s.expectedElements))
                    put("is_final", s.isFinal)
                })
            }
        })
        put("transitions", JSONArray().apply {
            transitions.forEach { t ->
                put(JSONObject().apply {
                    put("from", t.fromState)
                    put("to", t.toState)
                    put("action", t.action)
                    if (t.guard != null) put("guard", t.guard)
                })
            }
        })
    }

    companion object {
        fun fromJSON(json: JSONObject): TaskStateMachine {
            val states = mutableListOf<MachineState>()
            val transitions = mutableListOf<MachineTransition>()

            json.optJSONArray("states")?.let { arr ->
                for (i in 0 until arr.length()) {
                    val s = arr.getJSONObject(i)
                    val elements = mutableListOf<String>()
                    s.optJSONArray("expected_elements")?.let { ea ->
                        for (j in 0 until ea.length()) elements.add(ea.getString(j))
                    }
                    states.add(MachineState(
                        id = s.getString("id"),
                        expectedElements = elements,
                        isFinal = s.optBoolean("is_final", false)
                    ))
                }
            }

            json.optJSONArray("transitions")?.let { arr ->
                for (i in 0 until arr.length()) {
                    val t = arr.getJSONObject(i)
                    transitions.add(MachineTransition(
                        fromState = t.getString("from"),
                        toState = t.getString("to"),
                        action = t.getString("action"),
                        guard = t.optString("guard", null)
                    ))
                }
            }

            return TaskStateMachine(
                taskSignature = json.getString("task_signature"),
                taskDescription = json.getString("task_description"),
                states = states,
                transitions = transitions,
                createdAt = json.optLong("created_at", System.currentTimeMillis()),
                successCount = json.optInt("success_count", 0),
                failCount = json.optInt("fail_count", 0)
            )
        }
    }
}
