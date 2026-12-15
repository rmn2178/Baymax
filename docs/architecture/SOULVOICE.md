# SoulVoice: Offline Prosody, Indic Code-Switching & Dual-Tier Local TTS

Baymax's **SoulVoice** pipeline (`mobile-app/src/voice/soulVoiceEngine.ts`, `whisperModelManager.ts`, and native Kotlin modules in `android/.../voice/`) delivers full-duplex, low-latency, emotionally responsive voice interaction 100% offline in Airplane Mode.

---

## 1. End-to-End Local Audio Pipeline

```mermaid
flowchart LR
    MIC["Microphone PCM"] --> VAD["SileroVADEngine<br/>(Tier 0 ONNX INT8, 2 MB)"]
    VAD --> STT["whisper.rn Local STT<br/>(AndroidSTTModule Fallback)"]
    VAD --> DSP["DSP Prosody Extractor<br/>(pitchVariance, rmsEnergy, WPM, pauseRatio)"]
    STT --> LLM["4-Tier Local SLM Router"]
    DSP --> LLM
    LLM --> ROUTER["SoulVoice TTS Router<br/>(Code-Switch + Fatigue Mirror)"]
    ROUTER --> FAST["Kokoro-82M INT8<br/>(~90 ms Fast Tier)"]
    ROUTER --> EXPR["Indic Parler-TTS<br/>(Expressive Indic Tier)"]
    FAST --> AUDIO["AudioFocusManager &amp;<br/>AudioRoutingManager"]
    EXPR --> AUDIO
```

---

## 2. Deterministic DSP Prosody Extraction

`soulVoiceEngine.ts` extracts acoustic prosody directly from PCM audio buffers and utterance timing—without calling any cloud emotion API:

| Metric | Range / Unit | Signal Meaning |
|---|---|---|
| `pitchVariance` | Hz-equivalent std dev (`0..120+`) | Vocal inflection vs. monotone flatness |
| `rmsEnergy` | Normalized amplitude (`0..1`) | Soft/whispered vs. high-energy speech |
| `speakingRateWpm` | Words per minute | Rushed vs. relaxed cadence |
| `pauseRatio` | Silence frame ratio (`0..1`) | Hesitation, fatigue, or calm pacing |

From these four metrics, `classifyVocalState()` deterministically classifies the speaker into one of five states: **`calm`**, **`tired`**, **`rushed`**, **`excited`**, or **`stressed`**, while feeding live amplitude into `SwarmCanvas.tsx` to animate the J.A.R.V.I.S. neural orb.

---

## 3. Indic Code-Switching Support

SoulVoice detects native Unicode scripts and romanized conversational markers across five Indian locales:

| Mode | Locale | Detected Scripts & Colloquial Markers |
|---|---|---|
| `en-IN` | `en-IN` | Indian English default |
| `ta-en-code-switch` | `ta-IN` | Tamil Unicode (`\u0B80-\u0BFF`) & Tanglish (`machan`, `da`, `di`, `anna`, `akka`, `seri`, `illa`, `romba`, `vanakkam`) |
| `hi-en-code-switch` | `hi-IN` | Devanagari (`\u0900-\u097F`) & Hinglish (`yaar`, `bhai`, `accha`, `theek`, `hai`, `nahi`, `kya`, `chalo`, `namaste`) |
| `kn-en-code-switch` | `kn-IN` | Kannada (`\u0C80-\u0CFF`) & Kanglish (`macha`, `guru`, `sakkath`, `howdu`, `namaskara`, `chennagide`) |
| `bn-en-code-switch` | `bn-IN` | Bengali (`\u0980-\u09FF`) & Benglish (`dada`, `didi`, `bhalo`, `kemon`, `nomoshkar`, `darun`) |

---

## 4. Dual-Tier Local TTS Routing & Late-Night Fatigue Mirroring

| TTS Tier | Model | Size | Est. Latency | Supported Modes |
|---|---|---|---|---|
| **Fast Edge Tier** | `kokoro_82m_int8` | 88 MB | ~90 ms | `en-IN` rapid daytime replies |
| **Expressive Companion Tier** | `indic_parler_tts` | 420 MB | ~240 ms | All 5 Indic code-switching modes + emotional prosody mirroring |
| **Offline Fallback** | `expo-speech` | Built-in OS | Immediate | Guarantees 100% offline speech synthesis even before model downloads |

- **Late-Night Fatigue Mirroring**: Between `22:00` and `05:00` (or when `vocalState === "tired"`), SoulVoice automatically applies `LATE_NIGHT_FATIGUE_RATE_MULTIPLIER = 0.91` (an exact **-9% speaking rate slowdown**) and softens the prosody style prompt so Baymax mirrors a calm, restful tone.
