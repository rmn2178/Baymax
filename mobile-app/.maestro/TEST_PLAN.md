# Baymax — Comprehensive UI Test Plan

> **Target framework**: Maestro  
> **Platform**: Android  
> **Last updated**: 2026-03-17

---

## Table of Contents

1. [Test Strategy Overview](#1-test-strategy-overview)
2. [Suite 1 — Smoke Tests](#2-suite-1--smoke-tests)
3. [Suite 2 — Happy Path Tests](#3-suite-2--happy-path-tests)
4. [Suite 3 — End-to-End (E2E) Tests](#4-suite-3--end-to-end-e2e-tests)
5. [Suite 4 — Regression Tests](#5-suite-4--regression-tests)
6. [Suite 5 — Negative / Error Handling Tests](#6-suite-5--negative--error-handling-tests)
7. [Suite 6 — Boundary & Edge Case Tests](#7-suite-6--boundary--edge-case-tests)
8. [Suite 7 — Performance & Stress Tests](#8-suite-7--performance--stress-tests)
9. [Suite 8 — Accessibility Tests](#9-suite-8--accessibility-tests)
10. [Suite 9 — Interruption & Lifecycle Tests](#10-suite-9--interruption--lifecycle-tests)
11. [Suite 10 — Config Screen E2E Tests (Functional vs Stub Audit)](#11-suite-10--config-screen-e2e-tests-functional-vs-stub-audit)
12. [Suite 11 — UX / Visual / Interaction Tests](#12-suite-11--ux--visual--interaction-tests)
13. [Execution Priority & CI Integration](#13-execution-priority--ci-integration)
14. [Test ID Naming Convention](#14-test-id-naming-convention)

---

## 1. Test Strategy Overview

### App Under Test

Baymax is an AI-powered Android companion with:

- **5 main screens**: Voice, Chat, Command, Swarm, Config
- **Onboarding flow**: Welcome → Provider Setup → Voice Setup → Permissions (4 steps)
- **Navigation**: Floating dock (portrait) / Side rail (landscape/tablet)
- **AI providers**: Local on-device (llama.rn), OpenRouter, OpenAI, Anthropic, Gemini, Groq, DeepSeek, Copilot, Mistral, xAI, Together, Fireworks, Perplexity, Cohere, MiniMax, Venice, Moonshot, GLM, Qwen, LM Studio
- **Local inference pipeline**: Model download → validation → llama.rn init → NanoHTTPD proxy → streaming token generation → tool calling
- **50+ device tools**: SMS (send/read), calls (place/auto-reply), location, browser, file ops (list/delete/read/write), calculator, clipboard, screenshot, OCR, image analysis, email compose, volume/brightness, vibrate, wifi, bluetooth, calendar, geofence, cron jobs, app launch/uninstall, system info, battery, storage, network, contacts, screen rotation, music control, RSS reader, social sharing, document picker
- **Voice pipeline**: Always-on mic → STT (Deepgram cloud / Android native / local Whisper) → Agent → TTS (Deepgram / Android native / local Sherpa-ONNX) → auto-resume listening
- **5-tier memory system**: Working memory (in-session context), Short-term (24h TTL, Room DB), Long-term (permanent, promoted from short-term), Episodic (session summaries), Semantic (TF-IDF embeddings + cosine similarity search)
- **Memory lifecycle**: Auto-promotion (access count ≥ 3 or importance ≥ 0.7), consolidation (every 6h via WorkManager), context compaction (summarize at 80% usage), importance decay (7d inactivity), deduplication, self-learning (mistake journal, skill cache, preference tracker, knowledge base)
- **Memory Screen**: Browse all memories, search (semantic), filter by category (core/daily/conversation), delete individual memories, entry count
- **Command Center**: Active tasks (running/pending/done/failed with progress), Scheduled jobs (cron with toggle/enable), Triggers (event/condition/schedule/webhook/location with toggle), Memory stats (working tokens, short-term facts, long-term facts, episodic memories, clear working memory), Recent sessions (expandable summaries)
- **Proactive engine**: TriggerManager (SMS, call, calendar, battery, network, screen, location sources), ProactiveEngine (event-based and condition-based evaluation), EventReactor, MorningBriefingWorker (daily at 07:30), DailySummaryWorker (daily at 21:00), quiet hours, geofence transitions, notification deduplication, smart timing
- **World Wide Swarm (WWS)**: SwarmIdentity (keypair + reputation tier: new/trusted/veteran/elite), SwarmConnectorClient (HTTP registration), WWSJsonRpcClient (JSON-RPC stream), Peer discovery (mDNS + connector), Task lifecycle (offer → accept/reject → in_progress → completed/failed), Message types (chat, task_offer, holon_invite, reputation_update), HolonParticipant (collective task execution), ReputationTracker, auto-connect on mount, 5s status polling, 3s feed polling
- **Integrations**: Telegram (bot token), Discord, Slack, WhatsApp, device pairing (QR code + pairing code), Google, Composio
- **Channels**: Telegram, Discord, Slack, WhatsApp, Signal, Matrix, SMS, Email — each with ChannelHub routing and ChannelFormatter
- **Security layer**: Require approval for high-risk actions, incoming call/SMS hooks, direct execution toggle, always-on runtime, tool audit log, tool rate limiter, tool permissions
- **Config sections**: "How BAYMAX Thinks" (provider, model, API key, temperature, context length), "How BAYMAX Sees" (vision model), "How BAYMAX Speaks & Listens" (STT/TTS engine, voice model), "How BAYMAX Connects" (channels, pairing), "What BAYMAX Can Do" (tool toggles), "What BAYMAX Remembers" (memory config), "How BAYMAX Acts on Her Own" (proactive rules, quiet hours, triggers), "Local Intelligence" (on-device model), "Permissions"

### Test Pyramid (UI Level)

| Suite | Count | Run Frequency | Max Duration | Purpose |
|---|---|---|---|---|
| Smoke | ~30 | Every build / PR | < 3 min | App alive? Core paths reachable? |
| Happy Path | ~55 | Every PR merge | < 10 min | Golden flows work end-to-end? |
| E2E | ~100 | Nightly / Release | < 35 min | Cross-feature integration correct? |
| Regression | ~45 | Release candidate | < 20 min | Known bugs stay fixed? |
| Negative | ~40 | Weekly / Release | < 15 min | Error states handled gracefully? |
| Boundary | ~30 | Weekly / Release | < 12 min | Edge cases don't crash? |
| Performance | ~20 | Weekly | < 15 min | Responsiveness under load? |
| Accessibility | ~15 | Release | < 5 min | UI elements discoverable? |
| Lifecycle | ~20 | Release | < 10 min | App survives OS interruptions? |

---

## 2. Suite 1 — Smoke Tests

> **Goal**: Verify the app launches, renders all major screens, and core interactions are possible.  
> **When to run**: Every build, every PR, pre-merge gate.  
> **Fail = block release**.

### S1.1 — App Launch & Loading

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| SMK-001 | Cold start launch | Install fresh → Launch app | App opens within 5s, loading spinner visible, then onboarding or main screen appears |
| SMK-002 | Splash screen renders | Launch app | Gradient background (spaceBlack → midnightBlue) with cyan loading indicator |
| SMK-003 | Onboarding gate (fresh install) | Fresh install → Launch | Onboarding screen appears with 4 step indicator dots |
| SMK-004 | Main screen gate (returning user) | Complete onboarding → Relaunch | Skips onboarding, shows Voice screen with floating dock |

### S1.2 — Navigation Dock

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| SMK-005 | Dock is visible | Launch app (post-onboarding) | Floating dock visible with 5 icons: 🎙 💬 ⚡ 🌐 ⚙ |
| SMK-006 | Navigate to Voice tab | Tap 🎙 dock icon | Voice screen loads with plasma orb |
| SMK-007 | Navigate to Chat tab | Tap 💬 dock icon | Chat screen loads with input bar at bottom |
| SMK-008 | Navigate to Command tab | Tap ⚡ dock icon | Command screen loads with "Command Center" header and summary bar |
| SMK-009 | Navigate to Swarm tab | Tap 🌐 dock icon | Swarm screen loads with identity/peers/feed sections |
| SMK-010 | Navigate to Config tab | Tap ⚙ dock icon | Config screen loads with collapsible sections |
| SMK-011 | Active tab indicator | Tap each tab sequentially | Active tab shows visual highlight; previous tab de-highlights |

### S1.3 — Screen Content Renders

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| SMK-012 | Voice screen elements | Navigate to Voice | Plasma orb visible; status text visible; transcript area present |
| SMK-013 | Chat screen elements | Navigate to Chat | Message area visible; input bar with text field, send button, mic icon, image picker, camera, file picker |
| SMK-014 | Command screen sections | Navigate to Command | Header with "Command Center" title, status pill (idle/active/error), summary bar (Tasks/Scheduled/Triggers/Sessions counts), 5 collapsible sections: Active Tasks, Scheduled Jobs, Triggers, Memory Stats, Recent Sessions |
| SMK-015 | Swarm screen elements | Navigate to Swarm | Connection status badge, identity section, peers section, feed section, connect button, hub URL input |
| SMK-016 | Config screen sections | Navigate to Config | All 9 collapsible sections visible: Thinks, Sees, Speaks & Listens, Connects, Can Do, Remembers, Acts on Her Own, Local Intelligence, Permissions |
| SMK-017 | Neural swarm background | Navigate between tabs | Swarm canvas renders behind all screens (opacity: voice=1.0, chat=0.15, command=0.08, swarm=0.05, config=0.05) |

### S1.4 — Onboarding Basics

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| SMK-018 | Welcome step renders | Fresh install → Launch | "BAYMAX" title, "Your AI companion" subtitle, 3 feature items (chat, voice, swarm), "Get Started" button |
| SMK-019 | Step indicator dots | View onboarding | 4 dots visible; first dot is active (wider, cyan colored) |
| SMK-020 | Provider setup step renders | Advance to step 2 | Provider dropdown (Local, OpenRouter, OpenAI, Anthropic, Gemini, Groq, DeepSeek), model selection, API key field, skip button |
| SMK-021 | Voice setup step renders | Advance to step 3 | STT/TTS engine options, voice model selection, skip button |
| SMK-022 | Permissions step renders | Advance to step 4 | Permission groups (Essential, Optional), grant buttons per permission, "Complete" button |

### S1.5 — Config Minimal

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| SMK-023 | Provider dropdown opens | Config → Expand "How BAYMAX Thinks" → Tap provider dropdown | List of providers appears |
| SMK-024 | API key field accepts input | Config → Tap API key field → Type text | Text appears in field; field is editable |
| SMK-025 | Config sections expand/collapse | Config → Tap each section header | Sections toggle open/closed with animation |

### S1.6 — Chat Minimal

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| SMK-026 | Chat input accepts text | Chat → Tap input → Type "hello" | Text "hello" appears in input field |
| SMK-027 | Send button state | Chat → Type text / Clear text | Send button enabled with text, disabled/hidden when empty |
| SMK-028 | Chat input bar icons | Chat → Inspect input bar | Mic icon, image picker, camera, file picker, send button all present |

### S1.7 — Command Center Minimal

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| SMK-029 | Summary bar counts | Navigate to Command | Summary bar shows counts for Tasks, Scheduled, Triggers, Sessions |
| SMK-030 | Status pill visible | Navigate to Command | Status pill shows "Idle", "Active", or "Error" with animated dot |

---

## 3. Suite 2 — Happy Path Tests

> **Goal**: Verify the golden user journeys work end-to-end under ideal conditions.  
> **When to run**: Every PR merge, pre-release.

### S2.1 — Onboarding Complete Flow

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-001 | Full onboarding — skip all optional | Welcome → Next → Skip provider → Skip voice → Grant permissions → Complete | Arrives at main Voice screen; onboarding key stored; dock visible |
| HP-002 | Onboarding — set up cloud provider | Welcome → Next → Select OpenRouter → Enter API key → Select model → Next → Skip voice → Complete | Config persisted; provider = OpenRouter on Config screen |
| HP-003 | Onboarding — set up local provider | Welcome → Next → Select Local → Select Qwen3.5-0.8B → Initiate download (or skip) → Next → Complete | Local provider selected; model choice configured |
| HP-004 | Onboarding — configure voice | Welcome → Next → Skip provider → Voice step → Select Deepgram STT → Enter Deepgram key → Next → Complete | Voice settings persisted |
| HP-005 | Onboarding — grant all permissions | Complete to Permissions step → Grant notifications → Grant mic → Grant location → etc. | All permission indicators show granted status |
| HP-006 | Onboarding persists across restart | Complete onboarding → Force-close → Relaunch | Goes directly to main screen, no onboarding |
| HP-007 | Onboarding — OAuth provider login | Welcome → Next → Select OpenAI → Tap "Sign in with ChatGPT subscription" → OAuth flow | OAuth token obtained; provider configured |

### S2.2 — Chat Happy Path

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-008 | Send message and receive response | Configure provider → Chat → Type "What is 2+2?" → Send | User bubble appears; thinking dots animation; assistant bubble streams in |
| HP-009 | Multiple message conversation | Send 3 messages in sequence | All 6 bubbles (3 user + 3 assistant) visible in scroll; order preserved |
| HP-010 | Chat persists across tab switch | Send message → Switch to Config → Switch back to Chat | Previous messages still visible |
| HP-011 | Chat persists across restart | Send message → Force-close → Relaunch → Chat | Previous messages restored from AsyncStorage |
| HP-012 | Chat input clear after send | Type message → Tap send | Input field clears; message appears in chat |
| HP-013 | Streaming response display | Send message to configured provider | Response streams token-by-token; bubble grows as content arrives |
| HP-014 | Thinking indicator during processing | Send message | ThinkingIndicator with 3 animated dots appears before response starts |
| HP-015 | Stop button during generation | Send message → While streaming, tap stop | stopAgent() called; generation stops; partial response preserved |
| HP-016 | Attach image to message | Chat → Tap image picker → Select image → Type text → Send | Image thumbnail in attachment strip above input; message sent with image context |
| HP-017 | Take photo attachment | Chat → Tap camera icon → Take photo → Send | Photo thumbnail appears; message sent with photo |
| HP-018 | Attach file | Chat → Tap file picker → Select document → Send | File referenced in message |
| HP-019 | Remove image attachment | Attach image → Tap X on thumbnail → Send text only | Thumbnail removed; message sent without image |
| HP-020 | Copy message text | Long-press on assistant message bubble | Copy action available; text copied to clipboard |
| HP-021 | Chat auto-expand input | Type multi-line message (5+ lines) | Input field expands up to MAX_INPUT_HEIGHT (120px), then scrolls internally |

### S2.3 — Voice Happy Path

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-022 | Voice screen shows idle state | Navigate to Voice (mic not yet started) | Plasma orb in idle animation; phase = "init" |
| HP-023 | Mic activates on screen focus | Navigate to Voice with mic permission granted | Phase transitions to "listening"; orb animates; voice amplitude tracking starts |
| HP-024 | Voice live transcript | Speak into mic while on Voice screen | liveTranscript updates in real-time as STT processes audio |
| HP-025 | Voice → Agent → TTS cycle | Speak a question → Wait for processing → TTS plays | Phase transitions: listening → processing → speaking → listening. finalTranscript set, agentResponse set, streamingResponse shows token-by-token |
| HP-026 | Voice response shows in transcript | Complete voice cycle | agentResponse text visible in transcript area |
| HP-027 | Voice messages sync to Chat | Complete voice interaction → Navigate to Chat | Voice conversation messages appear in Chat history (appendChatMessages) |
| HP-028 | Voice auto-resume after TTS | Complete TTS playback | Phase returns to "listening" automatically; mic reactivates |
| HP-029 | STT engine selection — Android native | Config → Set STT to Android native → Voice → Speak | Android native STT processes speech |
| HP-030 | STT engine selection — Deepgram | Config → Set STT to Deepgram + API key → Voice → Speak | Deepgram cloud STT processes speech |

### S2.4 — Config Happy Path

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-031 | Switch provider | Config → "How BAYMAX Thinks" → Change provider dropdown | Provider changes; endpoint field updates; model dropdown options change |
| HP-032 | Set API key | Config → Enter API key | Key persisted in SecurePrefs; masked display |
| HP-033 | Select model from dropdown | Config → Open model dropdown → Pick model | Model selection persisted |
| HP-034 | Fetch models from provider API | Config → Select OpenRouter → Open model dropdown | Model list populated from remote API (getProviderModels) |
| HP-035 | Config persists across restart | Change provider + key → Force-close → Relaunch → Config | Previous values still set |
| HP-036 | Adjust temperature slider | Config → "How BAYMAX Thinks" → Move temperature slider | Value changes and persists |
| HP-037 | Set context length | Config → "How BAYMAX Thinks" → Change context length | Value persists; affects working memory max tokens |
| HP-038 | Configure vision model | Config → "How BAYMAX Sees" → Select vision model | Vision model persisted |
| HP-039 | Configure TTS engine | Config → "How BAYMAX Speaks & Listens" → Select TTS engine | TTS engine persisted |
| HP-040 | Configure STT engine | Config → "How BAYMAX Speaks & Listens" → Select STT engine | STT engine persisted |
| HP-041 | Toggle tool on/off | Config → "What BAYMAX Can Do" → Toggle a tool switch | Tool state changes; persisted via saveAgentConfig |
| HP-042 | Configure memory settings | Config → "What BAYMAX Remembers" → Adjust memory settings | Memory config saved via saveMemoryConfig |
| HP-043 | Configure quiet hours | Config → "How BAYMAX Acts on Her Own" → Set quiet hours start/end | Quiet hours persisted; proactive notifications suppressed during window |
| HP-044 | Configure Telegram channel | Config → "How BAYMAX Connects" → Enter Telegram bot token → Enable | Telegram channel active; status shows connected |
| HP-045 | Set platform URL | Config → "How BAYMAX Thinks" → Enter platform URL | platformUrl saved; used for memory API calls |

### S2.5 — Command Center Happy Path

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-046 | Active tasks empty state | Navigate to Command → Expand "Active Tasks" | Shows "No active tasks" with icon, title, subtitle, testID="tasks-empty-state" |
| HP-047 | Scheduled jobs empty state | Command → Expand "Scheduled Jobs" | Shows "No scheduled jobs" with "Create recurring actions like..." subtitle, testID="schedules-empty-state" |
| HP-048 | Triggers empty state | Command → Expand "Triggers" | Shows "No triggers configured" with "Set up event-based actions like..." subtitle, testID="triggers-empty-state" |
| HP-049 | Memory stats panel | Command → Expand "Memory Stats" | Working Memory card with token count, progress bar, percentage. Fact counts: Short-term, Long-term, Episodic. "Clear Working Memory" button. testID="memory-stats-panel" |
| HP-050 | Memory stats working memory progress | After some chat → Command → Memory Stats | Working tokens > 0; progress bar reflects usage; color changes (cyan < 50%, warning 50-80%, error > 80%) |
| HP-051 | Clear working memory | Command → Memory Stats → "Clear Working Memory" → Confirm alert | Alert appears with Cancel/Clear. Clear resets working tokens to 0 |
| HP-052 | Recent sessions display | Have prior conversations → Command → Expand "Recent Sessions" | Session cards show title, date (Today/Yesterday/date), message count, summary preview |
| HP-053 | Expand session summary | Command → Recent Sessions → Tap session card | Card expands to show full summary, relative time, message count. Tap again to collapse |
| HP-054 | Pull-to-refresh Command | Command → Pull down | RefreshControl appears (cyan spinner); all sections reload from native bridges (getActiveTasks, getMemoryStats, getSessionHistory, getTriggers, getScheduledJobs) |
| HP-055 | Summary bar updates | Interact to create tasks/jobs/triggers → Command | Summary bar counts reflect actual data |

### S2.6 — Scheduled Jobs & Cron

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-056 | Create cron job via chat | Chat → "Set a reminder every 30 minutes to drink water" | Agent calls cron_job tool with action=create, interval_minutes=30, task_type=reminder. Confirmation in response |
| HP-057 | Cron job appears on Command | After creating cron job → Command → Scheduled Jobs | Job card visible with name, cron expression/interval, next run time, enabled toggle |
| HP-058 | Toggle scheduled job on/off | Command → Scheduled Jobs → Tap toggle on a job | Toggle animates; job.enabled flips; visual state updates (name grays out when disabled) |
| HP-059 | Cron job type icons | Create different job types → Command | Correct icons: timer for cron_job, chatbox for auto_reply, location for geofence, calendar for default |
| HP-060 | List cron jobs via chat | Chat → "List my scheduled jobs" | Agent calls cron_job tool with action=list. Returns list of jobs with IDs, intervals, status |
| HP-061 | Cancel cron job via chat | Chat → "Cancel the water reminder" | Agent calls cron_job tool with action=cancel. Job removed from list |
| HP-062 | Minimum interval enforcement | Chat → "Set a reminder every 5 minutes" | Agent creates with interval_minutes ≥ 15 (Android minimum) or reports minimum |

### S2.7 — Triggers & Proactive Engine

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-063 | View trigger card details | Have triggers configured → Command → Triggers | Trigger cards show: name, type badge (Event/Condition/Schedule/Webhook/Location with colored icon), enabled toggle, last fired time or "Ready — waiting for trigger", description, action label |
| HP-064 | Toggle trigger on/off | Command → Triggers → Tap toggle | Trigger enabled state flips; visual update (name grays when disabled) |
| HP-065 | Trigger type badges | View various trigger types | Correct colors: event=cyan, condition=warning, schedule=violet, webhook=rose, location=green |
| HP-066 | Configure battery low trigger | Config → "How BAYMAX Acts on Her Own" → Triggers → Enable battery trigger | Battery trigger appears in Command → Triggers with type "condition" |
| HP-067 | Configure incoming call hook | Config → Security/Proactive → Enable incoming call hooks | Call hook registered via TriggerManager; incoming calls trigger agent |
| HP-068 | Configure incoming SMS hook | Config → Security/Proactive → Enable incoming SMS hooks | SMS hook registered; incoming SMS triggers agent |
| HP-069 | Geofence trigger setup via chat | Chat → "Alert me when I arrive at [lat, lon]" | Agent calls geofence tool with action=create, coordinates, radius. Geofence registered |
| HP-070 | List geofences via chat | Chat → "List my geofence alerts" | Agent calls geofence tool with action=list. Returns active geofences |
| HP-071 | Remove geofence via chat | Chat → "Remove the office geofence" | Agent calls geofence tool with action=remove. Geofence deleted |
| HP-072 | Morning briefing configuration | Config → Proactive → Set morning briefing time | MorningBriefingWorker scheduled at configured time |
| HP-073 | Daily summary configuration | Config → Proactive → Set daily summary time | DailySummaryWorker scheduled at configured time |

### S2.8 — Active Tasks & Long-Running Operations

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-074 | Task card displays correctly | Trigger a long-running tool → Command → Active Tasks | Task card shows: title, status badge (Running with pulsing dot / Pending / Done / Failed), progress bar with percentage, elapsed time |
| HP-075 | Task progress updates | Long-running task → Command → Active Tasks | Progress bar fills; percentage increases; elapsed time updates |
| HP-076 | Task status transitions | Create task → Observe lifecycle | Status pill: pending (amber) → running (cyan with pulse) → done (green) or failed (red) |
| HP-077 | Multiple simultaneous tasks | Trigger several operations → Command | Multiple task cards visible; each with independent progress |
| HP-078 | Failed task display | Trigger operation that fails → Command | Task card shows "Failed" badge (red), error detail text |

### S2.9 — Swarm & WWS Happy Path

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-079 | Auto-generate identity on mount | Navigate to Swarm (first time) | Identity auto-generated; identity card shows displayName, publicKeyFingerprint (truncated 8...8), reputation tier "NEW" with leaf icon |
| HP-080 | Identity card details | Swarm → View identity card | Name, fingerprint, reputation tier badge (NEW/TRUSTED/VETERAN/ELITE with distinct colors), reputation score |
| HP-081 | Edit agent name | Swarm → Tap edit name → Type new name → Save | updateAgentName called; identity card updates; name reflected in swarm network |
| HP-082 | Copy fingerprint | Swarm → Tap fingerprint | Alert displays full publicKeyFingerprint |
| HP-083 | Swarm hub URL input | Swarm → Type custom hub URL in connector URL field | URL updates; used for next connect attempt |
| HP-084 | Connect to swarm hub | Swarm → Tap Connect button | connectLoading shows spinner; SwarmManager.connect(url) called; status changes to "connected" with green indicator |
| HP-085 | Disconnect from swarm | Connected → Tap Disconnect | SwarmManager.disconnect() called; status changes to "disconnected" |
| HP-086 | Auto-connect on mount | Swarm screen mounts (with identity, disconnected) | Auto-connect attempt to connectorUrl; status updates accordingly |
| HP-087 | Peers list with data | Connected to swarm with peers → Swarm → Peers | Peer rows showing: online dot (green=online, gray=offline), name, reputation score with star icon, capability badges (up to 3 + "+N more"), last seen time |
| HP-088 | Peers empty state | Connected with no peers → Swarm → Peers | Empty state message |
| HP-089 | Swarm feed messages | Connected → Receive messages → Swarm → Feed | Message rows showing: type icon + badge (Chat/Task/Holon/Rep with distinct colors), sender name, content (3-line max), timestamp. Auto-scrolls to bottom |
| HP-090 | Swarm feed capped at 200 | Receive 250+ messages → Feed | Only latest 200 messages retained |
| HP-091 | Accept pending task | Receive task offer → Swarm → Tasks → Accept | acceptTask(id) called; task moves to in_progress; progress bar appears |
| HP-092 | Reject pending task | Receive task offer → Swarm → Tasks → Reject | rejectTask(id) called; task removed from list |
| HP-093 | Task progress in swarm | Accept task → Observe | Progress bar fills; percentage shown; time remaining countdown |
| HP-094 | Swarm stats panel | Connected + active → Swarm → Stats | StatBoxes showing: Tasks Completed, Tasks Failed, Messages Sent, Messages Received, Holon Participations, Total Uptime |
| HP-095 | Pull-to-refresh Swarm | Swarm → Pull down | RefreshControl; fetchAll() called (status, identity, messages, peers, stats, tasks) |
| HP-096 | Connection status badge states | Observe various states | Connected=green "online", Connecting=amber "warning", Disconnected=gray "offline", Error=red "error" |
| HP-097 | Status polling | Stay connected for 15s | Status/peers/stats/tasks auto-refresh every 5s; feed every 3s |
| HP-098 | Swarm task timeout | Accept task that exceeds deadline | Task fails with timeout; reported via SwarmTaskExecutor |

### S2.10 — Memory System Happy Path

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-099 | Store memory via chat | Chat → "Remember that my favorite color is blue" | Agent stores fact via MemoryManager.addShortTermFact or addFact; confirmation response |
| HP-100 | Recall memory via chat | After storing → "What is my favorite color?" | Agent recalls via semantic search; returns "blue" |
| HP-101 | Memory Screen — browse all | Navigate to Memory Screen | "Memory Store" header, entry count badge, search input (testID="memory-search"), category filter chips (All/core/daily/conversation), memory cards listing all stored memories |
| HP-102 | Memory Screen — card details | View memory card | Category badge (colored), key text (bodyMedium), content text (body, 3-line truncated), timestamp (muted, 11px), delete button (trash icon in panel bg) |
| HP-103 | Memory Screen — search | Memory Screen → Type query in search field | recallMemories() called with query; results ranked by relevance score (shown as "X% match" next to category badge) |
| HP-104 | Memory Screen — category filter | Memory Screen → Tap "core" chip | Filter active (chip highlighted with category color bg); only core-category memories shown |
| HP-105 | Memory Screen — switch between filters | Tap "All" → "core" → "daily" → "conversation" → "All" | Each tap reloads with correct category filter; "All" shows everything |
| HP-106 | Memory Screen — delete memory | Tap trash icon on memory card → Alert "Delete Memory [key]?" → Tap "Delete" | forgetMemory() called; card removed from list; count decremented; activity logged ("Memory deleted") |
| HP-107 | Memory Screen — cancel delete | Tap trash icon → Alert → Tap "Cancel" | Memory not deleted; card still visible |
| HP-108 | Memory Screen — empty state (no memories) | No memories stored → Memory Screen | Cube icon (48px, muted) + "No memories stored yet." + "Chat with the agent to store memories." hint |
| HP-109 | Memory Screen — empty search results | Search for non-existent term "xyznonexistent" | "No memories match your search." message |
| HP-110 | Memory Screen — verify content matches chat | Chat → "Remember my meeting is at 3pm" → Memory Screen | Card appears with key related to "meeting", content contains "3pm", category assigned |
| HP-111 | Memory Screen — verify multi-fact accuracy | Store 5 distinct facts via chat → Memory Screen | All 5 facts visible as separate cards; each with correct key/content; count = 5+ |
| HP-112 | Memory Screen — search relevance ranking | Store "I like pizza", "My dog is named Rex", "I work at Google" → Search "food" | "I like pizza" appears first or with highest score; others may appear with lower scores or not at all |
| HP-113 | Memory Screen — content truncation visible | Store a very long memory (500+ chars) → Memory Screen | Content truncated to 3 lines (numberOfLines={3}); ellipsis visible; full content NOT viewable (⚠️ known limitation — no expand/detail view) |
| HP-114 | Memory Screen — auto-refresh on focus | Chat → Store memory → Switch to Memory Screen | useFocusEffect triggers loadMemories(); new memory appears without manual refresh |
| HP-115 | Short-term to long-term promotion | Store fact → Access it 3+ times via chat | Fact promoted from short-term to long-term (visible in Command → Memory Stats: long-term count increases) |
| HP-116 | Episodic memory creation | Have a chat session → End session | Session summary created in episodic tier (visible in Command → Memory Stats: episodic count) |
| HP-117 | Memory persists across restart | Store memory → Force-close → Relaunch → Memory Screen | Memory still present (Room database persistence) |
| HP-118 | Semantic search via chat | Store 5 diverse facts → "What do you know about my work?" | Agent uses semantic similarity (TF-IDF + cosine) to find relevant facts |
| HP-119 | Context compaction | Chat until working memory > 80% capacity → Send another message | ContextCompactor triggers; old messages summarized; last 10 messages kept verbatim; token count drops |

#### Memory Screen Known Limitations (must test for graceful UX)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-120 | ⚠️ NO edit capability | View memory card → Look for edit button or tap content | **No edit button exists. No tap-to-edit. No inline editing.** User can only delete and re-create via chat. Verify: no crash on tap; no hidden edit flow |
| HP-121 | ⚠️ NO expand/detail view | View memory with long content → Tap card | **Content stays truncated to 3 lines.** No expand, no modal, no detail screen. Tapping card body does nothing. Verify: no navigation, no crash |
| HP-122 | ⚠️ NO manual add | View Memory Screen → Look for "Add" / "+" button | **No manual memory creation from UI.** Only way to add is via chat ("Remember..."). Verify: no hidden add flow |
| HP-123 | ⚠️ Category is read-only | View memory card category badge | **Cannot change category from UI.** Category assigned by agent during storage. Verify: badge is not tappable for editing |

### S2.11 — Local Inference Happy Path

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-113 | Select local provider in onboarding | Onboarding → Provider step → Select "Local (on-device)" | Local provider option shown with known models (Qwen3.5-0.8B, Qwen3.5-2B) |
| HP-114 | Download local model | Config → Local provider → Select Qwen3.5-0.8B → Download | Download progress shown; model validated after completion (validateTextModel) |
| HP-115 | Browse/pick custom model file | Config → Local → Select "Browse device storage" → DocumentPicker | File picker opens; selected .gguf file copied to app dir (resolvePickedModelPath); validated |
| HP-116 | Local model validation | After download → Automatic validation | validateTextModel called; result shown (pass/fail) |
| HP-117 | Start local LLM server | Config local model → Chat → Send message | startLocalLlmServer called with config (modelPath, gpuLayers, cpuThreads, contextLength, thinkingMode); llama.rn context initialized; NanoHTTPD server starts on port 8888 |
| HP-118 | Local inference streaming chat | Local model loaded → Chat → "Hello" | llamaContext.completion called with jinja=true; tokens stream via callback → LocalLlmServer.emitStreamToken → UI bubble updates token-by-token |
| HP-119 | Local inference tool calling | Local model loaded → Chat → "What is 2+2?" | Model generates tool_calls; tool executed; result fed back to model; final response shown |
| HP-120 | Local model persists | Download model → Force-close → Relaunch → Config | Model shown as downloaded (checkModelExists); no re-download needed |
| HP-121 | Local Whisper STT download | Config → "Speaks & Listens" → Select local Whisper STT → Download model | Whisper model downloaded (downloadWhisperModel); validated (validateSttModel) |
| HP-122 | Local Whisper STT in voice | Whisper model ready → Voice → Speak | On-device Whisper transcribes speech; no network call |
| HP-123 | Local TTS model | Config → TTS → Select local TTS → Download | TTS model downloaded (downloadTTSModel); validated (validateTtsModel) |
| HP-124 | GPU layers configuration | Config → Local Intelligence → Adjust GPU layers slider | gpuLayers saved; affects model loading (n_gpu_layers) |
| HP-125 | CPU threads configuration | Config → Local Intelligence → Adjust CPU threads | cpuThreads saved; affects inference (n_threads) |
| HP-126 | Local inference no network | Enable airplane mode → Local model loaded → Chat → Send | Response generated purely on-device; no network error |

### S2.12 — Integrations & Channels

> Note: Integrations are managed in TWO places:  
> 1. **IntegrationsScreen** (dedicated screen, accessed from navigation or sidebar) — manages Telegram, Discord, Slack, WhatsApp, Composio, Google as IntegrationCards with autosave  
> 2. **ConfigScreen → "How BAYMAX Connects"** — manages Telegram, Discord, Slack, Email, WhatsApp, Signal, Matrix, SMS as channel tiles with Test/Save buttons  
> Both write to the same underlying config (IntegrationsConfig + ChannelsConfig).

#### S2.12.1 — IntegrationsScreen (Dedicated)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-127 | IntegrationsScreen renders | Navigate to IntegrationsScreen | Header "Integrations", subtitle, save status ("Autosave enabled"), 5 IntegrationCards: Telegram, Discord, Slack, WhatsApp, Composio. (Google visible in sidebar layout only) |
| HP-128 | IntegrationCard expand/collapse | Tap card header | Expanded: shows config fields + setup guide steps. Collapsed: shows "Disabled" text or fields only if enabled |
| HP-129 | Enable integration via toggle | Telegram card → Toggle ON | Card expands; checkmark-circle icon appears next to name; fields shown |
| HP-130 | Disable integration | Telegram card → Toggle OFF | Card shows "Disabled" text; fields hidden |
| HP-131 | Setup guide visibility | Enable Telegram → Expand card | Setup guide section: "Setup guide" label + 4 instruction steps as muted bullet text |
| HP-132 | Autosave on change | Change any field → Wait 300ms | saveIntegrationsConfig called; applyRuntimeSupervisorConfig("integrations_saved"); activity logged; saveStatus = "Saved locally" |
| HP-133 | Config persists across restart | Set Telegram token → Force-close → Relaunch → IntegrationsScreen | Token still present; enabled state preserved |

#### S2.12.2 — Telegram Integration (Full Flow)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-134 | Telegram — enter bot token | IntegrationsScreen → Telegram → Enable → Enter bot token in SecretField | Token stored; secureTextEntry masks input |
| HP-135 | Telegram — detect chat ID | Enter bot token → Send /start to bot → Tap "Detect chat from Telegram updates" | telegramLookupBusy spinner; getUpdates API called; chat ID extracted from latest message; form updated with detected chatId; status text: "Detected chat ID: [id]" |
| HP-136 | Telegram — detect no messages yet | Enter token → Tap Detect (no messages sent to bot yet) | Status: "No chat found yet. Send any message to your bot and try again." |
| HP-137 | Telegram — detect invalid token | Enter invalid token → Tap Detect | Status: "Telegram API request failed: [description]" |
| HP-138 | Telegram — detect without token | Clear token → Tap Detect | Status: "Paste Bot token first." |
| HP-139 | Telegram — manual chat ID entry | Enter chat ID manually in Chat ID field (numeric keyboard) | Chat ID stored; used for sending |
| HP-140 | Telegram — device pairing code | Telegram card expanded → Device Pairing section | Pairing code displayed (large, 28px, letter-spacing 8); "New Code" button |
| HP-141 | Telegram — generate new pairing code | Tap "New Code" | generateNewPairingCode() called; new code displayed; old code replaced |
| HP-142 | Telegram — paired devices list | After pairing via bot → View paired devices | Paired devices shown: "{senderName} (ID: {senderId})" with "Revoke" link (red text) |
| HP-143 | Telegram — revoke pairing | Tap "Revoke" on a paired device | revokePairing(channelId, senderId) called; device removed; list refreshed via getPairedDevices() |
| HP-144 | Telegram — activity logging | Detect chat ID successfully | Activity logged: kind="action", source="integrations", title="Telegram chat ID detected", detail="chat_id=[id]" |

#### S2.12.3 — Discord Integration

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-145 | Discord — enter bot token | IntegrationsScreen → Discord → Enable → Enter token in SecretField | Token stored; secureTextEntry masks it |
| HP-146 | Discord — setup guide | Expand Discord card | 4 setup steps visible (Developer Portal, Message Content intent, etc.) |

#### S2.12.4 — Slack Integration

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-147 | Slack — enter bot token | IntegrationsScreen → Slack → Enable → Enter token | Token stored |
| HP-148 | Slack — setup guide | Expand Slack card | 4 setup steps visible (Create Slack app, Bot token scopes, etc.) |

#### S2.12.5 — WhatsApp Integration

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-149 | WhatsApp — enter access token | IntegrationsScreen → WhatsApp → Enable → Enter token | Token stored |
| HP-150 | WhatsApp — setup guide | Expand WhatsApp card | 4 setup steps visible (Meta app, webhook, etc.) |

#### S2.12.6 — Composio Integration

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-151 | Composio — enter API key | IntegrationsScreen → Composio → Enable → Enter key | Key stored |
| HP-152 | Composio — setup guide | Expand Composio card | 4 setup steps visible (composio.dev, API key, SaaS tools, etc.) |
| HP-153 | Composio — key passed to agent | Enable Composio + key → Config → startAgent | composioApiKey passed in agentConfig to native BaymaxAgentModule |

#### S2.12.7 — Google Integration

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-154 | Google — visible in sidebar | Open IntegrationsScreen on tablet/landscape | Google tile visible in grid alongside other integrations |
| HP-155 | Google — sign-in button (⚠️ TODO) | Sidebar → Google tile → Tap → Sheet → "Sign in with Google" | Button present; onPress sets googleEnabled=true but OAuth NOT actually implemented (TODO comment in code). Verify: no crash; toggle flips |
| HP-156 | Google — setup guide | Open Google sheet | 4 steps: OAuth, Gmail/Calendar/Drive/Photos access, revoke info |

#### S2.12.8 — ConfigScreen Channels ("How BAYMAX Connects")

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-157 | Channel tiles grid | Config → "How BAYMAX Connects" | 8 channel tiles: Telegram (✈️), Discord (🎮), Slack (💼), Email (✉️), WhatsApp (💬), Signal (🔒), Matrix (🌐), SMS (📱). Each with emoji, name, status dot, toggle, expand chevron |
| HP-158 | Channel tile expand | Tap a channel tile | Expands: shows setup instructions + config fields + Test button + Save button |
| HP-159 | Channel tile status dot | View tile | Connected=green, Error=red, Disabled=gray dot |
| HP-160 | Telegram channel — full pairing flow (Config) | Config → Telegram → Enter token → "Pair Telegram Bot" → Send /start → Chat ID detected | Status: idle → validating (spinner) → waiting (bot verified + "Send /start" + Open @bot link) → found (🎉 + chat ID) or error (❌) |
| HP-161 | Telegram channel — device pairing (Config) | Config → Telegram → Device Pairing section | Pairing code (28px mono, cyan), "New Code" button, paired accounts list with Revoke |
| HP-162 | Telegram channel — Test button | Config → Telegram → Fill token + chat ID → "Test" | Real API call: POST to api.telegram.org/bot[token]/sendMessage; success → "Test message sent to your Telegram!" alert + status=connected; failure → error alert + status=error |
| HP-163 | Discord channel — Test button | Config → Discord → Fill webhook URL → "Test" | Real webhook POST; success → "Test message sent to discord!" alert; failure → HTTP status error |
| HP-164 | Slack channel — Test button | Config → Slack → Fill webhook URL → "Test" | Real webhook POST; success → "Test message sent to slack!" alert |
| HP-165 | Email channel fields | Config → Email → Expand | Single field: "Recipient" with placeholder "user@example.com" |
| HP-166 | WhatsApp channel fields | Config → WhatsApp → Expand | 3 fields: Phone Number ID, Access Token (secure), Recipient |
| HP-167 | Signal channel fields | Config → Signal → Expand | 3 fields: API URL, Sender Number, Recipient |
| HP-168 | Matrix channel fields | Config → Matrix → Expand | 3 fields: Homeserver URL, Access Token (secure), Room ID |
| HP-169 | SMS channel fields | Config → SMS → Expand | Single field: "Recipient Phone" with placeholder "+1234567890" |
| HP-170 | Channel Save button | Config → Fill channel fields → "Save" | saveChannels() called; all channels persisted |
| HP-171 | Channel Test — missing fields | Config → Enable channel → Leave fields empty → "Test" | Alert: "Missing fields" or "Incomplete" + "Please fill in all fields" |
| HP-172 | Channel Test — disabled channel | Config → Disable channel → "Test" button | Test button disabled when channel not enabled + fields incomplete |

#### S2.12.9 — Sidebar/Tablet Layout

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| HP-173 | IntegrationsScreen sidebar layout | Rotate to landscape / open on tablet | Grid layout: FlatList with numColumns (2-4 based on width); tiles are square (tileSize); tap opens bottom sheet Modal |
| HP-174 | Sidebar bottom sheet | Tap integration tile in sidebar | Modal slides up: title + enable toggle + close button; scrollable config fields; setup guide |
| HP-175 | Sidebar tile visual states | View tiles in sidebar | Enabled: secondary border + glass bg + checkmark-circle (green). Disabled: subtle border + raised bg + radio-button-off (muted) |

---

## 4. Suite 3 — End-to-End (E2E) Tests

> **Goal**: Verify cross-feature workflows that span multiple screens and subsystems.  
> **When to run**: Nightly builds, release candidates.

### S3.1 — Onboarding → First Chat

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-001 | Fresh install to first AI response | Install → Onboarding (set OpenRouter + key) → Chat → "Hello" → Receive response | Complete flow from zero to working AI conversation |
| E2E-002 | Fresh install to voice interaction | Install → Onboarding (set provider + enable voice) → Voice → Speak → Get response | Complete flow from zero to voice-driven AI |
| E2E-003 | Onboarding → Config validation | Complete onboarding with provider → Config tab | Config shows the provider/key/model set during onboarding |
| E2E-004 | Fresh install to local inference | Install → Onboarding → Select Local → Download model → Chat → Send | On-device AI response without any cloud API |

### S3.2 — Provider Management

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-005 | Hot-swap provider mid-session | Chat with OpenAI → Config → Switch to Anthropic + key → Chat → Send | Response comes from Anthropic; no crash; session continues |
| E2E-006 | Switch cloud to local | Chat with cloud → Config → Switch to Local → Wait for model load → Chat → Send | Response from local model; latency difference visible |
| E2E-007 | Switch local to cloud | Chat with local → Config → Switch to OpenRouter → Chat → Send | Response from cloud; no crash |
| E2E-008 | Provider failover | Config → Set invalid endpoint → Chat → Send → See error → Config → Fix → Chat → Send | First: error message. Second: success |
| E2E-009 | Provider with custom endpoint | Config → Select "LM Studio" → Set custom URL http://10.0.2.2:1234/v1 → Chat → Send | Uses custom endpoint for inference |

### S3.3 — Chat + Tool Execution (all major tools)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-010 | Calculator tool | Chat → "What is 347 * 29?" | Agent calls calculator; CollapsibleToolGroup shows tool name + params + result; correct answer |
| E2E-011 | Battery status tool | Chat → "What's my battery level?" | Agent calls battery_status tool; battery percentage in response |
| E2E-012 | Date/time tool | Chat → "What time is it?" | Agent calls date_time tool; current time in response |
| E2E-013 | System info tool | Chat → "Tell me about this device" | Agent calls system_info tool; device model/OS/RAM in response |
| E2E-014 | List apps tool | Chat → "What apps are installed?" | Agent calls list_apps tool; app list in response |
| E2E-015 | Web search tool | Chat → "Search for latest AI news" | Agent calls web_search tool; search results in response |
| E2E-016 | Web fetch tool | Chat → "Fetch example.com" | Agent calls web_fetch tool; page content in response |
| E2E-017 | Location tool | Chat → "Where am I?" (with permission) | Agent calls location tool; coordinates/address in response |
| E2E-018 | Screenshot tool | Chat → "Take a screenshot" | Agent calls screenshot tool; confirmation |
| E2E-019 | Clipboard tool | Chat → "What's in my clipboard?" | Agent calls clipboard tool; clipboard content |
| E2E-020 | Volume control tool | Chat → "Set volume to 50%" | Agent calls volume_control tool; confirmation |
| E2E-021 | Brightness tool | Chat → "Set brightness to max" | Agent calls brightness tool; confirmation |
| E2E-022 | Network info tool | Chat → "What network am I on?" | Agent calls network_info tool; WiFi/cellular info |
| E2E-023 | Storage info tool | Chat → "How much storage?" | Agent calls storage_info tool; storage stats |
| E2E-024 | Vibrate tool | Chat → "Vibrate the phone" | Agent calls vibrate tool; device vibrates |
| E2E-025 | WiFi tool | Chat → "What WiFi am I connected to?" | Agent calls wifi tool; SSID/info |
| E2E-026 | Bluetooth tool | Chat → "List bluetooth devices" | Agent calls bluetooth tool; device list |
| E2E-027 | Launch app tool | Chat → "Open the calculator app" | Agent calls launch_app tool; app launches via intent |
| E2E-028 | File list tool | Chat → "List files in Downloads" | Agent calls list_files tool; file listing |
| E2E-029 | Image analyze tool | Attach image → Chat → "What's in this image?" | Agent calls image_analyze tool with vision model; description |
| E2E-030 | OCR tool | Chat → "Read text from screenshot" | Agent calls OCR tool; extracted text |
| E2E-031 | Contacts tool | Chat → "Show my contacts" (with permission) | Agent calls get_contacts tool; contact list |
| E2E-032 | Email compose tool | Chat → "Compose email to test@example.com about meeting" | Agent calls email_compose tool; email draft created |
| E2E-033 | SMS send tool | Chat → "Send SMS to +1234567890: Hello" (with permission) | Agent calls send_sms tool; message sent |
| E2E-034 | Read SMS tool | Chat → "Read my recent messages" (with permission) | Agent calls read_sms tool; recent SMS listed |
| E2E-035 | Place call tool | Chat → "Call +1234567890" (with permission) | Agent calls place_call tool; dialer opens |
| E2E-036 | Set timer tool | Chat → "Set a 5-minute timer" | Agent calls set_timer tool; timer confirmation |
| E2E-037 | Package info tool | Chat → "Info about com.example.app" | Agent calls package_info tool; app details |
| E2E-038 | Screen rotation tool | Chat → "Lock screen to landscape" | Agent calls screen_rotation tool; rotation locked |
| E2E-039 | Music control tool | Chat → "Pause the music" | Agent calls music_control tool; media control sent |
| E2E-040 | RSS reader tool | Chat → "Read the latest from [RSS URL]" | Agent calls rss_reader tool; feed items |
| E2E-041 | Share text tool | Chat → "Share this text: Hello world" | Agent calls share_text tool; Android share sheet opens |
| E2E-042 | Tool call UI collapsible | Send message triggering tool → Observe | CollapsibleToolGroup renders with tool name, parameters, result; expand/collapse |
| E2E-043 | Multiple tools in one turn | Chat → "What's the time and battery level?" | Agent calls both tools; both results; both collapsibles |

### S3.4 — Chat + Memory Integration

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-044 | Store and recall memory | Chat → "Remember my dog's name is Max" → Later: "What's my dog's name?" | Store succeeds; recall returns "Max" |
| E2E-045 | Memory visible on Memory Screen | Store memory via chat → Navigate to Memory Screen | New memory card visible with key, content, category, timestamp |
| E2E-046 | Memory search from Memory Screen | Store 3 facts → Memory Screen → Search for one | Correct memory appears with relevance score |
| E2E-047 | Memory category filter | Store facts in different categories → Memory Screen → Filter by "core" | Only core-category facts shown |
| E2E-048 | Delete memory from Memory Screen then chat | Memory Screen → Delete a fact → Chat → "What was [deleted fact]?" | Agent reports no memory found |
| E2E-049 | Memory persists across sessions | Store memory → Force-close → Relaunch → Chat → Recall | Memory recalled successfully |
| E2E-050 | Self-learning — mistake journal | Trigger tool that fails → Later trigger same tool | Agent checks known issues (SelfLearning.getKnownIssues); may adjust approach |
| E2E-051 | Self-learning — skill cache | Complete multi-step task successfully → Later ask similar task | Agent may use cached skill recipe (SelfLearning.saveSkill) |
| E2E-052 | Memory consolidation visible | Use app over time → Command → Memory Stats | Short-term count decreases as facts promote to long-term or expire. Episodic count grows with sessions |
| E2E-053 | Working memory token tracking | Chat several messages → Command → Memory Stats | Working tokens increase with conversation; progress bar reflects usage |

### S3.5 — Voice ↔ Chat ↔ Tools Integration

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-054 | Voice conversation appears in Chat | Voice → Speak question → Get response → Chat tab | Voice messages visible in chat history |
| E2E-055 | Voice triggers tool call | Voice → "What's the battery level?" → Wait for response | Tool call executed; result spoken via TTS |
| E2E-056 | Voice → memory store | Voice → "Remember that I have a meeting at 3pm" → Chat | Memory stored; visible in chat and Memory Screen |
| E2E-057 | Switch Voice → Chat mid-conversation | Voice → Speak → While processing, switch to Chat | Processing continues; response appears in Chat |
| E2E-058 | TTS sanitization in voice | Voice → Get response with markdown → Listen | TTS speaks clean text (sanitizeForTTS removes *, #, code blocks) |

### S3.6 — Cron Jobs & Scheduled Tasks E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-059 | Create cron job → verify on Command | Chat → "Remind me every hour to stretch" → Command → Scheduled Jobs | Cron job card: name, "Every 60 min", next run time, enabled toggle, timer icon |
| E2E-060 | Disable cron job → verify no execution | Command → Scheduled Jobs → Toggle off → Wait past next run time | No notification/action fires during disabled period |
| E2E-061 | Re-enable cron job | Command → Scheduled Jobs → Toggle on | Job re-enabled; next run time recalculated |
| E2E-062 | Cancel cron job → verify removal | Chat → "Cancel the stretch reminder" → Command → Scheduled Jobs | Job removed from list; AlarmManager PendingIntent cancelled |
| E2E-063 | Multiple cron jobs coexist | Create 3 different cron jobs → Command → Scheduled Jobs | All 3 visible with independent schedules and toggles |
| E2E-064 | Auto-reply job setup | Chat → "Auto-reply to [contact] with 'I'm busy'" → Command | Auto-reply job appears with chatbox icon, reply message in description |
| E2E-065 | Cron job persists across restart | Create cron job → Force-close → Relaunch → Command | Job still listed; AlarmManager re-registered |

### S3.7 — Triggers & Proactive E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-066 | Battery low trigger fires | Enable battery trigger → Battery drops below 20% | ProactiveEngine evaluates condition; notification with agent advice |
| E2E-067 | Incoming call hook → agent action | Enable call hooks → Receive incoming call | TriggerManager.TriggerSource.CALL fires; agent processes call info; action logged in Activity |
| E2E-068 | Incoming SMS hook → agent action | Enable SMS hooks → Receive SMS | TriggerManager.TriggerSource.SMS fires; agent processes SMS; action logged |
| E2E-069 | Geofence enter transition | Set geofence → Enter area | GeofenceBroadcastReceiver fires; BusMessage.SystemEvent("geofence_transition") published; agent notified |
| E2E-070 | Geofence exit transition | Set geofence → Exit area | Geofence exit event fires; notification |
| E2E-071 | Calendar event trigger | Enable calendar trigger → Calendar event approaches | CalendarObserver fires; agent creates briefing |
| E2E-072 | Network state trigger | Enable network trigger → WiFi disconnects | NetworkStateReceiver fires; agent notified |
| E2E-073 | Screen state trigger | Enable screen trigger → Screen turns off/on | ScreenStateReceiver fires; event logged |
| E2E-074 | Quiet hours suppress notifications | Set quiet hours 22:00-07:00 → Trigger fires at 23:00 | Notification suppressed by SmartTiming; fires after quiet hours |
| E2E-075 | Notification deduplication | Same trigger fires 3 times in 1 minute | NotificationDeduplicator suppresses duplicates; only 1 notification |
| E2E-076 | Morning briefing execution | Configure morning briefing → Wait for scheduled time | MorningBriefingWorker: gathers calendar, pending tasks → publishes briefing trigger → agent generates summary → notification |
| E2E-077 | Daily summary execution | Configure daily summary → Wait for scheduled time | DailySummaryWorker: gathers day's completed tasks, messages, facts learned → generates summary → notification |
| E2E-078 | Trigger visible in Activity/Audit | Trigger fires → Navigate to Activity | Trigger event visible in activity log with timestamp, source, details |

### S3.8 — Swarm Integration E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-079 | Full swarm lifecycle | Generate identity → Connect → Discover peers → Accept task → Execute → Complete | Task lifecycle: pending → accepted → in_progress → completed. Reputation updates |
| E2E-080 | Swarm task routed through agent | Accept swarm task → Task executes | SwarmTaskExecutor routes task via MessageBus → agent orchestrator processes → result reported to connector |
| E2E-081 | Swarm task timeout handling | Accept task with tight deadline → Processing exceeds timeout | withTimeout triggers; task fails; reported via reportFailure; reputation impact |
| E2E-082 | Swarm capability check | Receive task requiring missing capability → Swarm | Task rejected: "Missing capabilities: [...]"; not accepted |
| E2E-083 | Swarm max concurrency | Accept max_concurrent tasks → Receive another | Additional task rejected: "Agent at maximum task capacity" |
| E2E-084 | Swarm holon participation | Receive holon_invite → Accept → Participate in collective task | HolonParticipant processes; holon participation count increments in stats |
| E2E-085 | Swarm reputation tracking | Complete several tasks → View stats | Reputation score increases; tier may upgrade (new → trusted → veteran → elite) |
| E2E-086 | Swarm mDNS peer discovery | Two devices on same network → Both on Swarm screen | Peers discover each other via MdnsDiscovery; appear in peers list |
| E2E-087 | Swarm message types in feed | Receive chat, task_offer, holon_invite, reputation_update | Each renders with correct icon, badge color, label |
| E2E-088 | Swarm reconnection after disconnect | Connected → Network drops → Network restores | Auto-reconnect attempt; status transitions: connected → error/disconnected → connecting → connected |

### S3.9 — Local Inference E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-089 | Full local inference pipeline | Download model → Config local → Chat → Send → Stream response | initLlama → NanoHTTPD server → handleStreamingRequest → llamaContext.completion with jinja=true → token callback → streamChunk → UI update |
| E2E-090 | Local inference with tool calls | Local model → Chat → "Calculate 100/7" | Model generates tool_calls in response; tool executed; result fed back; final answer displayed |
| E2E-091 | Local inference non-streaming | Configure non-streaming → Send message | handleNonStreamingRequest; full response returned at once |
| E2E-092 | Local model hot-swap | Chat with model A → Config → Switch to different local model → Chat | Old context released; new model loaded; conversation continues |
| E2E-093 | Local + Whisper STT + local TTS | All local models → Voice → Speak → Get response → Hear TTS | Fully offline pipeline: local Whisper → local LLM → local TTS |
| E2E-094 | Local model GPU/CPU tuning | Adjust GPU layers + CPU threads → Chat → Check performance | Inference uses configured resources; token throughput visible in logs |
| E2E-095 | Local model context length | Config → Set context length to 4096 → Chat | llama.rn initialized with n_ctx=4096; working memory max matches |
| E2E-096 | Local server restart on config change | Change local model config → Next chat message | stopLocalLlmServer → startLocalLlmServer with new config |

### S3.10 — Memory System E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-097 | 5-tier memory lifecycle | Chat → Store fact → Access 3x → Wait 6h → Check | Fact: working (T1) → short-term (T2) → promoted to long-term (T3). Session: episodic summary created (T4). Semantic embedding stored (T5) |
| E2E-098 | Memory consolidation worker | Use app → Background for 6+ hours → Check memory stats | MemoryConsolidationWorker runs: promotes facts, expires stale ones, deduplicates, generates episodic summaries, decays unused importance |
| E2E-099 | Context compaction | Chat until working memory > 80% of contextLength → Send next message | ContextCompactor triggers: keeps last 10 messages verbatim, summarizes older messages via LLM, replaces working memory. Token count drops significantly |
| E2E-100 | Short-term fact expiration | Store fact → Don't access for 24h+ → Check | Fact expired from short-term (if access count < 2) during cleanup loop |
| E2E-101 | Importance decay | Store fact → Don't access for 7+ days → Check importance | Importance reduced by DECAY_FACTOR (0.9) per decay cycle |
| E2E-102 | Semantic search accuracy | Store 10 diverse facts → Search by concept (not exact key) | Embedding-based search returns semantically relevant facts ranked by cosine similarity |
| E2E-103 | Memory export/import | Memory Screen → Export memories → Clear → Import | ⚠️ Export is STUB (fake 1s delay). Clear in Config is STUB. No actual export/import E2E possible currently |

#### Memory Screen → Chat → Memory Screen Round-Trips

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-104 | Store via chat → verify on Memory Screen | Chat → "Remember my birthday is March 15" → Memory Screen | Memory card visible with key containing "birthday", content containing "March 15", category assigned, timestamp = now |
| E2E-105 | Store 3 facts → verify count on Memory Screen | Chat → Store 3 facts → Memory Screen | count badge shows ≥ 3; all 3 cards visible; each has correct key/content |
| E2E-106 | Delete on Memory Screen → verify agent forgot | Memory Screen → Delete "birthday" memory → Chat → "When is my birthday?" | Agent reports it doesn't know (memory deleted from gateway + Room DB) |
| E2E-107 | Search on Memory Screen matches chat recall | Chat → Store "I love hiking in the mountains" → Memory Screen → Search "outdoor activities" | Memory appears with relevance score; same result as if asked via chat recall |
| E2E-108 | Filter by category → verify correct grouping | Chat → Store core + daily + conversation facts → Memory Screen → Filter each category | Each filter shows only memories of that category; "All" shows everything |
| E2E-109 | Delete all memories one-by-one → empty state | Memory Screen → Delete each card → Verify | After last delete: empty state "No memories stored yet." with cube icon. Count = 0 |
| E2E-110 | Memory Screen reflects real-time agent knowledge | Chat → "What do you know about me?" → Note facts → Memory Screen | Facts mentioned by agent are visible as memory cards on screen (same data source) |

### S3.11 — Security & Permissions E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-104 | High-risk action requires approval | Security → Enable "Require Approval" → Chat → "Delete all files in Downloads" | Approval dialog with action description; blocks until user approves/denies |
| E2E-105 | Deny high-risk action | Approval dialog → Deny | Action cancelled; agent informed; reports to user |
| E2E-106 | Tool permission gate | Disable SMS tool → Chat → "Send an SMS" | Agent reports tool unavailable; suggests enabling in settings |
| E2E-107 | Tool audit log | Execute tool via chat → Activity screen | Tool name, params, result, timestamp in audit log |
| E2E-108 | Tool rate limiter | Trigger same tool 50 times rapidly | ToolRateLimiter kicks in; informative error message |
| E2E-109 | Always-on runtime | Security → Enable "Always On Runtime" → Background → Wait 10 min → Return | RuntimeBridgeWorker keeps agent alive; triggers/hooks still fire in background |
| E2E-110 | Direct execution toggle | Security → Enable "Direct Execution" → Chat → Tool-triggering message | Tool executes without confirmation dialog |

### S3.12 — Multi-Screen Flows

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-111 | Config → Chat → Command round-trip | Set provider → Chat → Ask question with tool → Command → See task | All state consistent across screens |
| E2E-112 | Store memory → Memory Screen → Chat recall | Chat → "Remember X" → Memory Screen → Verify → Chat → Recall X | Memory visible in both screens; recall works |
| E2E-113 | Create cron → Command → toggle → Chat cancel | Chat → Create job → Command → Verify → Toggle off → Chat → Cancel | Job lifecycle managed across screens |
| E2E-114 | Full navigation cycle | Visit all 5 tabs in sequence → Return to first | Each screen renders; no blank screens; state preserved |
| E2E-115 | Config change reflects in Chat | Config → Change model → Chat → Send | Response uses new model |

### S3.13 — Channels & Integrations E2E

#### S3.13.1 — Channel Configuration → Agent Use

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-116 | Telegram config → send via chat | IntegrationsScreen → Enable Telegram + token + chat ID → Chat → "Send a Telegram message: Hello" | TelegramBotSendTool or TelegramSendTool called; real Telegram API POST; message delivered; confirmation in chat |
| E2E-117 | Discord config → send via chat | Config → Discord webhook URL → Chat → "Send to Discord: Hello" | ChannelHub.sendMessage("discord", ...) via agent; webhook POST; message appears in Discord |
| E2E-118 | Slack config → send via chat | Config → Slack webhook URL → Chat → "Send to Slack: Hello" | ChannelHub.sendMessage("slack", ...) via agent; webhook POST; message appears in Slack |
| E2E-119 | SMS config → send via chat | Config → SMS + recipient → Chat → "Send SMS to [number]: Hello" | SendSmsTool called; SmsManager.sendTextMessage; message sent |
| E2E-120 | Email compose via chat | Chat → "Compose email to test@example.com about meeting" | EmailComposeTool called; Intent.ACTION_SEND or SMTP relay; email draft created |
| E2E-121 | WhatsApp send via chat | Configure WhatsApp → Chat → "Send WhatsApp message: Hello" | WhatsAppSendTool called; graph.facebook.com API or share intent |
| E2E-122 | Read SMS via chat | Chat → "Read my recent messages" (with permission) | ReadSmsTool called; recent SMS listed in response |

#### S3.13.2 — Social & Sharing Tools

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-123 | Twitter/X post via chat | Chat → "Post on Twitter: Hello world" | TwitterPostTool called; Twitter share intent opens |
| E2E-124 | Instagram share via chat | Chat → "Share this image on Instagram" | InstagramShareTool called; Instagram intent with image |
| E2E-125 | Social share (generic) via chat | Chat → "Share this text: Hello" | SocialShareTool called; Android share sheet opens with target platform |
| E2E-126 | Share text via chat | Chat → "Share text: Meeting at 3pm" | ShareTextTool called; ACTION_SEND intent with text |

#### S3.13.3 — Channel Native Bridge Operations

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-127 | List channels via native bridge | Configure 3 channels → Call listChannels() | Returns array of ChannelInfo objects; configured channels have isConfigured=true |
| E2E-128 | Configure channel via native bridge | Call configureChannel("telegram", {botToken, chatId}) | Channel registered in ChannelHub; SharedPreferences persisted; returns true |
| E2E-129 | Test channel via native bridge | Configure Telegram → Call testChannel("telegram") | HealthCheckResult: healthy=true/false, latencyMs measured, error if any |
| E2E-130 | Send message via native bridge | Configure Telegram → Call sendChannelMessage("telegram", "Hello") | Message sent via TelegramChannel.send(); returns true |
| E2E-131 | Broadcast message to all channels | Configure 3 channels → Call broadcastMessage("Alert!") | BroadcastResult: sent=[channels that succeeded], failed=[channels that failed with error] |
| E2E-132 | Remove channel via native bridge | Configure → Call removeChannel("telegram") | Channel removed from ChannelHub; SharedPreferences cleared; returns true |
| E2E-133 | Channel health check (ChannelHub) | Configure channels → ChannelHub periodic health check | channelHealth map updated; getChannelHealth returns current status |

#### S3.13.4 — Channel Allowlist & Security

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-134 | Set channel allowlist | Call setAllowlist("telegram", ["123456"]) | Allowlist stored; only sender "123456" allowed |
| E2E-135 | Deny-by-default with allowlist | Set allowlist → Receive message from non-listed sender | ChannelHub.isAllowed returns false; message blocked |
| E2E-136 | Allow listed sender | Set allowlist → Receive message from listed sender | ChannelHub.isAllowed returns true; message processed |
| E2E-137 | No allowlist = unrestricted | Don't set allowlist → Receive message from any sender | ChannelHub.isAllowed returns true (no allowlist = unrestricted) |
| E2E-138 | Clear allowlist | Set allowlist → clearAllowlist → Receive from anyone | All senders allowed again |

#### S3.13.5 — Telegram Inbound (Long-Polling)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-139 | Telegram receive message | Configure Telegram → Send message TO the bot from Telegram | TelegramChannel long-polling picks up message; _incoming flow emits; agent processes |
| E2E-140 | Telegram receive → agent response → send back | Send question to bot → Agent processes → Response sent | Full round-trip: inbound message → agent turn → TelegramChannel.send reply |

#### S3.13.6 — Discord Inbound (WebSocket Gateway)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-141 | Discord receive message | Configure Discord with bot token + channel ID → Send message in Discord | DiscordChannel Gateway WebSocket connects; MESSAGE_CREATE event received; _incoming emits |

#### S3.13.7 — Channel Formatter

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-142 | Channel message formatting | Agent sends markdown response → Telegram/Discord/Slack | ChannelFormatter converts markdown to platform-specific format (Telegram HTML, Discord MD, Slack mrkdwn) |

#### S3.13.8 — Cross-Screen Config Consistency

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-143 | IntegrationsScreen → ConfigScreen consistency | IntegrationsScreen → Enable Telegram + token → Config → "How BAYMAX Connects" → Telegram | Same token visible; same enabled state; changes in one screen reflect in the other |
| E2E-144 | Config channels → IntegrationsScreen consistency | Config → Enable Discord + webhook → IntegrationsScreen → Discord | Discord shows enabled + token filled |
| E2E-145 | Integration change → agent restart | IntegrationsScreen → Enable Telegram → Change token | applyRuntimeSupervisorConfig called; agent picks up new channel config on next turn |

#### S3.13.9 — Composio Integration E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-146 | Composio API key passed to agent | IntegrationsScreen → Composio → Enable → Enter API key → startAgent | composioApiKey included in agentConfig sent to native BaymaxAgentModule |
| E2E-147 | Composio key persists | Set key → Restart → IntegrationsScreen | Key still present in form |

#### S3.13.10 — Device Pairing E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| E2E-148 | Full pairing flow | Generate code → Send code to Telegram bot → Bot validates → Device paired | Code generated → Sent via Telegram → BaymaxDevicePairing validates → PairedDevice entry created → Appears in paired devices list |
| E2E-149 | Pairing code rotation | Generate code → Use code → Generate new code → Try old code | Old code no longer valid; new code works |
| E2E-150 | Pairing persists across restart | Pair device → Force-close → Relaunch → IntegrationsScreen | Paired device still listed (SharedPreferences persistence) |
| E2E-151 | Revoke pairing → denied | Pair → Revoke → Send command from revoked device | Device no longer in paired list; commands from revoked device rejected by allowlist |

---

## 5. Suite 4 — Regression Tests

> **Goal**: Verify previously fixed bugs remain fixed.  
> **When to run**: Release candidates, major refactors.

### S4.1 — Chat Regressions

| ID | Test Case | Bug Reference | Steps | Expected Result |
|---|---|---|---|---|
| REG-001 | No empty response bubble | Empty assistant bubble appears | Send message → Wait | Response bubble always has content; no empty bubbles |
| REG-002 | Keyboard doesn't cover input | Input hidden behind keyboard | Chat → Tap input | Input bar scrolls above keyboard |
| REG-003 | Chat input clears on send | Text retained after send | Type → Send | Input field empty after send |
| REG-004 | Streaming doesn't duplicate text | Text doubles during stream | Send → Observe stream | Each token appears once; clean final text |
| REG-005 | Chat scroll to bottom on new message | New messages hidden | Send message | Auto-scrolls to newest message |
| REG-006 | Stop button works during stream | Stop unresponsive | Send → Tap stop | Streaming stops; partial response preserved |
| REG-007 | Long message renders fully | Long messages truncated | Receive long response | Full text visible with scroll |
| REG-008 | Copy message works | Copy produces empty | Long-press → Copy | Clipboard contains message text |
| REG-009 | Dock hides when keyboard open | Dock overlaps keyboard | Chat → Open keyboard | Dock hidden (baymaxKeyboardVisible event); input visible |
| REG-010 | Tool params visible in collapsible | Params missing from UI | Trigger tool → Expand group | Tool name, parameters, and result all visible |
| REG-011 | Chat input auto-expand height | Input doesn't grow for multi-line | Type 5 lines | Input height expands to content (up to 120px) |

### S4.2 — Voice Regressions

| ID | Test Case | Bug Reference | Steps | Expected Result |
|---|---|---|---|---|
| REG-012 | STT fallback to Android native | Deepgram fails silently | Disable Deepgram → Voice → Speak | Falls back to Android STT; transcript appears |
| REG-013 | TTS doesn't overlap with listening | TTS + mic active simultaneously | Complete voice cycle | TTS finishes before mic reactivates; phases don't overlap |
| REG-014 | Voice screen recovers from error | Stuck in error state | Force error → Wait | Phase recovers to "listening" or "init" |
| REG-015 | Mic stops when leaving Voice | Mic stays active on Chat | Voice → Switch to Chat | Mic deactivates (isActive=false triggers cleanup) |
| REG-016 | TTS sanitization | Reads markdown syntax aloud | Get markdown response → TTS | sanitizeForTTS strips *, #, code blocks; clean speech |
| REG-017 | STT restart counter | STT crashes repeatedly | Provoke STT error 5 times | sttRestartCountRef tracks; doesn't infinite loop |

### S4.3 — Config Regressions

| ID | Test Case | Bug Reference | Steps | Expected Result |
|---|---|---|---|---|
| REG-018 | API key persists across restart | Key lost on restart | Set key → Restart → Config | Key still present (SecurePrefs) |
| REG-019 | Provider URL persists | URL resets to default | Set custom URL → Restart | Custom URL preserved |
| REG-020 | Platform URL saves correctly | platformUrl not saving | Set URL → Restart → Config | URL preserved; Memory Screen uses it |
| REG-021 | Config sections remember state | Sections collapse on switch | Expand sections → Switch tab → Return | Expanded state preserved |
| REG-022 | Model list fetches from API | List empty for cloud providers | Select OpenRouter → Open dropdown | Models populated from getProviderModels API |
| REG-023 | Content URI model path resolved | DocumentPicker returns content:// URI | Browse → Pick model file | isContentUri detected; resolvePickedModelPath copies to app dir |

### S4.4 — Navigation Regressions

| ID | Test Case | Bug Reference | Steps | Expected Result |
|---|---|---|---|---|
| REG-024 | Rapid tab switching no crash | Crash on rapid switching | Tap tabs rapidly 20 times | No crash; last tab renders correctly |
| REG-025 | Dock icons all visible | Icons cut off | Check all 5 dock icons | All fully visible and tappable |
| REG-026 | App icon is custom | Default RN icon shown | Check launcher | Custom Baymax icon |
| REG-027 | Tab state preserved on switch | State resets on switch | Chat → Type text → Config → Chat | Typed text preserved |

### S4.5 — Command Center Regressions

| ID | Test Case | Bug Reference | Steps | Expected Result |
|---|---|---|---|---|
| REG-028 | Command empty sections render | Sections crash when empty | Fresh install → Command → Expand all | All 5 sections show proper empty states |
| REG-029 | Pull-to-refresh completes | Refresh hangs | Pull down → Wait | Completes within 5s; spinner disappears |
| REG-030 | Memory stats update after chat | Stats stale | Chat → Command → Memory Stats | Working tokens reflect recent conversation |
| REG-031 | Job toggle persists | Toggle resets on refresh | Toggle job off → Pull-to-refresh | Job still toggled off |

### S4.6 — Swarm Regressions

| ID | Test Case | Bug Reference | Steps | Expected Result |
|---|---|---|---|---|
| REG-032 | Swarm identity persists | Identity lost on restart | Generate → Restart → Swarm | Identity card still populated |
| REG-033 | Swarm offline status | Shows connected when offline | Disconnect → Check status | Status badge shows "offline"/"disconnected" |
| REG-034 | Swarm pull-to-refresh | Refresh hangs | Pull down → Wait | Completes within 5s |
| REG-035 | JSON parsing from native | Crash on malformed JSON | Various native calls | JSON strings parsed safely; errors caught |

### S4.7 — Memory Regressions

| ID | Test Case | Bug Reference | Steps | Expected Result |
|---|---|---|---|---|
| REG-036 | Memory store returns confirmation | Silent store | Chat → "Remember X" | Agent confirms storage |
| REG-037 | Memory recall accuracy | Wrong facts recalled | Store 3 distinct facts → Recall specific one | Correct fact returned |
| REG-038 | Memory count updates after store | Count stale | Store → Memory Screen | Count incremented (fetchMemoryCount) |
| REG-039 | Memory Screen error state | Crash on API error | Memory Screen with bad platformUrl | Error message with Retry button; no crash |
| REG-040 | Memory Screen loading state | No loading indicator | Open Memory Screen | ActivityIndicator shown while loading |

### S4.8 — Local Inference Regressions

| ID | Test Case | Bug Reference | Steps | Expected Result |
|---|---|---|---|---|
| REG-041 | Local model not re-copied on launch | Model re-downloaded every time | Download → Restart → Config | checkModelExists returns true; no re-download |
| REG-042 | Local server stops cleanly | Orphan server process | Stop local → Start cloud → Chat | No port conflict; cloud provider works |
| REG-043 | Local inference queue serialization | Concurrent requests crash | Send 3 messages rapidly (local) | inferenceQueue serializes requests; no crash |
| REG-044 | Local stream end sentinel | Stream never finishes | Local inference completes | LocalStreamBridge.endStream sends \u0000 sentinel; stream terminates |
| REG-045 | Mic/TTS race condition on sprint1 | Mic + TTS fire simultaneously | Voice cycle multiple times | Phases strictly sequential: listening → processing → speaking → listening |

---

## 6. Suite 5 — Negative / Error Handling Tests

> **Goal**: Verify graceful degradation on invalid inputs, network failures, missing config.  
> **When to run**: Weekly, release candidates.

### S5.1 — Invalid Configuration

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| NEG-001 | Empty API key → send | Config → Clear API key → Chat → Send | Error message; no crash; suggests configuring key |
| NEG-002 | Invalid API key | Config → "invalid-key" → Chat → Send | Auth error displayed |
| NEG-003 | Invalid endpoint URL | Config → "not-a-url" → Chat → Send | Connection error; no crash |
| NEG-004 | No provider selected | Skip all config → Chat → Send | Error or setup hint |
| NEG-005 | Invalid model name | Config → Non-existent model → Chat → Send | Model not found error |
| NEG-006 | Invalid platform URL for memory | Config → Bad platformUrl → Memory Screen | Error state with Retry button; "Failed to load memories" |

### S5.2 — Network Errors

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| NEG-007 | Network offline — chat (cloud) | Airplane mode → Chat → Send | Network error; message not lost |
| NEG-008 | Network offline — voice (cloud STT) | Airplane mode → Voice → Speak | Falls back to local STT or shows error |
| NEG-009 | Network offline — swarm connect | Airplane mode → Swarm → Connect | "Connection Error" alert with message |
| NEG-010 | Network offline — Memory Screen | Airplane mode → Memory Screen | Error state; fetch fails gracefully |
| NEG-011 | Network timeout | Very slow endpoint → Chat → Send | Timeout error; not infinite hang |
| NEG-012 | Rate limit hit | Rapid messages → Provider rate limit | Rate limit feedback; "429" or equivalent shown |
| NEG-013 | Network offline — local inference OK | Airplane mode → Local model → Chat → Send | Works fine — local inference needs no network |

### S5.3 — Empty / Missing State

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| NEG-014 | Send empty message | Chat → Tap send with empty input | Send button disabled (canSend = false when no text and no attachments) |
| NEG-015 | Send whitespace-only message | Chat → Type "   " → Send | Send button disabled or whitespace rejected |
| NEG-016 | Chat with no provider | Skip onboarding → Chat → Send | Helpful error: configure provider |
| NEG-017 | Voice without mic permission | Deny mic → Voice screen | Error or permission prompt; no crash |
| NEG-018 | Location tool without permission | Chat → "Where am I?" no permission | Agent reports location unavailable |
| NEG-019 | SMS tool without permission | Chat → "Send SMS" no permission | Agent reports SMS unavailable |
| NEG-020 | Empty memory search results | Memory Screen → Search "xyznonexistent" | "No memories match your search" empty state |
| NEG-021 | Command screen with no native data | Native bridges return errors → Command | All sections show empty states; no crash |
| NEG-022a | Memory delete non-existent key | Delete memory → Gateway returns 404 | Alert: "Not Found" with `Memory "[key]" was not found.` |
| NEG-022b | Memory delete network error | Delete memory → Network fails | Alert: "Error" with error message; memory card NOT removed from list |

### S5.4 — Tool Errors

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| NEG-022 | Tool execution fails | Trigger tool without required permission | Error in tool collapsible; agent explains |
| NEG-023 | Disabled tool invoked | Disable calculator → "Calculate 2+2" | Agent reports unavailable or uses alternative |
| NEG-024 | Tool rate limit | Same tool 50 times rapidly | ToolRateLimiter blocks; informative message |
| NEG-025 | Cron job invalid interval | Chat → "Set reminder every 1 minute" | Error: minimum 15 minutes (Android AlarmManager) |
| NEG-026 | Cron job missing ID | Agent sends cron_job create without job_id | Error: "job_id is required" |
| NEG-027 | Geofence invalid coordinates | Chat → "Set geofence at invalid location" | Error: invalid latitude/longitude |
| NEG-028 | Geofence radius limits | Chat → "Set geofence with 10m radius" | Enforces min 50m, max 50,000m |

### S5.5 — Integration & Channel Errors

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| NEG-029a | Telegram send with invalid token | Configure invalid Telegram token → Chat → "Send Telegram message" | TelegramChannel.send fails; agent reports error; tool collapsible shows error |
| NEG-029b | Telegram send with invalid chat ID | Configure valid token + wrong chat ID → Test | Test fails; "Could not send test message" alert; status=error |
| NEG-029c | Discord webhook invalid URL | Config → Discord → Enter "https://invalid.url" → Test | HTTP error; "Could not reach webhook" alert; status=error |
| NEG-029d | Slack webhook invalid | Config → Slack → Enter bad URL → Test | HTTP error; status=error |
| NEG-029e | WhatsApp missing phone number ID | Config → WhatsApp → Fill only access token → Test | "Configuration looks good" alert but actually incomplete (generic test); WhatsAppChannel.isConfigured=false |
| NEG-029f | Signal API unreachable | Config → Signal → Fill URL (no signal-cli running) → Agent tries to send | SignalChannel.send fails; HTTP connection error |
| NEG-029g | Matrix invalid access token | Config → Matrix → Fill homeserver + bad token + room → Agent sends | MatrixChannel.send gets 401; error returned |
| NEG-029h | Channel send when disabled | Disable Telegram → Chat → "Send Telegram" | Agent may try tool; channel not in ChannelHub configured list; tool reports failure |
| NEG-029i | Composio with invalid API key | Set invalid Composio key → Agent tries Composio action | Error from Composio API; graceful failure message |
| NEG-029j | Google OAuth not implemented | IntegrationsScreen (sidebar) → Google → "Sign in" | Button sets googleEnabled=true but NO real OAuth. Verify: no crash; no actual Google API access |

### S5.6 — Swarm Errors

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| NEG-029 | Connect without identity | Force clear identity → Swarm → Connect | Alert: identity required or auto-generate |
| NEG-030 | Connect to invalid hub URL | Swarm → Set URL "http://invalid:9999" → Connect | "Connection Error" alert with error message |
| NEG-031 | Swarm module unavailable | Non-Android platform → Swarm → Connect | Alert: "Swarm module is not available on this platform" |
| NEG-032 | Accept task that disappears | Accept → Task removed by sender | Graceful handling; task removed from UI |
| NEG-033 | SwarmManager native JSON malformed | Native returns invalid JSON | Parse errors caught; defaults used |

### S5.6 — Local Inference Errors

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| NEG-034 | Model not loaded — send message | Clear local model → Chat → Send | "Model not loaded" error (HTTP 503); helpful message |
| NEG-035 | Invalid model file | Pick non-GGUF file → Load | validateTextModel fails; error shown |
| NEG-036 | Model download interrupted | Start download → Kill network → Resume | Download handles interruption; can retry |
| NEG-037 | Local server port conflict | Another service on 8888 → Start local | Server start fails; error reported |
| NEG-038 | Out of memory during inference | Very large model on low-RAM device | Graceful crash recovery; error message |
| NEG-039 | Whisper model not downloaded → Voice | Select local Whisper → Voice → Speak | Error: Whisper model not ready; falls back or shows error |
| NEG-040 | TTS model not downloaded → Voice | Select local TTS → Complete voice cycle | Error: TTS model not ready; falls back or shows error |

### S5.7 — Onboarding Edge Cases

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| NEG-041 | Back during onboarding | Step 3 → Android back | Returns to step 2 or stays; no crash |
| NEG-042 | Kill app during onboarding | Step 2 → Force kill → Relaunch | Onboarding restarts (not marked complete) |
| NEG-043 | Skip all optional steps | Welcome → Skip → Skip → Skip → Complete | App functional; no provider = setup hint |

---

## 7. Suite 6 — Boundary & Edge Case Tests

> **Goal**: Test limits, unusual inputs, and extreme scenarios.  
> **When to run**: Weekly, before major releases.

### S6.1 — Text Input Boundaries

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| BND-001 | Very long message (10K chars) | Chat → Paste 10K text → Send | Sends; displays with scroll; no crash |
| BND-002 | Special characters | Chat → Emoji, unicode, RTL, CJK | All render correctly |
| BND-003 | Code block in response | Ask coding question | Code renders in formatted block |
| BND-004 | Markdown in response | Get bold, italic, links, lists | Markdown renders properly |
| BND-005 | Single character message | Chat → Send "a" | Sends and displays |
| BND-006 | Very long API key | Config → Paste 500 chars | Field accepts; stores full value |
| BND-007 | URL with special characters | Config → Endpoint with query params | URL stored and used correctly |

### S6.2 — Conversation Boundaries

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| BND-008 | 100 messages in conversation | Send 100 messages | Scrollable; no performance degradation |
| BND-009 | Context window fills | Chat until context full | ContextCompactor triggers; summarizes; conversation continues |
| BND-010 | Rapid sequential sends | 10 messages in < 5 seconds | All queued and processed; debounce (DEBOUNCE_MS=300) |
| BND-011 | Send during streaming | New message while streaming | Previous stops or new queued; no crash |

### S6.3 — Memory Boundaries

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| BND-012 | Store 100 memories | Store 100 distinct facts | All stored; Memory Screen shows all; count = 100 |
| BND-013 | Very long memory value | Chat → "Remember [2000 char text]" | Stored; recall returns content |
| BND-014 | Delete memory then recall | Store → Memory Screen → Delete → Chat recall | Agent reports not found |
| BND-015 | Search with special characters | Memory Screen → Search "café résumé 日本語" | Search executes without error |
| BND-016 | Rapid category filter switching | Memory Screen → Tap All → core → daily → conversation rapidly | Correct filtering each time; no crash |

### S6.4 — Command Center Boundaries

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| BND-017 | 50 active tasks | Trigger 50 concurrent operations | All task cards render; scrollable |
| BND-018 | 20 scheduled jobs | Create 20 cron jobs | All job cards render; each toggleable |
| BND-019 | 30 triggers | Configure 30 triggers | All trigger cards render; scrollable |
| BND-020 | Session with 0 messages | Edge case session record | Card renders without crash |
| BND-021 | Elapsed time edge cases | Task running for 0ms, 500ms, 59s, 5m, 1h | formatElapsed returns: "0ms", "500ms", "59s", "5m 0s", "60m 0s" |

### S6.5 — Swarm Boundaries

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| BND-022 | 200+ feed messages | Receive 250 messages | Capped at 200 (latest); older discarded |
| BND-023 | Peer with 10+ capabilities | Peer has many capabilities | Shows first 3 + "+7 more" badge |
| BND-024 | Very long message content | Receive swarm message with 5000 chars | Truncated to 3 lines with numberOfLines={3} |
| BND-025 | Empty fingerprint | Identity with empty publicKeyFingerprint | Renders without crash; shows empty or placeholder |

### S6.6 — Local Inference Boundaries

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| BND-026 | Max tokens = 1 | Config → Set maxTokens to very low → Chat | Short response; no crash |
| BND-027 | Temperature = 0 | Config → Temperature 0 → Chat | Deterministic response |
| BND-028 | Temperature = 2.0 | Config → Temperature max → Chat | Very creative/random response |
| BND-029 | Context length = 512 | Config → Context 512 → Long conversation | ContextCompactor activates very quickly |
| BND-030 | GPU layers = 0 (CPU only) | Config → GPU layers 0 → Chat | Inference on CPU; slower but works |

---

## 8. Suite 7 — Performance & Stress Tests

> **Goal**: Ensure the app remains responsive under load and extended use.  
> **When to run**: Weekly, pre-release.

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| PRF-001 | Cold start time | Kill → Launch → Measure | < 3s to main screen |
| PRF-002 | Tab switch latency | Measure each transition | < 300ms; no visible lag |
| PRF-003 | Chat scroll performance (100 msgs) | Scroll rapidly | 60fps; no jank |
| PRF-004 | Extended chat session (50 msgs) | Send 50 messages | No memory leak; responsive |
| PRF-005 | Rapid send-receive (20 msgs) | 20 messages, 1s apart | All responses; no queue corruption |
| PRF-006 | Swarm canvas animation | Voice screen 5 minutes | Smooth 60fps animation; reasonable battery |
| PRF-007 | Config section expand/collapse 50x | Rapidly toggle all sections | No animation glitch; responsive |
| PRF-008 | Background to foreground | Background 5 min → Return | State preserved; instant resume |
| PRF-009 | Large model download (1.5GB) | Config → Download Qwen3.5-2B | Progress accurate; app responsive during download |
| PRF-010 | Multiple tool calls in sequence | Trigger 5 tools in one turn | All execute; results within 30s |
| PRF-011 | Voice continuous session (10 min) | Voice screen 10 min | No memory leak; phases reliable |
| PRF-012 | Pull-to-refresh spam | 20 refreshes in 10s on Command | No crash; debounced/queued |
| PRF-013 | 5 image attachments | Attach 5 images → Send | All thumbnails render; sends OK |
| PRF-014 | Local inference token throughput | Local model → Send complex query | Tokens appear at reasonable rate (visible streaming) |
| PRF-015 | Memory Screen with 500 entries | 500 memories → Open Memory Screen | Renders within 2s; scrollable |
| PRF-016 | Swarm 50 peers | Connected to 50 peers | Peer list renders; 5s polling doesn't lag |
| PRF-017 | Local inference serialization | 10 rapid messages to local model | inferenceQueue serializes; each completes; no crash |
| PRF-018 | Command screen with full data | 10 tasks + 10 jobs + 10 triggers + 10 sessions | All sections render; scroll smooth |
| PRF-019 | ContextCompactor performance | 80% context full → Compaction triggers | Summarization completes within 10s; token count drops |
| PRF-020 | Memory consolidation performance | 1000 facts → ConsolidationWorker runs | Completes within WorkManager constraints; no ANR |

---

## 9. Suite 8 — Accessibility Tests

> **Goal**: Verify all interactive elements are discoverable by test frameworks and assistive tech.  
> **When to run**: Release candidates.

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| ACC-001 | Dock tabs have testIDs | Inspect dock | Each tab has unique testID/accessibilityLabel |
| ACC-002 | Chat input testID | Inspect | testID on chat input present |
| ACC-003 | Send button testID | Inspect | testID on send button present |
| ACC-004 | Message bubbles identifiable | Inspect messages | Each bubble identifiable by role (user/assistant) |
| ACC-005 | Config sections have testIDs | Inspect | testID="config-section-thinks" etc. on each section |
| ACC-006 | Voice orb has testID | Inspect | Plasma orb identifiable |
| ACC-007 | Command screen testID | Inspect | testID="command-screen" on root |
| ACC-008 | Memory stats panel testID | Inspect | testID="memory-stats-panel" |
| ACC-009 | Empty states have testIDs | Inspect | testID="tasks-empty-state", "schedules-empty-state", "triggers-empty-state" |
| ACC-010 | Memory search testID | Inspect | testID="memory-search" on search input |
| ACC-011 | Neural swarm testID | Inspect | testID="neural-swarm" on background canvas |
| ACC-012 | Toggle switches accessible | Inspect all GlassToggle | Each has label and value |
| ACC-013 | Modal dialogs accessible | Trigger approval/clear dialog | Title, body, action buttons with labels |
| ACC-014 | Touch targets ≥ 44dp | Inspect interactive elements | All buttons/toggles meet minimum |
| ACC-015 | Screen reader order | Navigate with TalkBack | Logical top-to-bottom order |

---

## 10. Suite 9 — Interruption & Lifecycle Tests

> **Goal**: Verify app handles OS-level interruptions without data loss or crashes.  
> **When to run**: Release candidates.

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| LIF-001 | Incoming call during chat | Streaming response → Incoming call → End call | Response completed or resumable |
| LIF-002 | Notification overlay during voice | Voice active → Notification pull-down | Voice continues; no state loss |
| LIF-003 | Screen rotation | Chat with messages → Rotate | Messages preserved; dock ↔ side rail switch (LayoutProvider) |
| LIF-004 | Split screen mode | Put in split screen | Core UI visible in reduced viewport |
| LIF-005 | App backgrounded during tool | Chat → Trigger tool → Home → Return | Tool completes; result visible |
| LIF-006 | App killed by OS (low memory) | Chat → Background → OS kills → Relaunch | Chat restored from AsyncStorage; session recoverable |
| LIF-007 | Connectivity change during chat | WiFi → Mobile data during stream | Stream continues or reconnects |
| LIF-008 | BT headset connect/disconnect | Voice → Connect BT → Speak → Disconnect | Audio routes correctly; no crash |
| LIF-009 | DND mode + proactive notification | DND → Trigger fires | Notification respects DND |
| LIF-010 | Battery saver mode | Battery saver → Use app | App functional; proactive may throttle (WorkManager constraints) |
| LIF-011 | App update (APK) | Use → Update → Relaunch | Config, memories, chat, cron jobs all preserved |
| LIF-012 | Timezone change | Change timezone → Check scheduled jobs | Next run times recalculated |
| LIF-013 | Force stop → restart | Settings → Force Stop → Relaunch | Clean startup; Room DB intact |
| LIF-014 | Permission revoked externally | Grant mic → Settings → Revoke → Voice | Graceful handling; re-request prompt |
| LIF-015 | Local model during background | Local inference → Background → Return | llamaContext preserved; no re-initialization needed |
| LIF-016 | Swarm connection during sleep | Swarm connected → Screen off 10 min → Screen on | Reconnects if disconnected; status updates |
| LIF-017 | Memory consolidation during use | ConsolidationWorker fires while chatting | No conflict; working memory unaffected; background facts processed |
| LIF-018 | Multiple workers simultaneous | ConsolidationWorker + MorningBriefing + DailySummary | Workers don't conflict; WorkManager schedules safely |
| LIF-019 | AlarmManager survives reboot | Create cron job → Reboot device → Wait for trigger time | Alarm re-registered on boot; job fires |
| LIF-020 | Geofence survives reboot | Create geofence → Reboot → Enter area | Geofence re-registered; transition triggers |

---

## 11. Suite 10 — Config Screen E2E Tests (Functional vs Stub Audit)

> **Goal**: Every config control is tested end-to-end: does changing it actually affect agent behavior? Stubs are explicitly identified and tested for graceful UX.  
> **When to run**: Release candidates, after config refactors.

### Config Implementation Status Reference

| Section | Control | Status | Backend Wiring |
|---|---|---|---|
| How BAYMAX Thinks | Provider dropdown | ✅ FUNCTIONAL | ProviderRouter, ProviderFactory, startAgent() |
| How BAYMAX Thinks | API Key input | ✅ FUNCTIONAL | SecurePrefs → ProviderRouter auth header |
| How BAYMAX Thinks | OAuth sign-in (OpenAI, Anthropic, Gemini, Copilot) | ✅ FUNCTIONAL | OAuthManager → OAuthCallbackServer → token stored |
| How BAYMAX Thinks | Model dropdown/input | ✅ FUNCTIONAL | Passed to ProviderRouter; fetched via getProviderModels |
| How BAYMAX Thinks | Local model selection + download | ✅ FUNCTIONAL | downloadModel → validateTextModel → llama.rn initLlama |
| How BAYMAX Thinks | Local model browse (.gguf) | ✅ FUNCTIONAL | DocumentPicker → resolvePickedModelPath → validateTextModel |
| How BAYMAX Thinks | Local tool calling toggle | ✅ FUNCTIONAL | Controls whether 78 tool schemas loaded into local model context |
| How BAYMAX Thinks | Temperature slider | ✅ FUNCTIONAL | Passed as temperature to provider completion call |
| How BAYMAX Thinks | Context window slider | ✅ FUNCTIONAL | Sets contextLength; affects llama.rn n_ctx and ContextCompactor threshold |
| How BAYMAX Thinks | Max generation tokens slider | ✅ FUNCTIONAL | Sets maxGenTokens; passed as max_tokens to provider |
| How BAYMAX Thinks | Daily budget | ⚠️ STUB | Hardcoded "$5.00" display; onChangeText is no-op; CostTracker exists but not wired to UI enforcement |
| How BAYMAX Sees | Vision provider dropdown | ⚠️ PARTIAL | Config stored; NOT read by Kotlin ProviderRouter — tools (ImageAnalyze, OCR) use main provider, not visionProvider |
| How BAYMAX Sees | Image generation provider | ⚠️ PARTIAL | Config stored; GenerateImageTool hardcodes OpenRouter + `google/gemini-2.5-flash-image`; ignores imageGenProvider selection |
| Speaks & Listens | STT engine dropdown | ✅ FUNCTIONAL | Switches between android/local/deepgram/openai STT codepaths |
| Speaks & Listens | STT API key (Deepgram/OpenAI) | ✅ FUNCTIONAL | Used for cloud STT authentication |
| Speaks & Listens | Local STT model download | ✅ FUNCTIONAL | downloadWhisperModel → validateSttModel → on-device Whisper |
| Speaks & Listens | Local STT model browse | ✅ FUNCTIONAL | DocumentPicker → validateSttModel |
| Speaks & Listens | TTS engine dropdown | ✅ FUNCTIONAL | Switches between android/local/deepgram/openai TTS |
| Speaks & Listens | TTS API key (Deepgram/OpenAI) | ✅ FUNCTIONAL | Used for cloud TTS authentication |
| Speaks & Listens | Local TTS model download | ✅ FUNCTIONAL | downloadTTSModel → validateTtsModel → on-device TTS |
| Speaks & Listens | Local TTS model browse | ✅ FUNCTIONAL | DocumentPicker → validateTtsModel |
| How BAYMAX Connects | Telegram (bot token + chat ID + pairing) | ✅ FUNCTIONAL | Real Telegram API calls; auto-pair flow; device pairing code |
| How BAYMAX Connects | Discord (webhook URL) | ✅ FUNCTIONAL | Real webhook POST test |
| How BAYMAX Connects | Slack (webhook URL) | ✅ FUNCTIONAL | Real webhook POST test |
| How BAYMAX Connects | Email (recipient address) | ⚠️ PARTIAL | Config stored; test is "fields filled" only; EmailChannel exists in Kotlin |
| How BAYMAX Connects | WhatsApp (phone number ID + token + recipient) | ⚠️ PARTIAL | Config stored; test is "fields filled"; WhatsAppChannel exists but needs FB developer setup |
| How BAYMAX Connects | Signal (API URL + numbers) | ⚠️ PARTIAL | Config stored; test is "fields filled"; SignalChannel exists but needs signal-cli server |
| How BAYMAX Connects | Matrix (homeserver + token + room) | ⚠️ PARTIAL | Config stored; test is "fields filled"; MatrixChannel exists |
| How BAYMAX Connects | SMS (recipient phone) | ✅ FUNCTIONAL | Uses device native SMS; SmsChannel wired |
| How BAYMAX Connects | Device pairing code | ✅ FUNCTIONAL | getPairingCode → generateNewPairingCode; paired devices list with revoke |
| What BAYMAX Can Do | Capability group toggles | ✅ FUNCTIONAL | disabledCaps set passed to tool selection; disabled tools excluded from agent |
| What BAYMAX Remembers | Auto-summarization toggle | ✅ FUNCTIONAL | Controls ContextCompactor / SummarizationService activation |
| What BAYMAX Remembers | Context budget slider | ✅ FUNCTIONAL | Sets contextBudgetTokens; affects ContextCompactor threshold |
| What BAYMAX Remembers | Memory retention dropdown | ✅ FUNCTIONAL | Sets retentionDays; affects MemoryConsolidationWorker expiration |
| What BAYMAX Remembers | Export Memory (JSON) | ⚠️ STUB | Fake 1s delay → success alert; no actual export implementation |
| What BAYMAX Remembers | Clear All Memory | ⚠️ STUB | Shows alert "Memory Cleared" but doesn't call native bridge to actually clear |
| Acts on Her Own | Enable proactive toggle | ✅ FUNCTIONAL | Controls ProactiveEngine activation |
| Acts on Her Own | Quiet hours (start/end) | ✅ FUNCTIONAL | Used by SmartTiming to suppress notifications |
| Acts on Her Own | Morning briefing toggle + time | ✅ FUNCTIONAL | MorningBriefingWorker.schedule(context, hour, minute) |
| Acts on Her Own | Evening summary toggle + time | ✅ FUNCTIONAL | DailySummaryWorker.schedule(context, hour, minute) |
| Acts on Her Own | Notification cooldown slider | ✅ FUNCTIONAL | NotificationDeduplicator cooldown period |
| Acts on Her Own | Battery low trigger | ✅ FUNCTIONAL | BatteryReceiver → TriggerManager.TriggerSource.BATTERY |
| Acts on Her Own | Calendar events trigger | ✅ FUNCTIONAL | CalendarObserver → TriggerManager.TriggerSource.CALENDAR |
| Acts on Her Own | Missed calls trigger | ✅ FUNCTIONAL | TriggerManager.TriggerSource.CALL |
| Acts on Her Own | Incoming SMS trigger | ✅ FUNCTIONAL | TriggerManager.TriggerSource.SMS |
| Local Intelligence | GPU layers slider | ✅ FUNCTIONAL | Passed as n_gpu_layers to llama.rn initLlama |
| Permissions | Individual permission toggles | ✅ FUNCTIONAL | PermissionsAndroid.request per permission; Settings redirect for denied |
| Permissions | Allow All switch | ✅ FUNCTIONAL | PermissionsAndroid.requestMultiple batch |
| Debug | Download Debug Info | ✅ FUNCTIONAL | Exports logs, config snapshot, diagnostics |

### S10.1 — Functional Config → Behavior E2E

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| CFG-001 | Provider change affects responses | Config → Switch from OpenAI to Anthropic → Chat → Send | Response comes from Anthropic (verify in debug info or response metadata) |
| CFG-002 | API key change takes effect | Config → Enter new API key → Chat → Send | New key used for auth; old key no longer used |
| CFG-003 | OAuth sign-in flow (OpenAI) | Config → OpenAI → "Sign in with ChatGPT" → PKCE OAuth → Return | OAuth token stored; "Signed in via subscription" shown; chat works without API key |
| CFG-004 | OAuth sign-in flow (GitHub Copilot) | Config → Copilot → "Sign in with GitHub" → Device code flow | Device code modal shows code + URI; after auth, token stored |
| CFG-005 | OAuth sign-out | Signed in via OAuth → "Sign out" | Token cleared; reverts to API key mode |
| CFG-006 | Temperature affects randomness | Config → Temperature 0 → Send "Pick a random number" twice → Compare | Both responses identical or nearly identical (deterministic) |
| CFG-007 | Temperature high = creative | Config → Temperature 2.0 → Send same prompt twice | Responses vary significantly |
| CFG-008 | Context window affects compaction | Config → Context 4096 → Chat 10 messages → Check Command → Memory Stats | Compaction triggers earlier (lower threshold) |
| CFG-009 | Max gen tokens limits response | Config → Max gen tokens 256 → Chat → Long question | Response cut short around 256 tokens |
| CFG-010 | Model change affects responses | Config → Change model → Chat → Send | Different model used (check debug info or response style) |
| CFG-011 | Local model download → chat works | Config → Local → Download Qwen3.5-0.8B → Wait → Chat | "✓ Model ready" shown; chat produces on-device response |
| CFG-012 | Local model browse → validate → chat | Config → Local → Browse → Pick .gguf → Validate | Validation animation → "✓ Model ready" or "✗ [error]" |
| CFG-013 | Local tool calling toggle | Config → Local → Enable tool calling → Chat → "What time is it?" | With toggle ON: tools available (~20K tokens used). OFF: no tool calls |
| CFG-014 | STT engine switch → voice | Config → STT → "Deepgram Nova-3" → Enter key → Voice → Speak | Deepgram used for transcription (higher accuracy) |
| CFG-015 | STT switch to local Whisper | Config → STT → "Local Model" → Download whisper-tiny → Voice → Speak | On-device transcription; no network needed |
| CFG-016 | TTS engine switch → voice | Config → TTS → "Deepgram Aura-2" → Enter key → Voice → Complete cycle | Deepgram TTS voice plays (different from Android built-in) |
| CFG-017 | TTS switch to local | Config → TTS → "Local Model" → Download → Voice → Complete cycle | On-device TTS; no network needed |
| CFG-018 | Telegram pairing full flow | Config → Connections → Telegram → Enter bot token → "Pair" → Wait for /start → Chat ID detected | Status transitions: idle → validating → waiting → found. Chat ID auto-filled |
| CFG-019 | Telegram test message | Config → Telegram → Fill token + chat ID → "Test" | Real message sent to Telegram; "Success" alert; status = "connected" |
| CFG-020 | Discord webhook test | Config → Discord → Enter webhook URL → "Test" | Real POST to webhook; message appears in Discord; "Success" alert |
| CFG-021 | Slack webhook test | Config → Slack → Enter webhook URL → "Test" | Real POST to webhook; message appears in Slack; "Success" alert |
| CFG-022 | Capability group disable → tool unavailable | Config → "What BAYMAX Can Do" → Toggle off "Communication" → Chat → "Send SMS" | Agent reports communication tools disabled |
| CFG-023 | Capability group enable → tool available | Config → Toggle on "Communication" → Chat → "Send SMS" | Agent attempts SMS tool |
| CFG-024 | Memory auto-summarization toggle | Config → Memory → Toggle off auto-summarization → Long chat | Context grows without compaction |
| CFG-025 | Memory retention change | Config → Memory → Set retention to 7 days | MemoryConsolidationWorker uses 7-day TTL for fact expiration |
| CFG-026 | Proactive enable/disable | Config → "Acts on Her Own" → Toggle off → Battery drops | No proactive notification when disabled |
| CFG-027 | Quiet hours suppress | Config → Quiet hours 00:00-23:59 → Trigger fires | All proactive notifications suppressed |
| CFG-028 | Morning briefing time change | Config → Morning briefing → Set to 06:00 | MorningBriefingWorker rescheduled for 06:00 |
| CFG-029 | Notification cooldown | Config → Set cooldown to 30 min → Trigger fires twice in 5 min | Only first notification; second suppressed |
| CFG-030 | GPU layers → inference performance | Config → GPU layers 0 (CPU only) → Chat → Local inference | Works but slower; vs GPU layers 99 (GPU offload) = faster |
| CFG-031 | Permission grant → tool works | Config → Permissions → Grant Location → Chat → "Where am I?" | Location tool succeeds |
| CFG-032 | Permission deny → tool blocked | Config → Permissions → Deny Location → Chat → "Where am I?" | Location tool reports permission denied |
| CFG-033 | Allow All permissions | Config → Permissions → "Allow All" toggle | All permissions requested in batch; granted count updates |
| CFG-034 | Debug info download | Config → "Download Debug Info" | Loading state → export completes; file saved |
| CFG-035 | Config auto-apply on change | Config → Change any setting → Wait 2.5s | Auto-apply triggers (restartAgent); "✓ Applied" indicator |
| CFG-036 | Config manual restart button | Config → Change setting → Tap restart button | Immediate agent restart with new config |
| CFG-037 | Device pairing code generation | Config → Telegram → Device Pairing → "New Code" | New 6-digit code generated; displayed in large mono font |
| CFG-038 | Paired device revoke | Config → Telegram → Device Pairing → "Revoke" on a device | Device removed from paired list |

### S10.2 — Stub / Partial Config Tests (Verify Graceful UX)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| STB-001 | Daily budget is display-only | Config → "How BAYMAX Thinks" → Observe daily budget field | Shows "$5.00"; field is NOT editable (onChangeText is no-op); no crash |
| STB-002 | Daily budget not enforced | Chat extensively (would exceed $5) → Check | No budget enforcement; no warning; agent continues working |
| STB-003 | Vision provider dropdown saves but doesn't route | Config → "How BAYMAX Sees" → Select "Anthropic" → Chat → Attach image → "Describe this" | Image analyzed by MAIN provider (not separate vision provider); config just stored |
| STB-004 | Image gen provider dropdown saves but hardcoded | Config → "How BAYMAX Sees" → Select "Stability AI" → Chat → "Generate an image of a cat" | GenerateImageTool uses OpenRouter + `google/gemini-2.5-flash-image` regardless of dropdown selection |
| STB-005 | Image gen with "Disabled" selected | Config → Image gen → "Disabled" → Chat → "Generate image" | Agent may still call generate_image tool (dropdown not enforced); OR tool may not be registered if disabled |
| STB-006 | Export Memory is fake | Config → Memory → "Export Memory (JSON)" | Loading spinner 1s → "Export Complete" alert → NO actual file in Downloads |
| STB-007 | Clear All Memory is fake | Config → Memory → "Clear All Memory" → Confirm "Erase Everything" | Alert "Memory Cleared" → BUT memories still exist in Room DB; Memory Screen still shows entries |
| STB-008 | Email channel test is generic | Config → Connections → Email → Enter address → "Test" | "Configuration looks good" alert (not actual email sent); status set to "connected" if fields filled |
| STB-009 | WhatsApp channel test is generic | Config → Connections → WhatsApp → Fill all fields → "Test" | "Configuration looks good" alert; no real WhatsApp API call |
| STB-010 | Signal channel test is generic | Config → Connections → Signal → Fill all fields → "Test" | "Configuration looks good" alert; no real Signal API call |
| STB-011 | Matrix channel test is generic | Config → Connections → Matrix → Fill all fields → "Test" | "Configuration looks good" alert; no real Matrix API call |

---

## 12. Suite 11 — UX / Visual / Interaction Tests

> **Goal**: Verify animations, transitions, visual feedback, touch interactions, and overall user experience quality.  
> **When to run**: Every release, after UI refactors.

### S11.1 — Onboarding UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-001 | Onboarding step indicator animation | Progress through all 4 steps | Active dot widens (24px) + turns cyan; previous dots shrink (8px) + dim; transition is smooth |
| UX-002 | Onboarding gradient background | View any onboarding step | Gradient from spaceBlack → midnightBlue; consistent across all steps |
| UX-003 | Feature list layout (Welcome) | View step 0 | 3 feature rows with cyan Ionicons (chatbubbles, mic, globe) + text; evenly spaced |
| UX-004 | Provider cards visual (Setup) | View step 1 | Provider options render as GlassCards; selected state has border highlight |
| UX-005 | Skip button visible and styled | View steps 1-2 | "Skip" button is visible, tappable, doesn't look like primary action |
| UX-006 | Complete button on final step | View step 3 | "Complete" button is prominent; tapping it transitions to main app smoothly |

### S11.2 — Navigation Dock UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-007 | Dock floating glass effect | View dock on any screen | BlurView with glass tint; semi-transparent; floats above content |
| UX-008 | Active tab scale animation | Tap different tabs | Active icon scales to 1.25x with spring animation; previous scales back to 1x |
| UX-009 | Active tab glow effect | Tap a tab | Subtle dark glow (opacity 0.35) appears behind active icon |
| UX-010 | Dock icon mapping | View all tabs | Voice=mic, Chat=chatbubble, Command=flash, Swarm=globe, Config=options. Active=filled; inactive=outline |
| UX-011 | Dock hidden on keyboard | Chat → Open keyboard | Dock fades out (baymaxKeyboardVisible event); reappears when keyboard dismissed |
| UX-012 | Side rail on landscape/tablet | Rotate to landscape (or tablet) | FloatingDock replaced by SideRail on left (72px wide); same tabs; vertical layout |
| UX-013 | Safe area insets respected | View dock on device with notch/navigation bar | Dock doesn't overlap system UI; proper bottom padding |

### S11.3 — Chat UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-014 | Message bubble glass effect | View user and assistant messages | BlurView bubbles with glass translucency; swarm visible behind at 0.15 opacity |
| UX-015 | User vs assistant bubble alignment | View conversation | User bubbles right-aligned; assistant bubbles left-aligned |
| UX-016 | Thinking indicator dots animation | Send message → Observe thinking | 3 dots animate in sequence: opacity cycles 0.3→1→0.3 with staggered delays (150ms apart) |
| UX-017 | Streaming text appearance | Send message → Observe response | Text appears token-by-token; bubble smoothly grows; no layout jumps |
| UX-018 | Chat input bar glass effect | View chat input | BlurView input bar (intensity=28, tint=dark); semi-transparent |
| UX-019 | Chat input auto-expand | Type multi-line text | Input height grows from MIN (40px) to MAX (120px) based on content; scrolls internally beyond MAX |
| UX-020 | Chat input height resets on clear | Type multi-line → Send | Input shrinks back to MIN_INPUT_HEIGHT after text cleared |
| UX-021 | Send button state transitions | Type/clear text; add/remove attachment | Enabled (hasText OR hasAttachments) AND NOT isThinking. Disabled otherwise. Visual feedback on state |
| UX-022 | Stop button visible during thinking | Send message → While thinking | Stop button replaces send button; visible until response starts |
| UX-023 | Image attachment thumbnail strip | Attach 3 images | Horizontal scroll strip above input; thumbnails with X remove button; smooth scroll |
| UX-024 | Image attachment remove animation | Tap X on thumbnail | Thumbnail removed; strip re-layouts smoothly |
| UX-025 | Tool call collapsible animation | Receive tool call response | CollapsibleToolGroup: collapsed by default showing tool name; expand reveals params + result; smooth height animation |
| UX-026 | FlatList separator spacing | View multiple messages | Consistent spacing.sm gap between messages (ItemSeparator) |
| UX-027 | Chat input icons layout | View input bar | Mic icon, image picker, camera, file picker, send/stop button — all visible; proper spacing |
| UX-028 | Long-press copy feedback | Long-press message | Visual feedback (highlight/ripple); copy action triggered |

### S11.4 — Voice Screen UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-029 | Plasma orb idle animation | Navigate to Voice (init phase) | Orb: continuous slow rotation (8s loop); breathing pulse (scale 0.95→1.05); subtle glow at 0.3 opacity |
| UX-030 | Plasma orb listening state | Mic activated → Listening phase | Orb: faster pulse; glow increases; reacts to audioLevel (voiceAmplitude) |
| UX-031 | Plasma orb thinking state | Processing phase | Orb: thinking animation; different color/speed from listening |
| UX-032 | Plasma orb speaking state | TTS playing | Orb: speaking animation; audio-reactive to TTS output |
| UX-033 | FloatingTokens transcript display | Voice → Speak → See live transcript | Words appear as floating tokens with: varied font sizes, random vertical offsets, HDR glow text shadows, staggered fade-in animation (token-by-token) |
| UX-034 | FloatingTokens "above" vs "below" | Transcript above orb; response below | Position prop controls vertical placement around the swarm orb |
| UX-035 | Phase transition smoothness | Complete full voice cycle | Transitions listening→processing→speaking→listening are smooth; no flicker; status text updates |
| UX-036 | Voice status text | Observe each phase | Status text shows phase name; transitions match orb animation |
| UX-037 | Neural swarm full opacity on voice | Navigate to Voice | SwarmCanvas at opacity=1.0 (full brightness); live particle animation |

### S11.5 — Command Center UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-038 | Status pill animation | Tasks running → Command | "Active" status pill with animated pulsing dot (opacity cycles 0.3→1 via withRepeat spring) |
| UX-039 | Status pill color states | Observe idle/active/error | Idle=tertiary, Active=cyan with pulse, Error=red |
| UX-040 | Summary bar layout | View Command header | 4 columns (Tasks/Scheduled/Triggers/Sessions) with dividers; large mono numbers; uppercase labels |
| UX-041 | Running badge counter | Multiple running tasks | Badge next to "Command Center" title shows running count in cyan mono font |
| UX-042 | Empty state icon animation | View empty section | AnimatedEmptyIcon: scale breathes 1→1.06 with repeating spring (damping=3, stiffness=30) |
| UX-043 | Task card progress bar | Running task | GlassProgressBar fills with color matching status; percentage text updates |
| UX-044 | Task status badge colors | View various task states | Running=cyan with PulsingDot, Pending=amber with time icon, Done=green with checkmark, Failed=red with close |
| UX-045 | Trigger type badge colors | View various trigger types | Event=cyan+flash, Condition=warning+gitbranch, Schedule=violet+calendar, Webhook=rose+globe, Location=green+location |
| UX-046 | Collapsible section animation | Expand/collapse sections | Smooth height animation; icon rotates; content fades in/out |
| UX-047 | Pull-to-refresh visual | Pull down on Command | Cyan refresh control spinner; spaceBlack background |
| UX-048 | Session card expand/collapse | Tap session card | Collapsed: title + preview (2 lines). Expanded: full summary + metadata + time. Chevron rotates |
| UX-049 | Memory stats progress bar color | Various usage levels | <50% = cyan, 50-80% = warning, >80% = error |
| UX-050 | Clear working memory alert | Tap "Clear Working Memory" | Alert with title "Clear Working Memory", descriptive body, Cancel + destructive "Clear" buttons |
| UX-051 | Glass header blur effect | View Command header | BlurView intensity=30 tint=dark; subtle glass effect; gradient line at bottom |

### S11.6 — Swarm Screen UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-052 | Disconnected rotating globe | Swarm → Disconnected state | RotatingGlobe: globe-outline icon rotates 360° over 12s (linear easing); repeating |
| UX-053 | Connection status pulsing dot | Swarm → Connected | PulsingDot: green dot opacity cycles 1→0.3 over 1s (ease in-out) |
| UX-054 | Peer online/offline indicators | View peers list | Online=green dot (10px), Offline=gray dot; positioned in header row |
| UX-055 | Capability badges truncation | Peer with 5+ capabilities | First 3 shown as badges; "+2 more" text |
| UX-056 | Feed message type badges | View feed with various types | Colored badges: Chat=cyan, Task=violet, Holon=amber, Rep=lime. Each with distinct icon |
| UX-057 | Feed auto-scroll to bottom | New message arrives | feedScrollRef.current.scrollToEnd with animated=true (100ms delay) |
| UX-058 | Task accept/reject buttons | View pending task | Accept: green border/bg + checkmark. Reject: red border/bg + close. Both with press feedback |
| UX-059 | Task progress bar + time remaining | In-progress task | GlassProgressBar with cyan fill; percentage text; "Xm Xs left" countdown |
| UX-060 | Stat boxes layout | View swarm stats | Grid of StatBoxes with cyan icons, large mono value, uppercase label |
| UX-061 | Identity card reputation tier | View identity card | Tier badge with correct icon + color: New=leaf+gray, Trusted=shield+blue, Veteran=ribbon+violet, Elite=diamond+gold |
| UX-062 | Edit name inline UX | Swarm → Tap edit name | Inline GlassInput appears; save button; name updates on confirm |
| UX-063 | Connect button loading state | Tap Connect | connectLoading: button shows spinner; disabled during connection attempt |
| UX-064 | GlassCard components | View any glass card | GlassCard: rounded corners, glass border, semi-transparent bg, consistent spacing |

### S11.7 — Config Screen UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-065 | Glass header with restart button | View Config header | Title "Config"; restart button with play icon + "Apply" text; cyan tint when config is dirty |
| UX-066 | Applied indicator | Change config → Wait for auto-apply | "✓ Applied" text or green indicator; fades after delay |
| UX-067 | Restarting spinner | Tap restart → During restart | Button shows loading state; "Restarting..." text |
| UX-068 | CollapsibleSection expand animation | Tap section header | Smooth height reveal; chevron icon rotates down→up; content fades in |
| UX-069 | GlassDropdown UX | Tap any dropdown | Options list appears; current selection highlighted; tap to select; smooth close |
| UX-070 | GlassInput UX | Tap any input field | Focus border highlight (cyan tint); placeholder text visible; secure fields masked |
| UX-071 | GlassSlider UX | Drag any slider | Track fills with color; thumb moves smoothly; value label updates in real-time |
| UX-072 | GlassToggle UX | Tap any toggle | Smooth animation between on/off; track color changes; thumb slides |
| UX-073 | GlassModal UX | Trigger clear memory modal | Backdrop blur/dim; modal slides/fades in; title, body, action buttons; close on backdrop tap |
| UX-074 | Channel tile expand/collapse | Config → Connections → Tap channel | Tile expands to show fields + setup steps + Test/Save buttons; collapse on re-tap |
| UX-075 | Channel status dot colors | View channel tiles | Connected=green, Error=red, Disabled=gray dot; updates on toggle/test |
| UX-076 | Telegram pairing status transitions | Start Telegram pairing | idle → validating (spinner) → waiting (bot verified, "Send /start") → found (🎉) or error (❌). Each state has distinct visual |
| UX-077 | Device pairing code display | View pairing code | Large 28px mono font, letter-spacing 8, cyan color; "New Code" button beside |
| UX-078 | OAuth device code modal | Config → Copilot → Sign in | Modal: verification URI + user code (large display) + "⏳ Waiting..." spinner + provider hint |
| UX-079 | Anthropic code paste modal | Config → Anthropic → Sign in | Modal: instructions + paste input (multiline, autofocus) + Submit button |
| UX-080 | Local model download progress | Config → Local → Download | Progress bar fills; percentage text; transitions: checking → downloading (progress%) → validating (spinner) → ready (✓) or error (✗) |
| UX-081 | STT/TTS model status indicators | Config → Speaks & Listens → Local | Download button → downloading → validating (spinner + text) → "✓ Model ready" (green) or "✗ [error]" (red) |
| UX-082 | Capability groups visual | Config → "What BAYMAX Can Do" | Groups as glass cards; icon + title + toggle per group; items as bullet points when expanded |
| UX-083 | Disabled capability group dimmed | Toggle off a group | Group card visually dimmed (groupDisabled style); title grayed; items hidden |
| UX-084 | Permissions panel grouped layout | Config → Permissions | Groups: Essential (green dot), Communication (cyan), Productivity (warning), Device & Sensors (gray). Permission rows with icon + label + toggle |
| UX-085 | Permission denied → Settings redirect | Tap permanently denied permission toggle | Alert: "Permission Denied" + "Open Settings" button → Linking.openSettings() |
| UX-086 | Background location special flow | Tap Background Location toggle | Alert: "Location Required First" if foreground not granted. Or "Select 'Allow all the time'" + "Open Settings" on API 30+ |
| UX-087 | Debug info card warm tint | View bottom of Config | Amber-tinted glass card with download + bug icons; "Download Debug Info" title; chevron |
| UX-088 | Proactive subsection layout | Config → "Acts on Her Own" → Enable | Quiet hours: start/end time fields side-by-side. Briefings: toggle + time field rows. Cooldown: slider. Triggers: toggle list with descriptions |
| UX-089 | Config scroll + keyboard | Config → Tap input → Keyboard opens | Content scrolls so focused input is above keyboard (keyboardShouldPersistTaps="always") |

### S11.8 — Neural Swarm Background UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-090 | Swarm canvas always alive | Navigate between all tabs | SwarmCanvas renders continuously; particles move; never stops |
| UX-091 | Swarm opacity per screen | Visit each tab → Observe background | Voice=1.0 (full), Chat=0.15 (dim), Command=0.08 (very dim), Swarm=0.05, Config=0.05 |
| UX-092 | Swarm emotion blending | Different agent emotions | SwarmDirector drives EmotionBlender → EmotionPalette changes particle colors/behavior |
| UX-093 | Swarm audio reactivity | Voice → Speak → Observe swarm | VoiceAmplitude feeds into swarm; particles react to voice input |
| UX-094 | Swarm 3D camera | Observe swarm canvas | Camera3D provides subtle depth/perspective; particles have z-ordering |

### S11.9 — Memory Screen UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-095 | Memory card category badge colors | View memory cards | Core=primary blue, Daily=secondary green, Conversation=accent red. Badge: colored bg (0.2 alpha) + border (0.4 alpha) + colored label (11px) |
| UX-096 | Memory search input styling | View search field | minHeight 48px; rounded (radii.lg); panel bg; subtle border; placeholder "Search memories..." in textPlaceholder color; body font |
| UX-097 | Category filter chip active state | Tap filter chip | Active chip: filled with category color bg + matching border; text = background color (inverted). Inactive: panel bg + subtle border + text color |
| UX-098 | Category filter "All" chip | Tap "All" chip | Uses primary color when active; shows all memories regardless of category |
| UX-099 | Memory card layout hierarchy | View memory card | Top: category badge + score (row) → key text (bodyMedium) → content (body, 3 lines max) → timestamp (muted, 11px). Delete button top-right (trash icon, panel bg, accent color) |
| UX-100 | Memory card content truncation | Store long fact → View card | Content shows max 3 lines (numberOfLines={3}); remaining text truncated with ellipsis. **No way to see full content** |
| UX-101 | Memory card delete button placement | View card | Trash icon button pinned to top-right; padding 8px; panel bg; doesn't overlap content |
| UX-102 | Memory card delete confirmation alert | Tap trash → Observe | Alert title: "Delete Memory". Message: `Delete memory "[key]"?`. Buttons: Cancel (cancel style), Delete (destructive style, red) |
| UX-103 | Memory Screen loading state | Navigate to Memory Screen | ActivityIndicator (large, primary color) + "Loading memories..." text; centered vertically; no content flash |
| UX-104 | Memory Screen error state | Memory API fails | Accent-bordered card with error text (accent color, bodyMedium) + "Retry" button (panel bg, label variant, self-start aligned) |
| UX-105 | Memory Screen error retry | Tap "Retry" after error | loadMemories() called again; loading state shown; if success, memories appear |
| UX-106 | Memory Screen empty state (no memories) | No stored memories | Centered: cube-outline icon (48px, textMuted) + "No memories stored yet." (bodyMedium) + "Chat with the agent to store memories." (muted, centered) |
| UX-107 | Memory Screen empty search state | Search returns no results | "No memories match your search." text (bodyMedium, centered) — different message from no-data empty state |
| UX-108 | Relevance score display | Search memories | "X% match" text in muted style (11px) positioned next to category badge in same row |
| UX-109 | Entry count badge | View "Memory Store" header | Right side of header: count badge in mono font (14px) inside panel-bg rounded container (radii.md, px=12, py=6) |
| UX-110 | Memory Store header layout | View top section | Raised surface card (radii.lg); "Memory Store" title (left) + count badge (right) in row; search below; filter chips below search |
| UX-111 | Sidebar vs standard layout | Test on tablet (sidebar=true) | Sidebar: display title "Memory" at top, no subtitle. Standard: display title "Memory" + subtitle "View, search, and delete stored memories." Different padding (pb=40 vs pb=140 for dock) |
| UX-112 | Auto-refresh on screen focus | Switch to other tab → Switch back to Memory | useFocusEffect fires loadMemories(); loading indicator may flash briefly; data refreshed |
| UX-113 | Delete → count updates immediately | Delete a memory → Check count | Count badge decrements by 1 immediately (optimistic update via setCount(prev - 1)) |
| UX-114 | Delete → activity log entry | Delete a memory → Navigate to Activity | Activity item logged: kind="action", source="memory", title="Memory deleted", detail=[key] |
| UX-115 | ⚠️ No tap-to-expand interaction | Tap on memory card body area (not delete) | **Nothing happens.** Card body is not Pressable. No expand, no detail view, no navigation. Verify: no crash, no unexpected behavior |
| UX-116 | ⚠️ No edit affordance | Inspect memory card for edit icon/button | **No edit icon, no pencil icon, no "Edit" text.** Only affordance is delete (trash icon). Verify: no hidden gestures (double-tap, long-press) trigger edit |
| UX-117 | ⚠️ No add button | Inspect Memory Screen for "+" or "Add" button | **No add button anywhere on screen.** Only way to create memories is through agent chat. Verify: no FAB, no header action |

### S11.10 — IntegrationsScreen UX

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-118 | IntegrationCard layout | View any card | Raised surface, radii.xl, subtle border; header row: title + checkmark (if enabled) + toggle + chevron |
| UX-119 | IntegrationCard enabled state | Enable integration | Checkmark-circle (green/secondary) appears next to name; fields visible; setup guide expandable |
| UX-120 | IntegrationCard disabled state | Disable integration | "Disabled" text shown; no fields; no setup guide |
| UX-121 | IntegrationCard expand → setup guide | Enable + expand | "Setup guide" label with bullet list of instruction steps in muted text |
| UX-122 | SecretField input masking | View any token/key field | secureTextEntry=true; dots/bullets mask input; placeholder visible when empty |
| UX-123 | Telegram detect button states | Idle vs busy | Idle: raised bg + "Detect chat from Telegram updates". Busy: panel bg + "Detecting chat..." + disabled |
| UX-124 | Telegram detect status messages | Various detect outcomes | Success: "Detected chat ID: [id]". No messages: "No chat found yet...". API error: "Telegram API request failed: [desc]". No token: "Paste Bot token first." |
| UX-125 | Device pairing code visual | View pairing code | Large text (28px), title variant, letter-spacing 8; "------" when no code; "New Code" button inline |
| UX-126 | Paired devices list | View paired devices | Each row: "{senderName} (ID: {senderId})" on left, "Revoke" text (red #FF6B6B) on right |
| UX-127 | Save status indicator | View IntegrationsScreen | "Autosave enabled" → "Saved locally" after changes. Mono variant, textMuted color |
| UX-128 | Sidebar grid tiles | Tablet/landscape → IntegrationsScreen | Square tiles in 2-4 column grid; each: title top, status icon + "Connected"/"Off" bottom; border = secondary if enabled |
| UX-129 | Sidebar bottom sheet modal | Tap tile in sidebar | Modal slides up from bottom; scrim backdrop; rounded top corners; title + toggle + close (X); scrollable content |
| UX-130 | Sidebar tile press feedback | Press tile | Visual feedback on press (opacity or highlight) |
| UX-131 | Auto-expand on enable | Toggle integration ON | Expanded state automatically set to true; card/sheet reveals fields immediately |

### S11.11 — Global UX Patterns

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| UX-103 | Glass design language consistency | Visit all screens | All cards use glass translucency (BlurView); dark tint; subtle borders; consistent spacing and typography |
| UX-104 | Typography hierarchy | Inspect text across app | Display: large tracking. Body: regular. Mono: for numbers/codes. Bold: for titles. Consistent font families |
| UX-105 | Color consistency | Inspect across app | Cyan=primary accent, Violet=secondary, Rose=tertiary. Success=green, Warning=amber, Error=red. Text: primary/secondary/tertiary hierarchy |
| UX-106 | Safe area handling all screens | View on notched device | All screens respect safe area insets (useSafeAreaInsets); no content behind system bars |
| UX-107 | Edge-to-edge with translucent bars | View on Android API 36+ | StatusBar translucent + transparent; content extends behind; barStyle="light-content" |
| UX-108 | Smooth tab transitions | Switch tabs rapidly | No flash of empty content; active screen renders immediately; background opacity transitions smoothly |
| UX-109 | Spring animation quality | Observe all spring animations | Springs feel natural (snappy/gentle configs from theme/animations); no overshooting or jittering |
| UX-110 | Dark theme consistency | View entire app | All backgrounds are dark (spaceBlack/midnightBlue/abyss); no light mode leaks; white text on dark |

---

## 13. Suite 12 — Missing Feature Deep-Dive Tests

> **Goal**: Comprehensive testing of features not fully covered in previous suites: image workflows, voice dictation in chat, camera, image recognition, image generation, media gallery, Google services (Calendar/Gmail), AppFunctions, web tools, app management, UI automation, and long-running autonomous tasks.  
> **When to run**: Nightly + Release.

### S12.1 — Image Upload & Attachment in Chat

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-001 | Pick image from gallery | Chat → Tap image picker icon → Gallery opens → Select image | ImagePicker.launchImageLibraryAsync; selected image URI added to attachedImages state; thumbnail appears in horizontal strip above input |
| FT-002 | Pick multiple images | Chat → Tap image picker → Select image → Tap picker again → Select another | 2 thumbnails in attachment strip; both URIs in attachedImages array |
| FT-003 | Remove attached image | Attach 2 images → Tap X on first thumbnail | First removed; second remains; strip re-layouts |
| FT-004 | Send text + image | Attach image → Type "What is this?" → Send | Message sent with imageUris array; user bubble shows image; agent receives image context |
| FT-005 | Send image without text | Attach image → Tap send (no text) | canSend=true (hasAttachments); message sends with image only |
| FT-006 | Image permission request | Chat → Tap image picker (no permission) | requestMediaLibraryPermissionsAsync called; permission dialog appears |
| FT-007 | Image permission denied | Deny gallery permission → Tap picker | Alert: "Please grant photo library access"; picker doesn't open |
| FT-008 | Image thumbnail renders correctly | Attach image → View strip | Thumbnail: 60x60, cover resize, rounded corners; X button overlaid; file:// prefix added for local paths |
| FT-009 | Agent response with images | Agent calls camera/screenshot tool → Response contains images | Agent bubble displays image(s); imagePaths mapped to imageUris with file:// prefix |

### S12.2 — Take Photo in Chat

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-010 | Take photo via chat input | Chat → Tap camera icon → Camera opens → Take photo | ImagePicker.launchCameraAsync; captured photo URI added to attachedImages; thumbnail appears |
| FT-011 | Camera permission request | Chat → Tap camera (no permission) | requestCameraPermissionsAsync called; permission dialog |
| FT-012 | Camera permission denied | Deny camera → Tap camera icon | Alert: "Please grant camera access to take photos." |
| FT-013 | Cancel camera | Chat → Tap camera → Cancel in camera UI | No image added; input bar unchanged |
| FT-014 | Take photo + send with question | Take photo → Type "Describe this" → Send | Photo + text sent; agent analyzes image |

### S12.3 — Voice Dictation in Chat (Mic Button)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-015 | Start dictation | Chat → Tap mic button in input bar | isRecording=true; voice.start() called; input field shows editable=false; mic icon changes to indicate recording |
| FT-016 | Stop dictation → text appended | Recording → Tap mic button again | voice.stop() returns transcribed text; text appended to draft (with space if existing text); isRecording=false; input editable again |
| FT-017 | Dictation appends to existing text | Type "Hello" → Tap mic → Speak "world" → Stop | Draft becomes "Hello world" (trimmed concatenation) |
| FT-018 | Dictation on empty input | Empty input → Tap mic → Speak → Stop | Draft set to transcribed text |
| FT-019 | Dictation short/meaningless input | Tap mic → Say nothing / very short sound → Stop | Text shorter than threshold ignored; draft unchanged |
| FT-020 | Dictation → send flow | Dictate text → Stop → Tap send | Transcribed text sent as chat message |
| FT-021 | Input disabled during recording | Start recording → Try typing | editable=false; keyboard doesn't appear; only stop mic available |

### S12.4 — Voice Screen: Always-On Mic with VAD

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-022 | Mic always on when Voice active | Navigate to Voice → Wait | Mic stream starts immediately (isActive=true); phase="listening"; audio stream continuously captured |
| FT-023 | VAD: silence = no STT send | Voice screen active → Stay silent for 30s | Mic captures audio but VAD detects no speech (vadSmoothedEnergy < VAD_THRESHOLD=0.003); no audio sent to Deepgram; no API cost; phase stays "listening" |
| FT-024 | VAD: speech onset detected | Voice screen → Start speaking | vadSmoothedEnergy rises above VAD_THRESHOLD; after VAD_SPEECH_ONSET_MS (80ms), vadIsSpeech=true; preroll buffer flushed to Deepgram; live audio streaming begins |
| FT-025 | VAD: preroll buffer captures start of speech | Voice screen → Start speaking abruptly | Last VAD_PREROLL_CHUNKS (5) audio chunks before speech onset are sent first, so beginning of utterance isn't lost |
| FT-026 | VAD: silence after speech → end of utterance | Speaking → Stop → Wait 1.2s | vadSmoothedEnergy drops below threshold; after VAD_SILENCE_MS (1200ms), vadIsSpeech=false; Deepgram connection closed; transcript finalized |
| FT-027 | VAD: minimum speech threshold | Voice screen → Very quiet/ambient noise | Background noise below VAD_THRESHOLD (0.003 = very sensitive); no false triggers; stays in listening |
| FT-028 | VAD: EMA smoothing prevents flicker | Voice screen → Speak with pauses | VAD_EMA_ALPHA (0.4) smooths energy; brief pauses (<1.2s) don't falsely end utterance |
| FT-029 | Mic stops when leaving Voice | Voice → Switch to Chat tab | isActive becomes false; mic stream stops; VAD state reset; no background audio capture |
| FT-030 | Mic auto-restarts after TTS | Voice → Speak → Agent responds → TTS plays → TTS ends | Phase: listening → processing → speaking → listening. Mic auto-restarts; VAD resets; ready for next utterance |
| FT-031 | Voice amplitude feeds swarm | Voice → Speak → Observe swarm animation | VoiceAmplitude.feedAmplitude(db) called with metering data; swarmStore.setAmplitude updates; particles react to voice energy |
| FT-032 | Silence simulation when no metering | Voice → Android STT (no raw audio metering) | VoiceAmplitude.simulateListening() provides gentle pulsing; swarm shows subtle breathing animation |

### S12.5 — Image Recognition & Vision

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-033 | Image analysis via chat attachment | Attach photo → "What's in this image?" → Send | Agent receives image; routes to vision-capable provider; ImageAnalyzeTool returns delegation instruction; orchestrator uses vision provider; description in response |
| FT-034 | Image analysis via file path | Chat → "Analyze the image at /sdcard/DCIM/photo.jpg" | ImageAnalyzeTool with image_path; vision delegation; analysis returned |
| FT-035 | Image analysis via URL | Chat → "Analyze https://example.com/photo.jpg" | ImageAnalyzeTool with image_url; vision delegation; analysis returned |
| FT-036 | Image analysis custom question | Attach image → "How many people are in this photo?" | Custom question passed to vision provider; specific answer returned |
| FT-037 | OCR text extraction | Chat → "Read text from this image" + attach image | OCRTool called; text extracted via vision_provider method; OCR result in response |
| FT-038 | OCR from screenshot | Chat → "Take a screenshot and read the text" | ScreenshotTool → image path → OCRTool → text extracted |
| FT-039 | Barcode/QR scan | Chat → "Scan the barcode in this image" + attach | BarcodeScanTool called; barcode data returned |
| FT-040 | QR code generation | Chat → "Generate a QR code for https://example.com" | QRCodeTool called; QR image generated; image path returned |

### S12.6 — Image Generation

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-041 | Generate image via chat | Chat → "Generate an image of a sunset over mountains" | GenerateImageTool called; POST to OpenRouter with google/gemini-2.5-flash-image model; image data returned; saved to cache dir; file path in response |
| FT-042 | Generated image displayed in chat | Generate image → View response | Agent bubble shows generated image (attachments field with file path); image renders in bubble |
| FT-043 | Image generation with multipart response | Generate → Model returns text + image | Both text description and image displayed; base64 decoded or URL downloaded |
| FT-044 | Image generation no API key | No API key → "Generate image" | Error: "No API key configured." in tool result |
| FT-045 | Image generation API error | Invalid key → "Generate image" | Error: "Image generation failed (HTTP [code]): [details]" |
| FT-046 | Image generation timeout | Slow response → Wait 120s | 120s timeout (timeoutMs); error if exceeded |
| FT-047 | Image gen provider dropdown ignored (⚠️) | Config → "How BAYMAX Sees" → Select "Stability AI" → Chat → "Generate image" | GenerateImageTool ALWAYS uses OpenRouter + google/gemini-2.5-flash-image regardless of dropdown. ⚠️ Known: imageGenProvider config not wired to tool |

### S12.7 — Media Gallery & Photo Search

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-048 | Browse photos | Chat → "Show me my recent photos" | MediaGalleryTool called with media_type="images"; returns list of images with path, date, size |
| FT-049 | Browse videos | Chat → "List my videos" | MediaGalleryTool with media_type="videos"; returns videos with path, date, size, duration |
| FT-050 | Browse both media types | Chat → "Show my media" | MediaGalleryTool with media_type="both"; mixed results |
| FT-051 | Sort media by date | Chat → "Show my newest photos" | sort_by="date" (default); newest first |
| FT-052 | Sort media by size | Chat → "Show my largest photos" | sort_by="size"; largest first |
| FT-053 | Limit results | Chat → "Show 5 recent photos" | limit=5; exactly 5 results returned |
| FT-054 | Media permission required | No photo permission → "Show photos" | MediaGalleryTool requires READ_MEDIA_IMAGES; reports permission needed |
| FT-055 | Media location info | Chat → "Where was this photo taken?" + photo path | MediaLocationTool extracts EXIF GPS data from image |

### S12.8 — Google Services (Calendar & Email)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-056 | Read calendar events | Chat → "What's on my calendar this week?" | CalendarTool action=read, days_ahead=7; queries CalendarContract; returns event list with title, start/end, location, description |
| FT-057 | Create calendar event | Chat → "Create a meeting tomorrow at 2pm titled 'Team sync'" | CalendarTool action=create; ContentValues inserted to CalendarContract.Events; event created |
| FT-058 | Update calendar event | Chat → "Move my 2pm meeting to 3pm" | CalendarTool action=update with event_id; ContentValues updated |
| FT-059 | Delete calendar event | Chat → "Cancel my Team sync meeting" | CalendarTool action=delete with event_id; event removed |
| FT-060 | Calendar permission required | No calendar permission → "What's on my calendar?" | CalendarTool requires READ_CALENDAR; reports permission needed |
| FT-061 | Compose email | Chat → "Send an email to boss@company.com about project update" | EmailComposeTool called; Intent.ACTION_SEND or SMTP relay; email composed with recipient, subject, body |
| FT-062 | Email with SMTP relay | Configure email SMTP relay in Config → Send email via chat | EmailChannel uses SMTP relay endpoint (SendGrid/Mailgun); POST with API key |
| FT-063 | Email fallback to Intent | No SMTP configured → Send email via chat | EmailChannel falls back to Intent.ACTION_SEND; email app chooser opens |

### S12.9 — AppFunctions Integration (Android 16+)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-064 | Discover app functions | Chat → "What app functions are available?" | AppFunctionsDiscoveryTool called; on API 36+: queries AppFunctions API; returns list with IDs, params, descriptions. On API <36: error with fallback suggestion |
| FT-065 | Discover with query filter | Chat → "Find app functions for creating notes" | query="create note"; filtered results returned |
| FT-066 | Discover by package | Chat → "What functions does [package] expose?" | package_name filter; only functions from that app |
| FT-067 | Execute app function | Chat → "Create a note using [app] with title 'Shopping'" | ExecuteAppFunctionTool with function_id + package_name + parameters; function executed; result returned |
| FT-068 | AppFunctions on older Android | API <36 device → "Discover app functions" | Error: "AppFunctions requires Android 16 (API 36) or higher. This device is running API [X]." + fallback suggestion |
| FT-069 | AppFunctions fallback tools | AppFunctionsTool on API <36 → Use send_data or launch_deep actions | Fallback: uses Intent-based interactions (launch_deep, send_data) instead of native AppFunctions |

### S12.10 — Web Search, Fetch & Scrape

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-070 | Web search (Brave) | Chat → "Search the web for latest AI news" | WebSearchTool called; Brave Search API with API key from SecurePrefs; structured results with title, URL, snippet |
| FT-071 | Web search result count | Chat → "Search for 'Kotlin' with 10 results" | count=10; up to 10 results returned (max 20) |
| FT-072 | Web search no API key | No Brave API key → "Search the web" | Error or falls back; reports missing key |
| FT-073 | Web fetch page content | Chat → "Fetch the content of https://example.com" | WebFetchTool called; OkHttp GET; returns page text (up to max_length=10000 chars) |
| FT-074 | Web fetch with length limit | Chat → "Fetch example.com, first 500 chars" | max_length=500; response truncated |
| FT-075 | Web fetch invalid URL | Chat → "Fetch not-a-real-url" | HTTP error; graceful error message |
| FT-076 | Web scrape with selectors | Chat → "Scrape the headlines from https://news.ycombinator.com" | WebScrapeTool called; CSS selectors applied; extracted text/HTML returned |
| FT-077 | Open URL in browser | Chat → "Open https://example.com in the browser" | OpenBrowserTool called; Intent(ACTION_VIEW, Uri.parse(url)); browser opens |
| FT-078 | Web API call | Chat → "Make a GET request to https://api.example.com/data" | WebApiTool called; HTTP request executed; JSON response returned |

### S12.11 — App Management & Control

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-079 | Launch app by name | Chat → "Open Twitter" | LaunchAppTool called; resolves package name; context.startActivity with launch intent; Twitter opens |
| FT-080 | Launch app by package | Chat → "Launch com.twitter.android" | LaunchAppTool with package name; app launched |
| FT-081 | List installed apps | Chat → "What apps are installed?" | ListAppsTool called; queries PackageManager; returns app list with names, packages, versions |
| FT-082 | App info lookup | Chat → "Tell me about the Twitter app" | AppInfoTool or PackageInfoTool; returns version, install date, permissions, size |
| FT-083 | Uninstall app | Chat → "Uninstall [app name]" (with approval) | UninstallAppTool called; Intent(ACTION_DELETE, package:URI); uninstall confirmation dialog |
| FT-084 | Clear app data | Chat → "Clear data for [app]" (with approval) | ClearAppDataTool called; clears app cache/data |
| FT-085 | Fire arbitrary intent | Chat → "Open the Twitter new post screen" | IntentTool called; Intent with action, data URI (e.g. twitter://post?message=...), package; Twitter compose screen opens |
| FT-086 | Intent with extras | Chat → "Open Google Maps directions to 123 Main St" | IntentTool with action=VIEW, data=geo: or google.navigation URI, extras |
| FT-087 | App notifications tool | Chat → "Check my recent notifications" | AppNotificationsTool queries notification history; returns recent notifications |
| FT-088 | Process list | Chat → "What's running on my device?" | ProcessListTool; lists running processes |

### S12.12 — UI Automation Tools (Accessibility Service)

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-089 | Enable UI automation | DeviceScreen → Accessibility → Enable → Opens Android Settings | executeAndroidToolAction("ui_automation_enable"); redirects to Accessibility settings; user enables Baymax service |
| FT-090 | Check UI automation status | DeviceScreen → View accessibility status | executeAndroidToolAction("ui_automation_status"); returns {enabled, connected} |
| FT-091 | UI tap by coordinates | Chat → "Tap at position 500, 800" | android_device.ui.tap with x,y coordinates; accessibility service performs tap |
| FT-092 | UI tap by text | Chat → "Tap on the 'Submit' button" | android_device.ui.click_text with target text; accessibility service finds and taps element |
| FT-093 | UI swipe gesture | Chat → "Swipe up on the screen" | android_device.ui.swipe with direction/coordinates; accessibility service performs swipe |
| FT-094 | UI back button | Chat → "Press the back button" | android_device.ui.back; accessibility service dispatches GLOBAL_ACTION_BACK |
| FT-095 | UI home button | Chat → "Go to home screen" | android_device.ui.home; GLOBAL_ACTION_HOME |
| FT-096 | UI recents | Chat → "Show recent apps" | android_device.ui.recents; GLOBAL_ACTION_RECENTS |
| FT-097 | UI automation disabled warning | Accessibility service off → Chat → "Tap on Submit" | Error: accessibility service not enabled; suggests enabling in DeviceScreen |
| FT-098 | Complex UI automation flow | Chat → "Open Twitter, tap on compose, type 'Hello', and tap post" | Multi-step: LaunchAppTool → UI wait → click_text("compose") → InputText → click_text("post"). Agent orchestrates sequence |
| FT-099 | DeviceScreen tool categories | Navigate to DeviceScreen | 5 categories: Accessibility, Camera & Media, Calls & SMS, Sensors, User Data. Each with tool toggles |
| FT-100 | DeviceScreen tool toggle | Toggle a tool on/off in DeviceScreen | Tool enabled/disabled state persisted; affects agent tool availability |

### S12.13 — Long-Running Autonomous Tasks

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-101 | Create recurring market check | Chat → "Every 30 minutes, check Bitcoin price and notify me if it drops below $50k" | Agent creates cron_job (interval_minutes=30, task_type=notification); WebSearchTool or WebApiTool scheduled for price check; condition evaluated; notification if triggered |
| FT-102 | Multi-step autonomous task | Chat → "Monitor Hacker News every hour and summarize the top 5 stories for me" | Cron job created; each execution: WebFetchTool/RssReaderTool → SummarizeTool → Telegram/notification delivery |
| FT-103 | Task with memory persistence | Chat → "Track my daily expenses — ask me every evening what I spent today" | Cron job (evening) → agent asks via notification → user responds → memory stores daily spend → agent recalls totals |
| FT-104 | Long-running task progress on Command | Create complex task → Command → Active Tasks | Task card shows: title, status (running), progress bar, elapsed time; updates over task lifetime |
| FT-105 | Task failure and retry | Schedule task with flaky dependency → Task fails | Task status → failed; error detail shown; agent may auto-retry or notify user |
| FT-106 | Cancel long-running task | Command → Active Tasks → Running task | Task cancellation available; agent stops execution; status → cancelled/failed |
| FT-107 | Crypto trading scenario | Chat → "Monitor ETH/USD every 15 minutes. If price drops 5% in 1 hour, alert me. If it rises 10%, celebrate." | Cron job (15min) → WebApiTool (crypto price API) → agent compares to stored baseline (memory) → condition check → notification/celebration message |
| FT-108 | RSS monitoring task | Chat → "Watch this RSS feed and notify me of new posts about AI" | Cron job → RssReaderTool → filter by keyword → TelegramBotSendTool or notification for matches |
| FT-109 | Geofence + task automation | Chat → "When I arrive at the office, send a Slack message 'I'm at work'" | GeofenceTool creates fence → ProactiveEngine registers location trigger → on enter → agent sends Slack message via ChannelHub |
| FT-110 | Multi-tool chained automation | Chat → "Every morning at 8am, check my calendar, check the weather, and send me a Telegram briefing" | Cron job → CalendarTool (read events) + WebSearchTool (weather) → SummarizeTool → TelegramBotSendTool. All tools chained in single agent turn |
| FT-111 | Always-on runtime for background tasks | Security → Enable "Always On Runtime" → Create cron job → Background app → Wait for job time | RuntimeBridgeWorker keeps agent alive; cron fires on schedule; tool execution happens in background; notification delivered |
| FT-112 | Task survives app restart | Create cron job → Force-close → Relaunch → Wait for job | AlarmManager PendingIntent survives; job fires after restart; result delivered |

### S12.14 — Additional Tool Coverage

| ID | Test Case | Steps | Expected Result |
|---|---|---|---|
| FT-113 | Set alarm | Chat → "Set an alarm for 7am tomorrow" | SetAlarmTool called; system alarm set via Intent |
| FT-114 | Set timer | Chat → "Set a 5-minute timer" | SetTimerTool called; countdown timer set |
| FT-115 | Set reminder | Chat → "Remind me to buy milk at 5pm" | ReminderTool called; reminder scheduled |
| FT-116 | Flashlight toggle | Chat → "Turn on the flashlight" | FlashlightTool called; camera flash toggled |
| FT-117 | Auto-reply setup | Chat → "Auto-reply to SMS from +1234 with 'I'm busy'" | AutoReplyTool creates auto-reply rule; appears in scheduled jobs |
| FT-118 | Translation | Chat → "Translate 'hello' to Spanish" | TranslationTool called; returns "hola" |
| FT-119 | Summarize text | Chat → "Summarize this article: [long text]" | SummarizeTool called; condensed summary returned |
| FT-120 | Code interpreter | Chat → "Calculate fibonacci(10) using JavaScript" | CodeInterpreterTool executes JS in sandboxed WebView; returns console output + result |
| FT-121 | Shell command (whitelisted) | Chat → "Run 'ls /sdcard/DCIM'" | ShellTool called; command whitelisted (ls); output returned |
| FT-122 | Shell command (blocked) | Chat → "Run 'rm -rf /'" | ShellTool rejects; command not in whitelist; error returned |
| FT-123 | File search | Chat → "Find all .pdf files on the device" | FileSearchTool called; searches MediaStore or file system; results returned |
| FT-124 | File info | Chat → "Get info about /sdcard/DCIM/photo.jpg" | FileInfoTool returns: size, modified date, mime type, permissions |
| FT-125 | Download file | Chat → "Download https://example.com/report.pdf" | DownloadFileTool fetches URL; saves to storage; path returned |
| FT-126 | PDF reader | Chat → "Read the contents of report.pdf" | PdfReaderTool extracts text from PDF file |
| FT-127 | Document picker | Chat → "Open a document" | DocumentPickerTool opens system file picker; returns selected file path |
| FT-128 | Read call log | Chat → "Show my recent calls" | ReadCallLogTool queries CallLog ContentProvider; returns recent calls |
| FT-129 | Write call log | Chat → "Log a call from +1234" | WriteCallLogTool adds entry to call log |
| FT-130 | Add contact | Chat → "Add a contact: John Doe, +1234567890" | AddContactTool inserts via ContactsContract |
| FT-131 | Phone number lookup | Chat → "Who called from +1234?" | PhoneNumberTool looks up contact by number |
| FT-132 | Answer incoming call | Incoming call → Chat → "Answer the call" | AnswerCallTool uses telecom API to answer |
| FT-133 | Audio recording | Chat → "Record audio for 10 seconds" | AudioRecordTool records via MediaRecorder; returns audio file path |
| FT-134 | Body sensor data | Chat → "What's my heart rate?" | BodySensorTool reads sensor data; returns reading |
| FT-135 | Sensor readings | Chat → "Read the accelerometer" | SensorTool reads from Android SensorManager |
| FT-136 | NFC read | Chat → "Read the NFC tag" | NFCReadTool reads NFC tag data |
| FT-137 | Maps/navigation | Chat → "Navigate to 123 Main Street" | MapsTool opens maps intent with destination |
| FT-138 | Settings navigation | Chat → "Open WiFi settings" | SettingsNavTool opens specific Android Settings screen |
| FT-139 | Read file | Chat → "Read the file at /sdcard/notes.txt" | ReadFileTool reads file content; returns text |
| FT-140 | Write file | Chat → "Create a file notes.txt with content 'Hello'" | WriteFileTool writes content to file path |
| FT-141 | Delete file | Chat → "Delete /sdcard/temp/old.txt" | DeleteFileTool removes file; confirmation |

---

## 14. Execution Priority & CI Integration

### Priority Matrix

| Priority | Suites | Trigger | Blocking? |
|---|---|---|---|
| P0 — Critical | Smoke | Every build / PR | ✅ Blocks merge |
| P1 — High | Happy Path | PR merge to main | ✅ Blocks release |
| P2 — Medium | E2E, Regression | Nightly + Release | ✅ Blocks release |
| P3 — Low | Negative, Boundary | Weekly + Release | ⚠️ Advisory |
| P4 — Info | Performance, Accessibility, Lifecycle | Pre-release only | ⚠️ Advisory |

### CI Pipeline Integration

```
PR opened/updated:
  → Run: Smoke Tests (SMK-*)
  → Fail = block merge

Merge to main:
  → Run: Smoke + Happy Path (SMK-* + HP-*)
  → Fail = alert + block release

Nightly (2 AM):
  → Run: All suites
  → Report to dashboard

Release candidate:
  → Run: All suites
  → All P0-P2 must pass
  → P3-P4 failures documented as known issues
```

### Maestro Execution Commands

```bash
# Smoke only (fast gate)
~/.maestro/bin/maestro test mobile-app/.maestro/suites/smoke/

# Happy path
~/.maestro/bin/maestro test mobile-app/.maestro/suites/happy-path/

# Full regression
~/.maestro/bin/maestro test mobile-app/.maestro/suites/

# Single test
~/.maestro/bin/maestro test mobile-app/.maestro/suites/smoke/SMK-001_cold_start.yaml
```

### Suggested Directory Structure

```
mobile-app/.maestro/suites/
├── smoke/
│   ├── SMK-001_cold_start.yaml
│   ├── SMK-005_dock_visible.yaml
│   ├── SMK-014_command_sections.yaml
│   └── ...
├── happy-path/
│   ├── HP-001_onboarding_skip_all.yaml
│   ├── HP-056_create_cron_job.yaml
│   ├── HP-079_swarm_identity.yaml
│   ├── HP-099_store_recall_memory.yaml
│   ├── HP-117_local_llm_server.yaml
│   └── ...
├── e2e/
│   ├── E2E-001_fresh_install_to_chat.yaml
│   ├── E2E-059_cron_job_lifecycle.yaml
│   ├── E2E-066_battery_trigger.yaml
│   ├── E2E-079_swarm_task_lifecycle.yaml
│   ├── E2E-089_local_inference_pipeline.yaml
│   ├── E2E-097_memory_5tier_lifecycle.yaml
│   └── ...
├── regression/
│   ├── REG-001_no_empty_response.yaml
│   ├── REG-041_local_model_persist.yaml
│   └── ...
├── negative/
│   ├── NEG-001_empty_api_key.yaml
│   ├── NEG-025_cron_invalid_interval.yaml
│   ├── NEG-034_local_model_not_loaded.yaml
│   └── ...
├── boundary/
│   ├── BND-001_very_long_message.yaml
│   ├── BND-017_50_active_tasks.yaml
│   └── ...
├── performance/
│   ├── PRF-001_cold_start_time.yaml
│   ├── PRF-014_local_token_throughput.yaml
│   └── ...
├── accessibility/
│   ├── ACC-001_dock_testids.yaml
│   └── ...
└── lifecycle/
    ├── LIF-001_incoming_call.yaml
    ├── LIF-019_alarm_survives_reboot.yaml
    └── ...
```

---

## 12. Test ID Naming Convention

All Maestro `testID` references follow `kebab-case`:

| Element | testID Pattern | Example |
|---|---|---|
| Dock tab | `dock-tab-{key}` | `dock-tab-voice`, `dock-tab-chat` |
| Screen root | `screen-{name}` | `screen-voice`, `screen-memory` |
| Command screen | `command-screen` | (existing) |
| Chat input | `chat-input` | |
| Send button | `chat-send-button` | |
| Stop button | `chat-stop-button` | |
| Message bubble | `message-{role}-{index}` | `message-user-0` |
| Tool group | `tool-group-{name}` | `tool-group-calculator` |
| Config section | `config-section-{name}` | `config-section-thinks` (existing) |
| Config field | `config-field-{name}` | `config-field-api-key` |
| Swarm identity | `swarm-identity-card` | |
| Swarm connect | `swarm-connect-button` | |
| Voice orb | `voice-plasma-orb` | |
| Voice status | `voice-status-text` | |
| Onboarding step | `onboarding-step-{n}` | `onboarding-step-0` |
| Neural swarm bg | `neural-swarm` | (existing) |
| Provider dropdown | `config-provider-dropdown` | |
| Model dropdown | `config-model-dropdown` | |
| Memory search | `memory-search` | (existing) |
| Memory stats panel | `memory-stats-panel` | (existing) |
| Tasks empty | `tasks-empty-state` | (existing) |
| Schedules empty | `schedules-empty-state` | (existing) |
| Triggers empty | `triggers-empty-state` | (existing) |
| Toggle switch | `toggle-{feature}` | `toggle-call-hooks` |
| Pairing section | `device-pairing-section` | (existing) |
| Pull-to-refresh | `{screen}-refresh` | `command-refresh` |

---

## Summary Statistics

| Suite | Test Count |
|---|---|
| Smoke Tests | 30 |
| Happy Path Tests | 191 |
| End-to-End Tests | 165 |
| Regression Tests | 45 |
| Negative Tests | 55 |
| Boundary Tests | 30 |
| Performance Tests | 20 |
| Accessibility Tests | 15 |
| Lifecycle Tests | 20 |
| Config E2E (functional + stubs) | 49 |
| UX / Visual / Interaction | 131 |
| Feature Deep-Dive (Suite 12) | 141 |
| **Total** | **892** |

---

### Feature Coverage Matrix

| Feature Area | Smoke | Happy Path | E2E | Config E2E | UX | Regression | Negative | Boundary |
|---|---|---|---|---|---|---|---|---|
| App Launch & Onboarding | ✅ 7 | ✅ 7 | ✅ 4 | — | ✅ 6 | — | ✅ 3 | — |
| Navigation & Dock | ✅ 7 | — | — | — | ✅ 7 | ✅ 4 | — | — |
| Chat | ✅ 3 | ✅ 14 | ✅ 34 | — | ✅ 15 | ✅ 11 | ✅ 5 | ✅ 4 |
| Voice | ✅ 1 | ✅ 9 | ✅ 5 | ✅ 4 | ✅ 9 | ✅ 6 | ✅ 2 | — |
| Config (all 9 sections) | ✅ 3 | ✅ 15 | ✅ 2 | ✅ 38 + 11 stubs | ✅ 25 | ✅ 6 | ✅ 6 | ✅ 1 |
| Command Center | ✅ 2 | ✅ 10 | — | — | ✅ 14 | ✅ 4 | ✅ 1 | ✅ 5 |
| Cron Jobs & Schedules | — | ✅ 7 | ✅ 7 | — | — | — | ✅ 2 | ✅ 1 |
| Triggers & Proactive | — | ✅ 11 | ✅ 13 | ✅ 4 | ✅ 2 | — | ✅ 2 | — |
| Active Tasks | — | ✅ 5 | — | — | ✅ 4 | — | — | ✅ 2 |
| Swarm & WWS | ✅ 1 | ✅ 20 | ✅ 10 | — | ✅ 13 | ✅ 4 | ✅ 5 | ✅ 4 |
| Memory System (5-tier) | — | ✅ 21 | ✅ 7 | ✅ 2 | — | ✅ 5 | ✅ 2 | ✅ 5 |
| Memory Screen | — | ✅ 25 (incl. 4 limitation tests) | ✅ 7 round-trips | — | ✅ 23 (incl. 3 limitation tests) | ✅ 3 | ✅ 3 | ✅ 2 |
| Local Inference | — | ✅ 14 | ✅ 8 | ✅ 5 | ✅ 2 | ✅ 5 | ✅ 7 | ✅ 5 |
| **Telegram** (full integration) | — | ✅ 11 (token, detect, pairing, revoke) | ✅ 3 (send, receive, round-trip) | ✅ 2 (test, pairing) | ✅ 5 (detect states, pairing code, paired list) | — | ✅ 3 (invalid token, invalid chatId, send disabled) | — |
| **Discord** (webhook + Gateway) | — | ✅ 2 (token, guide) | ✅ 2 (send, receive via WebSocket) | ✅ 1 (webhook test) | ✅ 1 (card layout) | — | ✅ 1 (invalid URL) | — |
| **Slack** (webhook + polling) | — | ✅ 2 (token, guide) | ✅ 1 (send) | ✅ 1 (webhook test) | ✅ 1 (card layout) | — | ✅ 1 (invalid webhook) | — |
| **Email** (Intent/SMTP relay) | — | ✅ 1 (fields) | ✅ 1 (compose tool) | ✅ 1 (stub test) | — | — | — | — |
| **WhatsApp** (Business API) | — | ✅ 2 (token, guide, fields) | ✅ 1 (send tool) | ✅ 1 (stub test) | — | — | ✅ 1 (missing fields) | — |
| **Signal** (signal-cli REST) | — | ✅ 1 (fields) | — | ✅ 1 (stub test) | — | — | ✅ 1 (unreachable) | — |
| **Matrix** (Client API) | — | ✅ 1 (fields) | — | ✅ 1 (stub test) | — | — | ✅ 1 (invalid token) | — |
| **SMS** (native SmsManager) | — | ✅ 1 (fields) | ✅ 2 (send + read tools) | — | — | — | — | — |
| **Composio** (SaaS tools) | — | ✅ 3 (key, guide, agent pass) | ✅ 2 (key to agent, persist) | — | — | — | ✅ 1 (invalid key) | — |
| **Google** (OAuth ⚠️ TODO) | — | ✅ 3 (sidebar, sign-in, guide) | — | — | ✅ 1 (sidebar tile) | — | ✅ 1 (not implemented) | — |
| **Device Pairing** (code + allowlist) | — | ✅ 4 (code, generate, list, revoke) | ✅ 4 (full flow, rotation, persist, revoke→deny) | ✅ 2 (generate, revoke) | ✅ 2 (code visual, list) | — | — | — |
| **ChannelHub** (native bridge) | — | — | ✅ 7 (list, configure, test, send, broadcast, remove, health) | — | — | — | ✅ 1 (send disabled) | — |
| **Allowlist security** | — | — | ✅ 5 (set, deny, allow, no-list, clear) | — | — | — | — | — |
| **Channel Formatter** | — | — | ✅ 1 (markdown → platform format) | — | — | — | — | — |
| **Cross-screen config sync** | — | ✅ 2 (sidebar layout, bottom sheet) | ✅ 3 (Integrations↔Config, agent restart) | — | ✅ 3 (sidebar grid, sheet, tile states) | — | — | — |
| Security & Permissions | — | — | ✅ 7 | ✅ 3 | ✅ 3 | — | ✅ 2 | — |
| Neural Swarm Visual | ✅ 1 | — | — | — | ✅ 5 | — | — | — |
| **Image Upload/Attach in Chat** | — | — | — | — | — | — | — | — |
|  *(Suite 12)* | — | — | ✅ 9 (FT-001–009) | — | — | — | — | — |
| **Take Photo in Chat** | — | — | ✅ 5 (FT-010–014) | — | — | — | — | — |
| **Voice Dictation in Chat (Mic)** | — | — | ✅ 7 (FT-015–021) | — | — | — | — | — |
| **Voice VAD (always-on mic)** | — | — | ✅ 11 (FT-022–032) | — | — | — | — | — |
| **Image Recognition/Vision** | — | — | ✅ 8 (FT-033–040) | — | — | — | — | — |
| **Image Generation** | — | — | ✅ 7 (FT-041–047) | — | — | — | — | — |
| **Media Gallery/Photo Search** | — | — | ✅ 8 (FT-048–055) | — | — | — | — | — |
| **Google Services (Calendar/Email)** | — | — | ✅ 8 (FT-056–063) | — | — | — | — | — |
| **AppFunctions (Android 16+)** | — | — | ✅ 6 (FT-064–069) | — | — | — | — | — |
| **Web Search/Fetch/Scrape** | — | — | ✅ 9 (FT-070–078) | — | — | — | — | — |
| **App Management (launch/uninstall/intent)** | — | — | ✅ 10 (FT-079–088) | — | — | — | — | — |
| **UI Automation (Accessibility)** | — | — | ✅ 12 (FT-089–100) | — | — | — | — | — |
| **Long-Running Autonomous Tasks** | — | — | ✅ 12 (FT-101–112) | — | — | — | — | — |
| **Additional Tools (87 total)** | — | — | ✅ 29 (FT-113–141) | — | — | — | — | — |
| Social/Sharing Tools | — | — | ✅ 4 (E2E-123–126) | — | — | — | — | — |

### Integration & Channel Implementation Status

| Integration | UI Screen | Kotlin Backend | Outbound (Send) | Inbound (Receive) | Test Button | Status |
|---|---|---|---|---|---|---|
| **Telegram** | IntegrationsScreen + ConfigScreen | TelegramChannel (OkHttp) | ✅ sendMessage via Bot API | ✅ Long-polling getUpdates | ✅ Real API sendMessage test | **FULLY FUNCTIONAL** |
| **Discord** | IntegrationsScreen + ConfigScreen | DiscordChannel (OkHttp + WebSocket) | ✅ Webhook POST | ✅ Gateway WebSocket (MESSAGE_CREATE) | ✅ Real webhook POST test | **FULLY FUNCTIONAL** |
| **Slack** | IntegrationsScreen + ConfigScreen | SlackChannel (OkHttp) | ✅ Webhook POST | ✅ conversations.history polling | ✅ Real webhook POST test | **FULLY FUNCTIONAL** |
| **Email** | ConfigScreen only | EmailChannel (SMTP relay / Intent) | ✅ SMTP relay POST or Intent.ACTION_SEND | ❌ Not implemented (would need IMAP) | ⚠️ Generic "fields filled" check | **PARTIAL** — outbound only |
| **WhatsApp** | IntegrationsScreen + ConfigScreen | WhatsAppChannel (graph.facebook.com) | ✅ Real Business API POST (text/image/document) | ❌ Needs webhook endpoint setup | ⚠️ Generic "fields filled" check | **PARTIAL** — needs Meta developer setup |
| **Signal** | ConfigScreen only | SignalChannel (signal-cli REST) | ✅ Real REST API POST | ❌ Not implemented | ⚠️ Generic "fields filled" check | **PARTIAL** — needs signal-cli server |
| **Matrix** | ConfigScreen only | MatrixChannel (Client API) | ✅ Real PUT to /_matrix/client/v3/rooms | ❌ Not implemented (would need /sync) | ⚠️ Generic "fields filled" check | **PARTIAL** — outbound only |
| **SMS** | ConfigScreen only | SmsChannel (SmsManager) | ✅ Native SmsManager.sendTextMessage | ❌ Via IncomingSmsHooks (ProactiveEngine) | N/A (native capability) | **FUNCTIONAL** |
| **Composio** | IntegrationsScreen only | API key passed to agent | Via Composio SDK (agent-side) | Via Composio webhooks | N/A | **FUNCTIONAL** — key relay only |
| **Google** | IntegrationsScreen (sidebar only) | ❌ No backend | ❌ Not implemented | ❌ Not implemented | N/A | **⚠️ STUB** — TODO in code |
| **Device Pairing** | IntegrationsScreen + ConfigScreen | DevicePairingModule (SharedPreferences) | N/A | N/A | N/A | **FULLY FUNCTIONAL** |
| **ChannelHub** | N/A (native bridge) | ChannelHub + ChannelFactory | ✅ send + broadcast | ✅ Per-channel incoming flows | ✅ healthCheck per channel | **FULLY FUNCTIONAL** |
| **Allowlist** | N/A (native bridge) | ChannelHub allowlist | N/A | Deny-by-default enforcement | N/A | **FULLY FUNCTIONAL** |

### Memory Screen Capability Summary

| Capability | Status | Test Coverage |
|---|---|---|
| **Browse all memories** | ✅ Implemented | HP-101, HP-111, E2E-104/105, UX-099/110 |
| **Search (semantic)** | ✅ Implemented | HP-103, HP-112, E2E-107, UX-108 |
| **Filter by category** | ✅ Implemented | HP-104, HP-105, E2E-108, UX-097/098 |
| **View card details** (key, content, category, timestamp, score) | ✅ Implemented | HP-102, UX-099 |
| **Delete individual memory** | ✅ Implemented | HP-106/107, E2E-106/109, UX-101/102, NEG-022a/b |
| **Auto-refresh on focus** | ✅ Implemented | HP-114, UX-112 |
| **View full content** (expand truncated text) | ❌ NOT implemented | HP-113, UX-100/115 (verify graceful limitation) |
| **Edit memory key/content** | ❌ NOT implemented | HP-120, UX-116 (verify no hidden edit flow) |
| **Manual add memory** | ❌ NOT implemented | HP-122, UX-117 (verify no hidden add flow) |
| **Change memory category** | ❌ NOT implemented | HP-123 (verify badge not editable) |
| **Export memories** (from Config) | ⚠️ STUB | STB-006 (verify fake delay + no file) |
| **Clear all memories** (from Config) | ⚠️ STUB | STB-007 (verify alert but data persists) |

---

*This test plan is a living document. Update as new features are added or bugs are discovered.*
