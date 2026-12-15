package com.baymax.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.telephony.SmsMessage
import com.baymax.app.agent.BusMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class IncomingSmsReceiver : BroadcastReceiver() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != "android.provider.Telephony.SMS_RECEIVED") return
        val extras = intent.extras ?: return
        val pdus = extras.get("pdus") as? Array<*> ?: return
        val format = extras.getString("format")

        for (pdu in pdus) {
            val bytes = pdu as? ByteArray ?: continue
            val sms = SmsMessage.createFromPdu(bytes, format)
            val sender = sms.originatingAddress ?: "unknown"
            val body = sms.messageBody ?: ""

            // Emit to legacy bridge (for RN event)
            AndroidAgentToolsModule.emitIncomingSms(context, sender, body)

            // Publish to orchestrator message bus so the agent can act on it
            val bus = BaymaxAgentService.messageBus
            if (bus != null) {
                scope.launch {
                    bus.publish(BusMessage.TriggerEvent(
                        trigger = "incoming_sms",
                        data = mapOf(
                            "sender" to sender,
                            "body" to body
                        )
                    ))
                }
            }

            // Also notify TriggerManager if active
            com.baymax.app.proactive.TriggerManager.getInstanceOrNull()?.onTrigger(
                com.baymax.app.proactive.TriggerManager.TriggerSource.SMS,
                mapOf(
                    "sender" to sender,
                    "body" to body,
                    "event_type" to "incoming_sms"
                )
            )
        }
    }
}
