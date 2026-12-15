package com.baymax.app.tools

import com.baymax.app.tools.impl.AppFunctionsTool
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AppFunctionsToolTest {

    private val tool = AppFunctionsTool()

    @Test
    fun `tool name is app_functions`() {
        assertEquals("app_functions", tool.name)
    }

    @Test
    fun `tool description mentions all 6 actions`() {
        assertTrue(tool.description.contains("discover"))
        assertTrue(tool.description.contains("launch_deep"))
        assertTrue(tool.description.contains("send_data"))
        assertTrue(tool.description.contains("query_content"))
        assertTrue(tool.description.contains("share_to"))
        assertTrue(tool.description.contains("get_activities"))
    }

    @Test
    fun `schema has required action field`() {
        val schema = tool.parametersSchema
        val properties = schema.getJSONObject("properties")
        assertTrue(properties.has("action"))

        val actionSchema = properties.getJSONObject("action")
        assertEquals("string", actionSchema.getString("type"))

        val enumValues = actionSchema.getJSONArray("enum")
        assertEquals(6, enumValues.length())
    }

    @Test
    fun `schema has package_name field`() {
        val properties = tool.parametersSchema.getJSONObject("properties")
        assertTrue(properties.has("package_name"))
    }

    @Test
    fun `schema has uri field`() {
        val properties = tool.parametersSchema.getJSONObject("properties")
        assertTrue(properties.has("uri"))
    }

    @Test
    fun `schema has extras field for intent extras`() {
        val properties = tool.parametersSchema.getJSONObject("properties")
        assertTrue(properties.has("extras"))
        assertEquals("object", properties.getJSONObject("extras").getString("type"))
    }

    @Test
    fun `schema has projection and selection for content queries`() {
        val properties = tool.parametersSchema.getJSONObject("properties")
        assertTrue(properties.has("projection"))
        assertTrue(properties.has("selection"))
        assertTrue(properties.has("selection_args"))
    }

    @Test
    fun `schema has limit field with default`() {
        val properties = tool.parametersSchema.getJSONObject("properties")
        assertTrue(properties.has("limit"))
        assertEquals("integer", properties.getJSONObject("limit").getString("type"))
    }

    @Test
    fun `tool is registered in ToolRegistry`() {
        val registry = ToolRegistry()
        registry.registerCoreTools()
        assertNotNull(registry.getTool("app_functions"))
    }
}
