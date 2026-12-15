package com.baymax.app.tools

import com.baymax.app.tools.impl.FilePathSecurity
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.io.path.createTempDirectory

class FilePathSecurityTest {
    @Test
    fun `validate allows canonical child within allowed root`() {
        val root = createTempDirectory("baymax-root").toFile()
        val child = File(root, "nested/file.txt")

        val result = FilePathSecurity.validate(child.path, allowedRoots = listOf(root))

        assertTrue(result is FilePathSecurity.ValidationResult.Allowed)
    }

    @Test
    fun `validate rejects traversal outside allowed root`() {
        val baseDir = createTempDirectory("baymax-base").toFile()
        val allowedRoot = File(baseDir, "allowed").apply { mkdirs() }
        val outsideRoot = File(baseDir, "outside").apply { mkdirs() }
        val traversalPath = File(allowedRoot, "../outside/secret.txt").path

        val result = FilePathSecurity.validate(traversalPath, allowedRoots = listOf(allowedRoot))

        assertTrue(result is FilePathSecurity.ValidationResult.Denied)
    }

    @Test
    fun `validate rejects blocked roots even if root prefix matches`() {
        val fakeProc = "/proc/self/status"

        val result = FilePathSecurity.validate(
            rawPath = fakeProc,
            allowedRoots = listOf(File("/")),
            extraBlockedRoots = listOf("/proc")
        )

        assertTrue(result is FilePathSecurity.ValidationResult.Denied)
    }

    @Test
    fun `isUnderRoot requires path boundary`() {
        assertTrue(FilePathSecurity.isUnderRoot("/tmp/root/file.txt", "/tmp/root"))
        assertFalse(FilePathSecurity.isUnderRoot("/tmp/root-evil/file.txt", "/tmp/root"))
    }
}
