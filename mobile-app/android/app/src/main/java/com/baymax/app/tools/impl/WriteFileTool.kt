package com.baymax.app.tools.impl

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

class WriteFileTool : Tool {
    override val name = "write_file"
    override val description = "Write content to a file on the device. Can create new files or overwrite existing ones. Supports append mode."
    override val requiredPermissions = listOf(com.baymax.app.tools.AndroidPermissionUtils.MANAGE_EXTERNAL_STORAGE)
    override val searchKeywords = "write file create save new document text content"
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Absolute path to the file to write"
                },
                "content": {
                    "type": "string",
                    "description": "The text content to write to the file"
                },
                "append": {
                    "type": "boolean",
                    "description": "If true, append to existing file instead of overwriting (default: false)"
                },
                "create_dirs": {
                    "type": "boolean",
                    "description": "If true, create parent directories if they do not exist (default: true)"
                }
            },
            "required": ["path", "content"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val path = params.optString("path", "")
        if (path.isEmpty()) {
            return ToolResult.Error("File path is required.", "INVALID_PARAMS")
        }

        val content = params.optString("content", "")
        val append = params.optBoolean("append", false)
        val createDirs = params.optBoolean("create_dirs", true)

        return try {
            val canonicalTarget = when (val result = FilePathSecurity.canWrite(context, path)) {
                is FilePathSecurity.ValidationResult.Allowed -> result.file
                is FilePathSecurity.ValidationResult.Denied -> {
                    return ToolResult.Error(result.reason, "PERMISSION_DENIED")
                }
            }

            if (createDirs) {
                canonicalTarget.parentFile?.let { parent ->
                    if (!parent.exists()) {
                        val created = withContext(Dispatchers.IO) { parent.mkdirs() }
                        if (!created && !parent.exists()) {
                            return ToolResult.Error(
                                "Failed to create parent directories for: ${canonicalTarget.path}",
                                "EXECUTION_ERROR"
                            )
                        }
                    }
                }
            }

            withContext(Dispatchers.IO) {
                if (append) {
                    canonicalTarget.appendText(content)
                } else {
                    canonicalTarget.writeText(content)
                }
            }

            val data = JSONObject().apply {
                put("path", canonicalTarget.path)
                put("bytes_written", content.toByteArray().size)
                put("append", append)
                put("total_size", canonicalTarget.length())
            }

            val mode = if (append) "appended to" else "written to"
            ToolResult.Success(
                content = "Successfully $mode file: ${canonicalTarget.path} (${content.length} chars)",
                data = data
            )
        } catch (e: Exception) {
            ToolResult.Error("Failed to write file: ${e.message}", "EXECUTION_ERROR")
        }
    }
}
