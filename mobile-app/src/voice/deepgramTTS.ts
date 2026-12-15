/**
 * Offline-First TTS Engine (SoulVoice + expo-speech primary, optional Deepgram Aura-2 fallback).
 *
 * In Baymax's 100% Offline-First Sovereign Mode (including Airplane Mode) or when no
 * Deepgram API key is configured, all speech synthesis automatically routes through
 * `soulVoiceEngine` (`kokoro_82m_int8` / `indic_parler_tts` + `expo-speech` fallback)
 * with zero outbound network requests.
 *
 * Preserves the full `deepgramTTS` export surface (`speakWithDeepgram`, `createStreamingTTS`,
 * `AURA2_VOICES`) so existing screens and hooks continue working seamlessly.
 */

import { Audio } from "expo-av";
import { File, Paths } from "expo-file-system";
import { log } from "../logger";
import { offlineSovereignGuard } from "../runtime/offlineVerifier";
import {
  soulVoiceEngine,
  type IndicCodeSwitchMode,
  type ProsodyMetrics,
  type SoulVoiceTtsTier,
} from "./soulVoiceEngine";

export type Aura2Voice =
  | "amalthea" | "thalia" | "apollo" | "draco" | "pandora" | "luna"
  | "hyperion" | "helena" | "orion" | "athena" | "perseus";

export type Aura2Lang =
  | "auto" | "en" | "es" | "de" | "fr" | "it" | "nl" | "ja" | "ko" | "pt" | "ru" | "zh" | "hi";

export interface DeepgramTTSOptions {
  voice?: Aura2Voice;
  /** Language: "auto" = omit lang suffix (Deepgram auto-detects from text). */
  lang?: Aura2Lang;
  sampleRate?: number;
  /** Optional SoulVoice offline routing overrides. */
  codeSwitchMode?: IndicCodeSwitchMode;
  prosody?: ProsodyMetrics;
  preferredLocalTier?: SoulVoiceTtsTier;
  /** Force offline SoulVoice synthesis even if cloud mode is enabled. */
  preferOffline?: boolean;
}

const DEFAULT_VOICE: Aura2Voice = "thalia";
const DEFAULT_LANG: Aura2Lang = "auto";
const TTS_BASE_URL = "https://api.deepgram.com/v1/speak";

function shouldUseOfflineSoulVoice(apiKey: string, options: DeepgramTTSOptions = {}): boolean {
  if (options.preferOffline !== false && offlineSovereignGuard.isOfflineEnforced()) {
    return true;
  }
  if (options.preferOffline === true) return true;
  if (!String(apiKey || "").trim()) return true;
  return false;
}

async function resetAudioModeAfterPlayback() {
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
  } catch {
    // ignore
  }
}

// ─── Helpers ────────────────────────────────────────────

function buildUrl(voice: Aura2Voice, lang: Aura2Lang, sampleRate: number): string {
  const effectiveLang = lang === "auto" ? "en" : lang;
  const model = `aura-2-${voice}-${effectiveLang}`;
  const params = new URLSearchParams({
    model,
    encoding: "linear16",
    container: "wav",
    sample_rate: sampleRate.toString(),
  });
  return `${TTS_BASE_URL}?${params.toString()}`;
}

async function downloadTTSAudio(
  text: string,
  apiKey: string,
  options: DeepgramTTSOptions = {},
): Promise<string> {
  const {
    voice = DEFAULT_VOICE,
    lang = DEFAULT_LANG,
    sampleRate = 24000,
  } = options;

  const url = buildUrl(voice, lang, sampleRate);
  offlineSovereignGuard.assertEndpointAllowed(url, "cloud_tts");

  const fileName = `baymax_tts_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.wav`;
  const file = new File(Paths.cache, fileName);

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
  });

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => "");
    throw new Error(`HTTP ${resp.status} ${errBody.slice(0, 200)}`);
  }

  const arrayBuffer = await resp.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  file.write(bytes);

  return file.uri;
}

async function playFile(uri: string): Promise<{ sound: Audio.Sound; finished: Promise<void> }> {
  const cleanupFile = () => {
    try {
      const normalizedUri = uri.startsWith("file://") ? uri.slice("file://".length) : uri;
      const f = new File(normalizedUri);
      if (f.exists) f.delete();
    } catch {}
  };

  await Audio.setAudioModeAsync({
    playsInSilentModeIOS: true,
    staysActiveInBackground: true,
    shouldDuckAndroid: false,
    playThroughEarpieceAndroid: false,
  });

  let resolveFinished: () => void;
  const finished = new Promise<void>((r) => {
    resolveFinished = r;
  });
  let resolved = false;

  const { sound } = await Audio.Sound.createAsync(
    { uri },
    { shouldPlay: true, volume: 1.0 },
    (status) => {
      if (status.isLoaded && status.didJustFinish && !resolved) {
        resolved = true;
        resolveFinished();
        sound.unloadAsync().catch(() => {});
        resetAudioModeAfterPlayback().catch(() => {});
        cleanupFile();
      }
    },
  );

  const st = await sound.getStatusAsync();
  if (st.isLoaded && !st.isPlaying) {
    await sound.playAsync().catch(() => {});
  }

  const dur =
    st.isLoaded && Number.isFinite(st.durationMillis) && (st.durationMillis || 0) > 0
      ? st.durationMillis
      : 30000;
  setTimeout(() => {
    if (!resolved) {
      resolved = true;
      resolveFinished();
      resetAudioModeAfterPlayback().catch(() => {});
      cleanupFile();
    }
  }, Math.max(1000, dur + 3000));

  return { sound, finished };
}

async function speakSentenceOffline(
  sentence: string,
  options: DeepgramTTSOptions,
): Promise<{ stop: () => Promise<void>; finished: Promise<void> }> {
  let resolveFinished!: () => void;
  const finished = new Promise<void>((r) => {
    resolveFinished = r;
  });

  const handle = await soulVoiceEngine.speak(sentence, {
    codeSwitchMode: options.codeSwitchMode,
    prosody: options.prosody,
    preferredTier: options.preferredLocalTier,
    onDone: () => resolveFinished(),
    onError: () => resolveFinished(),
  });

  return {
    stop: async () => {
      await handle.stop();
      resolveFinished();
    },
    finished,
  };
}

// ─── Single-shot TTS ────────────────────────────────────

export async function speakWithDeepgram(
  text: string,
  apiKey: string,
  options: DeepgramTTSOptions = {},
  callbacks?: {
    onStart?: () => void;
    onDone?: () => void;
    onError?: (error: string) => void;
  },
): Promise<{ stop: () => Promise<void> }> {
  if (shouldUseOfflineSoulVoice(apiKey, options)) {
    log("debug", "TTS: using offline SoulVoice engine (Airplane/Sovereign mode)");
    const { stop } = await soulVoiceEngine.speak(text, {
      codeSwitchMode: options.codeSwitchMode,
      prosody: options.prosody,
      preferredTier: options.preferredLocalTier,
      onStart: callbacks?.onStart,
      onDone: callbacks?.onDone,
      onError: callbacks?.onError,
    });
    return { stop };
  }

  let currentSound: Audio.Sound | null = null;
  let stopped = false;

  try {
    log("debug", "DeepgramTTS: synthesizing...");
    const audioUri = await downloadTTSAudio(text, apiKey, options);
    if (stopped) return { stop: async () => {} };

    log("debug", "DeepgramTTS: playing...");
    const { sound, finished } = await playFile(audioUri);
    currentSound = sound;
    callbacks?.onStart?.();

    finished.then(() => {
      if (!stopped) callbacks?.onDone?.();
    });

    return {
      stop: async () => {
        stopped = true;
        if (currentSound) {
          await currentSound.stopAsync().catch(() => {});
          await currentSound.unloadAsync().catch(() => {});
          currentSound = null;
        }
        await resetAudioModeAfterPlayback().catch(() => {});
      },
    };
  } catch (error: any) {
    const msg = error?.message || "Unknown Deepgram TTS error";
    log("warn", "DeepgramTTS: falling back to offline SoulVoice", { error: msg });
    const { stop } = await soulVoiceEngine.speak(text, {
      codeSwitchMode: options.codeSwitchMode,
      prosody: options.prosody,
      preferredTier: options.preferredLocalTier,
      onStart: callbacks?.onStart,
      onDone: callbacks?.onDone,
      onError: callbacks?.onError,
    });
    return { stop };
  }
}

// ─── Streaming sentence-level TTS ───────────────────────

function splitSentences(text: string): string[] {
  const raw = text.match(/[^.!?]*[.!?]+[\s]?|[^.!?]+$/g) || [text];
  return raw.map((s) => s.trim()).filter((s) => s.length > 0);
}

export interface StreamingTTS {
  /** Push a new text chunk (accumulated agent output so far). */
  push(accumulatedText: string): void;
  /** Signal that agent output is complete — flush remaining text. */
  finish(): void;
  /** Stop all playback immediately. */
  stop(): Promise<void>;
  /** True when all queued sentences have finished playing. */
  readonly isDone: boolean;
}

export function createStreamingTTS(
  apiKey: string,
  options: DeepgramTTSOptions = {},
  callbacks?: {
    onStart?: () => void;
    onSentenceStart?: (sentence: string) => void;
    onSentenceDone?: (sentence: string) => void;
    onDone?: () => void;
    onError?: (error: string) => void;
  },
): StreamingTTS {
  let sentencesSent = 0;
  let finished = false;
  let stopped = false;
  let isDone = false;
  let started = false;
  let currentSound: Audio.Sound | null = null;
  let currentOfflineStop: (() => Promise<void>) | null = null;

  const queue: string[] = [];
  let processing = false;

  function completeOnce(reason: string) {
    if (isDone || stopped) return;
    isDone = true;
    log("info", `StreamingTTS: done reason=${reason}`);
    callbacks?.onDone?.();
  }

  async function processQueue() {
    if (processing || stopped) return;
    processing = true;

    while (queue.length > 0 && !stopped) {
      const sentence = queue.shift()!;
      log(
        "info",
        `StreamingTTS: sentence start remaining=${queue.length} text=${sentence.slice(0, 60)}`,
      );
      if (!started) {
        started = true;
        callbacks?.onStart?.();
      }
      callbacks?.onSentenceStart?.(sentence);

      try {
        if (shouldUseOfflineSoulVoice(apiKey, options)) {
          const offlinePlay = await speakSentenceOffline(sentence, options);
          currentOfflineStop = offlinePlay.stop;
          await offlinePlay.finished;
          currentOfflineStop = null;
        } else {
          try {
            const audioUri = await downloadTTSAudio(sentence, apiKey, options);
            if (stopped) break;
            const { sound, finished: playFinished } = await playFile(audioUri);
            currentSound = sound;
            await playFinished;
            currentSound = null;
          } catch (cloudErr: any) {
            log("warn", "StreamingTTS: cloud failed, falling back to offline SoulVoice", {
              error: cloudErr?.message,
            });
            if (stopped) break;
            const offlinePlay = await speakSentenceOffline(sentence, options);
            currentOfflineStop = offlinePlay.stop;
            await offlinePlay.finished;
            currentOfflineStop = null;
          }
        }

        if (stopped) break;
        log("info", `StreamingTTS: sentence done remaining=${queue.length} finished=${finished}`);
        callbacks?.onSentenceDone?.(sentence);
        if (finished && queue.length === 0 && !stopped) {
          processing = false;
          completeOnce("queue-drained-after-sentence");
          return;
        }
      } catch (err: any) {
        log("error", "StreamingTTS: sentence failed", {
          error: err?.message,
          sentence: sentence.slice(0, 40),
        });
        callbacks?.onError?.(err?.message || "TTS sentence failed");
      }
    }

    processing = false;

    if (finished && queue.length === 0 && !stopped) {
      completeOnce("processQueue-exit");
    }
  }

  function push(accumulatedText: string) {
    if (stopped || finished) return;

    const sentences = splitSentences(accumulatedText);
    const completeSentences = sentences.slice(0, -1);

    while (sentencesSent < completeSentences.length) {
      queue.push(completeSentences[sentencesSent]);
      sentencesSent++;
    }

    if (queue.length > 0) processQueue();
  }

  function finishWithText(finalText: string) {
    if (stopped || finished) return;
    finished = true;

    const sentences = splitSentences(finalText);
    while (sentencesSent < sentences.length) {
      queue.push(sentences[sentencesSent]);
      sentencesSent++;
    }

    log(
      "info",
      `StreamingTTS: finishWithText queued=${queue.length} sentencesSent=${sentencesSent} started=${started} processing=${processing}`,
    );

    if (queue.length > 0) {
      processQueue();
    } else {
      completeOnce("finishWithText-empty-queue");
    }
  }

  return {
    push,
    finish() {
      finished = true;
      log(
        "info",
        `StreamingTTS: finish queued=${queue.length} started=${started} processing=${processing}`,
      );
      if (!started && queue.length === 0) {
        completeOnce("finish-no-start-no-queue");
        return;
      }
      if (queue.length === 0 && !processing) {
        completeOnce("finish-empty-queue-not-processing");
      }
    },
    async stop() {
      stopped = true;
      log("info", `StreamingTTS: stop currentSound=${!!currentSound} queue=${queue.length}`);
      queue.length = 0;
      if (currentOfflineStop) {
        await currentOfflineStop().catch(() => {});
        currentOfflineStop = null;
      }
      if (currentSound) {
        await currentSound.stopAsync().catch(() => {});
        await currentSound.unloadAsync().catch(() => {});
        currentSound = null;
      }
      await soulVoiceEngine.stop().catch(() => {});
      await resetAudioModeAfterPlayback().catch(() => {});
    },
    get isDone() {
      return isDone;
    },
    finishWithText,
  } as StreamingTTS & { finishWithText: (t: string) => void };
}

// ─── Voice catalog ──────────────────────────────────────

export const AURA2_VOICES: Array<{
  id: Aura2Voice;
  name: string;
  gender: "F" | "M";
  accent: string;
  description: string;
}> = [
  { id: "amalthea", name: "Amalthea", gender: "F", accent: "American", description: "Friendly, Expressive" },
  { id: "thalia", name: "Thalia", gender: "F", accent: "American", description: "Clear, Confident" },
  { id: "apollo", name: "Apollo", gender: "M", accent: "American", description: "Confident, Casual" },
  { id: "draco", name: "Draco", gender: "M", accent: "British", description: "Warm, Approachable" },
  { id: "pandora", name: "Pandora", gender: "F", accent: "British", description: "Smooth, Calm" },
  { id: "luna", name: "Luna", gender: "F", accent: "American", description: "Friendly, Natural" },
  { id: "hyperion", name: "Hyperion", gender: "M", accent: "Australian", description: "Caring, Warm" },
  { id: "helena", name: "Helena", gender: "F", accent: "American", description: "Friendly, Articulate" },
  { id: "orion", name: "Orion", gender: "M", accent: "American", description: "Clear, Professional" },
  { id: "athena", name: "Athena", gender: "F", accent: "British", description: "Refined, Polished" },
  { id: "perseus", name: "Perseus", gender: "M", accent: "American", description: "Deep, Authoritative" },
];
