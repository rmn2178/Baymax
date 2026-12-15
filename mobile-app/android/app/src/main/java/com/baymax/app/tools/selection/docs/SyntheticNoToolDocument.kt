package com.baymax.app.tools.selection.docs

import org.json.JSONObject

object SyntheticNoToolDocument {
    const val TOOL_NAME: String = "__no_tool__"

    private const val DESCRIPTION: String = "Respond directly in chat without using any tool"

    private val SEARCH_KEYWORDS: String
        get() = "no tool needed direct answer plain chat conversation conversational response explain explanation define definition rewrite rephrase paraphrase improve wording polish text edit writing draft brainstorm ideate ideas compare pros cons reason reasoning think through discuss summarize from provided text condense expand clarify interpret translate directly answer from knowledge general question tutoring teaching coaching advice reflection planning outline checklist suggestions recommendation recommend friendly reply professional reply casual reply emotional support encouragement analyze text critique review provided content classify text extract from given text no device access no app control no file access no web access no browser no search no sensors no screenshot no camera no microphone no messaging no sending no calling no reading system state no external action"

    private val EXAMPLE_PROMPTS: List<String> = listOf(
        "Hi, how are you?",
        "Hello there.",
        "Good morning.",
        "Just chat with me for a minute.",
        "Say something nice to cheer me up.",
        "Tell me a short motivational message.",
        "I had a rough day, say something kind.",
        "Talk to me like a supportive friend.",
        "Give me a calming message before my exam.",
        "Please respond directly in chat.",
        "No tool is needed here.",
        "Answer directly without using any tools.",
        "Do not use tools for this.",
        "Don't search the web, just answer directly.",
        "Don't send anything, just help me write it.",
        "Don't open any app, just respond here.",
        "Answer from general knowledge only.",
        "Solve this mentally, no tools.",
        "Translate directly in chat, not with a tool.",
        "Just draft the text, do not send it.",
        "Explain what recursion means in simple terms.",
        "What is the difference between TCP and UDP?",
        "Teach me mutexes like I am a beginner.",
        "Why do people use Kotlin coroutines?",
        "Compare SQL and NoSQL databases.",
        "Give me a simple explanation of DNS.",
        "What does polymorphism mean in programming?",
        "How does public key cryptography work at a high level?",
        "Why is the sky blue?",
        "Why do cats purr?",
        "What does HTTP stand for?",
        "What does the word ephemeral mean?",
        "Explain the difference between a list and a tuple in Python.",
        "Explain the difference between a CPU and a GPU.",
        "Explain quantum entanglement like I'm five.",
        "How does photosynthesis work in plain English?",
        "How would you explain blockchain to my grandmother in a few sentences?",
        "Tell me three fun facts about octopuses.",
        "What is two plus two?",
        "If I have 3 apples and give away 1, how many do I have left?",
        "Rewrite this message to sound more polite: send me the report today.",
        "Make this sentence sound friendlier.",
        "Turn this note into a professional email draft without sending it.",
        "Shorten this paragraph for me.",
        "Make this text more concise.",
        "Fix the grammar in this paragraph.",
        "Rephrase this so it sounds more confident.",
        "Write a warmer reply to this message.",
        "Make this sound less passive aggressive.",
        "Convert these bullet points into a short paragraph.",
        "Turn this rough draft into something cleaner.",
        "Translate this idea into simpler English.",
        "Make this sentence shorter without losing meaning.",
        "Could you proofread this sentence for grammar errors and tell me what's wrong?",
        "What's a synonym for happy that's a little more sophisticated?",
        "What's a polite way to decline a wedding invitation when I can't make it?",
        "Draft a thank-you note to my mentor without sending it.",
        "I only want wording help, not any app action.",
        "No need to open anything, just rewrite this text.",
        "Help me brainstorm names for my app.",
        "Give me 20 ideas for a productivity app name.",
        "Brainstorm taglines for an AI assistant.",
        "Suggest a few blog post titles about Android automation.",
        "Help me come up with a project codename.",
        "What are some creative names for a note-taking tool?",
        "What is a good name for a productivity app?",
        "Help me brainstorm five names for a black cat.",
        "List five birthday gift ideas for a teenager who loves anime and drawing.",
        "Give me a quick vegetarian dinner idea using rice and chickpeas.",
        "Suggest a menu for a small dinner party with vegetarian and non-vegetarian guests.",
        "Give me one productivity tip that takes less than a minute to apply.",
        "Suggest a 15 minute home workout routine I can do without equipment.",
        "Help me think through pros and cons of changing jobs.",
        "I need help deciding between two laptops.",
        "Can you reason through this tradeoff with me?",
        "What are the risks of this architecture choice?",
        "Help me make a decision matrix.",
        "Help me write a study plan for the next two weeks.",
        "Make a checklist for preparing for a technical interview.",
        "Outline a presentation about mobile privacy.",
        "Create a simple workout plan I can follow.",
        "Help me plan my weekend productively.",
        "Draft a meeting agenda for a design review.",
        "Give me a structure for a bug report.",
        "How should I organize these research notes?",
        "Write a concise commit message for this change.",
        "Suggest a PR description for a benchmark improvement.",
        "Help me word a respectful disagreement.",
        "Write a gentle follow-up message.",
        "Can you help me apologize professionally?",
        "Draft a reply declining a meeting politely.",
        "How can I say this without sounding rude?",
        "What is a better way to phrase this request?",
        "Help me write a supportive message to a friend.",
        "I feel overwhelmed. Can you help me break this into smaller steps?",
        "Help me calm down before an interview.",
        "Can you coach me through this conversation?",
        "Give me encouragement before I present.",
        "What should I say if I am nervous?",
        "I'm feeling anxious about my exam tomorrow, can you help me calm down and study effectively tonight?",
        "What's a good icebreaker question for a first date?",
        "Just say something nice to me, I had a rough day.",
        "Tell me a clean joke about engineers.",
        "Tell me a riddle and let me try to guess.",
        "Give me a metaphor for patience.",
        "Pretend you're Yoda and tell me to study harder for my finals.",
        "Pretend you are a friendly pirate and greet me in character.",
        "Write a haiku about coffee.",
        "Compose a four line poem about rain on a tin roof.",
        "Continue this story in two short paragraphs.",
        "Imagine a world without the internet for one day. What would change the most?",
        "Summarize the text I pasted below.",
        "Give me the key points from this paragraph.",
        "Create a TLDR for this message.",
        "Extract the main takeaways from these notes.",
        "Condense this explanation into three bullets.",
        "Outline an essay about climate change in five bullet points.",
        "Turn this paragraph into bullet points.",
        "Turn these bullet points into a narrative.",
        "Review this argument and point out weak spots.",
        "Critique this paragraph for clarity.",
        "Does this explanation make sense?",
        "Help me improve the logic of this section.",
        "What assumptions am I making here?",
        "Classify these tasks by urgency.",
        "Sort these ideas into themes.",
        "Group these notes into categories.",
        "Turn these thoughts into an action plan.",
        "Extract action items from this meeting summary.",
        "Help me prepare talking points for a 1:1.",
        "What questions should I ask in a product interview?",
        "Generate flashcards from these notes.",
        "Quiz me on this topic using the text I provide.",
        "How do I say thank you for your patience in French?",
        "What does this phrase mean in English?",
        "Translate this paragraph into simpler English.",
        "Please explain this legal sentence in plain language.",
        "Help me practice a negotiation script.",
        "Turn this idea into a short elevator pitch.",
        "Write a one sentence summary of this concept.",
        "Make this explanation easier for a child to understand.",
        "Can you explain why this bug might happen conceptually?",
        "What are three likely causes of this problem in theory?",
        "Suggest a debugging checklist for Android networking.",
        "How would you structure this benchmark analysis?",
        "What is the most charitable interpretation of this message?",
        "Rewrite this as a Slack update.",
        "Rewrite this as a status report.",
        "Help me make this text sound more human.",
        "Make this draft sound less robotic.",
        "Suggest better wording for a release note.",
        "Give me five alternatives for this headline.",
        "Help me answer this question without looking anything up.",
        "Without using any of your tools, can you walk me through a simple mental framework to stay on track?"
    )

    fun create(): ToolDocument {
        val schema = JSONObject().apply {
            put("type", "function")
            put("function", JSONObject().apply {
                put("name", TOOL_NAME)
                put("description", DESCRIPTION)
                put("parameters", JSONObject().apply {
                    put("type", "object")
                    put("properties", JSONObject())
                    put("additionalProperties", false)
                })
            })
        }

        val documentText = buildString {
            append("name: ").append(TOOL_NAME).append('\n')
            append("description: ").append(DESCRIPTION).append('\n')
            append("keywords: ").append(SEARCH_KEYWORDS).append('\n')
            append("examples:\n")
            EXAMPLE_PROMPTS.forEach { append("- ").append(it).append('\n') }
        }.trim()

        return ToolDocument(
            toolName = TOOL_NAME,
            description = DESCRIPTION,
            searchKeywords = SEARCH_KEYWORDS,
            parameterNames = emptyList(),
            parameterDescriptions = emptyList(),
            examplePrompts = EXAMPLE_PROMPTS,
            schema = schema,
            documentText = documentText,
        )
    }
}
