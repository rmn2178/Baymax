package com.baymax.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.telephony.TelephonyManager
import com.baymax.app.agent.BusMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class IncomingCallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return

        val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE).orEmpty()
        if (state != TelephonyManager.EXTRA_STATE_RINGING) return

        val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER) ?: "unknown"

        // Emit to legacy bridge (for RN event)
        AndroidAgentToolsModule.emitIncomingCall(context, "ringing", number)

        // Publish to orchestrator message bus safely using goAsync()
        val bus = BaymaxAgentService.messageBus
        if (bus != null) {
            val pendingResult = goAsync()
            CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
                try {
                    bus.publish(
                        BusMessage.TriggerEvent(
                            trigger = "incoming_call",
                            data = mapOf(
                                "phone_number" to number,
                                "state" to "ringing"
                            )
                        )
                    )
                } catch (_: Exception) {
                    // Prevent uncaught exceptions from crashing broadcast dispatch
                } finally {
                    pendingResult.finish()
                }
            }
        }

        // Also notify TriggerManager if active
        com.baymax.app.proactive.TriggerManager.getInstanceOrNull()?.onTrigger(
            com.baymax.app.proactive.TriggerManager.TriggerSource.CALL,
            mapOf(
                "number" to number,
                "state" to "ringing",
                "event_type" to "incoming_call",
                "timestamp" to System.currentTimeMillis()
            )
        )
    }
}
