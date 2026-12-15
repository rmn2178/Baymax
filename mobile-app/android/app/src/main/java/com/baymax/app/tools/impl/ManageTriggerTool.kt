package com.baymax.app.tools.impl

import android.content.Context
import android.util.Log
import com.baymax.app.BaymaxAgentService
import com.baymax.app.proactive.ProactiveTrigger
import com.baymax.app.proactive.TriggerType
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Allows the agent to create, list, and delete proactive triggers.
 *
 * Proactive triggers react to device events (incoming call, incoming SMS,
 * battery low, etc.) and execute a specified action (e.g., send a Telegram
 * message, run a prompt, etc.).
 *
 * Supported event types:
 *   - incoming_call: fires when the phone rings
 *   - incoming_sms / sms_received: fires when an SMS is received
 *   - missed_call: fires after a missed call
 *   - battery_low: fires when battery drops below threshold
 *   - calendar_reminder: fires before calendar events
 *
 * The trigger's `action` field describes what to do when the trigger fires.
 * The orchestrator will run the agent with the trigger prompt and the action
 * instructions, so the agent can use any available tool (telegram_bot_send,
 * send_sms, etc.) to fulfill the action.
 */
class ManageTriggerTool : Tool {
    override val name = "manage_trigger"
    override val description = "Create, list, or delete proactive triggers that react to device events. " +
        "Use this to set up automations like 'when I receive a call, send a Telegram message' or " +
        "'when battery is low, notify me'. Supported event types: incoming_call, sms_received, " +
        "missed_call, battery_low, calendar_reminder."
    override val requiredPermissions = listOf<String>()
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "operation": {
                    "type": "string",
                    "enum": ["create", "list", "delete"],
                    "description": "Operation to perform: create a new trigger, list all triggers, or delete a trigger by ID"
                },
                "name": {
                    "type": "string",
                    "description": "Human-readable name for the trigger (required for create)"
                },
                "event_type": {
                    "type": "string",
                    "description": "Event type that fires this trigger: incoming_call, sms_received, missed_call, battery_low, calendar_reminder (required for create)"
                },
                "action": {
                    "type": "string",
                    "description": "What to do when the trigger fires. Describe the action in natural language, e.g. 'Send a Telegram message saying someone is calling' (required for create)"
                },
                "description": {
                    "type": "string",
                    "description": "Optional description of the trigger"
                },
                "trigger_id": {
                    "type": "string",
                    "description": "Trigger ID to delete (required for delete operation)"
                },
                "filter": {
                    "type": "object",
                    "description": "Optional filter conditions, e.g. {\"phone_number\": \"+1234567890\"} to only fire for specific callers",
                    "additionalProperties": true
                }
            },
            "required": ["operation"]
        }
    """.trimIndent())

    private val TAG = "ManageTriggerTool"

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val operation = params.optString("operation", "")

        return when (operation) {
            "create" -> createTrigger(params, context)
            "list" -> listTriggers(context)
            "delete" -> deleteTrigger(params, context)
            else -> ToolResult.Error(
                "Invalid operation '$operation'. Use 'create', 'list', or 'delete'.",
                "INVALID_PARAMS"
            )
        }
    }

    private fun createTrigger(params: JSONObject, context: Context): ToolResult {
        val name = params.optString("name", "")
        val eventType = params.optString("event_type", "")
        val action = params.optString("action", "")
        val description = params.optString("description", "")

        if (name.isBlank()) {
            return ToolResult.Error("Trigger name is required.", "INVALID_PARAMS")
        }
        if (eventType.isBlank()) {
            return ToolResult.Error("Event type is required.", "INVALID_PARAMS")
        }
        if (action.isBlank()) {
            return ToolResult.Error("Action description is required.", "INVALID_PARAMS")
        }

        val validEvents = setOf(
            "incoming_call", "sms_received", "incoming_sms",
            "missed_call", "battery_low", "calendar_reminder"
        )
        if (eventType !in validEvents) {
            return ToolResult.Error(
                "Invalid event_type '$eventType'. Valid types: ${validEvents.joinToString(", ")}",
                "INVALID_PARAMS"
            )
        }

        val proactiveEngine = BaymaxAgentService.proactiveEngine
        if (proactiveEngine == null) {
            return ToolResult.Error(
                "Proactive engine not available. Agent service may not be running.",
                "SERVICE_UNAVAILABLE"
            )
        }

        val triggerId = UUID.randomUUID().toString().take(12)
        val config = JSONObject().apply {
            put("event_type", eventType)
            // Store filter conditions if provided
            val filter = params.optJSONObject("filter")
            if (filter != null) {
                put("filter", filter)
            }
        }

        val trigger = ProactiveTrigger(
            id = triggerId,
            type = TriggerType.EVENT_BASED,
            name = name,
            description = description.ifBlank { "When $eventType occurs: $action" },
            config = config,
            action = action,
            enabled = true
        )

        proactiveEngine.registerTrigger(trigger)

        // Also enable the corresponding trigger source in TriggerManager
        val triggerManager = com.baymax.app.proactive.TriggerManager.getInstanceOrNull()
        if (triggerManager != null) {
            when (eventType) {
                "incoming_call", "missed_call" ->
                    triggerManager.enableTriggerType(
                        com.baymax.app.proactive.TriggerManager.TriggerSource.CALL
                    )
                "sms_received", "incoming_sms" ->
                    triggerManager.enableTriggerType(
                        com.baymax.app.proactive.TriggerManager.TriggerSource.SMS
                    )
                "battery_low" ->
                    triggerManager.enableTriggerType(
                        com.baymax.app.proactive.TriggerManager.TriggerSource.BATTERY
                    )
                "calendar_reminder" ->
                    triggerManager.enableTriggerType(
                        com.baymax.app.proactive.TriggerManager.TriggerSource.CALENDAR
                    )
            }
        }

        Log.i(TAG, "Created trigger: id=$triggerId, name=$name, event=$eventType")

        return ToolResult.Success(
            content = "Trigger '$name' created successfully (ID: $triggerId). " +
                "It will fire when event '$eventType' occurs and execute: $action",
            data = JSONObject().apply {
                put("trigger_id", triggerId)
                put("name", name)
                put("event_type", eventType)
                put("action", action)
                put("enabled", true)
            }
        )
    }

    private fun listTriggers(context: Context): ToolResult {
        val proactiveEngine = BaymaxAgentService.proactiveEngine
        if (proactiveEngine == null) {
            return ToolResult.Error(
                "Proactive engine not available.",
                "SERVICE_UNAVAILABLE"
            )
        }

        val triggers = proactiveEngine.getTriggers()
        if (triggers.isEmpty()) {
            return ToolResult.Success(
                content = "No triggers configured.",
                data = JSONObject().put("triggers", JSONArray())
            )
        }

        val arr = JSONArray()
        for (trigger in triggers) {
            arr.put(JSONObject().apply {
                put("id", trigger.id)
                put("name", trigger.name)
                put("type", trigger.type.name)
                put("event_type", trigger.config.optString("event_type", ""))
                put("action", trigger.action)
                put("enabled", trigger.enabled)
                put("description", trigger.description)
            })
        }

        val summary = triggers.joinToString("\n") { t ->
            "- ${t.name} [${if (t.enabled) "ON" else "OFF"}]: ${t.description}"
        }

        return ToolResult.Success(
            content = "Found ${triggers.size} trigger(s):\n$summary",
            data = JSONObject().put("triggers", arr)
        )
    }

    private fun deleteTrigger(params: JSONObject, context: Context): ToolResult {
        val triggerId = params.optString("trigger_id", "")
        if (triggerId.isBlank()) {
            return ToolResult.Error("trigger_id is required for delete.", "INVALID_PARAMS")
        }

        val proactiveEngine = BaymaxAgentService.proactiveEngine
        if (proactiveEngine == null) {
            return ToolResult.Error(
                "Proactive engine not available.",
                "SERVICE_UNAVAILABLE"
            )
        }

        val existing = proactiveEngine.getTriggers().find { it.id == triggerId }
        if (existing == null) {
            return ToolResult.Error("Trigger with ID '$triggerId' not found.", "NOT_FOUND")
        }

        proactiveEngine.removeTrigger(triggerId)
        Log.i(TAG, "Deleted trigger: id=$triggerId, name=${existing.name}")

        return ToolResult.Success(
            content = "Trigger '${existing.name}' (ID: $triggerId) deleted successfully.",
            data = JSONObject().apply {
                put("trigger_id", triggerId)
                put("deleted", true)
            }
        )
    }
}
