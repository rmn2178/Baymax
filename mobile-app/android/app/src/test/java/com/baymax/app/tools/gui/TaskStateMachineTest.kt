package com.baymax.app.tools.gui

import com.baymax.app.tools.impl.gui.TaskStateMachine
import com.baymax.app.tools.impl.gui.TaskStateMachineCompiler
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class TaskStateMachineTest {

    @Test
    fun `compile creates FSM from trajectory`() {
        val steps = listOf(
            TaskStateMachineCompiler.TrajectoryStep(0, "input tap 540 960", "Button 'Search'"),
            TaskStateMachineCompiler.TrajectoryStep(1, "input text hello", "EditText 'Search'"),
            TaskStateMachineCompiler.TrajectoryStep(2, "input keyevent 66", "Button 'Go'"),
        )
        val fsm = TaskStateMachineCompiler.compile("search for hello", steps)

        assertNotNull(fsm)
        assertEquals(4, fsm!!.states.size) // 3 steps + 1 final
        assertEquals(3, fsm.transitions.size)
        assertTrue(fsm.states.last().isFinal)
        assertEquals("s0", fsm.transitions[0].fromState)
        assertEquals("s1", fsm.transitions[0].toState)
    }

    @Test
    fun `FSM serializes and deserializes`() {
        val steps = listOf(
            TaskStateMachineCompiler.TrajectoryStep(0, "input tap 100 200", "Button"),
        )
        val fsm = TaskStateMachineCompiler.compile("test task", steps)!!

        val json = fsm.toJSON()
        val restored = TaskStateMachine.fromJSON(json)

        assertEquals(fsm.taskSignature, restored.taskSignature)
        assertEquals(fsm.taskDescription, restored.taskDescription)
        assertEquals(fsm.states.size, restored.states.size)
        assertEquals(fsm.transitions.size, restored.transitions.size)
        assertEquals(fsm.transitions[0].action, restored.transitions[0].action)
    }

    @Test
    fun `empty trajectory returns null`() {
        val fsm = TaskStateMachineCompiler.compile("empty", emptyList())
        assertNull(fsm)
    }

    @Test
    fun `task signature is deterministic`() {
        val sig1 = TaskStateMachineCompiler.computeTaskSignature("Open Settings app")
        val sig2 = TaskStateMachineCompiler.computeTaskSignature("open settings app")
        val sig3 = TaskStateMachineCompiler.computeTaskSignature("  Open   Settings   App  ")
        assertEquals(sig1, sig2)
        assertEquals(sig1, sig3)
    }

    @Test
    fun `task signature normalizes common prefixes`() {
        val sig1 = TaskStateMachineCompiler.computeTaskSignature("open settings")
        val sig2 = TaskStateMachineCompiler.computeTaskSignature("please open settings")
        val sig3 = TaskStateMachineCompiler.computeTaskSignature("can you open settings")
        assertEquals(sig1, sig2)
        assertEquals(sig1, sig3)
    }

    @Test
    fun `different tasks have different signatures`() {
        val sig1 = TaskStateMachineCompiler.computeTaskSignature("open settings")
        val sig2 = TaskStateMachineCompiler.computeTaskSignature("open twitter")
        assertNotEquals(sig1, sig2)
    }
}
