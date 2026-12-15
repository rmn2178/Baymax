# Baymax Architecture Overview

## System Architecture

```
┌──────────────────────────────────────────────────────┐
│                    React Native UI                    │
│  ┌──────┐ ┌───────┐ ┌────────┐ ┌─────┐ ┌──────────┐ │
│  │ Chat │ │Command│ │ Config │ │Voice│ │  Memory  │ │
│  └──┬───┘ └───┬───┘ └───┬────┘ └──┬──┘ └────┬─────┘ │
│     │         │         │         │          │        │
│  ┌──┴─────────┴─────────┴─────────┴──────────┴─────┐ │
│  │             Native Modules Bridge                │ │
│  └──┬─────────┬─────────┬─────────┬──────────┬─────┘ │
└─────┼─────────┼─────────┼─────────┼──────────┼───────┘
      │         │         │         │          │
┌─────┼─────────┼─────────┼─────────┼──────────┼───────┐
│     ▼         ▼         ▼         ▼          ▼        │
│  Kotlin Android Backend                               │
│  ┌──────────────────────────────────────────────────┐ │
│  │ BaymaxOrchestrator (ReAct Loop)                  │ │
│  │  ├─ BaymaxPlanner (task decomposition)           │ │
│  │  ├─ BaymaxSession (conversation state)           │ │
│  │  ├─ BaymaxPersona (system prompt)                │ │
│  │  ├─ SelfLearning (mistake tracking, caching)     │ │
│  │  └─ MessageBus (event pub/sub)                   │ │
│  └──────────────────────────────────────────────────┘ │
│                                                        │
│  ┌────────────────┐ ┌──────────┐ ┌──────────────────┐ │
│  │ ProviderRouter │ │ToolEngine│ │  MemoryManager   │ │
│  │ ├─Anthropic    │ │ 108 tools│ │ 5-tier memory    │ │
│  │ ├─OpenAI       │ │ ├─Device │ │ ├─Working        │ │
│  │ ├─Gemini       │ │ ├─Web    │ │ ├─Short-term     │ │
│  │ ├─OpenRouter   │ │ ├─File   │ │ ├─Long-term      │ │
│  │ ├─Local LLM    │ │ ├─Social │ │ ├─Episodic       │ │
│  │ └─VisionRouter │ │ ├─AI     │ │ ├─Semantic       │ │
│  └────────────────┘ │ ├─GUI ★  │ │ └─App Knowledge ★│ │
│                      │ └─Shell  │ └──────────────────┘ │
│                      └──────────┘                      │
│                                                        │
│  ┌──────────────────────────────────────────────────┐  │
│  │ GUI Agent Engine ★ (Phase 15)                    │  │
│  │ ├─ GuiAgentTool (observe→reason→act→verify)     │  │
│  │ ├─ ADB Shell Bridge (host TCP for privileged)   │  │
│  │ ├─ UiHierarchyParser (XML + regex fallback)     │  │
│  │ ├─ ActionVerifier (safety: blocks finance/PII)  │  │
│  │ ├─ ScreenshotPrivacyFilter (masks passwords)    │  │
│  │ ├─ App Knowledge Graph (Room: screens/trans.)   │  │
│  │ ├─ TaskStateMachine (compiled replay, 0 LLM)    │  │
│  │ └─ MCTSPlanner (UCB1 tree search)               │  │
│  └──────────────────────────────────────────────────┘  │
│                                                        │
│  ┌──────────────┐ ┌───────────┐ ┌──────────────┐      │
│  │ProactiveEngine│ │ChannelHub│ │ SwarmManager │      │
│  │ ├─Triggers   │ │ ├─Telegram│ │ ├─Identity   │      │
│  │ ├─Receivers  │ │ ├─Discord │ │ ├─Connector  │      │
│  │ ├─Timing     │ │ ├─Slack   │ │ ├─TaskPoller │      │
│  │ └─Notifier   │ │ ├─SMS    │ │ └─Reputation │      │
│  └──────────────┘ │ └─Email  │ └──────────────┘      │
│                    └───────────┘                        │
│                                                        │
│  ┌──────────────────────────────────────────────────┐  │
│  │ Infrastructure                                    │  │
│  │ ├─ Room Database (sessions, facts, tasks,        │  │
│  │ │   app_screens, app_transitions, element_docs,  │  │
│  │ │   compiled_tasks, app_checkpoints)             │  │
│  │ ├─ SecurePrefs (encrypted config)                │  │
│  │ ├─ WorkManager (scheduled jobs)                  │  │
│  │ ├─ Foreground Service (always-on)                │  │
│  │ └─ Boot Receiver (auto-start)                    │  │
│  └──────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────┘
```

★ = New in v0.2.0

## Data Flow

1. **User Input** → React Native UI → Native Module Bridge → BaymaxOrchestrator
2. **ReAct Loop**: Plan → Act (tool call or LLM) → Observe → Repeat
3. **Provider Routing**: ProviderRouter selects LLM based on capability needed; VisionRouter handles screenshot analysis
4. **Tool Execution**: ToolEngine dispatches to 108 registered tools
5. **Memory**: Facts extracted from conversations, promoted through tiers; App Knowledge Graph records GUI interactions
6. **Proactive**: BroadcastReceivers → MessageBus → EventReactor → Agent responds
7. **GUI Agent** ★: Observe screen (dump + screenshot) → LLM reasons → Execute action → Verify → Loop until done or max steps
8. **Task Replay** ★: Known tasks replayed mechanically from compiled FSMs (0 LLM calls)

## GUI Agent Flow (v0.2.0)

```
User: "Send a message in Telegram"
         │
         ▼
  GuiAgentTool.execute()
         │
         ├── Check compiled task replay (hash match?)
         │     └── YES → TaskReplayTool (mechanical, 0 LLM) → DONE
         │     └── NO  → Continue to LLM loop
         │
         ▼
  ┌─ OBSERVE ─────────────────────────────────┐
  │ 1. gui_start_app (launch target app)      │
  │ 2. uiautomator dump → parse XML elements  │
  │ 3. screencap → annotate with element IDs  │
  │ 4. Inject knowledge hints (past visits)   │
  └───────────────────────────────────────────┘
         │
         ▼
  ┌─ REASON ──────────────────────────────────┐
  │ LLM receives:                              │
  │   - Element list (always)                  │
  │   - Annotated screenshot (if vision-capable│)
  │   - Knowledge hints (if screen was seen)   │
  │   - Error feedback (if last action failed) │
  │ LLM outputs: {action, args, reasoning}     │
  └───────────────────────────────────────────┘
         │
         ▼
  ┌─ VERIFY ──────────────────────────────────┐
  │ ActionVerifier checks:                     │
  │   - Financial app blocks                   │
  │   - Payment/purchase button blocks         │
  │   - Destructive action blocks              │
  │ ScreenshotPrivacyFilter masks:             │
  │   - Passwords, CC numbers, SSNs            │
  └───────────────────────────────────────────┘
         │
         ▼
  ┌─ ACT ─────────────────────────────────────┐
  │ Execute via ADB bridge (shell user):       │
  │   TAP → input tap x y                     │
  │   TYPE → input text "..."                  │
  │   SWIPE → input swipe x1 y1 x2 y2         │
  │   KEY → input keyevent CODE               │
  │   WAIT → sleep N seconds                   │
  └───────────────────────────────────────────┘
         │
         ▼
  Record screen + transition in App Knowledge Graph
         │
         ├── DONE → Compile trajectory → Save as FSM → Return result
         └── Loop back to OBSERVE (up to max_steps)
```

## Module Boundaries

| Module | Responsibility | Key Classes |
|--------|---------------|-------------|
| `agent/` | Orchestration, planning, sessions | `BaymaxOrchestrator`, `BaymaxPlanner`, `BaymaxSession` |
| `providers/` | LLM provider management | `ProviderRouter`, `Provider`, `CapabilityInferrer` |
| `tools/` | Tool registry and execution | `ToolEngine`, `ToolRegistry`, 108 tool implementations |
| `tools/impl/gui/` ★ | GUI agent tools | `GuiAgentTool`, `GuiTapTool`, `GuiScreenshotTool`, etc. |
| `memory/` | 5-tier memory + App Knowledge | `MemoryManager`, `BaymaxDatabase`, `AppKnowledgeDao` |
| `adb/` ★ | ADB bridge connection | `AdbConnectionManager`, `AdbShellBridge`, `WirelessAdbPairing` |
| `proactive/` | Event-driven agent actions | `ProactiveEngine`, `TriggerManager`, receivers |
| `channels/` | Messenger integrations | `ChannelHub`, `TelegramChannel`, etc. |
| `swarm/` | World Wide Swarm Protocol | `SwarmManager`, `SwarmConnectorClient` |
| `config/` | Live configuration | `BaymaxConfigStore`, hot-swap classes |
| `voice/` | Android SpeechRecognizer | `AndroidSTTModule` |

★ = New in v0.2.0

## Voice Pipeline

```
Microphone → VAD (energy) → STT Engine → Transcript → Agent → TTS → Speaker
                              │
                              ├─ Deepgram Nova-3 (cloud, best accuracy)
                              ├─ Deepgram Flux (voice agent mode)
                              ├─ Whisper.rn (on-device, offline)
                              └─ Android SpeechRecognizer (free fallback)
```

## Local Inference Stack

```
Device Hardware → HardwareProbe (SoC/NPU detection)
                     │
                     ├─ Model recommendation (RAM-based)
                     │
                     ▼
llama.rn (GGUF) ←── ModelDownloader
     │                   │
     ▼                   ▼
NanoHTTPD Server    Progress UI
(OpenAI-compat)     (download/load)
     │
     ▼
ProviderRouter (local://localhost:PORT)
```
