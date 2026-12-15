package com.baymax.app.tools.gui

import com.baymax.app.tools.impl.gui.MCTSPlanner
import org.junit.Assert.*
import org.junit.Test

class MCTSPlannerTest {

    @Test
    fun `PlanNode UCB1 returns MAX for unvisited`() {
        val node = MCTSPlanner.PlanNode(screenSignature = "s1", action = "tap")
        assertEquals(Double.MAX_VALUE, node.ucb1(10), 0.0)
    }

    @Test
    fun `PlanNode UCB1 calculates correctly for visited`() {
        val node = MCTSPlanner.PlanNode(screenSignature = "s1", action = "tap", visits = 5, reward = 3.0)
        val ucb = node.ucb1(20) // parentVisits=20
        // reward/visits = 0.6, exploration term = 1.41 * sqrt(ln(20)/5) ≈ 1.41 * 0.774 ≈ 1.09
        assertTrue(ucb > 1.0)
        assertTrue(ucb < 3.0)
    }

    @Test
    fun `PlanNode isLeaf works`() {
        val parent = MCTSPlanner.PlanNode(screenSignature = "root", action = null)
        assertTrue(parent.isLeaf)
        parent.children.add(MCTSPlanner.PlanNode(screenSignature = "child", action = "tap", parent = parent))
        assertFalse(parent.isLeaf)
    }

    @Test
    fun `null dao returns null plan`() {
        val planner = MCTSPlanner(knowledgeDao = null)
        kotlinx.coroutines.runBlocking {
            val plan = planner.plan("screen1", "open settings")
            assertNull(plan)
        }
    }
}
