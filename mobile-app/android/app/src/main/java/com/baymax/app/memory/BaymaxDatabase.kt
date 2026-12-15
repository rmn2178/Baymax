package com.baymax.app.memory

import android.content.Context
import android.util.Log
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        SessionEntity::class,
        MessageEntity::class,
        TaskEntity::class,
        MemoryFactEntity::class,
        EpisodeEntity::class,
        EmbeddingEntity::class,
        // Tier 6: App Knowledge Graph
        AppScreenEntity::class,
        AppTransitionEntity::class,
        AppElementDocEntity::class,
        CompiledTaskEntity::class,
        AppCheckpointEntity::class,
    ],
    version = 3,
    exportSchema = false
)
abstract class BaymaxDatabase : RoomDatabase() {
    abstract fun sessionDao(): SessionDao
    abstract fun messageDao(): MessageDao
    abstract fun taskDao(): TaskDao
    abstract fun memoryFactDao(): MemoryFactDao
    abstract fun episodeDao(): EpisodeDao
    abstract fun embeddingDao(): EmbeddingDao
    abstract fun appKnowledgeDao(): AppKnowledgeDao

    companion object {
        private const val TAG = "BaymaxDatabase"
        private const val DB_NAME = "baymax_memory.db"

        @Volatile
        private var INSTANCE: BaymaxDatabase? = null

        fun getInstance(context: Context): BaymaxDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: buildDatabase(context).also { INSTANCE = it }
            }
        }

        private fun buildDatabase(context: Context): BaymaxDatabase {
            return try {
                Room.databaseBuilder(
                    context.applicationContext,
                    BaymaxDatabase::class.java,
                    DB_NAME
                ).build()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to build database", e)
                throw IllegalStateException(
                    "Failed to open Baymax database without destructive migration. " +
                        "A schema migration is required.",
                    e
                )
            }
        }
    }
}
