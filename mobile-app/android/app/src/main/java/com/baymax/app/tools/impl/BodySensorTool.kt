package com.baymax.app.tools.impl

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import kotlin.coroutines.resume

/**
 * Read body sensors: heart rate, step counter, step detector.
 * Requires BODY_SENSORS permission for heart rate.
 * Step counter uses TYPE_STEP_COUNTER (no special permission on most devices).
 */
class BodySensorTool : Tool {
    override val name = "body_sensor"
    override val description = "Read body sensors: heart rate (BPM), step count since boot, and step detection"
    override val parametersSchema = JSONObject().apply {
        put("type", "object")
        put("properties", JSONObject().apply {
            put("sensor", JSONObject().apply {
                put("type", "string")
                put("enum", org.json.JSONArray().apply {
                    put("heart_rate")
                    put("step_counter")
                    put("all")
                })
                put("description", "Which body sensor to read. 'all' reads all available.")
            })
        })
        put("required", org.json.JSONArray().apply { put("sensor") })
    }
    override val requiredPermissions = listOf("BODY_SENSORS")
    override val timeoutMs: Long = 15_000L

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val sensorType = params.optString("sensor", "all")
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
            ?: return ToolResult.Error("SensorManager not available", "SERVICE_UNAVAILABLE")

        val result = JSONObject()
        val errors = mutableListOf<String>()

        if (sensorType == "heart_rate" || sensorType == "all") {
            val hr = sm.getDefaultSensor(Sensor.TYPE_HEART_RATE)
            if (hr != null) {
                val value = readSensorOnce(sm, hr, 10_000L)
                if (value != null) {
                    result.put("heart_rate_bpm", value)
                } else {
                    errors.add("Heart rate sensor timed out (ensure device is worn)")
                }
            } else {
                errors.add("No heart rate sensor found on this device")
            }
        }

        if (sensorType == "step_counter" || sensorType == "all") {
            val steps = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
            if (steps != null) {
                val value = readSensorOnce(sm, steps, 3_000L)
                if (value != null) {
                    result.put("steps_since_boot", value.toLong())
                } else {
                    errors.add("Step counter timed out")
                }
            } else {
                errors.add("No step counter sensor on this device")
            }
        }

        if (errors.isNotEmpty()) {
            result.put("errors", org.json.JSONArray(errors))
        }

        if (result.length() == 0 || (result.length() == 1 && result.has("errors"))) {
            return ToolResult.Error(errors.joinToString("; "), "SENSOR_UNAVAILABLE")
        }

        val summary = buildString {
            if (result.has("heart_rate_bpm")) append("Heart rate: ${result.getDouble("heart_rate_bpm").toInt()} BPM. ")
            if (result.has("steps_since_boot")) append("Steps since boot: ${result.getLong("steps_since_boot")}. ")
            if (errors.isNotEmpty()) append("Warnings: ${errors.joinToString("; ")}")
        }

        return ToolResult.Success(summary.trim(), result)
    }

    private suspend fun readSensorOnce(sm: SensorManager, sensor: Sensor, timeoutMs: Long): Float? {
        return withTimeoutOrNull(timeoutMs) {
            suspendCancellableCoroutine { cont ->
                val listener = object : SensorEventListener {
                    override fun onSensorChanged(event: SensorEvent) {
                        sm.unregisterListener(this)
                        if (event.values.isNotEmpty()) {
                            cont.resume(event.values[0])
                        } else {
                            cont.resume(null)
                        }
                    }

                    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
                }
                sm.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_NORMAL)
                cont.invokeOnCancellation { sm.unregisterListener(listener) }
            }
        }
    }
}
