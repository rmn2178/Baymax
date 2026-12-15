# Memory System Guide

BAYMAX uses a multi-tier memory system to remember your conversations, preferences, and past interactions. This guide explains how memory works and how to configure it.

## 5-Tier Memory Architecture

BAYMAX organizes memory into five tiers, from fast and ephemeral to persistent and searchable.

### Tier 1: Working Memory

What the AI model sees in each request. This includes:
- System prompt and persona
- Tool schemas
- Retrieved memories from other tiers
- Recent conversation messages (verbatim)
- Summaries of older messages

Working memory is constrained by the model's context window (default: 128K tokens). BAYMAX manages this automatically.

### Tier 2: Short-Term Memory

Full conversation history stored in SQLite, scoped to each session.

- All messages are stored verbatim
- Session summaries are auto-generated
- Tool call history with results is retained
- Default retention: 30 days (configurable)

### Tier 3: Long-Term Memory

Persistent facts and preferences extracted from conversations.

- User facts: "User lives in Berlin"
- Preferences: "Prefers responses in Russian"
- Learned patterns: "Usually sets alarm at 7 AM"
- Relationships: "Mom's number is +1-555-0123"
- Retained permanently until you delete them

BAYMAX extracts these automatically from conversations using the AI model. For example, if you mention "I just moved to Berlin," BAYMAX stores "User lives in Berlin" as a long-term fact.

### Tier 4: Episodic Memory

Records of past task executions and their outcomes.

- What was asked, what tools were used, what happened
- Success or failure outcomes
- Helps BAYMAX learn from past experience (e.g., "last time I searched with Brave, it worked better than Google for this type of query")
- Default retention: 90 days

### Tier 5: Semantic Memory (Vector Store)

Embedded representations of conversations, facts, and task descriptions used for similarity search (RAG).

- Conversation chunks are embedded using an embedding model
- Facts and preferences are embedded for retrieval
- When you ask a question, BAYMAX searches semantic memory for relevant context
- Uses on-device embedding models (all-MiniLM-L6-v2 or similar) for offline operation

## How Context Assembly Works

Before each AI request, BAYMAX assembles the context window from all memory tiers:

1. **System prompt** -- BAYMAX's persona and instructions (~2K tokens)
2. **Tool schemas** -- Descriptions of available tools (~3K tokens)
3. **Retrieved memories** -- Relevant long-term facts and episodic memories found via vector search (~5K tokens)
4. **Conversation history** -- Structured as three layers:
   - **Super-summary** -- Compressed summary of oldest interactions (~500 tokens)
   - **Summary** -- Summary of older turns in current session (~2K tokens)
   - **Recent messages** -- Verbatim recent exchanges (remaining budget)
5. **Response buffer** -- Reserved space for the model's reply (~4K tokens)

The Context Budget Allocator distributes tokens across these sections to maximize relevant context within the model's limit.

## Auto-Summarization

When the conversation grows long, BAYMAX automatically summarizes older messages to free up context space.

### Incremental Summarization
New messages are folded into the existing summary as the conversation progresses. This keeps the summary up to date without re-processing the entire history.

### Recursive Summarization
When summaries themselves grow too long, BAYMAX compresses them further into super-summaries. This creates a multi-level compression hierarchy:

```
Recent messages (verbatim)
    --> Summary (summarized older turns)
        --> Super-summary (summarized summaries)
```

### Map-Reduce Summarization
For very long sessions or when processing large documents, BAYMAX splits the content into chunks, summarizes each chunk independently, then merges the summaries.

## Memory Settings

Configure memory behavior in **Settings** > **Memory**.

### Context Budget

- **Max context tokens** -- Maximum tokens for the context window (default: model's limit, e.g., 128K)
- **Memory retrieval budget** -- How many tokens to allocate for retrieved memories (default: 5K)
- **Summary budget** -- Token budget for conversation summaries (default: 2.5K)

### Retention

- **Short-term retention** -- How long to keep full conversation history (default: 30 days)
- **Episodic retention** -- How long to keep task execution records (default: 90 days)
- **Long-term memory** -- Permanent by default. You can clear individual facts or all long-term memory.

### Memory Extraction

- **Auto-extract facts** -- Whether BAYMAX automatically extracts facts from conversations (default: on)
- **Auto-extract preferences** -- Whether to learn user preferences automatically (default: on)
- **Extraction frequency** -- How often to run extraction (default: every 10 messages)

## Viewing and Managing Memory

### View Stored Memories

Go to **Settings** > **Memory** > **View Memories** to see what BAYMAX remembers:

- **Facts** -- Extracted user facts
- **Preferences** -- Learned preferences
- **Episodes** -- Past task records

### Edit or Delete Memories

You can edit or delete any stored memory:
- Tap a memory entry to view details.
- Tap **Edit** to correct a fact.
- Tap **Delete** to remove it.

### Clear All Memory

To erase everything BAYMAX has learned:
1. Go to **Settings** > **Memory** > **Clear All Memory**.
2. Confirm the action.

This deletes all tiers of memory. Conversation history, facts, preferences, episodes, and vector embeddings are all removed. This cannot be undone.

### Export Memory

Export your memory data as JSON for backup or analysis:
1. Go to **Settings** > **Memory** > **Export**.
2. Choose a location to save the file.

The export includes all facts, preferences, conversation summaries, and episodic records.

## App Knowledge Graph (v0.2.0) ★

In addition to the 5-tier text memory, BAYMAX maintains an **App Knowledge Graph** that records everything learned from GUI agent interactions. This is stored in Room (SQLite) and persists across app restarts.

### What Gets Recorded

| Entity | Description | Key Fields |
|--------|-------------|------------|
| **App Screen** | A unique screen state (hash of top 10 elements) | package, key elements, visit count, last seen |
| **App Transition** | Navigation from one screen to another | from screen, to screen, action, success count |
| **Element Doc** | Interactive elements the agent has used | element class, text, description, task context |
| **Compiled Task** | A full task compiled into a state machine (FSM) | task hash, steps JSON, success/fail counts |
| **App Checkpoint** | Decision audit trail for each step | screen signature, reasoning, action taken, succeeded |

### How Knowledge Accumulates

1. **During GUI agent execution**: Every step records the current screen and any transitions
2. **On task completion (DONE)**: The full trajectory is compiled into an FSM and saved
3. **On subsequent visits**: Knowledge hints are injected into the LLM prompt ("You have visited this screen 3 times before", "Actions that worked: TAP element_id:2 → led to another screen")

### Compiled Task Replay

When the same task is requested again (matched by semantic hash of the description), BAYMAX replays the stored FSM mechanically — **no LLM calls needed**. This means:
- First run: 5-10 LLM calls, 30-60 seconds
- Replay: 0 LLM calls, 1-3 seconds

### Viewing App Knowledge

Go to the **Memory** screen and tap the **App Knowledge** tab to see:
- All learned screens (with visit counts and element details)
- All discovered transitions (with success rates)
- All element documentation
- All compiled task replays (with success/fail statistics)

Each item can be individually deleted. Use **Clear All App Knowledge** to reset everything.

### Self-Learning Integration

The GUI agent tools are excluded from the standard SelfLearning system (which tracks mistakes and caches tool results). Instead, they use the App Knowledge Graph for persistence. This prevents GUI-specific data from polluting the text-based memory tiers.

---

## How BAYMAX Uses Memory in Practice

**Remembering preferences:**
If you say "I prefer dark roast coffee," BAYMAX stores this. Next time you ask "order me coffee," she already knows your preference.

**Learning from context:**
If you frequently set alarms at 7 AM, BAYMAX notices the pattern and can proactively suggest it.

**Task experience:**
If a web search using one query style failed before but another worked, BAYMAX remembers and adapts.

**Cross-session continuity:**
Start a conversation today about planning a trip. Come back tomorrow and say "what were we discussing about the trip?" BAYMAX retrieves the relevant context from memory.
