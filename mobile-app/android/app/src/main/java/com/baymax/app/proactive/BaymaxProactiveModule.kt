package com.baymax.app.proactive

import android.util.Log
import com.facebook.react.bridge.*
import com.baymax.app.agent.MessageBus
import com.baymax.app.BaymaxAgentService
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * React Native bridge module exposing the proactive engine to JavaScript.
 *
 * Canonical native module name: "BaymaxProactive"
 *
 * Manages triggers, quiet hours, briefings, and notification history.
 */
class BaymaxProactiveModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val TAG = "BaymaxProactiveModule"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val engine: ProactiveEngine by lazy {
        // Use the service's engine if available (shared state with ManageTriggerTool)
        BaymaxAgentService.proactiveEngine ?: run {
            val messageBus = BaymaxAgentService.messageBus ?: MessageBus()
            ProactiveEngine(reactContext, messageBus)
        }
    }

    private val prefs by lazy {
        reactContext.getSharedPreferences("baymax_proactive", android.content.Context.MODE_PRIVATE)
    }

    override fun getName(): String = "BaymaxProactive"

    // ---- Triggers ----

    @ReactMethod
    fun getTriggers(promise: Promise) {
        try {
            val arr = JSONArray()

            // 1. Engine-registered triggers
            for (trigger in engine.getTriggers()) {
                arr.put(trigger.toJSON())
            }

            // 2. Auto-reply rules → event triggers
            val replyPrefs = reactContext.getSharedPreferences("baymax_auto_reply", 0)
            replyPrefs.all.forEach { (key, value) ->
                if (key.startsWith("rule_") && value is String) {
                    try {
                        val rule = JSONObject(value)
                        arr.put(JSONObject().apply {
                            put("id", rule.optString("rule_id", key))
                            put("type", "EVENT_BASED")
                            put("name", "SMS Auto-reply: ${rule.optString("match_sender", "all senders")}")
                            put("description", "Reply: ${rule.optString("reply_message", "").take(50)}")
                            put("config", rule)
                            put("action", "auto_reply")
                            put("enabled", rule.optBoolean("enabled", true))
                            put("createdAt", rule.optLong("created_at", System.currentTimeMillis()))
                        })
                    } catch (_: Exception) {}
                }
            }

            // 3. Geofences → location triggers
            val geoPrefs = reactContext.getSharedPreferences("baymax_geofences", 0)
            geoPrefs.all.forEach { (key, value) ->
                if (key.startsWith("fence_") && value is String) {
                    try {
                        val fence = JSONObject(value)
                        arr.put(JSONObject().apply {
                            put("id", fence.optString("fence_id", key))
                            put("type", "LOCATION_BASED")
                            put("name", "Geofence: ${fence.optString("name", fence.optString("fence_id", ""))}")
                            put("description", "Lat: ${fence.optDouble("latitude", 0.0)}, Lon: ${fence.optDouble("longitude", 0.0)}, R: ${fence.optInt("radius_meters", 0)}m")
                            put("config", fence)
                            put("action", "geofence_trigger")
                            put("enabled", fence.optBoolean("enabled", true))
                            put("createdAt", fence.optLong("created_at", System.currentTimeMillis()))
                        })
                    } catch (_: Exception) {}
                }
            }

            // 4. Built-in event triggers (always present — incoming call/SMS hooks)
            arr.put(JSONObject().apply {
                put("id", "builtin_incoming_call")
                put("type", "EVENT_BASED")
                put("name", "Incoming Call Hook")
                put("description", "Check memory for caller rules, log call, offer to set auto-reply")
                put("config", JSONObject())
                put("action", "check_memory_rules")
                put("enabled", true)
                put("createdAt", 0L)
            })
            arr.put(JSONObject().apply {
                put("id", "builtin_incoming_sms")
                put("type", "EVENT_BASED")
                put("name", "Incoming SMS Hook")
                put("description", "Check memory for sender rules, auto-reply if configured, summarize message")
                put("config", JSONObject())
                put("action", "check_memory_rules")
                put("enabled", true)
                put("createdAt", 0L)
            })

            promise.resolve(arr.toString())
        } catch (e: Exception) {
            promise.reject("TRIGGER_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun addTrigger(triggerJson: String, promise: Promise) {
        try {
            val json = JSONObject(triggerJson)
            val trigger = ProactiveTrigger(
                id = UUID.randomUUID().toString(),
                type = try {
                    TriggerType.valueOf(json.optString("type", "EVENT_BASED").uppercase())
                } catch (_: Exception) {
                    TriggerType.EVENT_BASED
                },
                name = json.optString("name", "Unnamed Trigger"),
                description = json.optString("description", ""),
                config = json.optJSONObject("config") ?: JSONObject(),
                action = json.optString("action", "notify"),
                enabled = json.optBoolean("enabled", true),
            )
            engine.registerTrigger(trigger)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("TRIGGER_ERROR", "Failed to add trigger: ${e.message}", e)
        }
    }

    @ReactMethod
    fun removeTrigger(triggerId: String, promise: Promise) {
        try {
            engine.removeTrigger(triggerId)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("TRIGGER_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun toggleTrigger(triggerId: String, enabled: Boolean, promise: Promise) {
        try {
            val triggers = engine.getTriggers()
            val trigger = triggers.find { it.id == triggerId }
            if (trigger != null) {
                engine.removeTrigger(triggerId)
                engine.registerTrigger(trigger.copy(enabled = enabled))
                promise.resolve(true)
            } else {
                promise.resolve(false)
            }
        } catch (e: Exception) {
            promise.reject("TRIGGER_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun evaluateTriggers(promise: Promise) {
        try {
            val fired = mutableListOf<String>()
            for (trigger in engine.getEnabledTriggers()) {
                if (engine.evaluateTrigger(trigger.id)) {
                    fired.add(trigger.id)
                }
            }
            promise.resolve(JSONArray(fired).toString())
        } catch (e: Exception) {
            promise.reject("TRIGGER_ERROR", e.message, e)
        }
    }

    // ---- Smart timing ----

    @ReactMethod
    fun setQuietHours(startHour: Int, endHour: Int, promise: Promise) {
        try {
            prefs.edit()
                .putInt("quiet_start", startHour)
                .putInt("quiet_end", endHour)
                .putBoolean("quiet_enabled", true)
                .apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("TIMING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getQuietHours(promise: Promise) {
        try {
            val json = JSONObject().apply {
                put("startHour", prefs.getInt("quiet_start", 22))
                put("endHour", prefs.getInt("quiet_end", 7))
                put("enabled", prefs.getBoolean("quiet_enabled", false))
            }
            promise.resolve(json.toString())
        } catch (e: Exception) {
            promise.reject("TIMING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun isInQuietHours(promise: Promise) {
        try {
            val enabled = prefs.getBoolean("quiet_enabled", false)
            if (!enabled) {
                promise.resolve(false)
                return
            }
            val startHour = prefs.getInt("quiet_start", 22)
            val endHour = prefs.getInt("quiet_end", 7)
            val currentHour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)

            val inQuiet = if (startHour < endHour) {
                currentHour in startHour until endHour
            } else {
                currentHour >= startHour || currentHour < endHour
            }
            promise.resolve(inQuiet)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun setCooldown(channelId: String, cooldownMs: Int, promise: Promise) {
        try {
            prefs.edit().putLong("cooldown_$channelId", cooldownMs.toLong()).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("TIMING_ERROR", e.message, e)
        }
    }

    // ---- Briefings ----

    @ReactMethod
    fun setMorningBriefing(enabled: Boolean, hour: Int, minute: Int, promise: Promise) {
        try {
            prefs.edit()
                .putBoolean("morning_enabled", enabled)
                .putInt("morning_hour", hour)
                .putInt("morning_minute", minute)
                .apply()

            if (enabled) {
                MorningBriefingWorker.schedule(reactContext, hour, minute)
            } else {
                MorningBriefingWorker.cancel(reactContext)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("BRIEFING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getMorningBriefingConfig(promise: Promise) {
        try {
            val json = JSONObject().apply {
                put("enabled", prefs.getBoolean("morning_enabled", false))
                put("hour", prefs.getInt("morning_hour", 7))
                put("minute", prefs.getInt("morning_minute", 30))
            }
            promise.resolve(json.toString())
        } catch (e: Exception) {
            promise.reject("BRIEFING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setEveningSummary(enabled: Boolean, hour: Int, minute: Int, promise: Promise) {
        try {
            prefs.edit()
                .putBoolean("evening_enabled", enabled)
                .putInt("evening_hour", hour)
                .putInt("evening_minute", minute)
                .apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("BRIEFING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getEveningSummaryConfig(promise: Promise) {
        try {
            val json = JSONObject().apply {
                put("enabled", prefs.getBoolean("evening_enabled", false))
                put("hour", prefs.getInt("evening_hour", 21))
                put("minute", prefs.getInt("evening_minute", 0))
            }
            promise.resolve(json.toString())
        } catch (e: Exception) {
            promise.reject("BRIEFING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun generateBriefingNow(promise: Promise) {
        // Briefing generation requires the agent to be running
        promise.resolve("Briefing generation is only available when the agent is active.")
    }

    // ---- Notifications ----

    @ReactMethod
    fun getNotificationHistory(limit: Int, promise: Promise) {
        try {
            val historyJson = prefs.getString("notification_history", "[]") ?: "[]"
            val arr = JSONArray(historyJson)
            val result = JSONArray()
            val max = minOf(limit, arr.length())
            for (i in 0 until max) {
                result.put(arr.getJSONObject(i))
            }
            promise.resolve(result.toString())
        } catch (e: Exception) {
            promise.resolve("[]")
        }
    }

    @ReactMethod
    fun clearNotificationHistory(promise: Promise) {
        try {
            prefs.edit().putString("notification_history", "[]").apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("NOTIFICATION_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setNotificationEnabled(channelId: String, enabled: Boolean, promise: Promise) {
        try {
            prefs.edit().putBoolean("notif_${channelId}_enabled", enabled).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("NOTIFICATION_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getScheduledJobs(promise: Promise) {
        try {
            val cronPrefs = reactContext.getSharedPreferences("baymax_cron_jobs", 0)
            val arr = JSONArray()
            cronPrefs.all.forEach { (key, value) ->
                if (key.startsWith("job_") && value is String) {
                    try {
                        val job = JSONObject(value)
                        arr.put(JSONObject().apply {
                            put("id", job.optString("job_id", key))
                            put("name", "Cron: ${job.optString("job_id", key)}")
                            put("type", "cron_job")
                            put("enabled", true)
                            put("interval_minutes", job.optInt("interval_minutes", 0))
                            put("task_type", job.optString("task_type", ""))
                            put("cron_expression", "Every ${job.optInt("interval_minutes", 0)} min")
                            put("config", job)
                        })
                    } catch (_: Exception) {}
                }
            }
            // Auto-reply rules and geofences are event triggers, NOT scheduled jobs.
            // They appear in getTriggers() instead.
            promise.resolve(arr.toString())
        } catch (e: Exception) {
            promise.reject("JOB_ERROR", e.message, e)
        }
    }
}
