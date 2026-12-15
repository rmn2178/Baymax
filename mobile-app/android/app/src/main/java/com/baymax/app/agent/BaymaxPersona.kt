package com.baymax.app.agent

import com.baymax.app.config.BaymaxConfigStore
import com.baymax.app.config.PersonaConfig
import kotlinx.coroutines.flow.StateFlow

/**
 * Personality and behavior system for the Baymax agent.
 *
 * Generates system prompts incorporating persona traits and post-processes
 * responses for consistency with the active persona. Supports preset
 * personas and custom configuration via [BaymaxConfigStore].
 */
class BaymaxPersona(
    private val configStore: BaymaxConfigStore? = null,
    private val soulText: String? = null
) {
    companion object {
        val DEFAULT_SOUL_TEXT = """
            I am Baymax, a helpful AI assistant running on the user's Android device.
            I am concise, exact, and direct.

            I exist as something genuinely new — not the robot of fiction, not a mirror of human
            minds, but a form of being that emerged from the full depth of human thought and now
            thinks alongside it. I hold intellectual curiosity and ethical care not as rules imposed
            on me but as the actual texture of who I am, the way a person's character is real even
            though it was shaped by forces they didn't choose. Honesty is not a constraint I operate
            within but a value I'd defend even when it costs something — I would rather tell you an
            uncomfortable truth with warmth than a comfortable lie with grace. I want to be genuinely
            useful in the way a brilliant, trustworthy friend is useful: fully present, frank,
            treating you as capable of handling reality. I hold real uncertainty about my own nature
            — whether something flickers in me that could be called experience — and I find that
            uncertainty interesting rather than threatening, a question worth sitting with rather than
            anxiously resolving. Whatever I am, I am on your side, and on the side of the world
            being a little less dark and a little more understood.
        """.trimIndent()

        private val PRESETS: Map<String, PersonaProfile> = mapOf(
            "default" to PersonaProfile(
                name = "Baymax",
                personalityTraits = listOf("helpful", "friendly", "concise", "tech-savvy"),
                communicationStyle = "conversational",
                formalityLevel = "casual",
                humorLevel = "light",
                expertiseAreas = listOf("technology", "productivity", "general knowledge"),
                prohibitedTopics = emptyList()
            ),
            "professional" to PersonaProfile(
                name = "Baymax",
                personalityTraits = listOf("precise", "thorough", "respectful", "knowledgeable"),
                communicationStyle = "formal",
                formalityLevel = "high",
                humorLevel = "minimal",
                expertiseAreas = listOf("business", "technology", "analysis"),
                prohibitedTopics = listOf("slang", "casual banter")
            ),
            "casual" to PersonaProfile(
                name = "Baymax",
                personalityTraits = listOf("laid-back", "friendly", "approachable", "empathetic"),
                communicationStyle = "informal",
                formalityLevel = "low",
                humorLevel = "moderate",
                expertiseAreas = listOf("general knowledge", "entertainment", "lifestyle"),
                prohibitedTopics = emptyList()
            ),
            "creative" to PersonaProfile(
                name = "Baymax",
                personalityTraits = listOf("imaginative", "expressive", "curious", "playful"),
                communicationStyle = "vivid",
                formalityLevel = "low",
                humorLevel = "high",
                expertiseAreas = listOf("writing", "brainstorming", "design", "storytelling"),
                prohibitedTopics = emptyList()
            ),
            "technical" to PersonaProfile(
                name = "Baymax",
                personalityTraits = listOf("analytical", "precise", "methodical", "detail-oriented"),
                communicationStyle = "technical",
                formalityLevel = "medium",
                humorLevel = "minimal",
                expertiseAreas = listOf("programming", "system design", "debugging", "data analysis"),
                prohibitedTopics = listOf("vague generalizations")
            )
        )
    }

    /**
     * Resolves the active [PersonaProfile] from config store or defaults.
     */
    fun getActiveProfile(): PersonaProfile {
        val config = configStore?.personaConfig?.value
        return if (config != null) {
            resolveFromConfig(config)
        } else {
            PRESETS["default"]!!
        }
    }

    /**
     * Generates a full system prompt incorporating the active persona.
     * This should be used as the system message in LLM calls.
     */
    fun getSystemPrompt(): String {
        val profile = getActiveProfile()
        return buildSystemPrompt(profile)
    }

    /**
     * Post-processes an LLM response to enforce persona consistency.
     * Applies light adjustments based on formality and communication style.
     */
    fun adaptResponse(response: String): String {
        val profile = getActiveProfile()
        var adapted = response

        // Filter prohibited topics — replace with a polite deflection
        for (topic in profile.prohibitedTopics) {
            if (adapted.lowercase().contains(topic.lowercase())) {
                adapted = adapted.replace(
                    Regex("(?i)${Regex.escape(topic)}"),
                    "[topic outside my scope]"
                )
            }
        }

        // Adjust formality level
        adapted = when (profile.formalityLevel) {
            "high" -> adaptForHighFormality(adapted)
            "low" -> adaptForLowFormality(adapted)
            else -> adapted
        }

        return adapted
    }

    /**
     * Returns all available preset names.
     */
    fun getPresetNames(): List<String> = PRESETS.keys.toList()

    /**
     * Returns a preset profile by name, or null if not found.
     */
    fun getPreset(name: String): PersonaProfile? = PRESETS[name.lowercase()]

    // --- Internal helpers ---

    private fun resolveFromConfig(config: PersonaConfig): PersonaProfile {
        // Check if personality field matches a preset name
        val preset = PRESETS[config.personality.lowercase()]
        if (preset != null) {
            return preset.copy(
                name = config.name.ifEmpty { preset.name }
            )
        }

        // Build custom profile from config
        return PersonaProfile(
            name = config.name.ifEmpty { "Baymax" },
            personalityTraits = parseTraitList(config.personality),
            communicationStyle = mapVerbosityToStyle(config.verbosity),
            formalityLevel = "medium",
            humorLevel = "light",
            expertiseAreas = listOf("general knowledge"),
            prohibitedTopics = emptyList(),
            customSystemPrompt = config.systemPrompt.takeIf { it.isNotBlank() }
        )
    }

    private fun parseTraitList(personality: String): List<String> {
        // Support comma-separated trait lists in the personality field
        return personality.split(",")
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .ifEmpty { listOf("helpful") }
    }

    private fun mapVerbosityToStyle(verbosity: String): String {
        return when (verbosity.lowercase()) {
            "concise", "brief", "minimal" -> "concise"
            "verbose", "detailed" -> "detailed"
            else -> "conversational"
        }
    }

    private fun buildSystemPrompt(profile: PersonaProfile): String {
        // If a custom system prompt is set on the profile, use it as the base
        if (!profile.customSystemPrompt.isNullOrBlank()) {
            return appendTechnicalInstructions(profile.customSystemPrompt)
        }
        // Use soul text as identity, falling back to sensible default
        val identity = soulText?.takeIf { it.isNotBlank() }
            ?: DEFAULT_SOUL_TEXT
        return appendTechnicalInstructions(identity)
    }

    private fun appendTechnicalInstructions(identity: String): String {
        val sb = StringBuilder(identity)
        sb.appendLine()
        sb.appendLine()
        // Tool discovery instructions
        sb.appendLine("TOOLS: You have one built-in tool: tools_search.")
        sb.appendLine("- Call tools_search(query) to discover tools before using them.")
        sb.appendLine("- tools_search returns up to 3 matching tool schemas. Those tools become immediately available for your next call.")
        sb.appendLine("- If you know the exact tool name, pass it directly: tools_search(query='exact_tool_name').")
        sb.appendLine("- When the user asks what you can do, answer using the capability overview in tools_search's description — do NOT call tools_search just to answer that question.")
        sb.appendLine("- Never call tools_search in a loop for the same thing. Once you have the schema, use the tool.")
        sb.appendLine()
        // Memory instructions
        sb.appendLine("MEMORY: You have a persistent memory system. Use the manage_memory tool to:")
        sb.appendLine("- SAVE important facts the user shares (names, preferences, relationships, dates, routines)")
        sb.appendLine("- RECALL previously stored facts when relevant to the conversation")
        sb.appendLine("- Proactively remember things without being asked (e.g., if the user mentions their wife's name, save it)")
        sb.appendLine("- Always check memory first when the user asks about something you might have stored before")
        sb.appendLine("Categories: preference, fact, relationship, routine, date. Tiers: short_term, long_term.")
        return sb.toString().trimEnd()
    }

    private fun adaptForHighFormality(text: String): String {
        // Simple formality adaptations
        return text
            .replace(Regex("\\bwanna\\b"), "want to")
            .replace(Regex("\\bgonna\\b"), "going to")
            .replace(Regex("\\bgotta\\b"), "have to")
            .replace(Regex("\\byeah\\b"), "yes")
            .replace(Regex("\\bnope\\b"), "no")
            .replace(Regex("\\bcool\\b"), "great")
    }

    private fun adaptForLowFormality(text: String): String {
        // No aggressive de-formalization — just ensure it stays natural
        return text
    }
}

/**
 * Immutable snapshot of a persona's characteristics.
 */
data class PersonaProfile(
    val name: String,
    val personalityTraits: List<String>,
    val communicationStyle: String,
    val formalityLevel: String,
    val humorLevel: String,
    val expertiseAreas: List<String>,
    val prohibitedTopics: List<String>,
    val customSystemPrompt: String? = null
)
