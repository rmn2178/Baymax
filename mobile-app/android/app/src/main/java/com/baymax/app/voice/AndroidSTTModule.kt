package com.baymax.app.voice

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * Native module wrapping Android's built-in SpeechRecognizer.
 * Provides zero-cost, zero-download STT as a fallback when no cloud API key is configured.
 * Supports offline mode via EXTRA_PREFER_OFFLINE on compatible devices.
 */
class AndroidSTTModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "AndroidSTT"
        const val NAME = "AndroidSTT"
    }

    override fun getName() = NAME

    private var recognizer: SpeechRecognizer? = null
    private var isListening = false
    private var lastIntent: Intent? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    @ReactMethod
    fun isAvailable(promise: Promise) {
        promise.resolve(SpeechRecognizer.isRecognitionAvailable(reactContext))
    }

    @ReactMethod
    fun startListening(options: ReadableMap, promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "No activity available")
            return
        }

        if (!SpeechRecognizer.isRecognitionAvailable(reactContext)) {
            promise.reject("NOT_AVAILABLE", "Speech recognition not available on this device")
            return
        }

        try {
            activity.runOnUiThread {
                try {
                    // Always destroy previous recognizer completely to avoid
                    // "already active" / "recognizer busy" errors on Samsung, Pixel, etc.
                    // On some devices, cancel() alone is not enough — we must destroy()
                    // and create a fresh SpeechRecognizer instance every time.
                    val oldRecognizer = recognizer
                    recognizer = null
                    isListening = false
                    if (oldRecognizer != null) {
                        Log.i(TAG, "startListening: destroying previous recognizer")
                        try { oldRecognizer.cancel() } catch (_: Exception) {}
                        try { oldRecognizer.destroy() } catch (_: Exception) {}
                    }
                    val startRecognition = Runnable {
                        try {
                            // Use application context for stability across activities (Samsung fix)
                            recognizer = SpeechRecognizer.createSpeechRecognizer(reactContext.applicationContext)

                    val locale = options.getString("language") ?: "en-US"
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, locale)
                        putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, reactContext.packageName)
                        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                        // Long timeouts — keep the mic open as long as possible.
                        // Android SpeechRecognizer will still time out eventually (~60s),
                        // but this eliminates the constant 5-second restart cycle.
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 60_000L)
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 30_000L)
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 15_000L)

                        if (options.hasKey("offline") && options.getBoolean("offline")) {
                            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                        }
                    }

                    recognizer?.setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {
                            isListening = true
                            Log.i(TAG, "STT onReadyForSpeech - listening for speech")
                            sendEvent("androidSTT_ready", Arguments.createMap())
                        }

                        override fun onBeginningOfSpeech() {
                            Log.i(TAG, "STT onBeginningOfSpeech - speech detected!")
                            sendEvent("androidSTT_speechStart", Arguments.createMap())
                        }

                        override fun onRmsChanged(rmsdB: Float) {
                            val payload = Arguments.createMap().apply {
                                putDouble("rmsDb", rmsdB.toDouble())
                            }
                            sendEvent("androidSTT_rmsChanged", payload)
                        }

                        override fun onBufferReceived(buffer: ByteArray?) {}

                        override fun onEndOfSpeech() {
                            sendEvent("androidSTT_speechEnd", Arguments.createMap())
                        }

                        override fun onError(error: Int) {
                            isListening = false
                            Log.w(TAG, "STT onError: code=$error")
                            val errorMsg = when (error) {
                                SpeechRecognizer.ERROR_AUDIO -> "Audio recording error"
                                SpeechRecognizer.ERROR_CLIENT -> "Client error"
                                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Insufficient permissions"
                                SpeechRecognizer.ERROR_NETWORK -> "Network error"
                                SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Network timeout"
                                SpeechRecognizer.ERROR_NO_MATCH -> "No speech detected"
                                SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Recognizer busy"
                                SpeechRecognizer.ERROR_SERVER -> "Server error"
                                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Speech timeout"
                                else -> "Unknown error ($error)"
                            }
                            val payload = Arguments.createMap().apply {
                                putInt("errorCode", error)
                                putString("errorMessage", errorMsg)
                            }
                            sendEvent("androidSTT_error", payload)
                        }

                        override fun onResults(results: Bundle?) {
                            isListening = false
                            val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            val confidences = results?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)

                            val payload = Arguments.createMap().apply {
                                putString("transcript", matches?.firstOrNull() ?: "")
                                putBoolean("isFinal", true)
                                putDouble("confidence", confidences?.firstOrNull()?.toDouble() ?: 0.0)
                            }
                            sendEvent("androidSTT_result", payload)
                        }

                        override fun onPartialResults(partialResults: Bundle?) {
                            val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            val payload = Arguments.createMap().apply {
                                putString("transcript", matches?.firstOrNull() ?: "")
                                putBoolean("isFinal", false)
                            }
                            sendEvent("androidSTT_result", payload)
                        }

                        override fun onEvent(eventType: Int, params: Bundle?) {}
                    })

                            lastIntent = intent
                            Log.i(TAG, "Starting SpeechRecognizer.startListening()")
                            recognizer?.startListening(intent)
                            promise.resolve(true)
                        } catch (e: Exception) {
                            Log.e(TAG, "Failed to start recognition", e)
                            promise.reject("START_FAILED", e.message, e)
                        }
                    }
                    val decorView = activity.window?.decorView
                    if (decorView != null) {
                        decorView.postDelayed(startRecognition, 150)
                    } else {
                        mainHandler.postDelayed(startRecognition, 150)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to start recognition", e)
                    promise.reject("START_FAILED", e.message, e)
                }
            }
        } catch (e: Exception) {
            promise.reject("START_FAILED", e.message, e)
        }
    }

    @ReactMethod
    fun stopListening(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            mainHandler.post {
                try {
                    recognizer?.stopListening()
                    isListening = false
                    promise.resolve(true)
                } catch (e: Exception) {
                    promise.reject("STOP_FAILED", e.message, e)
                }
            }
            return
        }
        activity.runOnUiThread {
            try {
                recognizer?.stopListening()
                isListening = false
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("STOP_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun cancel(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            mainHandler.post {
                try {
                    recognizer?.cancel()
                    isListening = false
                } catch (_: Exception) {}
                promise.resolve(true)
            }
            return
        }
        activity.runOnUiThread {
            try {
                // Just cancel listening — do NOT destroy.
                // The next startListening() will destroy + recreate.
                // Destroying here causes the next startListening to race
                // with audio resource release, resulting in ERROR_RECOGNIZER_BUSY.
                recognizer?.cancel()
                isListening = false
                promise.resolve(true)
            } catch (e: Exception) {
                isListening = false
                promise.resolve(true)  // Don't reject — cancel should always succeed
            }
        }
    }

    /**
     * Restart: destroy old recognizer and create a fresh one.
     * On Samsung and other OEMs, reusing the same SpeechRecognizer after cancel()
     * often fails silently — the mic never activates on the second cycle.
     * Creating a new instance every time is the reliable approach.
     */
    @ReactMethod
    fun restartListening(promise: Promise) {
        val activity = reactContext.currentActivity
        val intent = lastIntent
        if (activity == null || intent == null) {
            promise.reject("NO_STATE", "No previous listening session to restart")
            return
        }
        activity.runOnUiThread {
            try {
                // Destroy old recognizer completely
                val oldRec = recognizer
                recognizer = null
                isListening = false
                if (oldRec != null) {
                    try { oldRec.cancel() } catch (_: Exception) {}
                    try { oldRec.destroy() } catch (_: Exception) {}
                }

                // Create fresh recognizer
                val newRec = SpeechRecognizer.createSpeechRecognizer(reactContext.applicationContext)
                newRec.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        isListening = true
                        Log.i(TAG, "STT restart: onReadyForSpeech")
                        sendEvent("androidSTT_ready", Arguments.createMap())
                    }
                    override fun onBeginningOfSpeech() {
                        sendEvent("androidSTT_speechStart", Arguments.createMap())
                    }
                    override fun onRmsChanged(rmsdB: Float) {
                        sendEvent("androidSTT_rmsChanged", Arguments.createMap().apply {
                            putDouble("rmsDb", rmsdB.toDouble())
                        })
                    }
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        sendEvent("androidSTT_speechEnd", Arguments.createMap())
                    }
                    override fun onError(error: Int) {
                        isListening = false
                        Log.w(TAG, "STT restart: onError code=$error")
                        val errorMsg = when (error) {
                            SpeechRecognizer.ERROR_AUDIO -> "Audio recording error"
                            SpeechRecognizer.ERROR_CLIENT -> "Client error"
                            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Insufficient permissions"
                            SpeechRecognizer.ERROR_NETWORK -> "Network error"
                            SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Network timeout"
                            SpeechRecognizer.ERROR_NO_MATCH -> "No speech detected"
                            SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Recognizer busy"
                            SpeechRecognizer.ERROR_SERVER -> "Server error"
                            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Speech timeout"
                            else -> "Unknown error ($error)"
                        }
                        sendEvent("androidSTT_error", Arguments.createMap().apply {
                            putInt("errorCode", error)
                            putString("errorMessage", errorMsg)
                        })
                    }
                    override fun onResults(results: Bundle?) {
                        isListening = false
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val confidences = results?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
                        sendEvent("androidSTT_result", Arguments.createMap().apply {
                            putString("transcript", matches?.firstOrNull() ?: "")
                            putBoolean("isFinal", true)
                            putDouble("confidence", confidences?.firstOrNull()?.toDouble() ?: 0.0)
                        })
                    }
                    override fun onPartialResults(partialResults: Bundle?) {
                        val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        sendEvent("androidSTT_result", Arguments.createMap().apply {
                            putString("transcript", matches?.firstOrNull() ?: "")
                            putBoolean("isFinal", false)
                        })
                    }
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
                recognizer = newRec
                newRec.startListening(intent)
                isListening = true
                promise.resolve(true)
            } catch (e: Exception) {
                Log.w(TAG, "restartListening failed", e)
                promise.reject("RESTART_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun destroy(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            mainHandler.post {
                try {
                    recognizer?.destroy()
                    recognizer = null
                    isListening = false
                    promise.resolve(true)
                } catch (e: Exception) {
                    promise.reject("DESTROY_FAILED", e.message, e)
                }
            }
            return
        }
        activity.runOnUiThread {
            try {
                recognizer?.destroy()
                recognizer = null
                isListening = false
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("DESTROY_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {
        // Required for RN event emitter
    }

    @ReactMethod
    fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {
        // Required for RN event emitter
    }

    private fun sendEvent(eventName: String, params: WritableMap) {
        try {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, params)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to send event $eventName", e)
        }
    }

    override fun onCatalystInstanceDestroy() {
        val destroyRecognizer = {
            try { recognizer?.destroy() } catch (_: Exception) {}
            recognizer = null
            isListening = false
        }
        reactContext.currentActivity?.runOnUiThread(destroyRecognizer) ?: mainHandler.post(destroyRecognizer)
        super.onCatalystInstanceDestroy()
    }
}
