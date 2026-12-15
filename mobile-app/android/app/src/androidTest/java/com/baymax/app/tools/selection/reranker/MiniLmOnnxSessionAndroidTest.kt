package com.baymax.app.tools.selection.reranker

import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.baymax.app.tools.selection.docs.ToolDocument
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MiniLmOnnxSessionAndroidTest {
    companion object {
        private const val TAG = "MiniLmOnnxSessionTest"
    }

    @Test
    fun real_model_scores_relevant_document_above_irrelevant_document() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        InstrumentationRegistry.getArguments().getString("rerankerBaseUrl")?.takeIf { it.isNotBlank() }?.let {
            System.setProperty("baymax.reranker.baseUrl", it)
            Log.i(TAG, "Using rerankerBaseUrl=$it")
        }
        val context = instrumentation.targetContext
        val reranker = MiniLmReranker()
        reranker.ensureReady(context)

        val query = "What is my battery percentage right now?"
        val relevant = ToolDocument(
            toolName = "battery_info",
            description = "Get detailed battery information",
            searchKeywords = "battery charge level percent percentage power remaining charging detailed health temperature",
            parameterNames = emptyList(),
            parameterDescriptions = emptyList(),
            examplePrompts = listOf("What is my battery percentage right now?", "How much charge do I have left?"),
            schema = JSONObject(),
            documentText = "name: battery_info\ndescription: Get detailed battery information including level, charging status, health, temperature, voltage, and technology\nkeywords: battery charge level percent percentage power remaining charging detailed health temperature",
        )
        val irrelevant = ToolDocument(
            toolName = "compose_email",
            description = "Compose an email",
            searchKeywords = "email compose send message subject body recipient",
            parameterNames = emptyList(),
            parameterDescriptions = emptyList(),
            examplePrompts = listOf("Compose an email to Sarah.", "Draft a new email message."),
            schema = JSONObject(),
            documentText = "name: compose_email\ndescription: Compose and send an email message\nkeywords: email compose send message subject body recipient",
        )

        val ranked = reranker.rerank(query, listOf(relevant, irrelevant), context)
        assertTrue(ranked.first().toolName == "battery_info")
        assertTrue(ranked.first().rawScore > ranked.last().rawScore)
    }
}
