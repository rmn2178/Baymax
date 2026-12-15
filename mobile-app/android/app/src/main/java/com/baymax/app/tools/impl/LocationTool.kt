package com.baymax.app.tools.impl

import android.annotation.SuppressLint
import android.content.Context
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.os.Build
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.Tasks
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.TimeUnit

class LocationTool : Tool {
    override val name = "get_location"
    override val description = "Get the current GPS location of the device including latitude, longitude, and address"
    override val requiredPermissions = listOf("ACCESS_FINE_LOCATION")
    override val searchKeywords = "location gps where am i coordinates latitude longitude address current location position map"
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "include_address": {
                    "type": "boolean",
                    "description": "Reverse-geocode the coordinates to a human-readable address (default: true)"
                },
                "high_accuracy": {
                    "type": "boolean",
                    "description": "Request high-accuracy GPS fix (slower but more precise, default: true)"
                }
            },
            "required": []
        }
    """.trimIndent())

    @SuppressLint("MissingPermission")
    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val includeAddress = params.optBoolean("include_address", true)
        val highAccuracy = params.optBoolean("high_accuracy", true)

        return try {
            // Try FusedLocationProvider first (Google Play Services — best accuracy)
            val location = try {
                getFusedLocation(context, highAccuracy)
            } catch (e: Exception) {
                android.util.Log.w("LocationTool", "FusedLocation failed, falling back to LocationManager", e)
                getLegacyLocation(context)
            }

            if (location == null) {
                return ToolResult.Error(
                    "Could not determine current location. Try moving to an open area with GPS signal.",
                    "LOCATION_UNAVAILABLE"
                )
            }

            val data = JSONObject().apply {
                put("latitude", location.latitude)
                put("longitude", location.longitude)
                put("altitude_meters", location.altitude)
                put("accuracy_meters", location.accuracy)
                put("speed_mps", location.speed)
                put("bearing", location.bearing)
                put("provider", location.provider ?: "fused")
                put("timestamp_ms", location.time)
            }

            var addressText = ""
            if (includeAddress) {
                try {
                    val geocoder = Geocoder(context, Locale.getDefault())
                    @Suppress("DEPRECATION")
                    val addresses = geocoder.getFromLocation(
                        location.latitude, location.longitude, 1
                    )
                    if (!addresses.isNullOrEmpty()) {
                        val addr = addresses[0]
                        addressText = buildString {
                            for (i in 0..addr.maxAddressLineIndex) {
                                if (i > 0) append(", ")
                                append(addr.getAddressLine(i))
                            }
                        }
                        data.put("address", addressText)
                        data.put("locality", addr.locality ?: "")
                        data.put("country", addr.countryName ?: "")
                        data.put("country_code", addr.countryCode ?: "")
                        data.put("postal_code", addr.postalCode ?: "")
                    }
                } catch (_: Exception) {
                    // Geocoding failed, continue without address
                }
            }

            val content = buildString {
                append("Location: ${location.latitude}, ${location.longitude}")
                append(" (accuracy: ${location.accuracy.toInt()}m)")
                if (addressText.isNotEmpty()) {
                    append("\nAddress: $addressText")
                }
            }

            ToolResult.Success(content = content, data = data)
        } catch (e: SecurityException) {
            ToolResult.Error("Location permission not granted.", "PERMISSION_DENIED")
        } catch (e: Exception) {
            ToolResult.Error("Failed to get location: ${e.message}", "EXECUTION_ERROR")
        }
    }

    /**
     * Get location using Google Play Services FusedLocationProviderClient.
     * Combines GPS + WiFi + cell tower + sensors for best accuracy.
     */
    @SuppressLint("MissingPermission")
    private fun getFusedLocation(context: Context, highAccuracy: Boolean): Location? {
        val fusedClient = LocationServices.getFusedLocationProviderClient(context)

        val priority = if (highAccuracy) {
            Priority.PRIORITY_HIGH_ACCURACY
        } else {
            Priority.PRIORITY_BALANCED_POWER_ACCURACY
        }

        val request = CurrentLocationRequest.Builder()
            .setPriority(priority)
            .setMaxUpdateAgeMillis(30_000) // Accept locations up to 30s old
            .setDurationMillis(10_000) // Wait up to 10s for a fix
            .build()

        return try {
            Tasks.await(
                fusedClient.getCurrentLocation(request, null),
                15, TimeUnit.SECONDS
            )
        } catch (e: Exception) {
            // Fall back to last known location
            try {
                Tasks.await(fusedClient.lastLocation, 5, TimeUnit.SECONDS)
            } catch (_: Exception) {
                null
            }
        }
    }

    /**
     * Legacy fallback using Android LocationManager (no Play Services).
     */
    @SuppressLint("MissingPermission")
    private fun getLegacyLocation(context: Context): Location? {
        val locationManager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        @Suppress("DEPRECATION")
        return locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER)
            ?: locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
    }
}
