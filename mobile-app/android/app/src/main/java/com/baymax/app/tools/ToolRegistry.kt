package com.baymax.app.tools

import android.content.Context
import com.baymax.app.tools.impl.*
import com.baymax.app.tools.impl.gui.*
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

class ToolRegistry {
    private val tools = ConcurrentHashMap<String, Tool>()
    private val disabledTools = ConcurrentHashMap.newKeySet<String>()

    fun register(tool: Tool) {
        tools[tool.name] = tool
    }

    fun getTool(name: String): Tool? {
        if (name in disabledTools) return null
        return tools[name]
    }

    fun getAvailableTools(context: Context): List<Tool> {
        return tools.values.filter { it.name !in disabledTools && it.isAvailable(context) }
    }

    fun getAvailableToolsSorted(context: Context): List<Tool> {
        return getAvailableTools(context).sortedBy { it.name }
    }

    fun getToolSchemas(context: Context): List<JSONObject> {
        return getAvailableTools(context).map { tool -> schemaFor(tool) }
    }

    /**
     * All registered tools whose `disabled` flag is false, regardless of whether
     * the required Android runtime permissions are currently granted.
     *
     * Used for tool *discovery* (BM25 index, capability listing). Android
     * permission state is volatile — the user may grant `ACCESS_FINE_LOCATION`
     * long after agent startup, and the search index must not be pinned to a
     * snapshot taken before that grant. [ToolEngine] still enforces runtime
     * permission checks at execution time and returns `PERMISSION_DENIED` with
     * a clear message, so filtering here would only hide discoverability
     * without adding any safety.
     */
    fun getDiscoverableTools(): List<Tool> {
        return tools.values.filter { it.name !in disabledTools }
    }

    /** JSON schemas for every discoverable tool (see [getDiscoverableTools]). */
    fun getDiscoverableSchemas(): List<JSONObject> {
        return getDiscoverableTools().map { tool -> schemaFor(tool) }
    }

    /**
     * Same as [getDiscoverableTools] but also filters out tools whose
     * [Tool.hiddenFromSearch] flag is set. Use this for user/agent-facing
     * search surfaces (BM25 index, capability listings). Keeps tools such as
     * `tools_search` itself and swarm-private tools out of the result.
     */
    fun getDiscoverableToolsForSearch(): List<Tool> {
        return getDiscoverableTools().filter { !it.hiddenFromSearch }
    }

    /** JSON schemas for [getDiscoverableToolsForSearch]. */
    fun getDiscoverableSchemasForSearch(): List<JSONObject> {
        return getDiscoverableToolsForSearch().map { tool -> schemaFor(tool) }
    }

    /** Build a JSON schema object for a single tool. */
    fun schemaFor(tool: Tool): JSONObject {
        val schema = JSONObject()
        schema.put("type", "function")
        val function = JSONObject()
        function.put("name", tool.name)
        function.put("description", tool.description)
        function.put("parameters", tool.parametersSchema)
        schema.put("function", function)
        return schema
    }

    /** Set a tool's enabled state. Disabled tools are excluded from schemas and execution. */
    fun setToolEnabled(name: String, enabled: Boolean) {
        if (enabled) {
            disabledTools.remove(name)
        } else {
            disabledTools.add(name)
        }
    }

    /** Get all registered tool names (enabled and disabled). */
    fun getAllToolNames(): List<String> = tools.keys().toList()

    /** Get only enabled tool names. */
    fun getEnabledToolNames(): List<String> = tools.keys().toList().filter { it !in disabledTools }

    /**
     * Register the ToolSearchTool and store a reference for [getToolSearchSchema].
     * Must be called AFTER [registerCoreTools] and after the BM25 index is built.
     *
     * @param bm25 The BM25 search engine (index must already be built).
     * @param guiAgentEnabled Lambda that returns current GUI Agent enabled state.
     */
    fun registerToolSearch(
        bm25: BM25ToolSearch,
        guiAgentEnabled: () -> Boolean,
    ): com.baymax.app.tools.impl.ToolSearchTool {
        val tst = com.baymax.app.tools.impl.ToolSearchTool(this, bm25, guiAgentEnabled)
        register(tst)
        return tst
    }

    /**
     * Returns the schema for the tools_search tool, or null if not yet registered.
     * This is the fixed, single-tool schema always passed to the LLM.
     */
    fun getToolSearchSchema(): JSONObject? {
        val tst = getTool(com.baymax.app.tools.impl.ToolSearchTool.NAME) ?: return null
        return schemaFor(tst)
    }

    /**
     * Log (in debug builds) any registered tool that has no entry in
     * [ToolPermissions.toolRiskLevels]. Non-fatal introspection to catch
     * risk-map drift when new tools are added without a matching risk entry
     * (review M1/A6).
     */
    fun auditRiskCoverage(permissions: ToolPermissions) {
        val missing = permissions.validateRiskMapCoverage(getAllToolNames())
        if (missing.isNotEmpty()) {
            android.util.Log.w(
                "ToolRegistry",
                "Risk-map drift: ${missing.size} tool(s) have no explicit risk entry — ${missing.joinToString()}"
            )
        }
    }

    fun registerCoreTools(guiAgentEnabled: Boolean = false) {
        register(SetAlarmTool())
        register(SendSmsTool())
        register(ReadSmsTool())
        register(PlaceCallTool())
        register(GetBatteryTool())
        register(GetContactsTool())
        register(LaunchAppTool())
        register(OpenBrowserTool())
        register(SetTimerTool())
        register(ShareTextTool())
        register(WebFetchTool())
        register(WebSearchTool())
        register(CalculatorTool())
        register(TranslationTool())
        register(ImageAnalyzeTool())

        // File management tools
        register(ReadFileTool())
        register(WriteFileTool())
        register(ListFilesTool())
        register(DeleteFileTool())
        register(FileInfoTool())
        register(DownloadFileTool())
        register(FileSearchTool())
        register(DocumentPickerTool())
        register(MediaGalleryTool())
        register(PdfReaderTool())

        // AI/LLM tools
        register(SummarizeTool())
        register(GenerateImageTool())
        register(OCRTool())
        register(CodeInterpreterTool())
        register(QRCodeTool())
        register(BarcodeScanTool())

        // System tools
        register(SystemInfoTool())
        register(StorageInfoTool())
        register(NetworkInfoTool())
        register(ProcessListTool())
        register(ShellTool())
        register(PackageInfoTool())
        register(DateTimeTool())

        // Device control tools
        register(BrightnessTool())
        register(VolumeTool())
        register(WifiTool())
        register(BluetoothTool())
        register(FlashlightTool())
        register(VibrateTool())
        register(ScreenshotTool())
        register(ClipboardTool())
        register(BatteryInfoTool())
        register(ScreenRotationTool())

        // Device hardware tools
        register(CameraTool())
        register(AudioRecordTool())
        register(SensorTool())
        register(NFCReadTool())

        // Phase 3: App Control tools
        register(ListAppsTool())
        register(AppInfoTool())
        register(UninstallAppTool())
        register(AppNotificationsTool())
        register(ClearAppDataTool())

        // Phase 3: Intent & Navigation tools
        register(IntentTool())
        register(EmailComposeTool())
        register(MapsTool())
        register(MusicControlTool())
        register(SettingsNavTool())
        register(CalendarTool())

        // Phase 3: Social tools
        register(AddContactTool())
        register(ReadCallLogTool())
        register(TwitterPostTool())
        register(InstagramShareTool())
        register(TelegramSendTool())
        register(TelegramBotSendTool())
        register(WhatsAppSendTool())
        register(SocialShareTool())

        // Phase 3: Web tools
        register(WebScrapeTool())
        register(RssReaderTool())
        register(WebApiTool())

        // Phase 3: Automation tools
        register(CronJobTool())
        register(ReminderTool())
        register(AutoReplyTool())
        register(LocationTool())
        register(GeofenceTool())
        register(ManageTriggerTool())
        register(ManageMemoryTool())

        // Swarm tools: always registered so ToolEngine can execute them for swarm events.
        // They are invisible to the agent (hiddenFromSearch=true, filtered by ToolSearchTool).
        register(SwarmInjectTaskTool())
        register(SwarmSendMessageTool())
        register(SwarmSubmitResultTool())

        // Phase 3: Android AppFunctions API
        register(AppFunctionsTool())
        register(AppFunctionsDiscoveryTool())
        register(ExecuteAppFunctionTool())

        // Phase 4: Extended permissions tools
        register(AnswerCallTool())
        register(BodySensorTool())
        register(PhoneNumberTool())
        register(WriteCallLogTool())
        register(MediaLocationTool())

        // Phase 15: GUI Agent tools — cross-app control.
        // Always registered so the disabled state can be toggled without a full re-register.
        // When guiAgentEnabled=false they are disabled at the registry level (ToolEngine
        // cannot execute them) AND hidden from ToolSearchTool results.
        register(ShellUnrestrictedTool())
        register(GuiScreenshotTool())
        register(GuiDumpUiTool())
        register(GuiGetElementsTool())
        register(GuiAnnotateTool())
        register(GuiTapTool())
        register(GuiTypeTextTool())
        register(GuiSwipeTool())
        register(GuiKeyTool())
        register(GuiStartAppTool())
        register(GuiFindAndTapTool())
        register(GuiWaitForTool())
        register(GuiScrollToFindTool())
        register(TaskReplayTool())
        // GuiAgentTool registered separately via registerGuiAgent() (needs providerRouter)

        // Apply GUI enabled/disabled state at registry level
        if (!guiAgentEnabled) {
            com.baymax.app.tools.impl.ToolSearchTool.GUI_TOOL_NAMES.forEach { setToolEnabled(it, false) }
        } else {
            com.baymax.app.tools.impl.ToolSearchTool.GUI_TOOL_NAMES.forEach { setToolEnabled(it, true) }
        }
    }

    /** Register the autonomous GUI agent tool (needs provider router). */
    fun registerGuiAgent(
        providerRouter: com.baymax.app.providers.ProviderRouter?,
        knowledgeDao: com.baymax.app.memory.AppKnowledgeDao? = null,
        guiAgentEnabled: Boolean = true,
    ) {
        val tool = GuiAgentTool(providerRouter, knowledgeDao)
        register(tool)
        if (!guiAgentEnabled) {
            setToolEnabled(tool.name, false)
        }
    }
}
