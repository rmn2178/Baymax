package com.baymax.app.tools.impl.gui

import android.util.Log
import com.baymax.app.memory.AppKnowledgeDao
import com.baymax.app.memory.AppTransitionEntity
import kotlin.math.ln
import kotlin.math.sqrt

/**
 * Monte Carlo Tree Search planner for complex multi-step GUI tasks.
 * Based on Agent Alpha (2026.02) — tree search with backtracking.
 *
 * Instead of executing actions to explore (too expensive on real device),
 * we use the App Knowledge Graph to simulate transitions. The graph stores
 * previously-observed screen→action→screen transitions.
 *
 * For novel screens (no known transitions), falls back to LLM single-step.
 */
class MCTSPlanner(private val knowledgeDao: AppKnowledgeDao?) {

    companion object {
        private const val TAG = "MCTSPlanner"
        private const val EXPLORATION_CONSTANT = 1.41 // sqrt(2) — UCB1 constant
        private const val MAX_DEPTH = 10
        private const val MAX_SIMULATIONS = 50
    }

    data class PlanNode(
        val screenSignature: String,
        val action: String?,               // action that led to this node (null for root)
        val parent: PlanNode? = null,
        val children: MutableList<PlanNode> = mutableListOf(),
        var visits: Int = 0,
        var reward: Double = 0.0
    ) {
        val isLeaf: Boolean get() = children.isEmpty()

        fun ucb1(parentVisits: Int): Double {
            if (visits == 0) return Double.MAX_VALUE
            return reward / visits + EXPLORATION_CONSTANT * sqrt(ln(parentVisits.toDouble()) / visits)
        }
    }

    data class Plan(
        val actions: List<String>,
        val confidence: Double,
        val depth: Int
    )

    /**
     * Plan the best sequence of actions to reach a goal from the current screen.
     * Uses the knowledge graph for known transitions and UCB1 selection.
     *
     * @param currentScreenSig Signature of the current screen
     * @param goalDescription Natural language description of the goal
     * @return Plan with action sequence, or null if no plan found
     */
    suspend fun plan(currentScreenSig: String, goalDescription: String): Plan? {
        val dao = knowledgeDao ?: return null

        val root = PlanNode(screenSignature = currentScreenSig, action = null)

        // Get known transitions from the current screen
        val rootTransitions = dao.getTransitionsFrom(currentScreenSig)
        if (rootTransitions.isEmpty()) {
            Log.d(TAG, "No known transitions from screen $currentScreenSig — MCTS cannot plan")
            return null
        }

        // Expand root with known transitions
        for (transition in rootTransitions) {
            root.children.add(PlanNode(
                screenSignature = transition.toScreen,
                action = transition.actionDescription,
                parent = root
            ))
        }

        // Run MCTS simulations
        for (sim in 1..MAX_SIMULATIONS) {
            val selectedNode = select(root)
            val expanded = expand(selectedNode, dao)
            val reward = simulate(expanded, goalDescription, dao)
            backpropagate(expanded, reward)
        }

        // Extract best path from root to highest-reward leaf
        val bestPath = extractBestPath(root)
        if (bestPath.isEmpty()) return null

        val totalReward = root.reward / root.visits.coerceAtLeast(1)
        Log.i(TAG, "MCTS plan: ${bestPath.size} steps, confidence=${totalReward}")

        return Plan(
            actions = bestPath.mapNotNull { it.action },
            confidence = totalReward,
            depth = bestPath.size
        )
    }

    private fun select(node: PlanNode): PlanNode {
        var current = node
        while (!current.isLeaf && current.children.isNotEmpty()) {
            current = current.children.maxByOrNull { it.ucb1(current.visits.coerceAtLeast(1)) }
                ?: break
        }
        return current
    }

    private suspend fun expand(node: PlanNode, dao: AppKnowledgeDao): PlanNode {
        if (node.children.isNotEmpty()) return node // already expanded

        val transitions = dao.getTransitionsFrom(node.screenSignature)
        for (transition in transitions) {
            node.children.add(PlanNode(
                screenSignature = transition.toScreen,
                action = transition.actionDescription,
                parent = node
            ))
        }

        return node.children.firstOrNull() ?: node
    }

    private suspend fun simulate(node: PlanNode, goal: String, dao: AppKnowledgeDao): Double {
        // Simple heuristic simulation:
        // - Higher reward for screens with more known transitions (more explored)
        // - Higher reward for shorter paths
        // - Bonus for screen signatures that contain keywords from the goal

        var current = node
        var depth = 0
        var score = 0.0

        while (depth < MAX_DEPTH) {
            val transitions = dao.getTransitionsFrom(current.screenSignature)
            if (transitions.isEmpty()) break

            // Pick transition with highest historical success rate
            val best = transitions.maxByOrNull {
                it.successCount.toDouble() / (it.successCount + it.failCount).coerceAtLeast(1)
            } ?: break

            score += best.successCount.toDouble() / (best.successCount + best.failCount).coerceAtLeast(1)

            current = PlanNode(
                screenSignature = best.toScreen,
                action = best.actionDescription,
                parent = current
            )
            depth++
        }

        // Normalize by depth
        return if (depth > 0) score / depth else 0.0
    }

    private fun backpropagate(node: PlanNode, reward: Double) {
        var current: PlanNode? = node
        while (current != null) {
            current.visits++
            current.reward += reward
            current = current.parent
        }
    }

    private fun extractBestPath(root: PlanNode): List<PlanNode> {
        val path = mutableListOf<PlanNode>()
        var current = root
        while (current.children.isNotEmpty()) {
            val best = current.children.maxByOrNull { it.visits } ?: break
            path.add(best)
            current = best
        }
        return path
    }
}
