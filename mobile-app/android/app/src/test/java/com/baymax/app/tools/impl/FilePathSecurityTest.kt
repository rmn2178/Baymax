package com.baymax.app.tools.impl

import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class FilePathSecurityTest {
    @Test
    fun `validate allows files inside approved root`() {
        val root = createTempDir(prefix = "baymax-fps-allow-")
        val allowedRoot = File(root, "allowed").apply { mkdirs() }
        val target = File(allowedRoot, "notes.txt").apply { writeText("hello") }

        val result = FilePathSecurity.validate(target.path, allowedRoots = listOf(allowedRoot))

        assertTrue(result is FilePathSecurity.ValidationResult.Allowed)
    }

    @Test
    fun `validate denies file outside approved roots`() {
        val root = createTempDir(prefix = "baymax-fps-deny-")
        val allowedRoot = File(root, "allowed").apply { mkdirs() }
        val outside = File(root, "outside/secret.txt").apply {
            parentFile?.mkdirs()
            writeText("secret")
        }

        val result = FilePathSecurity.validate(outside.path, allowedRoots = listOf(allowedRoot))

        assertTrue(result is FilePathSecurity.ValidationResult.Denied)
    }

    @Test
    fun `validate denies traversal that escapes approved root`() {
        val root = createTempDir(prefix = "baymax-fps-traversal-")
        val allowedRoot = File(root, "allowed").apply { mkdirs() }
        File(allowedRoot, "nested").mkdirs()
        val escapedPath = File(allowedRoot, "nested/../../outside/escape.txt")

        val result = FilePathSecurity.validate(escapedPath.path, allowedRoots = listOf(allowedRoot))

        assertTrue(result is FilePathSecurity.ValidationResult.Denied)
    }

    @Test
    fun `validate denies symlink escape outside approved root`() {
        val root = createTempDir(prefix = "baymax-fps-symlink-")
        val allowedRoot = File(root, "allowed").apply { mkdirs() }
        val outsideRoot = File(root, "outside").apply { mkdirs() }
        val symlinkPath = File(allowedRoot, "outside-link").toPath()

        assumeTrue(Files.getFileStore(root.toPath()).supportsFileAttributeView("posix"))
        Files.createSymbolicLink(symlinkPath, outsideRoot.toPath())

        val escapedPath = symlinkPath.resolve("secret.txt").toFile().path
        val result = FilePathSecurity.validate(escapedPath, allowedRoots = listOf(allowedRoot))

        assertTrue(result is FilePathSecurity.ValidationResult.Denied)
    }
}
