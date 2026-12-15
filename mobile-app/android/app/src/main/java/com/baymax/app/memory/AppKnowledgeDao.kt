package com.baymax.app.memory

import androidx.room.*

@Dao
interface AppKnowledgeDao {
    // ── Screens ──
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertScreen(screen: AppScreenEntity)

    @Query("SELECT * FROM app_screens WHERE signature = :sig")
    suspend fun getScreen(sig: String): AppScreenEntity?

    @Query("SELECT * FROM app_screens WHERE package_name = :pkg ORDER BY last_seen DESC")
    suspend fun getScreensForApp(pkg: String): List<AppScreenEntity>

    @Query("SELECT * FROM app_screens ORDER BY last_seen DESC")
    suspend fun getAllScreens(): List<AppScreenEntity>

    @Query("SELECT COUNT(*) FROM app_screens")
    suspend fun getScreenCount(): Int

    @Query("DELETE FROM app_screens WHERE signature = :sig")
    suspend fun deleteScreen(sig: String)

    @Query("DELETE FROM app_screens")
    suspend fun clearScreens()

    // ── Transitions ──
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTransition(transition: AppTransitionEntity)

    @Query("SELECT * FROM app_transitions WHERE from_screen = :fromSig ORDER BY success_count DESC")
    suspend fun getTransitionsFrom(fromSig: String): List<AppTransitionEntity>

    @Query("SELECT * FROM app_transitions ORDER BY last_used DESC")
    suspend fun getAllTransitions(): List<AppTransitionEntity>

    @Query("SELECT COUNT(*) FROM app_transitions")
    suspend fun getTransitionCount(): Int

    @Query("DELETE FROM app_transitions WHERE from_screen = :fromSig AND action_hash = :actionHash")
    suspend fun deleteTransition(fromSig: String, actionHash: String)

    @Query("DELETE FROM app_transitions")
    suspend fun clearTransitions()

    // ── Element Docs ──
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertElementDoc(doc: AppElementDocEntity)

    @Query("SELECT * FROM app_element_docs WHERE package_name = :pkg")
    suspend fun getElementDocs(pkg: String): List<AppElementDocEntity>

    @Query("SELECT * FROM app_element_docs WHERE signature = :sig")
    suspend fun getElementDoc(sig: String): AppElementDocEntity?

    @Query("SELECT * FROM app_element_docs ORDER BY last_confirmed DESC")
    suspend fun getAllElementDocs(): List<AppElementDocEntity>

    @Query("SELECT COUNT(*) FROM app_element_docs")
    suspend fun getElementDocCount(): Int

    @Query("DELETE FROM app_element_docs WHERE signature = :sig")
    suspend fun deleteElementDoc(sig: String)

    @Query("DELETE FROM app_element_docs")
    suspend fun clearElementDocs()

    // ── Compiled Tasks ──
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCompiledTask(task: CompiledTaskEntity)

    @Query("SELECT * FROM compiled_tasks WHERE taskHash = :hash")
    suspend fun getCompiledTask(hash: String): CompiledTaskEntity?

    @Query("SELECT * FROM compiled_tasks ORDER BY last_used DESC")
    suspend fun getAllCompiledTasks(): List<CompiledTaskEntity>

    @Query("SELECT COUNT(*) FROM compiled_tasks")
    suspend fun getCompiledTaskCount(): Int

    @Query("DELETE FROM compiled_tasks WHERE taskHash = :hash")
    suspend fun deleteCompiledTask(hash: String)

    @Query("DELETE FROM compiled_tasks")
    suspend fun clearCompiledTasks()

    // ── Checkpoints ──
    @Insert
    suspend fun insertCheckpoint(checkpoint: AppCheckpointEntity)

    @Query("SELECT * FROM app_checkpoints WHERE task_description LIKE '%' || :keyword || '%' ORDER BY created_at DESC LIMIT 10")
    suspend fun findCheckpoints(keyword: String): List<AppCheckpointEntity>

    @Query("SELECT COUNT(*) FROM app_checkpoints")
    suspend fun getCheckpointCount(): Int

    @Query("DELETE FROM app_checkpoints")
    suspend fun clearCheckpoints()

    // ── Aggregate clear ──
    @Transaction
    suspend fun clearAll() {
        clearScreens()
        clearTransitions()
        clearElementDocs()
        clearCompiledTasks()
        clearCheckpoints()
    }
}
