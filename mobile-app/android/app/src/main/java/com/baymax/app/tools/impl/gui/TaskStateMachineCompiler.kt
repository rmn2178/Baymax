package com.baymax.app.tools.impl.gui

import android.content.Context
import android.util.Log
import com.baymax.app.memory.AppKnowledgeDao
import com.baymax.app.memory.CompiledTaskEntity
import java.security.MessageDigest

/**
 * Compiles a successful GUI agent trajectory into a TaskStateMachine
 * that can be replayed without LLM calls.
 *
 * Based on ActionEngine (2026.02) — after learning a task once,
 * replay as state machine with O(1) cost per step.
 */
object TaskStateMachineCompiler {
    private const val TAG = "TaskFSMCompiler"

    data class TrajectoryStep(
        val stepIndex: Int,
        val action: String,         // shell command: "input tap 540 1180"
        val screenElements: String  // key elements before this step
    )

    /**
     * Compile a trajectory into a state machine.
     *
     * @param taskDescription Natural language task description
     * @param steps The trajectory steps from a successful gui_agent run
     * @return Compiled state machine, or null if trajectory is too short
     */
    fun compile(
        taskDescription: String,
        steps: List<TrajectoryStep>
    ): TaskStateMachine? {
        if (steps.isEmpty()) return null

        val taskSig = computeTaskSignature(taskDescription)
        val states = mutableListOf<TaskStateMachine.MachineState>()
        val transitions = mutableListOf<TaskStateMachine.MachineTransition>()

        // Create states for each step + final state
        for ((i, step) in steps.withIndex()) {
            val stateId = "s$i"
            val keyElements = step.screenElements
                .split("\n")
                .take(5)
                .map { it.trim() }
                .filter { it.isNotEmpty() }

            states.add(TaskStateMachine.MachineState(
                id = stateId,
                expectedElements = keyElements,
                isFinal = false
            ))
        }

        // Final state
        states.add(TaskStateMachine.MachineState(
            id = "s${steps.size}",
            expectedElements = emptyList(),
            isFinal = true
        ))

        // Create transitions
        for ((i, step) in steps.withIndex()) {
            transitions.add(TaskStateMachine.MachineTransition(
                fromState = "s$i",
                toState = "s${i + 1}",
                action = step.action
            ))
        }

        Log.i(TAG, "Compiled FSM for '$taskDescription': ${states.size} states, ${transitions.size} transitions")

        return TaskStateMachine(
            taskSignature = taskSig,
            taskDescription = taskDescription,
            states = states,
            transitions = transitions
        )
    }

    /**
     * Save a compiled task to the database.
     */
    suspend fun save(dao: AppKnowledgeDao, fsm: TaskStateMachine) {
        dao.upsertCompiledTask(CompiledTaskEntity(
            taskHash = fsm.taskSignature,
            taskDescription = fsm.taskDescription,
            stepsJson = fsm.toJSON().toString(),
            successCount = fsm.successCount,
            failCount = fsm.failCount,
            createdAt = fsm.createdAt,
            lastUsed = System.currentTimeMillis()
        ))
        Log.i(TAG, "Saved compiled task: ${fsm.taskDescription.take(50)}")
    }

    /**
     * Load a compiled task from the database by task description.
     */
    suspend fun find(dao: AppKnowledgeDao, taskDescription: String): TaskStateMachine? {
        val sig = computeTaskSignature(taskDescription)
        val entity = dao.getCompiledTask(sig) ?: return null
        return try {
            TaskStateMachine.fromJSON(org.json.JSONObject(entity.stepsJson))
        } catch (e: Exception) {
            Log.w(TAG, "Failed to parse compiled task: ${e.message}")
            null
        }
    }

    /**
     * Compute a semantic hash for a task description.
     * Normalizes whitespace, case, and common synonyms.
     */
    fun computeTaskSignature(taskDescription: String): String {
        val normalized = taskDescription
            .lowercase()
            .trim()
            .replace(Regex("\\s+"), " ")
            .replace(Regex("please\\s+"), "")
            .replace(Regex("can you\\s+"), "")
            .replace(Regex("i want to\\s+"), "")
            .replace(Regex("i need to\\s+"), "")

        val digest = MessageDigest.getInstance("SHA-256")
        val hash = digest.digest(normalized.toByteArray(Charsets.UTF_8))
        return hash.take(16).joinToString("") { "%02x".format(it) }
    }
}
