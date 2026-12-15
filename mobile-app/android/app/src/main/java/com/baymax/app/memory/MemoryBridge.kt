package com.baymax.app.memory

import android.util.Log
import com.facebook.react.bridge.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * React Native bridge module exposing the memory system to JavaScript.
 *
 * Methods:
 *   getMemories(category?, tier?)  -> array of facts
 *   addMemory(key, value, category, tier?, importance?)  -> fact object
 *   searchMemories(query)          -> array of facts
 *   deleteMemory(id)               -> boolean
 *   getSessionHistory(limit?)      -> array of sessions
 *   createSession(title?)          -> session object
 *   endSession(sessionId, summary?) -> boolean
 *   getSessionMessages(sessionId)  -> array of messages
 *   getTasks()                     -> array of tasks
 *   addTask(title, description?, priority?, dueDate?)  -> task object
 *   updateTaskStatus(taskId, status) -> boolean
 *   deleteTask(taskId)             -> boolean
 *   getMemoryStats()               -> stats object
 *   runCleanup()                   -> cleanup result
 */
class MemoryBridge(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val TAG = "MemoryBridge"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val memoryManager by lazy { MemoryManager.getInstance(reactContext) }

    override fun getName(): String = "BaymaxMemory"

    // =====================================================================
    //  Memory Facts
    // =====================================================================

    @ReactMethod
    fun getMemories(category: String?, tier: String?, promise: Promise) {
        scope.launch {
            try {
                val cat = category?.takeIf { it.isNotBlank() }
                val t = tier?.takeIf { it.isNotBlank() }
                val facts = memoryManager.getMemories(cat, t)
                promise.resolve(factsToArray(facts))
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to get memories: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun addMemory(key: String, value: String, category: String, tier: String?, importance: Double, promise: Promise) {
        scope.launch {
            try {
                val effectiveTier = tier?.takeIf { it.isNotBlank() } ?: "short_term"
                val fact = memoryManager.addFact(
                    key = key,
                    value = value,
                    category = category,
                    tier = effectiveTier,
                    importance = importance.toFloat()
                )
                promise.resolve(factToMap(fact))
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to add memory: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun searchMemories(query: String, promise: Promise) {
        scope.launch {
            try {
                val facts = memoryManager.searchMemories(query)
                promise.resolve(factsToArray(facts))
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to search memories: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun semanticSearch(query: String, limit: Int, promise: Promise) {
        scope.launch {
            try {
                val results = memoryManager.semanticSearch(query, limit)
                val array = Arguments.createArray()
                for (result in results) {
                    val map = Arguments.createMap().apply {
                        putString("id", result.id)
                        putString("content", result.content)
                        putString("source", result.source)
                        putString("category", result.category)
                        putDouble("score", result.score)
                    }
                    array.pushMap(map)
                }
                promise.resolve(array)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Semantic search failed: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun deleteMemory(id: String, promise: Promise) {
        scope.launch {
            try {
                memoryManager.deleteFact(id)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to delete memory: ${e.message}", e)
            }
        }
    }

    // =====================================================================
    //  Sessions
    // =====================================================================

    @ReactMethod
    fun getSessionHistory(limit: Int, promise: Promise) {
        scope.launch {
            try {
                val effectiveLimit = if (limit > 0) limit else 20
                val sessions = memoryManager.getRecentSessions(effectiveLimit)
                val array = Arguments.createArray()
                for (session in sessions) {
                    array.pushMap(sessionToMap(session))
                }
                promise.resolve(array)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to get session history: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun createSession(title: String?, promise: Promise) {
        scope.launch {
            try {
                val session = memoryManager.createSession(title ?: "")
                promise.resolve(sessionToMap(session))
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to create session: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun endSession(sessionId: String, summary: String?, promise: Promise) {
        scope.launch {
            try {
                memoryManager.endSession(sessionId, summary)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to end session: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun getSessionMessages(sessionId: String, promise: Promise) {
        scope.launch {
            try {
                val messages = memoryManager.getSessionMessages(sessionId)
                val array = Arguments.createArray()
                for (msg in messages) {
                    val map = Arguments.createMap().apply {
                        putString("id", msg.id)
                        putString("sessionId", msg.sessionId)
                        putString("role", msg.role)
                        putString("content", msg.content)
                        putDouble("timestamp", msg.timestamp.toDouble())
                        putInt("tokenCount", msg.tokenCount)
                    }
                    array.pushMap(map)
                }
                promise.resolve(array)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to get session messages: ${e.message}", e)
            }
        }
    }

    // =====================================================================
    //  Tasks
    // =====================================================================

    @ReactMethod
    fun getTasks(promise: Promise) {
        scope.launch {
            try {
                val tasks = memoryManager.getAllTasks()
                val array = Arguments.createArray()
                for (task in tasks) {
                    array.pushMap(taskToMap(task))
                }
                promise.resolve(array)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to get tasks: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun getActiveTasks(promise: Promise) {
        scope.launch {
            try {
                val tasks = memoryManager.getActiveTasks()
                val array = Arguments.createArray()
                for (task in tasks) {
                    array.pushMap(taskToMap(task))
                }
                promise.resolve(array)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to get active tasks: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun addTask(title: String, description: String?, priority: Int, dueDate: Double, promise: Promise) {
        scope.launch {
            try {
                val dueDateLong = if (dueDate > 0) dueDate.toLong() else null
                val task = memoryManager.addTask(
                    title = title,
                    description = description ?: "",
                    priority = priority,
                    dueDate = dueDateLong
                )
                promise.resolve(taskToMap(task))
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to add task: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun updateTaskStatus(taskId: String, status: String, promise: Promise) {
        scope.launch {
            try {
                memoryManager.updateTaskStatus(taskId, status)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to update task: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun deleteTask(taskId: String, promise: Promise) {
        scope.launch {
            try {
                memoryManager.deleteTask(taskId)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to delete task: ${e.message}", e)
            }
        }
    }

    // =====================================================================
    //  Episodes
    // =====================================================================

    @ReactMethod
    fun getEpisodes(limit: Int, promise: Promise) {
        scope.launch {
            try {
                val effectiveLimit = if (limit > 0) limit else 20
                val episodes = memoryManager.getRecentEpisodes(effectiveLimit)
                val array = Arguments.createArray()
                for (ep in episodes) {
                    val map = Arguments.createMap().apply {
                        putString("id", ep.id)
                        putString("sessionId", ep.sessionId)
                        putString("summary", ep.summary)
                        putString("emotion", ep.emotion)
                        putString("outcome", ep.outcome)
                        putDouble("timestamp", ep.timestamp.toDouble())
                    }
                    array.pushMap(map)
                }
                promise.resolve(array)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to get episodes: ${e.message}", e)
            }
        }
    }

    // =====================================================================
    //  Stats & Maintenance
    // =====================================================================

    @ReactMethod
    fun getMemoryStats(promise: Promise) {
        scope.launch {
            try {
                val stats = memoryManager.getStats()
                // Calculate working memory tokens across all active sessions
                val workingTokens = memoryManager.getTotalWorkingMemoryTokens()
                android.util.Log.d("MemoryBridge", "getMemoryStats: workingTokens=$workingTokens totalFacts=${stats.totalFacts} shortTerm=${stats.shortTermFacts} longTerm=${stats.longTermFacts} episodes=${stats.totalEpisodes}")

                // App Knowledge stats
                val knowledgeDao = try {
                    BaymaxDatabase.getInstance(reactApplicationContext).appKnowledgeDao()
                } catch (_: Exception) { null }

                val knownScreens = try { knowledgeDao?.getScreenCount() ?: 0 } catch (_: Exception) { 0 }
                val knownTransitions = try { knowledgeDao?.getTransitionCount() ?: 0 } catch (_: Exception) { 0 }
                val elementDocs = try { knowledgeDao?.getElementDocCount() ?: 0 } catch (_: Exception) { 0 }
                val compiledReplays = try { knowledgeDao?.getCompiledTaskCount() ?: 0 } catch (_: Exception) { 0 }

                val map = Arguments.createMap().apply {
                    putInt("totalFacts", stats.totalFacts)
                    putInt("shortTermFacts", stats.shortTermFacts)
                    putInt("longTermFacts", stats.longTermFacts)
                    putInt("totalEpisodes", stats.totalEpisodes)
                    putInt("activeSessions", stats.activeSessions)
                    putInt("workingMemoryTokens", workingTokens)
                    putInt("knownScreens", knownScreens)
                    putInt("knownTransitions", knownTransitions)
                    putInt("elementDocs", elementDocs)
                    putInt("compiledReplays", compiledReplays)
                }
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Failed to get stats: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun runCleanup(promise: Promise) {
        scope.launch {
            try {
                val deleted = memoryManager.runCleanup()
                val map = Arguments.createMap().apply {
                    putInt("deletedFacts", deleted)
                }
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Cleanup failed: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun runPromotion(promise: Promise) {
        scope.launch {
            try {
                val promoted = memoryManager.runPromotion()
                val map = Arguments.createMap().apply {
                    putInt("promotedFacts", promoted)
                }
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("MEMORY_ERROR", "Promotion failed: ${e.message}", e)
            }
        }
    }

    // =====================================================================
    //  Export / Import
    // =====================================================================

    @ReactMethod
    fun exportMemories(promise: Promise) {
        scope.launch {
            try {
                val db = BaymaxDatabase.getInstance(reactContext)
                val facts = db.memoryFactDao().getTopFacts(10000)
                val sessions = db.sessionDao().getRecent(1000)
                val tasks = db.taskDao().getAll()

                val export = org.json.JSONObject().apply {
                    put("version", 1)
                    put("exportedAt", System.currentTimeMillis())
                    put("facts", org.json.JSONArray().apply {
                        facts.forEach { f ->
                            put(org.json.JSONObject().apply {
                                put("id", f.id)
                                put("key", f.key)
                                put("value", f.value)
                                put("category", f.category)
                                put("tier", f.tier)
                                put("importance", f.importance)
                                put("createdAt", f.createdAt)
                                put("accessCount", f.accessCount)
                            })
                        }
                    })
                    put("sessions", org.json.JSONArray().apply {
                        sessions.forEach { s ->
                            put(org.json.JSONObject().apply {
                                put("id", s.id)
                                put("title", s.title)
                                put("startedAt", s.startedAt)
                                s.endedAt?.let { put("endedAt", it) }
                                s.summary?.let { put("summary", it) }
                            })
                        }
                    })
                    put("tasks", org.json.JSONArray().apply {
                        tasks.forEach { t ->
                            put(org.json.JSONObject().apply {
                                put("id", t.id)
                                put("title", t.title)
                                put("status", t.status)
                                put("priority", t.priority)
                                t.description?.let { put("description", it) }
                                put("createdAt", t.createdAt)
                            })
                        }
                    })
                }

                // Write to app-private storage instead of cache so exports are not left in
                // broadly accessible temporary locations.
                val exportDir = java.io.File(reactContext.filesDir, "exports").apply { mkdirs() }
                val file = java.io.File(exportDir, "baymax_memory_export_${System.currentTimeMillis()}.json")
                file.writeText(export.toString(2))

                val result = Arguments.createMap().apply {
                    putString("filePath", file.absolutePath)
                    putInt("factCount", facts.size)
                    putInt("sessionCount", sessions.size)
                    putInt("taskCount", tasks.size)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("EXPORT_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun clearAllMemory(promise: Promise) {
        scope.launch {
            try {
                val db = BaymaxDatabase.getInstance(reactContext)
                db.clearAllTables()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("CLEAR_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun importMemories(jsonString: String, promise: Promise) {
        scope.launch {
            try {
                require(jsonString.length <= 2_000_000) { "Import payload is too large." }
                require(!jsonString.any { it.code in 0..8 || it.code in 11..12 || it.code in 14..31 }) {
                    "Import payload contains unsupported control characters."
                }

                val json = org.json.JSONObject(jsonString)
                val version = json.optInt("version", 1)
                val db = BaymaxDatabase.getInstance(reactContext)
                val allowedTiers = setOf("working", "short_term", "long_term", "episodic")

                var factsImported = 0
                val facts = json.optJSONArray("facts")
                if (facts != null) {
                    for (i in 0 until facts.length()) {
                        val f = facts.getJSONObject(i)
                        val key = f.optString("key").trim()
                        val value = f.optString("value").trim()
                        require(key.isNotBlank() && key.length <= 256) { "Invalid memory key at index $i" }
                        require(value.isNotBlank() && value.length <= 8000) { "Invalid memory value at index $i" }
                        val tier = f.optString("tier", "long_term")
                        require(tier in allowedTiers) { "Invalid memory tier '$tier' at index $i" }

                        val entity = MemoryFactEntity(
                            id = f.optString("id", java.util.UUID.randomUUID().toString()),
                            key = key,
                            value = value,
                            category = f.optString("category", "general").take(64),
                            tier = tier,
                            importance = f.optDouble("importance", 0.5).coerceIn(0.0, 1.0).toFloat(),
                            createdAt = f.optLong("createdAt", System.currentTimeMillis()),
                            accessedAt = System.currentTimeMillis(),
                            accessCount = f.optInt("accessCount", 0).coerceAtLeast(0)
                        )
                        db.memoryFactDao().insert(entity)
                        factsImported++
                    }
                }

                val result = Arguments.createMap().apply {
                    putInt("factsImported", factsImported)
                    putInt("version", version)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("IMPORT_FAILED", e.message, e)
            }
        }
    }

    // Required for React Native event emitter compatibility
    @ReactMethod
    fun addListener(eventName: String) { }

    @ReactMethod
    fun removeListeners(count: Int) { }

    // =====================================================================
    //  Conversion Helpers
    // =====================================================================

    private fun factToMap(fact: MemoryFactEntity): WritableMap {
        return Arguments.createMap().apply {
            putString("id", fact.id)
            putString("key", fact.key)
            putString("value", fact.value)
            putString("category", fact.category)
            putString("tier", fact.tier)
            putDouble("importance", fact.importance.toDouble())
            putDouble("createdAt", fact.createdAt.toDouble())
            putDouble("accessedAt", fact.accessedAt.toDouble())
            putInt("accessCount", fact.accessCount)
        }
    }

    private fun factsToArray(facts: List<MemoryFactEntity>): WritableArray {
        val array = Arguments.createArray()
        for (fact in facts) {
            array.pushMap(factToMap(fact))
        }
        return array
    }

    private fun sessionToMap(session: SessionEntity): WritableMap {
        return Arguments.createMap().apply {
            putString("id", session.id)
            putString("title", session.title)
            putDouble("startedAt", session.startedAt.toDouble())
            if (session.endedAt != null) {
                putDouble("endedAt", session.endedAt.toDouble())
            } else {
                putNull("endedAt")
            }
            if (session.summary != null) {
                putString("summary", session.summary)
            } else {
                putNull("summary")
            }
            putInt("tokenCount", session.tokenCount)
        }
    }

    private fun taskToMap(task: TaskEntity): WritableMap {
        return Arguments.createMap().apply {
            putString("id", task.id)
            putString("title", task.title)
            putString("status", task.status)
            putInt("priority", task.priority)
            if (task.dueDate != null) {
                putDouble("dueDate", task.dueDate.toDouble())
            } else {
                putNull("dueDate")
            }
            putString("description", task.description)
            putDouble("createdAt", task.createdAt.toDouble())
        }
    }

    // =====================================================================
    //  App Knowledge (GUI Agent)
    // =====================================================================

    @ReactMethod
    fun getAppKnowledge(promise: Promise) {
        scope.launch {
            try {
                val dao = BaymaxDatabase.getInstance(reactApplicationContext).appKnowledgeDao()

                val result = Arguments.createMap()

                // Screens
                val screens = dao.getAllScreens()
                val screensArray = Arguments.createArray()
                for (s in screens) {
                    screensArray.pushMap(Arguments.createMap().apply {
                        putString("signature", s.signature)
                        putString("packageName", s.packageName)
                        putString("keyElements", s.keyElements)
                        putInt("visitCount", s.visitCount)
                        putDouble("lastSeen", s.lastSeen.toDouble())
                    })
                }
                result.putArray("screens", screensArray)

                // Transitions
                val transitions = dao.getAllTransitions()
                val transArray = Arguments.createArray()
                for (t in transitions) {
                    transArray.pushMap(Arguments.createMap().apply {
                        putString("fromScreen", t.fromScreen)
                        putString("toScreen", t.toScreen)
                        putString("actionHash", t.actionHash)
                        putString("actionDescription", t.actionDescription)
                        putInt("successCount", t.successCount)
                        putDouble("lastUsed", t.lastUsed.toDouble())
                    })
                }
                result.putArray("transitions", transArray)

                // Element docs
                val docs = dao.getAllElementDocs()
                val docsArray = Arguments.createArray()
                for (d in docs) {
                    docsArray.pushMap(Arguments.createMap().apply {
                        putString("signature", d.signature)
                        putString("packageName", d.packageName)
                        putString("elementClass", d.elementClass)
                        putString("elementText", d.elementText)
                        putString("description", d.description)
                        putDouble("lastConfirmed", d.lastConfirmed.toDouble())
                    })
                }
                result.putArray("elementDocs", docsArray)

                // Compiled tasks
                val tasks = dao.getAllCompiledTasks()
                val tasksArray = Arguments.createArray()
                for (task in tasks) {
                    tasksArray.pushMap(Arguments.createMap().apply {
                        putString("taskHash", task.taskHash)
                        putString("description", task.taskDescription)
                        putInt("successCount", task.successCount)
                        putInt("failCount", task.failCount)
                        putDouble("createdAt", task.createdAt.toDouble())
                        putDouble("lastUsed", task.lastUsed.toDouble())
                    })
                }
                result.putArray("compiledTasks", tasksArray)

                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("KNOWLEDGE_ERROR", "Failed to get app knowledge: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun cleanupGuiFacts(promise: Promise) {
        scope.launch {
            try {
                val dao = BaymaxDatabase.getInstance(reactApplicationContext).memoryFactDao()
                var deleted = 0
                // Remove old gui_* mistakes and caches — now managed in App Knowledge Graph
                deleted += dao.deleteByKeyPrefix("mistake_gui_")
                deleted += dao.deleteByKeyPrefix("kb_gui_")
                deleted += dao.deleteByKeyPrefix("mistake_shell_unrestricted")
                deleted += dao.deleteByKeyPrefix("kb_shell_unrestricted")
                // Remove empty-value knowledge caches (useless)
                deleted += dao.deleteEmptyKnowledge()
                // Remove non-cacheable tool caches
                for (tool in listOf("manage_memory", "list_apps", "fire_intent",
                    "launch_app", "open_settings", "process_list", "app_functions")) {
                    deleted += dao.deleteByKeyPrefix("kb_${tool}_")
                }
                // Remove stale config-dependent mistakes
                deleted += dao.deleteByValuePattern("%not configured%")
                deleted += dao.deleteByValuePattern("%bot token configured%")
                deleted += dao.deleteByValuePattern("%No Telegram bot%")
                deleted += dao.deleteByValuePattern("%App not found%")
                // Remove duplicates — keep only the newest per key
                deleted += dao.deleteDuplicateKeys()
                promise.resolve(deleted)
            } catch (e: Exception) {
                promise.reject("CLEANUP_ERROR", "Failed to clean: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun deleteAppKnowledgeItem(type: String, id: String, id2: String?, promise: Promise) {
        scope.launch {
            try {
                val dao = BaymaxDatabase.getInstance(reactApplicationContext).appKnowledgeDao()
                when (type) {
                    "screen" -> dao.deleteScreen(id)
                    "transition" -> dao.deleteTransition(id, id2 ?: "")
                    "elementDoc" -> dao.deleteElementDoc(id)
                    "compiledTask" -> dao.deleteCompiledTask(id)
                }
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("KNOWLEDGE_ERROR", "Failed to delete: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun clearAppKnowledge(promise: Promise) {
        scope.launch {
            try {
                val dao = BaymaxDatabase.getInstance(reactApplicationContext).appKnowledgeDao()
                dao.clearAll()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("KNOWLEDGE_ERROR", "Failed to clear: ${e.message}", e)
            }
        }
    }
}
