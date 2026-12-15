package com.baymax.app.tools.impl

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

class DeleteFileTool : Tool {
    override val name = "delete_file"
    override val description = "Delete a file from the device. Cannot delete directories or system files."
    override val requiredPermissions = listOf(com.baymax.app.tools.AndroidPermissionUtils.MANAGE_EXTERNAL_STORAGE)
    override val searchKeywords = "delete file remove erase trash clear"
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Absolute path to the file to delete"
                }
            },
            "required": ["path"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val path = params.optString("path", "")
        if (path.isEmpty()) {
            return ToolResult.Error("File path is required.", "INVALID_PARAMS")
        }

        return try {
            val canonicalFile = when (val result = FilePathSecurity.canWrite(context, path)) {
                is FilePathSecurity.ValidationResult.Allowed -> result.file
                is FilePathSecurity.ValidationResult.Denied -> {
                    return ToolResult.Error(result.reason, "PERMISSION_DENIED")
                }
            }

            if (!canonicalFile.exists()) {
                return ToolResult.Error("File not found: ${canonicalFile.path}", "FILE_NOT_FOUND")
            }
            if (canonicalFile.isDirectory) {
                return ToolResult.Error(
                    "Cannot delete directories. Use this tool only for individual files.",
                    "INVALID_PARAMS"
                )
            }
            if (!canonicalFile.canWrite()) {
                return ToolResult.Error("Permission denied: cannot delete ${canonicalFile.path}", "PERMISSION_DENIED")
            }

            val sizeBytes = canonicalFile.length()
            val deleted = withContext(Dispatchers.IO) { canonicalFile.delete() }

            if (deleted) {
                val data = JSONObject().apply {
                    put("path", canonicalFile.path)
                    put("size_bytes", sizeBytes)
                    put("deleted", true)
                }
                ToolResult.Success(content = "File deleted: ${canonicalFile.path} ($sizeBytes bytes)", data = data)
            } else {
                ToolResult.Error("Failed to delete file: ${canonicalFile.path}", "EXECUTION_ERROR")
            }
        } catch (e: Exception) {
            ToolResult.Error("Failed to delete file: ${e.message}", "EXECUTION_ERROR")
        }
    }
}
