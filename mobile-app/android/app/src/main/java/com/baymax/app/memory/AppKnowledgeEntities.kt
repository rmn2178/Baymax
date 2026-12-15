package com.baymax.app.memory

import androidx.room.*

/**
 * Room entities for the App Knowledge Graph (Tier 6 memory).
 * Stores per-app screen knowledge, transitions, element docs, and task replays.
 */

@Entity(tableName = "app_screens")
data class AppScreenEntity(
    @PrimaryKey val signature: String,        // semantic hash of key elements
    @ColumnInfo(name = "package_name") val packageName: String,
    @ColumnInfo(name = "activity_name") val activityName: String? = null,
    @ColumnInfo(name = "key_elements") val keyElements: String = "", // JSON array of element IDs
    @ColumnInfo(name = "description") val description: String? = null,
    @ColumnInfo(name = "last_seen") val lastSeen: Long = System.currentTimeMillis(),
    @ColumnInfo(name = "visit_count") val visitCount: Int = 1
)

@Entity(
    tableName = "app_transitions",
    primaryKeys = ["from_screen", "action_hash"],
    indices = [Index("from_screen"), Index("to_screen")]
)
data class AppTransitionEntity(
    @ColumnInfo(name = "from_screen") val fromScreen: String,
    @ColumnInfo(name = "to_screen") val toScreen: String,
    @ColumnInfo(name = "action_hash") val actionHash: String,  // hash of action description
    @ColumnInfo(name = "action_description") val actionDescription: String,
    @ColumnInfo(name = "success_count") val successCount: Int = 1,
    @ColumnInfo(name = "fail_count") val failCount: Int = 0,
    @ColumnInfo(name = "last_used") val lastUsed: Long = System.currentTimeMillis()
)

@Entity(tableName = "app_element_docs")
data class AppElementDocEntity(
    @PrimaryKey val signature: String,
    @ColumnInfo(name = "package_name") val packageName: String,
    @ColumnInfo(name = "element_class") val elementClass: String,
    @ColumnInfo(name = "element_text") val elementText: String,
    @ColumnInfo(name = "resource_id") val resourceId: String = "",
    @ColumnInfo(name = "description") val description: String,
    @ColumnInfo(name = "last_confirmed") val lastConfirmed: Long = System.currentTimeMillis()
)

@Entity(tableName = "compiled_tasks")
data class CompiledTaskEntity(
    @PrimaryKey val taskHash: String,
    @ColumnInfo(name = "task_description") val taskDescription: String,
    @ColumnInfo(name = "steps_json") val stepsJson: String,  // JSON array of steps
    @ColumnInfo(name = "success_count") val successCount: Int = 0,
    @ColumnInfo(name = "fail_count") val failCount: Int = 0,
    @ColumnInfo(name = "created_at") val createdAt: Long = System.currentTimeMillis(),
    @ColumnInfo(name = "last_used") val lastUsed: Long = System.currentTimeMillis()
)

@Entity(tableName = "app_checkpoints")
data class AppCheckpointEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    @ColumnInfo(name = "task_description") val taskDescription: String,
    @ColumnInfo(name = "step_index") val stepIndex: Int,
    @ColumnInfo(name = "screen_signature") val screenSignature: String,
    @ColumnInfo(name = "decision_reasoning") val decisionReasoning: String,
    @ColumnInfo(name = "action_taken") val actionTaken: String,
    @ColumnInfo(name = "succeeded") val succeeded: Boolean,
    @ColumnInfo(name = "created_at") val createdAt: Long = System.currentTimeMillis()
)
