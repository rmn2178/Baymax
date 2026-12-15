package com.baymax.app

import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class LiteRTRawTest {

    private val TAG = "LiteRTRawTest"

    private fun modelPath(): String {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        return File(File(ctx.filesDir, ".baymax/models"), "gemma-4-E2B-it.litertlm").absolutePath
    }

    @Test
    fun raw_engine_hi_no_system() {
        runBlocking {
            val path = modelPath()
            assertTrue("Model file missing", File(path).exists())
            Log.i(TAG, "=== raw_engine_hi_no_system ===")
            val engine = Engine(EngineConfig(modelPath = path, backend = Backend.CPU()))
            engine.initialize()
            val convo = engine.createConversation()
            val response = convo.sendMessage("Hi", emptyMap<String, Any>())
            val text = response.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }
            Log.i(TAG, "Response: '$text'")
            Log.i(TAG, "Channels: ${response.channels}")
            convo.close()
            engine.close()
            assertTrue("Empty", text.isNotBlank())
        }
    }

    @Test
    fun raw_engine_with_system_prompt() {
        runBlocking {
            val path = modelPath()
            val engine = Engine(EngineConfig(modelPath = path, backend = Backend.CPU()))
            engine.initialize()
            val cfg = ConversationConfig(systemInstruction = Contents.of("You are Baymax. Answer briefly."))
            val convo = engine.createConversation(cfg)
            val resp = convo.sendMessage("What is your name?", emptyMap<String, Any>())
            val text = resp.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }
            Log.i(TAG, "With system: '$text'")
            Log.i(TAG, "Channels: ${resp.channels}")
            convo.close()
            engine.close()
            assertTrue("Empty", text.isNotBlank())
        }
    }

    @Test
    fun raw_engine_multi_turn() {
        runBlocking {
            val path = modelPath()
            val engine = Engine(EngineConfig(modelPath = path, backend = Backend.CPU()))
            engine.initialize()
            val convo = engine.createConversation()
            val r1 = convo.sendMessage("Hi", emptyMap<String, Any>())
            val t1 = r1.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }
            Log.i(TAG, "Turn 1: '$t1'")
            val r2 = convo.sendMessage("What is 2+2?", emptyMap<String, Any>())
            val t2 = r2.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }
            Log.i(TAG, "Turn 2: '$t2'")
            convo.close()
            engine.close()
            assertTrue("Turn 1 empty", t1.isNotBlank())
            assertTrue("Turn 2 empty", t2.isNotBlank())
        }
    }

    @Test
    fun raw_engine_stream() {
        runBlocking {
            val path = modelPath()
            val engine = Engine(EngineConfig(modelPath = path, backend = Backend.CPU()))
            engine.initialize()
            val convo = engine.createConversation()
            val messages = convo.sendMessageAsync("Tell me a joke", emptyMap<String, Any>()).toList()
            Log.i(TAG, "Stream: ${messages.size} snapshots")
            for ((i, msg) in messages.withIndex()) {
                val txt = msg.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }
                Log.i(TAG, "  [$i] text(${txt.length}): '${txt.take(100)}'")
            }
            val finalText = messages.lastOrNull()?.contents?.contents
                ?.filterIsInstance<Content.Text>()?.joinToString("") { it.text } ?: ""
            Log.i(TAG, "Final: '$finalText'")
            convo.close()
            engine.close()
            assertTrue("Empty", finalText.isNotBlank())
        }
    }
}
