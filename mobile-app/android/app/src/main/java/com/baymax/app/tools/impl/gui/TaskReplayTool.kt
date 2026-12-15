package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.memory.BaymaxDatabase
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Replay a previously-learned task via compiled state machine.
 * No LLM needed — pure mechanical execution from stored FSM.
 */
class TaskReplayTool : Tool {
    override val name = "gui_replay_task"
    override val description = "Replay a previously-learned GUI task without using the LLM. " +
        "Provide the task description exactly as it was first executed."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui replay task compiled state machine repeat learned cached fast"
    override val timeoutMs: Long = 120_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "task": {
                    "type": "string",
                    "description": "Task description to replay (must match a previously-completed task)"
                }
            },
            "required": ["task"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val task = params.optString("task", "")
        if (task.isBlank()) {
            return ToolResult.Error("Task description is required.", "INVALID_PARAMS")
        }

        // Look up compiled task in database
        val db = BaymaxDatabase.getInstance(context)
        val dao = db.appKnowledgeDao()
        val fsm = TaskStateMachineCompiler.find(dao, task)
            ?: return ToolResult.Error(
                "No compiled replay found for this task. " +
                    "The gui_agent must complete this task at least once before it can be replayed.",
                "NOT_FOUND"
            )

        // Execute the state machine
        val result = fsm.replay()

        // Update stats
        when (result) {
            is TaskStateMachine.ReplayResult.Success -> {
                fsm.successCount++
                TaskStateMachineCompiler.save(dao, fsm)
                return ToolResult.Success(
                    content = "✅ Task replayed successfully in ${result.stepsExecuted} steps (no LLM used).\n" +
                        "Task: ${fsm.taskDescription}",
                    data = JSONObject().apply {
                        put("steps_executed", result.stepsExecuted)
                        put("task", fsm.taskDescription)
                        put("total_replays", fsm.successCount)
                    }
                )
            }
            is TaskStateMachine.ReplayResult.UnexpectedScreen -> {
                fsm.failCount++
                TaskStateMachineCompiler.save(dao, fsm)
                return ToolResult.Error(
                    "Replay failed at step ${result.stepIndex}: screen changed since last run. " +
                        "Use gui_agent to re-learn this task.",
                    "SCREEN_CHANGED"
                )
            }
            is TaskStateMachine.ReplayResult.NoTransition -> {
                return ToolResult.Error(
                    "Replay stuck at state '${result.fromState}': no transition defined. " +
                        "Use gui_agent to re-learn this task.",
                    "NO_TRANSITION"
                )
            }
            is TaskStateMachine.ReplayResult.ActionFailed -> {
                return ToolResult.Error(
                    "Replay action failed: ${result.action} — ${result.error}",
                    "ACTION_FAILED"
                )
            }
            is TaskStateMachine.ReplayResult.MaxSteps -> {
                return ToolResult.Error(
                    "Replay reached max steps (${result.stepsExecuted}) without completing.",
                    "MAX_STEPS"
                )
            }
        }
    }
}
