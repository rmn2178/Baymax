package com.baymax.app.providers

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class LiteRTModelRegistryTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private fun newRegistry(): LiteRTModelRegistry =
        LiteRTModelRegistry.forDir(tmp.root)

    @Test
    fun `all returns the two configured Gemma 4 entries`() {
        val all = newRegistry().all()
        assertEquals(2, all.size)
        val ids = all.map { it.id }.toSet()
        assertTrue("Gemma 4 E2B IT must be present", ids.contains("gemma-4-E2B-it"))
        assertTrue("Gemma 4 E4B IT must be present", ids.contains("gemma-4-E4B-it"))
    }

    @Test
    fun `every entry advertises text chat and tool use only`() {
        newRegistry().all().forEach { entry ->
            assertTrue("${entry.id} should support TEXT_CHAT",
                entry.capabilities.contains(CapabilityType.TEXT_CHAT))
            assertTrue("${entry.id} should support TOOL_USE",
                entry.capabilities.contains(CapabilityType.TOOL_USE))
            assertFalse("${entry.id} should not advertise VISION yet",
                entry.capabilities.contains(CapabilityType.VISION))
            assertFalse("${entry.id} should not advertise AUDIO yet",
                entry.capabilities.contains(CapabilityType.AUDIO_STT))
        }
    }

    @Test
    fun `entry filenames carry the litertlm extension`() {
        newRegistry().all().forEach { entry ->
            assertTrue(
                "${entry.id} filename '${entry.fileName}' must end with .litertlm",
                entry.fileName.endsWith(".litertlm")
            )
        }
    }

    @Test
    fun `entryFor returns null for unknown ids`() {
        assertNull(newRegistry().entryFor("not-a-real-model"))
    }

    @Test
    fun `localPathFor returns null when file is missing`() {
        val reg = newRegistry()
        assertNull(reg.localPathFor("gemma-4-E2B-it"))
        assertFalse(reg.isDownloaded("gemma-4-E2B-it"))
        assertFalse(reg.anyDownloaded())
    }

    @Test
    fun `localPathFor returns null for unknown id even if a file exists`() {
        // Drop a stray file in the dir; unknown id must still resolve to null.
        File(tmp.root, "random.litertlm").writeText("x")
        assertNull(newRegistry().localPathFor("ghost-model"))
    }

    @Test
    fun `localPathFor returns absolute path once the file is dropped on disk`() {
        val reg = newRegistry()
        val entry = reg.entryFor("gemma-4-E2B-it")!!
        val target = File(tmp.root, entry.fileName)
        target.writeText("fake-weights")

        val resolved = reg.localPathFor("gemma-4-E2B-it")
        assertNotNull("expected a resolved path", resolved)
        assertEquals(target.absolutePath, resolved)
        assertTrue(reg.isDownloaded("gemma-4-E2B-it"))
        assertTrue(reg.anyDownloaded())
    }

    @Test
    fun `removing the file flips isDownloaded back to false`() {
        val reg = newRegistry()
        val entry = reg.entryFor("gemma-4-E4B-it")!!
        val target = File(tmp.root, entry.fileName)
        target.writeText("data")
        assertTrue(reg.isDownloaded("gemma-4-E4B-it"))

        target.delete()
        assertFalse(reg.isDownloaded("gemma-4-E4B-it"))
        assertNull(reg.localPathFor("gemma-4-E4B-it"))
    }

    @Test
    fun `forResolvedPath returns explicit path for selected model`() {
        val target = tmp.newFile("picked-model.litertlm")
        target.writeText("weights")

        val reg = LiteRTModelRegistry.forResolvedPath("gemma-4-E2B-it", target.absolutePath)

        assertEquals(target.absolutePath, reg.localPathFor("gemma-4-E2B-it"))
        assertTrue(reg.isDownloaded("gemma-4-E2B-it"))
        assertTrue(reg.anyDownloaded())
    }
}
