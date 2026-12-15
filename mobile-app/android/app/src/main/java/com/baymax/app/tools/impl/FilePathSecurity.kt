package com.baymax.app.tools.impl

import android.content.Context
import android.os.Environment
import com.baymax.app.tools.AndroidPermissionUtils
import java.io.File

internal object FilePathSecurity {
    private val blockedRoots = listOf(
        "/proc",
        "/sys",
        "/dev",
        "/system",
        "/vendor"
    )

    private val publicReadableDirectories = listOf(
        Environment.DIRECTORY_DOWNLOADS,
        Environment.DIRECTORY_DOCUMENTS,
        Environment.DIRECTORY_PICTURES,
        Environment.DIRECTORY_DCIM,
        Environment.DIRECTORY_MOVIES,
        Environment.DIRECTORY_MUSIC
    )

    /**
     * When the user has granted MANAGE_EXTERNAL_STORAGE ("All Files Access")
     * file tools may read the entire shared external storage tree, not just
     * the handful of public directories. Write access is still withheld from
     * system partitions (see [blockedRoots] + app/system data paths).
     */
    private fun allFilesRoots(): List<File> {
        if (!AndroidPermissionUtils.isManageExternalStorageGranted()) return emptyList()
        return buildList {
            Environment.getExternalStorageDirectory()?.let(::add)
            add(File("/storage/emulated/0"))
            add(File("/sdcard"))
            add(File("/storage"))
        }
    }

    internal fun canRead(context: Context, rawPath: String): ValidationResult {
        return validate(
            rawPath = rawPath,
            allowedRoots = readableRoots(context) + allFilesRoots(),
            extraBlockedRoots = blockedRoots
        )
    }

    internal fun canWrite(context: Context, rawPath: String): ValidationResult {
        val appOwnedRoots = mutableListOf<File>().apply {
            add(context.dataDir)
            add(context.filesDir)
            add(context.cacheDir)
            context.noBackupFilesDir?.let(::add)
            context.externalCacheDir?.let(::add)
            context.getExternalFilesDir(null)?.let(::add)
            addAll(context.getExternalFilesDirs(null).filterNotNull())
            addAll(context.externalMediaDirs.filterNotNull())
            addAll(allFilesRoots())
        }

        val extraBlocked = blockedRoots + listOf(
            "/data/app",
            "/data/system"
        )

        return validate(
            rawPath = rawPath,
            allowedRoots = appOwnedRoots,
            extraBlockedRoots = extraBlocked
        )
    }

    internal fun validate(
        rawPath: String,
        allowedRoots: Collection<File>,
        extraBlockedRoots: Collection<String> = emptyList()
    ): ValidationResult {
        val normalizedRawPath = normalizePath(rawPath)
        if (extraBlockedRoots.any { isUnderRoot(normalizedRawPath, it) }) {
            return ValidationResult.Denied("Access to '$rawPath' is not allowed.")
        }

        val target = try {
            File(rawPath).canonicalFile
        } catch (e: Exception) {
            return ValidationResult.Denied("Invalid file path: ${e.message}")
        }

        val targetPath = normalizePath(target.path)
        if (extraBlockedRoots.any { isUnderRoot(targetPath, it) }) {
            return ValidationResult.Denied("Access to '$targetPath' is not allowed.")
        }

        val canonicalAllowedRoots = allowedRoots.mapNotNull {
            try {
                it.canonicalFile
            } catch (_: Exception) {
                null
            }
        }.distinctBy { it.path }

        if (canonicalAllowedRoots.none { isUnderRoot(target, it) }) {
            return ValidationResult.Denied(
                "Path '$targetPath' is outside the allowed storage locations."
            )
        }

        return ValidationResult.Allowed(target)
    }

    internal fun isUnderRoot(target: File, root: File): Boolean {
        return isUnderRoot(target.path, root.path)
    }

    internal fun isUnderRoot(targetPath: String, rootPath: String): Boolean {
        val normalizedTarget = normalizePath(targetPath)
        val normalizedRoot = normalizePath(rootPath).trimEnd('/').ifEmpty { "/" }
        if (normalizedRoot == "/") return normalizedTarget.startsWith("/")
        if (normalizedTarget == normalizedRoot) return true
        return normalizedTarget.startsWith("$normalizedRoot/")
    }

    private fun normalizePath(path: String): String {
        return path.replace('\\', '/').replace(Regex("/+"), "/")
    }

    private fun readableRoots(context: Context): List<File> {
        return buildList {
            add(context.dataDir)
            add(context.filesDir)
            add(context.cacheDir)
            context.noBackupFilesDir?.let(::add)
            context.externalCacheDir?.let(::add)
            context.getExternalFilesDir(null)?.let(::add)
            addAll(context.getExternalFilesDirs(null).filterNotNull())
            addAll(context.externalMediaDirs.filterNotNull())
            publicReadableDirectories.mapNotNullTo(this) { Environment.getExternalStoragePublicDirectory(it) }
        }.distinctBy { it.path }
    }

    internal sealed class ValidationResult {
        data class Allowed(val file: File) : ValidationResult()
        data class Denied(val reason: String) : ValidationResult()
    }
}
