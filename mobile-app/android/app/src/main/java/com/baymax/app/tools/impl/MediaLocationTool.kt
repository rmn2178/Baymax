package com.baymax.app.tools.impl

import android.content.Context
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONArray
import org.json.JSONObject

/**
 * Read EXIF GPS location data from photos.
 * Requires ACCESS_MEDIA_LOCATION (API 29+) and READ_MEDIA_IMAGES.
 */
class MediaLocationTool : Tool {
    override val name = "media_location"
    override val description = "Read GPS location embedded in photo EXIF data. Returns lat/lon where the photo was taken."
    override val parametersSchema = JSONObject().apply {
        put("type", "object")
        put("properties", JSONObject().apply {
            put("image_path", JSONObject().apply {
                put("type", "string")
                put("description", "Path to the image file, or 'recent' to check the most recent photos")
            })
            put("limit", JSONObject().apply {
                put("type", "integer")
                put("description", "Number of recent photos to check (when image_path='recent'). Default 5.")
            })
        })
        put("required", org.json.JSONArray().apply { put("image_path") })
    }
    override val requiredPermissions: List<String>
        get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            listOf("ACCESS_MEDIA_LOCATION", "READ_MEDIA_IMAGES")
        } else {
            listOf("READ_EXTERNAL_STORAGE")
        }

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val imagePath = params.getString("image_path")

        return try {
            if (imagePath == "recent") {
                val limit = params.optInt("limit", 5)
                readRecentPhotosLocation(context, limit)
            } else {
                readSinglePhotoLocation(context, imagePath)
            }
        } catch (e: SecurityException) {
            ToolResult.Error("Media location permission not granted: ${e.message}", "PERMISSION_DENIED")
        } catch (e: Exception) {
            ToolResult.Error("Failed to read EXIF location: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun readSinglePhotoLocation(context: Context, path: String): ToolResult {
        val exif = if (path.startsWith("content://")) {
            val uri = Uri.parse(path)
            // On API 29+, need to open via ContentResolver with ACCESS_MEDIA_LOCATION
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val accessUri = MediaStore.setRequireOriginal(uri)
                context.contentResolver.openInputStream(accessUri)?.use { ExifInterface(it) }
            } else {
                context.contentResolver.openInputStream(uri)?.use { ExifInterface(it) }
            }
        } else {
            ExifInterface(path)
        } ?: return ToolResult.Error("Cannot open image: $path", "FILE_ERROR")

        val latLon = FloatArray(2)
        if (!exif.getLatLong(latLon)) {
            return ToolResult.Success("No GPS data found in this image", JSONObject().apply {
                put("has_location", false)
                put("path", path)
            })
        }

        val result = JSONObject().apply {
            put("has_location", true)
            put("latitude", latLon[0].toDouble())
            put("longitude", latLon[1].toDouble())
            put("path", path)
            exif.getAttribute(ExifInterface.TAG_DATETIME)?.let { put("datetime", it) }
            exif.getAttribute(ExifInterface.TAG_GPS_ALTITUDE)?.let { put("altitude", it) }
        }

        return ToolResult.Success(
            "Photo location: ${latLon[0]}, ${latLon[1]}",
            result
        )
    }

    private fun readRecentPhotosLocation(context: Context, limit: Int): ToolResult {
        val uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
        } else {
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        }

        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.DATE_TAKEN,
            MediaStore.Images.Media.DATA,
        )

        val photos = JSONArray()
        context.contentResolver.query(
            uri, projection, null, null,
            "${MediaStore.Images.Media.DATE_TAKEN} DESC"
        )?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
            val dateCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN)
            val dataCol = cursor.getColumnIndex(MediaStore.Images.Media.DATA)

            var count = 0
            while (cursor.moveToNext() && count < limit) {
                val id = cursor.getLong(idCol)
                val name = cursor.getString(nameCol) ?: "unknown"
                val date = cursor.getLong(dateCol)

                // Try to read EXIF
                try {
                    val contentUri = android.content.ContentUris.withAppendedId(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id
                    )
                    val accessUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        MediaStore.setRequireOriginal(contentUri)
                    } else {
                        contentUri
                    }
                    val exif = context.contentResolver.openInputStream(accessUri)?.use { ExifInterface(it) }
                    val latLon = FloatArray(2)
                    val hasLoc = exif?.getLatLong(latLon) == true

                    photos.put(JSONObject().apply {
                        put("name", name)
                        put("date_taken", date)
                        put("has_location", hasLoc)
                        if (hasLoc) {
                            put("latitude", latLon[0].toDouble())
                            put("longitude", latLon[1].toDouble())
                        }
                    })
                } catch (_: Exception) {
                    photos.put(JSONObject().apply {
                        put("name", name)
                        put("date_taken", date)
                        put("has_location", false)
                        put("error", "Could not read EXIF")
                    })
                }
                count++
            }
        }

        val withLoc = (0 until photos.length()).count { photos.getJSONObject(it).optBoolean("has_location") }
        return ToolResult.Success(
            "$withLoc of ${photos.length()} recent photos have GPS location data",
            JSONObject().apply { put("photos", photos) }
        )
    }
}
