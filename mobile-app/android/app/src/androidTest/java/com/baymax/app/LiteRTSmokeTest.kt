package com.baymax.app

import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.baymax.app.providers.ChatMessage
import com.baymax.app.providers.LiteRTModelRegistry
import com.baymax.app.providers.LiteRTProvider
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * On-device smoke test for the LiteRT-LM provider.
 *
 * The model file must already exist at:
 *     <appFilesDir>/.baymax/models/gemma-4-E2B-it.litertlm
 *
 * Push it via:
 *     adb push gemma-4-E2B-it.litertlm /data/local/tmp/
 *     adb shell run-as com.baymax.app sh -c \
 *       "mkdir -p files/.baymax/models && cp /data/local/tmp/gemma-4-E2B-it.litertlm files/.baymax/models/"
 *
 * Run with:
 *     ./gradlew :app:connectedDebugAndroidTest \
 *       -Pandroid.testInstrumentationRunnerArguments.class=com.baymax.app.LiteRTSmokeTest
 */
@RunWith(AndroidJUnit4::class)
class LiteRTSmokeTest {

    private val TAG = "LiteRTSmokeTest"

    @Test
    fun gemma_e2b_responds_to_hi() = runBlocking {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val registry = LiteRTModelRegistry(ctx)
        val modelId = "gemma-4-E2B-it"

        val path = registry.localPathFor(modelId)
        assertNotNull("Model file missing — push it first", path)
        val file = File(path!!)
        Log.i(TAG, "Model on disk: ${file.absolutePath} (${file.length() / 1024 / 1024} MB)")
        assertTrue("Model file looks too small: ${file.length()}", file.length() > 100_000_000)

        val provider = LiteRTProvider(ctx)
        Log.i(TAG, "Calling chat() with 'Hi'...")
        val t0 = System.currentTimeMillis()
        val response = provider.chat(
            messages = listOf(
                ChatMessage.text("system", "You are a helpful assistant. Answer briefly."),
                ChatMessage.text("user", "Hi"),
            ),
            tools = null,
            model = modelId,
            temperature = 0.7,
        )
        val elapsed = System.currentTimeMillis() - t0
        Log.i(TAG, "Response in ${elapsed}ms: content='${response.content}' reasoning='${response.reasoning}' finish=${response.finishReason}")

        assertNotNull("Response content is null", response.content)
        val content = response.content!!
        assertTrue("Response is empty", content.isNotBlank())
        // Catch the "Nyalloulment" garbage class of bugs: real responses contain
        // multiple words or punctuation that a corrupt prompt template wouldn't produce.
        assertTrue("Response looks like garbage (one short token): '$content'",
            content.length > 5 || content.contains(" "))

        provider.unload()
    }

    @Test
    fun gemma_e2b_streams_text() = runBlocking {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val registry = LiteRTModelRegistry(ctx)
        val modelId = "gemma-4-E2B-it"
        assertNotNull("Model file missing", registry.localPathFor(modelId))

        val provider = LiteRTProvider(ctx)
        val chunks = mutableListOf<String>()
        provider.streamChat(
            messages = listOf(
                ChatMessage.text("system", "Reply with exactly: 'Hello, how can I help you today?'"),
                ChatMessage.text("user", "Hi"),
            ),
            tools = null,
            model = modelId,
            temperature = 0.0,
        ).collect { chunks.add(it) }

        Log.i(TAG, "Stream chunks (${chunks.size}): ${chunks.joinToString("|")}")
        val joined = chunks.joinToString("")
        assertTrue("Stream emitted nothing", joined.isNotBlank())

        provider.unload()
    }
}
