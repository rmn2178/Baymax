package com.baymax.app.tools.impl

import android.content.Context
import android.os.Build
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONArray
import org.json.JSONObject

/**
 * Read the device's own phone number(s) and SIM info.
 * Requires READ_PHONE_NUMBERS (API 26+) or READ_PHONE_STATE.
 */
class PhoneNumberTool : Tool {
    override val name = "phone_number"
    override val description = "Get the device's own phone number(s), carrier info, and SIM details"
    override val parametersSchema = JSONObject().apply {
        put("type", "object")
        put("properties", JSONObject())
    }
    override val requiredPermissions = listOf("READ_PHONE_STATE")

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        return try {
            val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
                ?: return ToolResult.Error("TelephonyManager not available", "SERVICE_UNAVAILABLE")

            val result = JSONObject()

            // Primary line number
            @Suppress("DEPRECATION")
            val lineNumber = try { tm.line1Number } catch (_: SecurityException) { null }
            result.put("phone_number", lineNumber ?: "unavailable")
            result.put("carrier", tm.networkOperatorName ?: "unknown")
            result.put("sim_operator", tm.simOperatorName ?: "unknown")
            result.put("network_country", tm.networkCountryIso ?: "unknown")
            result.put("sim_country", tm.simCountryIso ?: "unknown")
            result.put("phone_type", when (tm.phoneType) {
                TelephonyManager.PHONE_TYPE_GSM -> "GSM"
                TelephonyManager.PHONE_TYPE_CDMA -> "CDMA"
                TelephonyManager.PHONE_TYPE_SIP -> "SIP"
                else -> "unknown"
            })

            // Multi-SIM info (API 22+)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                try {
                    val subMgr = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
                    val subs = subMgr?.activeSubscriptionInfoList
                    if (subs != null && subs.size > 1) {
                        val simArray = JSONArray()
                        for (sub in subs) {
                            simArray.put(JSONObject().apply {
                                put("slot", sub.simSlotIndex)
                                put("carrier", sub.carrierName?.toString() ?: "unknown")
                                put("number", sub.number ?: "unavailable")
                                put("country", sub.countryIso ?: "unknown")
                            })
                        }
                        result.put("sim_slots", simArray)
                    }
                } catch (_: SecurityException) {
                    // Permission not granted for subscription info
                }
            }

            val summary = buildString {
                append("Phone: ${lineNumber ?: "unavailable"}")
                append(", Carrier: ${tm.networkOperatorName ?: "unknown"}")
                append(", Country: ${tm.networkCountryIso ?: "unknown"}")
            }

            ToolResult.Success(summary, result)
        } catch (e: SecurityException) {
            ToolResult.Error("Phone permission not granted: ${e.message}", "PERMISSION_DENIED")
        } catch (e: Exception) {
            ToolResult.Error("Failed to read phone info: ${e.message}", "EXECUTION_ERROR")
        }
    }
}
