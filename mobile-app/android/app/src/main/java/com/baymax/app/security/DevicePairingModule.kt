package com.baymax.app.security

import com.facebook.react.bridge.*
import org.json.JSONArray

/**
 * React Native bridge for device pairing.
 * Exposes pairing code generation, device list, and revocation.
 */
class DevicePairingModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "BaymaxDevicePairing"

    private val pairing by lazy { DevicePairing(reactContext) }

    @ReactMethod
    fun getPairingCode(promise: Promise) {
        try {
            promise.resolve(pairing.getPairingCode())
        } catch (e: Exception) {
            promise.reject("PAIRING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun generateNewPairingCode(promise: Promise) {
        try {
            promise.resolve(pairing.generatePairingCode())
        } catch (e: Exception) {
            promise.reject("PAIRING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun isPairingEnabled(promise: Promise) {
        promise.resolve(pairing.isPairingEnabled())
    }

    @ReactMethod
    fun setPairingEnabled(enabled: Boolean, promise: Promise) {
        pairing.setPairingEnabled(enabled)
        promise.resolve(true)
    }

    @ReactMethod
    fun getPairedDevices(promise: Promise) {
        try {
            val devices = pairing.getPairedDevices()
            val arr = Arguments.createArray()
            for (d in devices) {
                val map = Arguments.createMap().apply {
                    putString("channelId", d.channelId)
                    putString("senderId", d.senderId)
                    putString("senderName", d.senderName)
                    putDouble("pairedAt", d.pairedAt.toDouble())
                }
                arr.pushMap(map)
            }
            promise.resolve(arr)
        } catch (e: Exception) {
            promise.reject("PAIRING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun tryPair(code: String, channelId: String, senderId: String, senderName: String, promise: Promise) {
        try {
            val result = pairing.tryPair(code, channelId, senderId, senderName)
            val map = Arguments.createMap()
            when (result) {
                is PairResult.Success -> {
                    map.putString("status", "success")
                    map.putString("token", result.token)
                }
                is PairResult.WrongCode -> {
                    map.putString("status", "wrong_code")
                    map.putInt("attemptsRemaining", result.attemptsRemaining)
                }
                is PairResult.LockedOut -> {
                    map.putString("status", "locked_out")
                    map.putDouble("remainingSeconds", result.remainingSeconds.toDouble())
                }
                is PairResult.NoCode -> map.putString("status", "no_code")
                is PairResult.Disabled -> map.putString("status", "disabled")
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("PAIRING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun revokePairing(channelId: String, senderId: String, promise: Promise) {
        pairing.revokePairing(channelId, senderId)
        promise.resolve(true)
    }

    @ReactMethod
    fun revokeAll(promise: Promise) {
        pairing.revokeAll()
        promise.resolve(true)
    }
}
