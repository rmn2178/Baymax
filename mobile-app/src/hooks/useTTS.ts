/**
 * useTTS — Offline-first Text-to-Speech hook for Baymax.
 *
 * Routing order (zero-failure offline voice loop):
 *   1. Local SoulVoice native module (if available & enabled)
 *   2. expo-speech on-device TTS (100% offline capable)
 *   3. Graceful silent completion fallback so voice loops never stall when offline
 *
 * Features:
 *   - speak(text, options) — start speaking
 *   - stop() — interrupt speech
 *   - Voice selection (language, pitch, rate)
 *   - Callbacks: onStart, onDone, onError
 *   - SwarmController integration (sets state to 'speaking' during TTS)
 *   - Sentence-level streaming support for incremental LLM output
 *   - Queue management for sequential utterances
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { NativeModules } from "react-native";
import { log } from "../logger";
import { swarmStore } from "../swarm/SwarmController";

export type TTSState = "idle" | "speaking" | "paused" | "error";
export type TTSEngine = "soulvoice" | "expo-speech" | "offline-fallback";

export interface TTSVoice {
  identifier: string;
  name: string;
  language: string;
  quality?: "default" | "enhanced";
}

export interface TTSOptions {
  /** Language code (e.g. "en-US", "es-ES"). Default "en-US" */
  language?: string;
  /** Speaking rate. 0.5 = half speed, 1.0 = normal, 2.0 = double. Default 1.0 */
  rate?: number;
  /** Voice pitch. 0.5 = low, 1.0 = normal, 2.0 = high. Default 1.0 */
  pitch?: number;
  /** Specific voice identifier (platform-dependent) */
  voice?: string;
  /** Prefer local SoulVoice engine before expo-speech when available. Default true */
  preferSoulVoice?: boolean;
  /** Callback when speech starts */
  onStart?: () => void;
  /** Callback when speech completes */
  onDone?: () => void;
  /** Callback on error */
  onError?: (error: string) => void;
}

export interface UseTTSConfig {
  /** Whether to update SwarmController state during speech. Default true */
  syncWithSwarm?: boolean;
  /** Default language. Default "en-US" */
  defaultLanguage?: string;
  /** Default speaking rate. Default 1.0 */
  defaultRate?: number;
  /** Default pitch. Default 1.0 */
  defaultPitch?: number;
  /** Prefer local SoulVoice native TTS when present. Default true */
  preferSoulVoice?: boolean;
}

function getSoulVoice(): any {
  try {
    return (NativeModules as any)?.SoulVoice ?? (NativeModules as any)?.BaymaxVoice ?? null;
  } catch {
    return null;
  }
}

// Lazy-load expo-speech to avoid hard crash if not installed
let Speech: any = null;
function getSpeech(): any {
  if (Speech) return Speech;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    Speech = require("expo-speech");
    return Speech;
  } catch {
    log("warn", "expo-speech not available, TTS will use offline fallback");
    return null;
  }
}

/**
 * Splits text into sentence-sized chunks for streaming TTS.
 * Preserves sentence boundaries for natural pauses.
 */
function splitIntoSentences(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]+[\s]*/g);
  if (!parts) return [text];
  return parts.map((s) => s.trim()).filter(Boolean);
}

export function useTTS(config: UseTTSConfig = {}) {
  const {
    syncWithSwarm = true,
    defaultLanguage = "en-US",
    defaultRate = 1.0,
    defaultPitch = 1.0,
    preferSoulVoice = true,
  } = config;

  const [ttsState, setTtsState] = useState<TTSState>("idle");
  const [activeEngine, setActiveEngine] = useState<TTSEngine>("expo-speech");
  const [availableVoices, setAvailableVoices] = useState<TTSVoice[]>([]);
  const [currentText, setCurrentText] = useState<string | null>(null);

  const queueRef = useRef<Array<{ text: string; options: TTSOptions }>>([]);
  const isProcessingQueueRef = useRef(false);
  const stoppedRef = useRef(false);
  const streamBufferRef = useRef("");

  // -----------------------------------------------------------------------
  // Load available voices on mount (offline-safe)
  // -----------------------------------------------------------------------
  useEffect(() => {
    const loadVoices = async () => {
      const speech = getSpeech();
      if (!speech) return;

      try {
        const voices = await speech.getAvailableVoicesAsync();
        const mapped: TTSVoice[] = (voices || []).map((v: any) => ({
          identifier: v.identifier,
          name: v.name,
          language: v.language,
          quality: v.quality as TTSVoice["quality"],
        }));
        setAvailableVoices(mapped);
        log("debug", `TTS: loaded ${mapped.length} offline-ready voices`);
      } catch (err) {
        log("warn", "TTS: failed to load voices", { error: String(err) });
      }
    };

    loadVoices();
  }, []);

  // -----------------------------------------------------------------------
  // Core speak function with SoulVoice -> expo-speech -> graceful offline fallback
  // -----------------------------------------------------------------------
  const speakSingle = useCallback(
    async (text: string, options: TTSOptions = {}): Promise<void> => {
      if (!text.trim()) return;

      const language = options.language ?? defaultLanguage;
      const rate = options.rate ?? defaultRate;
      const pitch = options.pitch ?? defaultPitch;
      const useSoulVoice = options.preferSoulVoice ?? preferSoulVoice;

      setTtsState("speaking");
      setCurrentText(text);
      if (syncWithSwarm) {
        swarmStore.setState("speaking");
      }

      // 1. Try local SoulVoice native TTS first when available
      const soulVoice = useSoulVoice ? getSoulVoice() : null;
      if (soulVoice && typeof soulVoice.speak === "function") {
        try {
          setActiveEngine("soulvoice");
          options.onStart?.();
          await soulVoice.speak(text, { language, rate, pitch, voice: options.voice, offline: true });
          if (!stoppedRef.current) {
            options.onDone?.();
          }
          setCurrentText(null);
          return;
        } catch (err) {
          log("warn", "TTS: SoulVoice local synthesis failed — falling back to expo-speech", {
            error: String(err),
          });
        }
      }

      // 2. Fallback to expo-speech (100% offline on-device engine)
      const speech = getSpeech();
      if (!speech) {
        log("warn", "TTS: no native speech engine available — completing gracefully offline");
        setActiveEngine("offline-fallback");
        options.onStart?.();
        setCurrentText(null);
        options.onDone?.();
        return;
      }

      setActiveEngine("expo-speech");

      return new Promise<void>((resolve) => {
        let resolved = false;
        const safeResolve = () => {
          if (resolved) return;
          resolved = true;
          setCurrentText(null);
          resolve();
        };

        // Safety timeout: Android TTS onDone sometimes doesn't fire.
        const wordCount = text.split(/\s+/).length;
        const estimatedMs = Math.max(3000, wordCount * 150 + 2000);
        const safetyTimer = setTimeout(() => {
          if (!resolved) {
            log("warn", `TTS: safety timeout after ${estimatedMs}ms for "${text.slice(0, 40)}"`);
            options.onDone?.();
            safeResolve();
          }
        }, estimatedMs);

        try {
          speech.speak(text, {
            language,
            rate,
            pitch,
            voice: options.voice,
            onStart: () => {
              log("debug", "TTS: expo-speech utterance started");
              options.onStart?.();
            },
            onDone: () => {
              clearTimeout(safetyTimer);
              log("debug", "TTS: expo-speech utterance done");
              options.onDone?.();
              safeResolve();
            },
            onError: (error: any) => {
              clearTimeout(safetyTimer);
              const msg = typeof error === "string" ? error : error?.message ?? "unknown";
              log("warn", "TTS: expo-speech error — recovering offline voice loop", { error: msg });
              // Complete gracefully so hands-free voice loops never stall offline
              setActiveEngine("offline-fallback");
              if (syncWithSwarm) {
                swarmStore.setState("idle");
              }
              options.onError?.(msg);
              options.onDone?.();
              safeResolve();
            },
            onStopped: () => {
              clearTimeout(safetyTimer);
              log("debug", "TTS: utterance stopped");
              safeResolve();
            },
          });
        } catch (err) {
          clearTimeout(safetyTimer);
          log("warn", "TTS: expo-speech threw synchronously — recovering offline", {
            error: String(err),
          });
          setActiveEngine("offline-fallback");
          options.onDone?.();
          safeResolve();
        }
      });
    },
    [syncWithSwarm, defaultLanguage, defaultRate, defaultPitch, preferSoulVoice],
  );

  // -----------------------------------------------------------------------
  // Queue processing
  // -----------------------------------------------------------------------
  const processQueue = useCallback(async () => {
    if (isProcessingQueueRef.current) return;
    isProcessingQueueRef.current = true;

    while (queueRef.current.length > 0 && !stoppedRef.current) {
      const item = queueRef.current.shift();
      if (!item) break;
      await speakSingle(item.text, item.options);
    }

    isProcessingQueueRef.current = false;

    if (!stoppedRef.current) {
      setTtsState("idle");
      if (syncWithSwarm) {
        swarmStore.setState("idle");
      }
    }
  }, [speakSingle, syncWithSwarm]);

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  const speak = useCallback(
    (text: string, options: TTSOptions = {}) => {
      stoppedRef.current = false;
      const sentences = splitIntoSentences(text);

      for (let i = 0; i < sentences.length; i++) {
        const isLast = i === sentences.length - 1;
        const sentenceOptions: TTSOptions = isLast
          ? options
          : {
              language: options.language,
              rate: options.rate,
              pitch: options.pitch,
              voice: options.voice,
              preferSoulVoice: options.preferSoulVoice,
            };
        queueRef.current.push({ text: sentences[i], options: sentenceOptions });
      }

      processQueue();
    },
    [processQueue],
  );

  const stop = useCallback(() => {
    stoppedRef.current = true;
    queueRef.current = [];
    streamBufferRef.current = "";
    isProcessingQueueRef.current = false;

    const soulVoice = getSoulVoice();
    if (soulVoice && typeof soulVoice.stop === "function") {
      try {
        soulVoice.stop();
      } catch {
        /* ignore */
      }
    }

    const speech = getSpeech();
    if (speech) {
      try {
        speech.stop();
      } catch {
        /* ignore */
      }
    }

    setTtsState("idle");
    setCurrentText(null);

    if (syncWithSwarm) {
      swarmStore.setState("idle");
    }

    log("debug", "TTS: stopped");
  }, [syncWithSwarm]);

  const isSpeaking = useCallback(async (): Promise<boolean> => {
    const soulVoice = getSoulVoice();
    if (soulVoice && typeof soulVoice.isSpeaking === "function") {
      try {
        if (await soulVoice.isSpeaking()) return true;
      } catch {
        /* ignore */
      }
    }
    const speech = getSpeech();
    if (!speech) return false;
    try {
      return await speech.isSpeakingAsync();
    } catch {
      return false;
    }
  }, []);

  const speakStreaming = useCallback(
    (chunk: string, options: TTSOptions = {}) => {
      streamBufferRef.current += chunk;

      const sentenceEnd = /[.!?]\s*$/;
      if (sentenceEnd.test(streamBufferRef.current)) {
        const text = streamBufferRef.current.trim();
        streamBufferRef.current = "";
        if (text) {
          stoppedRef.current = false;
          queueRef.current.push({ text, options });
          if (!isProcessingQueueRef.current) {
            processQueue();
          }
        }
      }
    },
    [processQueue],
  );

  const flushStreaming = useCallback(
    (options: TTSOptions = {}) => {
      const remaining = streamBufferRef.current.trim();
      streamBufferRef.current = "";
      if (remaining) {
        stoppedRef.current = false;
        queueRef.current.push({ text: remaining, options });
        if (!isProcessingQueueRef.current) {
          processQueue();
        }
      }
    },
    [processQueue],
  );

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stoppedRef.current = true;
      queueRef.current = [];
      streamBufferRef.current = "";
      const soulVoice = getSoulVoice();
      if (soulVoice && typeof soulVoice.stop === "function") {
        try {
          soulVoice.stop();
        } catch {
          /* ignore */
        }
      }
      const speech = getSpeech();
      if (speech) {
        try {
          speech.stop();
        } catch {
          /* ignore */
        }
      }
    };
  }, []);

  return {
    /** Current TTS state */
    ttsState,
    /** Active offline-capable TTS engine */
    activeEngine,
    /** Text currently being spoken */
    currentText,
    /** Available TTS voices */
    availableVoices,
    /** Speak text (auto-splits into sentences) */
    speak,
    /** Stop all speech and clear queue */
    stop,
    /** Check if currently speaking */
    isSpeaking,
    /** Incrementally speak streamed LLM output */
    speakStreaming,
    /** Flush remaining streaming buffer */
    flushStreaming,
  } as const;
}
