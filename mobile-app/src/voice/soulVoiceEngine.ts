/**
 * Baymax Innovation 2: SoulVoice Engine (100% Offline-First Prosody & Dual-Tier Local TTS)
 *
 * Capabilities:
 * 1. Deterministic DSP Prosody Extraction from PCM audio buffers (or utterance timing):
 *    - pitchVariance, rmsEnergy, speakingRateWpm, pauseRatio
 *    - vocalState: "calm" | "tired" | "rushed" | "excited" | "stressed"
 * 2. Indic Code-Switching Mode:
 *    - "en-IN" | "ta-en-code-switch" | "hi-en-code-switch" | "kn-en-code-switch" | "bn-en-code-switch"
 * 3. Dual-Tier Local On-Device TTS Routing:
 *    - Fast Tier: `kokoro_82m_int8` (~90ms latency, 82M INT8)
 *    - Expressive Companion Tier: `indic_parler_tts` (Indic code-switching + emotional prosody mirroring)
 *    - Automatic late-night fatigue mirroring: slows speaking rate by 9% (0.91x) when fatigue is detected.
 *    - Seamless `expo-speech` on-device fallback so voice works 100% offline in Airplane Mode.
 */

import * as Speech from "expo-speech";
import { NativeModules } from "react-native";

export type VocalState = "calm" | "tired" | "rushed" | "excited" | "stressed";

export type IndicCodeSwitchMode =
  | "en-IN"
  | "ta-en-code-switch"
  | "hi-en-code-switch"
  | "kn-en-code-switch"
  | "bn-en-code-switch";

export type SoulVoiceTtsTier = "kokoro_82m_int8" | "indic_parler_tts";

export type ProsodyMetrics = {
  /** Normalized pitch variance in Hz-equivalent standard deviation (0..120+). */
  pitchVariance: number;
  /** Normalized RMS amplitude energy (0..1). */
  rmsEnergy: number;
  /** Estimated speaking rate in words per minute. */
  speakingRateWpm: number;
  /** Ratio of silence/pause frames to total frames (0..1). */
  pauseRatio: number;
  /** Deterministic classified vocal state. */
  vocalState: VocalState;
  /** True when vocal fatigue or late-night low-energy speech is detected. */
  lateNightFatigueDetected: boolean;
};

export type SoulVoiceRouteDecision = {
  tier: SoulVoiceTtsTier;
  estimatedLatencyMs: number;
  codeSwitchMode: IndicCodeSwitchMode;
  locale: string;
  /** Multiplier applied to base speaking rate (e.g. 0.91 for -9% fatigue mirroring). */
  rateMultiplier: number;
  /** Effective pitch multiplier (0.5..2.0). */
  pitchMultiplier: number;
  /** True when the -9% late-night fatigue prosody mirror is active. */
  fatigueMirrorApplied: boolean;
  /** Natural-language prosody style hint for Indic Parler-TTS. */
  stylePrompt: string;
};

export type SoulVoiceSpeakOptions = {
  codeSwitchMode?: IndicCodeSwitchMode;
  prosody?: ProsodyMetrics;
  preferredTier?: SoulVoiceTtsTier;
  baseRate?: number;
  now?: Date;
  onStart?: () => void;
  onDone?: () => void;
  onError?: (error: string) => void;
};

export type SoulVoiceCatalogEntry = {
  tier: SoulVoiceTtsTier;
  name: string;
  sizeMB: number;
  estimatedLatencyMs: number;
  supportedModes: IndicCodeSwitchMode[];
  description: string;
};

export const SOUL_VOICE_TTS_CATALOG: Record<SoulVoiceTtsTier, SoulVoiceCatalogEntry> = {
  kokoro_82m_int8: {
    tier: "kokoro_82m_int8",
    name: "Kokoro-82M INT8 (Fast Edge Tier)",
    sizeMB: 88,
    estimatedLatencyMs: 90,
    supportedModes: ["en-IN"],
    description: "Ultra-low latency (~90ms) on-device neural TTS for daytime quick replies",
  },
  indic_parler_tts: {
    tier: "indic_parler_tts",
    name: "Indic Parler-TTS (Expressive Companion Tier)",
    sizeMB: 420,
    estimatedLatencyMs: 240,
    supportedModes: [
      "en-IN",
      "ta-en-code-switch",
      "hi-en-code-switch",
      "kn-en-code-switch",
      "bn-en-code-switch",
    ],
    description:
      "Expressive Indian code-switched neural TTS with emotional prosody mirroring",
  },
};

const MODE_TO_LOCALE: Record<IndicCodeSwitchMode, string> = {
  "en-IN": "en-IN",
  "ta-en-code-switch": "ta-IN",
  "hi-en-code-switch": "hi-IN",
  "kn-en-code-switch": "kn-IN",
  "bn-en-code-switch": "bn-IN",
};

const LATE_NIGHT_FATIGUE_RATE_MULTIPLIER = 0.91; // Exact -9% speaking rate slowing

const TAMIL_REGEX = /[\u0B80-\u0BFF]|\b(machan|da|di|anna|akka|seri|illa|romba|vanakkam|pa|la)\b/i;
const HINDI_REGEX = /[\u0900-\u097F]|\b(yaar|bhai|accha|theek|hai|nahi|kya|chalo|namaste|arre)\b/i;
const KANNADA_REGEX = /[\u0C80-\u0CFF]|\b(macha|guru|sakkath|illa|howdu|namaskara|chennagide)\b/i;
const BENGALI_REGEX = /[\u0980-\u09FF]|\b(dada|didi|bhalo|achha|kemon|nomoshkar|darun|bhai)\b/i;

function isLateNightHour(now: Date = new Date()): boolean {
  const hour = now.getHours();
  return hour >= 22 || hour < 5;
}

/**
 * Deterministically classify vocal state from extracted DSP prosody metrics.
 */
export function classifyVocalState(metrics: {
  pitchVariance: number;
  rmsEnergy: number;
  speakingRateWpm: number;
  pauseRatio: number;
}): VocalState {
  const { pitchVariance, rmsEnergy, speakingRateWpm, pauseRatio } = metrics;

  // High pitch variance + elevated energy/rate -> stressed or excited
  if (pitchVariance >= 42 && rmsEnergy >= 0.35 && speakingRateWpm >= 165) {
    return pauseRatio < 0.14 ? "stressed" : "excited";
  }

  // Rapid speech with minimal pauses -> rushed
  if (speakingRateWpm >= 170 || (speakingRateWpm >= 150 && pauseRatio <= 0.12)) {
    return "rushed";
  }

  // Low energy, slower cadence, higher pause ratio, flat pitch -> tired
  if (
    rmsEnergy <= 0.16 ||
    (speakingRateWpm <= 112 && pauseRatio >= 0.32) ||
    (pitchVariance <= 14 && speakingRateWpm <= 120)
  ) {
    return "tired";
  }

  // Expressive pitch + upbeat energy -> excited
  if (pitchVariance >= 32 && rmsEnergy >= 0.28) {
    return "excited";
  }

  // Tight pause ratio + elevated pitch variance -> stressed
  if (pitchVariance >= 38 && pauseRatio <= 0.18) {
    return "stressed";
  }

  return "calm";
}

/**
 * Deterministic DSP Prosody Extraction directly from 16kHz/mono PCM samples.
 * Computes frame-level RMS energy, pause ratio, zero-crossing pitch proxy variance,
 * and syllable-envelope speaking rate without any cloud dependency.
 */
export function extractProsodyFromPcm(
  pcmSamples: Float32Array | Int16Array | number[],
  sampleRate: number = 16000,
  now: Date = new Date(),
): ProsodyMetrics {
  const totalSamples = pcmSamples.length;
  if (totalSamples === 0 || sampleRate <= 0) {
    const lateNight = isLateNightHour(now);
    return {
      pitchVariance: 18,
      rmsEnergy: 0.2,
      speakingRateWpm: 132,
      pauseRatio: 0.22,
      vocalState: lateNight ? "tired" : "calm",
      lateNightFatigueDetected: lateNight,
    };
  }

  // Normalize Int16 to [-1, 1] if needed
  const isInt16 = pcmSamples instanceof Int16Array;
  const frameSize = Math.max(160, Math.floor(sampleRate * 0.02)); // 20ms frames
  const frameCount = Math.max(1, Math.floor(totalSamples / frameSize));

  const frameRms: number[] = [];
  const framePitchEstimates: number[] = [];
  let silentFrames = 0;
  const silenceThreshold = 0.025;

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    const end = Math.min(totalSamples, start + frameSize);
    let sumSq = 0;
    let zeroCrossings = 0;
    let prev = 0;

    for (let i = start; i < end; i++) {
      const raw = pcmSamples[i] ?? 0;
      const s = isInt16 ? raw / 32768 : Math.max(-1, Math.min(1, raw));
      sumSq += s * s;
      if (i > start && ((prev >= 0 && s < 0) || (prev < 0 && s >= 0))) {
        zeroCrossings++;
      }
      prev = s;
    }

    const len = Math.max(1, end - start);
    const rms = Math.sqrt(sumSq / len);
    frameRms.push(rms);

    if (rms < silenceThreshold) {
      silentFrames++;
    } else {
      // Deterministic fundamental frequency proxy from zero-crossing rate
      const durationSec = len / sampleRate;
      const zcrHz = (zeroCrossings / (2 * durationSec));
      // Clamp into plausible human vocal F0 range (75 Hz - 380 Hz)
      const clampedPitch = Math.max(75, Math.min(380, zcrHz * 0.45));
      framePitchEstimates.push(clampedPitch);
    }
  }

  const avgRms = frameRms.reduce((acc, v) => acc + v, 0) / frameRms.length;
  const pauseRatio = Number((silentFrames / frameCount).toFixed(3));

  // Pitch standard deviation across voiced frames
  let pitchVariance = 0;
  if (framePitchEstimates.length > 1) {
    const meanPitch =
      framePitchEstimates.reduce((acc, v) => acc + v, 0) / framePitchEstimates.length;
    const variance =
      framePitchEstimates.reduce((acc, v) => acc + (v - meanPitch) ** 2, 0) /
      framePitchEstimates.length;
    pitchVariance = Number(Math.sqrt(variance).toFixed(2));
  }

  // Count energy peaks as syllable nuclei to estimate WPM deterministically
  let syllablePeaks = 0;
  const peakThreshold = Math.max(silenceThreshold * 1.4, avgRms * 0.85);
  let inPeak = false;
  for (let i = 0; i < frameRms.length; i++) {
    if (frameRms[i] >= peakThreshold && !inPeak) {
      syllablePeaks++;
      inPeak = true;
    } else if (frameRms[i] < peakThreshold * 0.7) {
      inPeak = false;
    }
  }

  const durationMinutes = Math.max(1 / 60, totalSamples / sampleRate / 60);
  // ~1.6 syllables per spoken word
  const estimatedWords = syllablePeaks / 1.6;
  const speakingRateWpm = Math.round(
    Math.max(70, Math.min(240, estimatedWords / durationMinutes)),
  );

  const vocalState = classifyVocalState({
    pitchVariance,
    rmsEnergy: Number(avgRms.toFixed(3)),
    speakingRateWpm,
    pauseRatio,
  });

  const lateNightFatigueDetected =
    vocalState === "tired" || (isLateNightHour(now) && avgRms <= 0.22);

  return {
    pitchVariance,
    rmsEnergy: Number(avgRms.toFixed(3)),
    speakingRateWpm,
    pauseRatio,
    vocalState,
    lateNightFatigueDetected,
  };
}

/**
 * Deterministic prosody extraction fallback when only transcript + duration
 * (e.g., from whisper.rn) are available.
 */
export function extractProsodyFromUtterance(
  transcript: string,
  durationMs: number,
  options?: { rmsEnergy?: number; pauseRatio?: number; pitchVariance?: number; now?: Date },
): ProsodyMetrics {
  const words = transcript
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const minutes = Math.max(0.02, durationMs / 60_000);
  const speakingRateWpm = Math.round(Math.max(65, Math.min(240, words / minutes)));

  const hasExclamation = /!/.test(transcript);
  const hasEllipsis = /\.{2,}|…/.test(transcript);
  const rmsEnergy =
    options?.rmsEnergy ?? (hasExclamation ? 0.36 : hasEllipsis ? 0.14 : 0.22);
  const pauseRatio =
    options?.pauseRatio ?? (hasEllipsis ? 0.36 : speakingRateWpm > 165 ? 0.11 : 0.22);
  const pitchVariance =
    options?.pitchVariance ?? (hasExclamation ? 38 : hasEllipsis ? 12 : 22);

  const vocalState = classifyVocalState({
    pitchVariance,
    rmsEnergy,
    speakingRateWpm,
    pauseRatio,
  });

  const lateNightFatigueDetected =
    vocalState === "tired" || (isLateNightHour(options?.now) && rmsEnergy <= 0.22);

  return {
    pitchVariance,
    rmsEnergy,
    speakingRateWpm,
    pauseRatio,
    vocalState,
    lateNightFatigueDetected,
  };
}

/**
 * Detect Indian English / Indic code-switching mode from text.
 */
export function detectIndicCodeSwitchMode(
  text: string,
  preferredMode?: IndicCodeSwitchMode,
): IndicCodeSwitchMode {
  if (preferredMode) return preferredMode;
  if (TAMIL_REGEX.test(text)) return "ta-en-code-switch";
  if (HINDI_REGEX.test(text)) return "hi-en-code-switch";
  if (KANNADA_REGEX.test(text)) return "kn-en-code-switch";
  if (BENGALI_REGEX.test(text)) return "bn-en-code-switch";
  return "en-IN";
}

/**
 * Dual-tier local TTS router with emotional prosody mirroring.
 * - Uses `kokoro_82m_int8` (~90ms) for fast daytime English replies.
 * - Uses `indic_parler_tts` for Indic code-switching or emotional companion states.
 * - Applies exact -9% speaking rate slowing (0.91x) when late-night fatigue is detected.
 */
export function selectSoulVoiceRoute(
  text: string,
  options?: {
    codeSwitchMode?: IndicCodeSwitchMode;
    prosody?: ProsodyMetrics;
    preferredTier?: SoulVoiceTtsTier;
    now?: Date;
  },
): SoulVoiceRouteDecision {
  const codeSwitchMode = detectIndicCodeSwitchMode(text, options?.codeSwitchMode);
  const prosody = options?.prosody;
  const vocalState: VocalState = prosody?.vocalState ?? "calm";
  const fatigueDetected =
    Boolean(prosody?.lateNightFatigueDetected) ||
    vocalState === "tired" ||
    (isLateNightHour(options?.now) && vocalState !== "excited");

  const needsExpressiveTier =
    options?.preferredTier === "indic_parler_tts" ||
    codeSwitchMode !== "en-IN" ||
    fatigueDetected ||
    vocalState === "stressed" ||
    vocalState === "excited";

  const tier: SoulVoiceTtsTier =
    options?.preferredTier === "kokoro_82m_int8" && codeSwitchMode === "en-IN"
      ? "kokoro_82m_int8"
      : needsExpressiveTier
        ? "indic_parler_tts"
        : "kokoro_82m_int8";

  let rateMultiplier = 1.0;
  let pitchMultiplier = 1.0;
  let stylePrompt = "Warm, natural, clear Indian English companion voice.";

  if (fatigueDetected) {
    rateMultiplier = LATE_NIGHT_FATIGUE_RATE_MULTIPLIER; // -9% slowing
    pitchMultiplier = 0.96;
    stylePrompt = "Soft, gentle, unhurried late-night companion tone, 9% slower cadence.";
  } else if (vocalState === "stressed" || vocalState === "rushed") {
    rateMultiplier = 0.94;
    pitchMultiplier = 0.98;
    stylePrompt = "Grounded, steady, reassuring tone to help the listener decompress.";
  } else if (vocalState === "excited") {
    rateMultiplier = 1.04;
    pitchMultiplier = 1.04;
    stylePrompt = "Bright, engaged, warm conversational energy.";
  }

  return {
    tier,
    estimatedLatencyMs: SOUL_VOICE_TTS_CATALOG[tier].estimatedLatencyMs,
    codeSwitchMode,
    locale: MODE_TO_LOCALE[codeSwitchMode],
    rateMultiplier,
    pitchMultiplier,
    fatigueMirrorApplied: fatigueDetected,
    stylePrompt,
  };
}

export class SoulVoiceEngine {
  private codeSwitchMode: IndicCodeSwitchMode = "en-IN";
  private lastProsody: ProsodyMetrics | null = null;
  private lastRoute: SoulVoiceRouteDecision | null = null;
  private speaking = false;

  setCodeSwitchMode(mode: IndicCodeSwitchMode): void {
    this.codeSwitchMode = mode;
  }

  getCodeSwitchMode(): IndicCodeSwitchMode {
    return this.codeSwitchMode;
  }

  analyzePcm(
    pcmSamples: Float32Array | Int16Array | number[],
    sampleRate: number = 16000,
    now: Date = new Date(),
  ): ProsodyMetrics {
    const metrics = extractProsodyFromPcm(pcmSamples, sampleRate, now);
    this.lastProsody = metrics;
    return metrics;
  }

  analyzeUtterance(
    transcript: string,
    durationMs: number,
    options?: { rmsEnergy?: number; pauseRatio?: number; pitchVariance?: number; now?: Date },
  ): ProsodyMetrics {
    const metrics = extractProsodyFromUtterance(transcript, durationMs, options);
    this.lastProsody = metrics;
    return metrics;
  }

  getLastProsody(): ProsodyMetrics | null {
    return this.lastProsody;
  }

  getLastRoute(): SoulVoiceRouteDecision | null {
    return this.lastRoute;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  /**
   * Speak text 100% offline using Baymax's dual-tier local TTS routing:
   * 1. Attempts native on-device `BaymaxSoulVoice` bridge (`kokoro_82m_int8` / `indic_parler_tts`) if linked.
   * 2. Seamlessly falls back to on-device `expo-speech` with mirrored rate, pitch, and Indic locale.
   */
  async speak(
    text: string,
    options: SoulVoiceSpeakOptions = {},
  ): Promise<{ route: SoulVoiceRouteDecision; stop: () => Promise<void> }> {
    const cleaned = String(text || "").trim();
    const route = selectSoulVoiceRoute(cleaned, {
      codeSwitchMode: options.codeSwitchMode ?? this.codeSwitchMode,
      prosody: options.prosody ?? this.lastProsody ?? undefined,
      preferredTier: options.preferredTier,
      now: options.now,
    });
    this.lastRoute = route;

    if (!cleaned) {
      options.onDone?.();
      return { route, stop: async () => {} };
    }

    const baseRate = options.baseRate ?? 1.0;
    const effectiveRate = Number(
      Math.max(0.5, Math.min(1.8, baseRate * route.rateMultiplier)).toFixed(3),
    );

    const nativeSoulVoice = (NativeModules as Record<string, any>)?.BaymaxSoulVoice;
    if (nativeSoulVoice?.synthesizeAndPlay) {
      this.speaking = true;
      options.onStart?.();
      try {
        await nativeSoulVoice.synthesizeAndPlay({
          text: cleaned,
          tier: route.tier,
          codeSwitchMode: route.codeSwitchMode,
          locale: route.locale,
          rate: effectiveRate,
          pitch: route.pitchMultiplier,
          stylePrompt: route.stylePrompt,
        });
        this.speaking = false;
        options.onDone?.();
        return {
          route,
          stop: async () => {
            this.speaking = false;
            await nativeSoulVoice.stop?.().catch?.(() => {});
          },
        };
      } catch {
        // Fall through cleanly to expo-speech offline synthesizer
      }
    }

    return new Promise((resolve) => {
      this.speaking = true;
      let stopped = false;

      const stop = async () => {
        stopped = true;
        this.speaking = false;
        try {
          await Speech.stop();
        } catch {
          // ignore
        }
      };

      Speech.speak(cleaned, {
        language: route.locale,
        rate: effectiveRate,
        pitch: route.pitchMultiplier,
        onStart: () => {
          if (!stopped) options.onStart?.();
        },
        onDone: () => {
          this.speaking = false;
          if (!stopped) options.onDone?.();
        },
        onStopped: () => {
          this.speaking = false;
        },
        onError: (err: any) => {
          this.speaking = false;
          if (!stopped) {
            options.onError?.(err?.message || "Offline SoulVoice speech error");
          }
        },
      });

      resolve({ route, stop });
    });
  }

  async stop(): Promise<void> {
    this.speaking = false;
    const nativeSoulVoice = (NativeModules as Record<string, any>)?.BaymaxSoulVoice;
    if (nativeSoulVoice?.stop) {
      await nativeSoulVoice.stop().catch(() => {});
    }
    try {
      await Speech.stop();
    } catch {
      // ignore
    }
  }
}

export const soulVoiceEngine = new SoulVoiceEngine();

export async function speakWithSoulVoice(
  text: string,
  options: SoulVoiceSpeakOptions = {},
): Promise<{ route: SoulVoiceRouteDecision; stop: () => Promise<void> }> {
  return soulVoiceEngine.speak(text, options);
}

export async function stopSoulVoice(): Promise<void> {
  return soulVoiceEngine.stop();
}
