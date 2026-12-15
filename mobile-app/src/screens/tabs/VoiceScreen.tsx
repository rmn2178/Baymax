/**
 * VoiceScreen — primary Baymax J.A.R.V.I.S. voice interface.
 *
 * State machine:
 *   init → listening → processing → speaking → listening → …
 *
 * Features:
 *   - Top J.A.R.V.I.S. HUD status pill (OFFLINE SOVEREIGN · AIRPLANE READY)
 *   - SoulVoice Dual-Mode switcher (INWARD COMPANION [GOLD] vs OUTWARD TWIN [ARC-CYAN])
 *   - RAM-ONLY ZERO-TRACE burn toggle (volatile RAM mode, skips chat persistence)
 *   - BIOMETRIC PRIVATE VAULT lock indicator
 */
import React, { useState, useCallback, useRef, useEffect } from "react";
import { View, StyleSheet, Pressable, Text, Platform, Modal, FlatList, NativeModules } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withRepeat,
  withSequence,
  Easing,
} from "react-native-reanimated";

import { FloatingTokens } from "../../components/voice/FloatingTokens";
import { swarmStore } from "../../swarm/SwarmController";
import { swarmDirector } from "../../swarm/SwarmDirector";
import { voiceAmplitude } from "../../swarm/audio/VoiceAmplitude";
import { useTTS } from "../../hooks/useTTS";
import { useVoiceRecording, getDeviceLocale } from "../../hooks/useVoiceRecording";
import { sendMessageStream, subscribeToAgentEvents } from "../../native/baymaxAgent";
import { ensureAgentReady } from "../../runtime/session";
import { loadAgentConfig, type AgentRuntimeConfig } from "../../state/baymax";
import { createStreamingTTS } from "../../voice/deepgramTTS";
import { log } from "../../logger";
import { appendChatMessages, generateMessageId } from "../../utils/chatStorage";
import { sanitizeForTTS } from "../../utils/sanitizeForTTS";

const JARVIS_GOLD = "#FFB300";
const AMBER_CORE = "#FF8C00";
const SOLAR_GLOW = "#FFD166";
const ARC_CYAN = "#00E5FF";
const OBSIDIAN_VOID = "#020305";
const HUD_PANEL = "#0A0E14";
const HUD_BORDER = "rgba(255, 179, 0, 0.34)";
const STARK_CRIMSON = "#FF3B30";
const HUD_GREEN = "#00E676";

const SOUL_VOICE_MODE_KEY = "baymax:soulvoice:mode:v1";
const ZERO_TRACE_KEY = "baymax:voice:zero_trace:v1";
const VAULT_LOCK_KEY = "baymax:voice:vault_locked:v1";
const VOICE_LANG_STORAGE_KEY = "baymax_voice_language";

type SoulVoiceMode = "inward_companion" | "outward_twin";

/** Convert raw API error messages into voice-friendly text */
function voiceFriendlyError(text: string): string {
  if (text.includes("Missing Authentication") || text.includes("code\":401") || text.includes("code:401")) {
    return "I can't connect to the AI service. Please check your API key in the settings.";
  }
  if (text.includes("BadRequestError") || text.includes("code\":400") || text.includes("code:400")) {
    return "Something went wrong with the request. Please try starting a new conversation.";
  }
  if (text.includes("429") || text.includes("rate limit")) {
    return "The AI service is busy right now. Please try again in a moment.";
  }
  if (text.includes("500") || text.includes("502") || text.includes("503")) {
    return "The AI service is temporarily unavailable. Please try again later.";
  }
  if (text.includes("timeout") || text.includes("Timeout")) {
    return "The request timed out. Please check your local runtime or connection.";
  }
  if (text.includes("{\"error\"")) {
    const match = text.match(/"message"\s*:\s*"([^"]+)"/);
    return match ? `Error: ${match[1]}` : "An error occurred. Please try again.";
  }
  return text;
}

type VoicePhase = "init" | "listening" | "processing" | "speaking" | "error";

const VOICE_LANGUAGES = [
  { code: "auto",  label: "Auto-detect", flag: "🌐" },
  { code: "en-US", label: "English",     flag: "🇺🇸" },
  { code: "es-ES", label: "Español",     flag: "🇪🇸" },
  { code: "fr-FR", label: "Français",    flag: "🇫🇷" },
  { code: "de-DE", label: "Deutsch",     flag: "🇩🇪" },
  { code: "it-IT", label: "Italiano",    flag: "🇮🇹" },
  { code: "pt-BR", label: "Português",   flag: "🇧🇷" },
  { code: "ru-RU", label: "Русский",     flag: "🇷🇺" },
  { code: "ja-JP", label: "日本語",       flag: "🇯🇵" },
  { code: "ko-KR", label: "한국어",       flag: "🇰🇷" },
  { code: "zh-CN", label: "中文",         flag: "🇨🇳" },
  { code: "ar-SA", label: "العربية",      flag: "🇸🇦" },
  { code: "hi-IN", label: "हिन्दी",        flag: "🇮🇳" },
  { code: "tr-TR", label: "Türkçe",      flag: "🇹🇷" },
  { code: "pl-PL", label: "Polski",      flag: "🇵🇱" },
  { code: "uk-UA", label: "Українська",  flag: "🇺🇦" },
  { code: "nl-NL", label: "Nederlands",  flag: "🇳🇱" },
  { code: "sv-SE", label: "Svenska",     flag: "🇸🇪" },
  { code: "th-TH", label: "ไทย",         flag: "🇹🇭" },
  { code: "vi-VN", label: "Tiếng Việt",  flag: "🇻🇳" },
  { code: "id-ID", label: "Bahasa",      flag: "🇮🇩" },
] as const;

export function VoiceScreen({ isActive }: { isActive?: boolean }) {
  const insets = useSafeAreaInsets();

  const [phase, setPhase] = useState<VoicePhase>("init");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [finalTranscript, setFinalTranscript] = useState("");
  const [streamingResponse, setStreamingResponse] = useState("");
  const [modelReady, setModelReady] = useState(false);
  const [voiceDebug, setVoiceDebug] = useState<string[]>([]);
  const [selfTestStatus, setSelfTestStatus] = useState("idle");

  // ── Baymax J.A.R.V.I.S. HUD State ──
  const [soulVoiceMode, setSoulVoiceMode] = useState<SoulVoiceMode>("inward_companion");
  const [zeroTraceRamOnly, setZeroTraceRamOnly] = useState(false);
  const [vaultLocked, setVaultLocked] = useState(true);
  const [burnFlash, setBurnFlash] = useState(false);

  const zeroTraceRef = useRef(false);
  const burnFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sttRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { zeroTraceRef.current = zeroTraceRamOnly; }, [zeroTraceRamOnly]);
  useEffect(() => {
    return () => {
      if (burnFlashTimerRef.current) clearTimeout(burnFlashTimerRef.current);
      if (sttRetryTimerRef.current) clearTimeout(sttRetryTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      AsyncStorage.getItem(SOUL_VOICE_MODE_KEY),
      AsyncStorage.getItem(ZERO_TRACE_KEY),
      AsyncStorage.getItem(VAULT_LOCK_KEY),
    ]).then(([mode, zt, vl]) => {
      if (!mounted) return;
      if (mode === "inward_companion" || mode === "outward_twin") setSoulVoiceMode(mode);
      if (zt === "true") setZeroTraceRamOnly(true);
      if (vl === "false") setVaultLocked(false);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const handleToggleSoulVoice = useCallback((mode: SoulVoiceMode) => {
    setSoulVoiceMode(mode);
    AsyncStorage.setItem(SOUL_VOICE_MODE_KEY, mode).catch(() => {});
  }, []);

  const handleToggleZeroTrace = useCallback(() => {
    setZeroTraceRamOnly((prev) => {
      const next = !prev;
      AsyncStorage.setItem(ZERO_TRACE_KEY, String(next)).catch(() => {});
      if (next) {
        setLiveTranscript("");
        setFinalTranscript("");
        setStreamingResponse("");
        setBurnFlash(true);
        if (burnFlashTimerRef.current) clearTimeout(burnFlashTimerRef.current);
        burnFlashTimerRef.current = setTimeout(() => {
          burnFlashTimerRef.current = null;
          setBurnFlash(false);
        }, 1200);
      }
      return next;
    });
  }, []);

  const handleToggleVaultLock = useCallback(() => {
    setVaultLocked((prev) => {
      const next = !prev;
      AsyncStorage.setItem(VAULT_LOCK_KEY, String(next)).catch(() => {});
      return next;
    });
  }, []);

  const phaseRef = useRef<VoicePhase>("init");
  const isActiveRef = useRef(isActive);
  const selfTestActiveRef = useRef(false);
  const selfTestCycleResolveRef = useRef<(() => void) | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetUiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agentTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeCycleIdRef = useRef(0);
  const pushVoiceDebug = useCallback((line: string) => {
    const stamp = new Date().toISOString().slice(11, 19);
    setVoiceDebug((prev) => [...prev.slice(-13), `${stamp} ${line}`]);
  }, []);

  useEffect(() => { isActiveRef.current = isActive; }, [isActive]);

  // ── Language ──
  const [voiceLang, setVoiceLang] = useState("auto");
  const [showLangPicker, setShowLangPicker] = useState(false);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(VOICE_LANG_STORAGE_KEY).then((saved) => {
      if (mounted && saved) setVoiceLang(saved);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const handleLangSelect = useCallback((code: string) => {
    setVoiceLang(code);
    setShowLangPicker(false);
    AsyncStorage.setItem(VOICE_LANG_STORAGE_KEY, code).catch(() => {});
  }, []);

  const selectedLang = VOICE_LANGUAGES.find((l) => l.code === voiceLang) ?? VOICE_LANGUAGES[0];

  // ── STT provider ──
  const [sttProvider, setSttProvider] = useState<"android" | "deepgram" | "openai" | "local">("android");
  const deepgramApiKeyRef = useRef("");
  const agentConfigRef = useRef<AgentRuntimeConfig | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const cfg = await loadAgentConfig();
        if (!mounted) return;
        agentConfigRef.current = cfg;
        const provider = cfg?.voiceProvider ?? "android";
        deepgramApiKeyRef.current = cfg?.sttApiKey || cfg?.deepgramApiKey || "";
        if (provider === "deepgram" || provider === "android" || provider === "openai" || provider === "local") {
          setSttProvider(provider);
        } else {
          setSttProvider("android");
        }
      } catch { /* ignore */ }
      if (mounted) setModelReady(true);
    })();
    return () => { mounted = false; };
  }, []);

  // ── Hooks ──
  const voice = useVoiceRecording({
    voiceProvider: sttProvider,
    deepgramApiKey: deepgramApiKeyRef.current,
    language: voiceLang,
  });

  const resolvedLocale = voiceLang === "auto" ? getDeviceLocale() : voiceLang;
  const tts = useTTS({ syncWithSwarm: true, defaultRate: 1.0, defaultLanguage: resolvedLocale });

  const voiceRef = useRef(voice);
  useEffect(() => { voiceRef.current = voice; }, [voice]);

  const setPhaseValue = useCallback((p: VoicePhase) => {
    pushVoiceDebug(`screen phase=${p}`);
    phaseRef.current = p;
    setPhase(p);
    if (p === "listening") swarmStore.setState("listening");
    else if (p === "processing") swarmStore.setState("processing");
    else if (p === "speaking") swarmStore.setState("speaking");
    else swarmStore.setState("idle");
  }, [pushVoiceDebug]);

  const clearVoiceTimers = useCallback(() => {
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    if (resetUiTimerRef.current) clearTimeout(resetUiTimerRef.current);
    if (agentTimeoutRef.current) clearTimeout(agentTimeoutRef.current);
    if (safetyTimeoutRef.current) clearTimeout(safetyTimeoutRef.current);
    restartTimerRef.current = null;
    resetUiTimerRef.current = null;
    agentTimeoutRef.current = null;
    safetyTimeoutRef.current = null;
  }, []);

  const startListening = useCallback(async () => {
    if (!isActiveRef.current || selfTestActiveRef.current) return;
    if (phaseRef.current === "speaking" || phaseRef.current === "processing") {
      log("debug", "VoiceScreen: skipping startListening — phase=" + phaseRef.current);
      return;
    }

    setPhaseValue("listening");
    setLiveTranscript("");
    setFinalTranscript("");
    setVoiceDebug([]);
    voiceAmplitude.start();
    log("info", `VoiceScreen: startListening (${sttProvider})`);
    pushVoiceDebug(`screen startListening provider=${sttProvider}`);

    let ok = false;
    try {
      ok = await voice.start();
    } catch {
      ok = false;
    }
    if (!ok) {
      pushVoiceDebug("screen stt-start failed");
      log("warn", "VoiceScreen: STT start failed, retry in 2s");
      voiceAmplitude.stop();
      if (sttRetryTimerRef.current) clearTimeout(sttRetryTimerRef.current);
      sttRetryTimerRef.current = setTimeout(() => {
        sttRetryTimerRef.current = null;
        if (isActiveRef.current && phaseRef.current !== "speaking" && phaseRef.current !== "processing") {
          startListeningRef.current();
        }
      }, 2000);
    }
  }, [voice, sttProvider, setPhaseValue, pushVoiceDebug]);

  const startListeningRef = useRef(startListening);
  useEffect(() => { startListeningRef.current = startListening; }, [startListening]);

  const processSpeech = useCallback(async (text: string) => {
    const cycleId = ++activeCycleIdRef.current;
    clearVoiceTimers();
    log("info", `VoiceScreen: processSpeech "${text.slice(0, 80)}"`);
    pushVoiceDebug(`screen processSpeech ${text.slice(0, 80)}`);
    setPhaseValue("processing");
    setFinalTranscript(text);
    setStreamingResponse("");
    voiceAmplitude.stop();

    try { voiceRef.current.cancel(); } catch { /* ignore */ }

    swarmDirector.analyzeTranscript(text);

    try {
      log("info", "VoiceScreen: ensureAgentReady...");
      pushVoiceDebug("agent ensure-ready");
      await ensureAgentReady();
      log("info", "VoiceScreen: agent ready");
      pushVoiceDebug("agent ready");

      const cfg = agentConfigRef.current;
      const ttsKey = cfg?.ttsApiKey || cfg?.deepgramApiKey || "";
      const useDeepgramTTS = cfg?.ttsProvider === "deepgram" && !!ttsKey;

      let fullResponse = "";
      let streamTTS: ReturnType<typeof createStreamingTTS> | null = null;

      if (useDeepgramTTS) {
        log("info", "VoiceScreen: using Deepgram TTS");
        pushVoiceDebug("tts deepgram:selected");
        setPhaseValue("speaking");
        streamTTS = createStreamingTTS(ttsKey, {}, {
          onStart: () => { log("info", "VoiceScreen: Deepgram TTS playing"); pushVoiceDebug("tts deepgram:start"); },
          onDone: () => {
            log("info", "VoiceScreen: Deepgram TTS done → finishCycle");
            pushVoiceDebug("tts deepgram:done");
            finishCycle();
          },
          onError: (err) => { log("warn", `VoiceScreen: TTS error: ${err}`); pushVoiceDebug(`tts deepgram:error ${String(err).slice(0, 60)}`); },
        });
      }

      const agentDone = new Promise<string>((resolve) => {
        const unsub = subscribeToAgentEvents((event) => {
          if (activeCycleIdRef.current !== cycleId) return;
          if (event.type === "agent_chunk" && event.text) {
            pushVoiceDebug(`agent chunk ${(event.text || "").slice(0, 40)}`);
            const ct = (event as any).contentType || "text";
            if (ct === "thinking" || ct === "tool_call" || ct === "tool_result") return;
            let cleaned = event.text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/<\/?think>/g, "").trim();
            if (cleaned.startsWith("[{") && cleaned.includes("'type'")) {
              try {
                const arr = JSON.parse(cleaned.replace(/'/g, '"'));
                const texts = arr.filter((p: any) => p.type === "text" && p.text).map((p: any) => p.text);
                if (texts.length > 0) cleaned = texts.join(" ");
              } catch { /* keep original */ }
            }
            if (cleaned.includes('"error"') || cleaned.includes("API error")) {
              cleaned = voiceFriendlyError(cleaned);
            }
            if (cleaned) {
              fullResponse = cleaned;
              setStreamingResponse(cleaned);
              if (streamTTS) streamTTS.push(sanitizeForTTS(cleaned));
            }
          }
          if (event.type === "agent_complete") {
            pushVoiceDebug(`agent complete ${(event.text || fullResponse || "").slice(0, 50)}`);
            let raw = event.text || fullResponse || "";
            raw = raw.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/<\/?think>/g, "").trim();
            if (raw.includes('"error"') || raw.includes("API error")) {
              raw = voiceFriendlyError(raw);
            }
            fullResponse = raw;
            unsub();
            resolve(fullResponse);
          }
        });
        agentTimeoutRef.current = setTimeout(() => {
          if (activeCycleIdRef.current !== cycleId) return;
          log("warn", "VoiceScreen: agent 120s timeout");
          unsub();
          resolve(fullResponse);
        }, 120000);
      });

      log("info", "VoiceScreen: sendMessageStream...");
      pushVoiceDebug("agent sendMessageStream");
      await sendMessageStream(text);
      log("info", "VoiceScreen: waiting for agent response...");
      pushVoiceDebug("agent waiting-response");
      const finalResponse = await agentDone;
      log("info", `VoiceScreen: agent responded (${finalResponse.length} chars): "${finalResponse.slice(0, 80)}"`);

      if (!finalResponse) {
        log("warn", "VoiceScreen: empty response → finishCycle");
        streamTTS?.stop();
        finishCycle();
        return;
      }

      setStreamingResponse(finalResponse);

      // Save to chat history ONLY when RAM-ONLY ZERO-TRACE is disabled
      if (!zeroTraceRef.current) {
        const now = Date.now();
        appendChatMessages([
          { id: generateMessageId(), role: "user", content: text, timestamp: now - 1, source: "voice" },
          { id: generateMessageId(), role: "assistant", content: finalResponse, timestamp: now, source: "voice" },
        ]).catch(() => {});
      }

      swarmDirector.analyzeAgentResponse(finalResponse);

      if (streamTTS) {
        const sanitized = sanitizeForTTS(finalResponse);
        if ((streamTTS as any).finishWithText) {
          (streamTTS as any).finishWithText(sanitized);
        } else {
          streamTTS.push(sanitized);
          streamTTS.finish();
        }
        if (streamTTS.isDone) {
          log("info", "VoiceScreen: streamTTS already done → finishCycle");
          finishCycle();
        }
      } else {
        log("info", "VoiceScreen: speaking via Android TTS...");
        pushVoiceDebug("tts android:start-request");
        setPhaseValue("speaking");
        tts.stop();
        tts.speak(sanitizeForTTS(finalResponse), {
          onDone: () => { log("info", "VoiceScreen: Android TTS done → finishCycle"); pushVoiceDebug("tts android:done"); finishCycle(); },
          onError: () => { log("warn", "VoiceScreen: Android TTS error → finishCycle"); pushVoiceDebug("tts android:error"); finishCycle(); },
        });
      }

      safetyTimeoutRef.current = setTimeout(() => {
        if (activeCycleIdRef.current !== cycleId) return;
        if (phaseRef.current === "speaking" || phaseRef.current === "processing") {
          log("warn", "VoiceScreen: 60s safety timeout → force finishCycle");
          streamTTS?.stop();
          tts.stop();
          finishCycle();
        }
      }, 60000);
    } catch (err) {
      log("error", `VoiceScreen: processSpeech error: ${String(err).slice(0, 120)}`);
      finishCycle();
    }
  }, [tts, setPhaseValue, clearVoiceTimers, pushVoiceDebug]);

  const finishCycle = useCallback(() => {
    activeCycleIdRef.current += 1;
    const restartDelay = sttProvider === "android" ? 2000 : 1600;
    log("info", `VoiceScreen: finishCycle → restarting in ${restartDelay}ms (stt=${sttProvider})`);
    pushVoiceDebug("screen finishCycle");
    clearVoiceTimers();
    setPhaseValue("init");
    resetUiTimerRef.current = setTimeout(() => {
      setStreamingResponse("");
      setFinalTranscript("");
      setLiveTranscript("");
      if (selfTestActiveRef.current) {
        const resolve = selfTestCycleResolveRef.current;
        selfTestCycleResolveRef.current = null;
        resolve?.();
      }
    }, 1500);
    if (selfTestActiveRef.current) return;
    restartTimerRef.current = setTimeout(() => {
      if (isActiveRef.current) {
        startListeningRef.current();
      }
    }, restartDelay);
  }, [clearVoiceTimers, setPhaseValue, sttProvider, pushVoiceDebug]);

  const lastProcessedRef = useRef("");
  useEffect(() => {
    if (voice.state === "idle" && voice.transcript && phaseRef.current === "listening") {
      const text = voice.transcript.trim();
      if (text.length > 0 && text !== lastProcessedRef.current) {
        pushVoiceDebug(`screen transcript-final ${text.slice(0, 80)}`);
        lastProcessedRef.current = text;
        processSpeech(text);
      }
    }
  }, [voice.state, voice.transcript, processSpeech, pushVoiceDebug]);

  useEffect(() => {
    if (voice.interimText) {
      setLiveTranscript(voice.interimText);
      if (voice.interimText !== "Listening…" && voice.interimText !== "Connecting…") {
        pushVoiceDebug(`screen interim ${voice.interimText.slice(0, 70)}`);
        swarmDirector.analyzeTranscript(voice.interimText);
      }
    }
  }, [voice.interimText, pushVoiceDebug]);

  useEffect(() => {
    pushVoiceDebug(`hook state=${voice.state} transcript=${voice.transcript.slice(0, 40) || "-"}`);
  }, [voice.state, voice.transcript, pushVoiceDebug]);

  const didAutoStartRef = useRef(false);
  useEffect(() => {
    if (modelReady && isActive && !didAutoStartRef.current) {
      if (phaseRef.current === "init") {
        didAutoStartRef.current = true;
        const timer = setTimeout(() => startListeningRef.current(), 1500);
        return () => clearTimeout(timer);
      } else if (phaseRef.current === "speaking" || phaseRef.current === "processing") {
        didAutoStartRef.current = true;
      }
    }
    if (!isActive && phaseRef.current !== "init") {
      voiceRef.current.cancel();
      voiceAmplitude.stop();
      if (phaseRef.current !== "speaking" && phaseRef.current !== "processing") {
        phaseRef.current = "init";
        setPhase("init");
        swarmStore.setState("idle");
        didAutoStartRef.current = false;
      } else {
        didAutoStartRef.current = false;
      }
    }
  }, [modelReady, isActive]);

  useEffect(() => {
    if (voice.state === "idle" && phaseRef.current === "listening") {
      const timer = setTimeout(() => {
        if (voice.state === "idle" && phaseRef.current === "listening" && isActiveRef.current) {
          log("debug", "VoiceScreen: watchdog restart");
          startListeningRef.current();
        }
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [voice.state]);

  useEffect(() => {
    return () => {
      clearVoiceTimers();
      voiceRef.current.cancel();
      voiceAmplitude.stop();
    };
  }, [clearVoiceTimers]);

  const handleTap = useCallback(() => {
    if (phaseRef.current === "speaking") {
      tts.stop();
      finishCycle();
    } else if (phaseRef.current === "init" || phaseRef.current === "error") {
      startListeningRef.current();
    }
  }, [tts, finishCycle]);

  // ── Animations ──
  const pulseScale = useSharedValue(1);
  useEffect(() => {
    if (phase === "listening") {
      pulseScale.value = withRepeat(
        withSequence(
          withTiming(1.3, { duration: 700, easing: Easing.inOut(Easing.sin) }),
          withTiming(1.0, { duration: 700, easing: Easing.inOut(Easing.sin) }),
        ), -1, false);
    } else if (phase === "processing") {
      pulseScale.value = withRepeat(
        withSequence(
          withTiming(1.1, { duration: 400, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.9, { duration: 400, easing: Easing.inOut(Easing.sin) }),
        ), -1, false);
    } else {
      pulseScale.value = withTiming(1, { duration: 300 });
    }
  }, [phase, pulseScale]);

  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulseScale.value }] }));

  const isOutwardTwin = soulVoiceMode === "outward_twin";
  const activeModeColor = isOutwardTwin ? ARC_CYAN : JARVIS_GOLD;

  const stateColor = {
    init: "rgba(255, 179, 0, 0.55)",
    listening: activeModeColor,
    processing: AMBER_CORE,
    speaking: isOutwardTwin ? ARC_CYAN : SOLAR_GLOW,
    error: STARK_CRIMSON,
  }[phase] ?? JARVIS_GOLD;

  const stateLabel = {
    init: "BAYMAX · INITIALIZING",
    listening: isOutwardTwin ? "● OUTWARD TWIN LISTENING" : "● BAYMAX LISTENING",
    processing: "THINKING...",
    speaking: "SPEAKING...",
    error: "ERROR — TAP TO RETRY",
  }[phase];

  const isStatusOnlyTranscript =
    liveTranscript === "Listening…" ||
    liveTranscript === "Connecting…" ||
    liveTranscript === "Switching to Android STT…" ||
    liveTranscript === "Speech recognition not available" ||
    liveTranscript === "Recognition error";
  const bottomUserText = !isStatusOnlyTranscript && liveTranscript
    ? liveTranscript
    : (phase !== "listening" ? finalTranscript : "");

  return (
    <View style={styles.container} testID="voice-screen">
      <Pressable style={[StyleSheet.absoluteFill, { top: 168, bottom: 170 }]} onPress={handleTap} testID="mic-button" />

      {/* Top J.A.R.V.I.S. Sovereign Status Pill */}
      <View style={[styles.topHudStack, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topRow}>
          <View style={styles.sovereignPill} testID="baymax-sovereign-pill">
            <View style={styles.sovereignDot} />
            <Text style={styles.sovereignText}>OFFLINE SOVEREIGN · AIRPLANE READY</Text>
          </View>

          <Pressable
            style={styles.langPill}
            onPress={() => setShowLangPicker(true)}
            testID="voice-lang-picker"
          >
            <Text style={styles.langFlag}>{selectedLang.flag}</Text>
            <Text style={styles.langLabel}>{selectedLang.code === "auto" ? "Auto" : selectedLang.label}</Text>
          </Pressable>
        </View>

        {/* SoulVoice Dual-Mode Switcher */}
        <View style={styles.soulVoiceBar} testID="soulvoice-switcher">
          <Pressable
            onPress={() => handleToggleSoulVoice("inward_companion")}
            style={[
              styles.soulVoiceBtn,
              !isOutwardTwin && styles.soulVoiceBtnGoldActive,
            ]}
            testID="soulvoice-inward"
          >
            <Ionicons
              name="sparkles"
              size={12}
              color={!isOutwardTwin ? JARVIS_GOLD : "rgba(255, 209, 102, 0.45)"}
            />
            <Text style={[styles.soulVoiceText, !isOutwardTwin && styles.soulVoiceTextGold]}>
              INWARD COMPANION [GOLD]
            </Text>
          </Pressable>

          <Pressable
            onPress={() => handleToggleSoulVoice("outward_twin")}
            style={[
              styles.soulVoiceBtn,
              isOutwardTwin && styles.soulVoiceBtnCyanActive,
            ]}
            testID="soulvoice-outward"
          >
            <Ionicons
              name="radio"
              size={12}
              color={isOutwardTwin ? ARC_CYAN : "rgba(0, 229, 255, 0.45)"}
            />
            <Text style={[styles.soulVoiceText, isOutwardTwin && styles.soulVoiceTextCyan]}>
              OUTWARD TWIN [ARC-CYAN]
            </Text>
          </Pressable>
        </View>

        {/* Active Phase Indicator */}
        <View style={styles.stateRow}>
          <Animated.View style={[styles.stateDot, { backgroundColor: stateColor }, pulseStyle]} />
          <Text style={[styles.stateLabel, { color: stateColor }]}>{stateLabel}</Text>
        </View>
      </View>

      <Modal visible={showLangPicker} transparent animationType="fade" onRequestClose={() => setShowLangPicker(false)}>
        <Pressable style={styles.langOverlay} onPress={() => setShowLangPicker(false)}>
          <View style={[styles.langModal, { marginTop: insets.top + 60 }]}>
            <Text style={styles.langModalTitle}>BAYMAX VOICE LANGUAGE</Text>
            <FlatList
              data={VOICE_LANGUAGES}
              keyExtractor={(item) => item.code}
              style={styles.langList}
              renderItem={({ item }) => (
                <Pressable
                  style={[styles.langRow, voiceLang === item.code && styles.langRowActive]}
                  onPress={() => handleLangSelect(item.code)}
                  testID={`voice-lang-${item.code}`}
                >
                  <Text style={styles.langRowFlag}>{item.flag}</Text>
                  <Text style={[styles.langRowLabel, voiceLang === item.code && styles.langRowLabelActive]}>{item.label}</Text>
                  {voiceLang === item.code && <Text style={styles.langCheck}>✓</Text>}
                </Pressable>
              )}
            />
          </View>
        </Pressable>
      </Modal>

      <FloatingTokens text={streamingResponse ? sanitizeForTTS(streamingResponse) : ""} position="above" testID="voice-agent-tokens" />
      <FloatingTokens text={bottomUserText} position="below" testID="voice-user-tokens" />

      {/* Bottom Baymax Security & Zero-Trace HUD Controls */}
      <View style={[styles.bottomHudBar, { bottom: Math.max(88, insets.bottom + 84) }]} pointerEvents="box-none">
        <Pressable
          onPress={handleToggleZeroTrace}
          style={[
            styles.hudChip,
            zeroTraceRamOnly ? styles.hudChipBurnActive : styles.hudChipDefault,
          ]}
          testID="baymax-zero-trace-toggle"
        >
          <Ionicons
            name={zeroTraceRamOnly ? "flame" : "flame-outline"}
            size={13}
            color={zeroTraceRamOnly ? STARK_CRIMSON : SOLAR_GLOW}
          />
          <Text style={[styles.hudChipText, zeroTraceRamOnly && { color: STARK_CRIMSON }]}>
            {burnFlash ? "RAM BUFFER BURNED" : zeroTraceRamOnly ? "RAM-ONLY ZERO-TRACE: ON" : "RAM-ONLY ZERO-TRACE"}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleToggleVaultLock}
          style={[
            styles.hudChip,
            vaultLocked ? styles.hudChipVaultLocked : styles.hudChipVaultUnlocked,
          ]}
          testID="baymax-vault-indicator"
        >
          <Ionicons
            name={vaultLocked ? "lock-closed" : "lock-open"}
            size={13}
            color={vaultLocked ? JARVIS_GOLD : HUD_GREEN}
          />
          <Text style={[styles.hudChipText, { color: vaultLocked ? JARVIS_GOLD : HUD_GREEN }]}>
            {vaultLocked ? "BIOMETRIC PRIVATE VAULT" : "VAULT UNLOCKED"}
          </Text>
        </Pressable>
      </View>

      <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: insets.bottom + 80 }} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "transparent" },
  topHudStack: {
    position: "absolute",
    left: 12,
    right: 12,
    gap: 8,
    zIndex: 25,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sovereignPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(10, 14, 20, 0.86)",
    borderWidth: 1,
    borderColor: HUD_BORDER,
    borderRadius: 14,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  sovereignDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: HUD_GREEN,
  },
  sovereignText: {
    fontSize: 9.5,
    fontFamily: "JetBrainsMono_500Medium",
    color: SOLAR_GLOW,
    letterSpacing: 0.7,
  },
  soulVoiceBar: {
    flexDirection: "row",
    gap: 6,
    backgroundColor: "rgba(10, 14, 20, 0.82)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.24)",
    borderRadius: 14,
    padding: 3,
  },
  soulVoiceBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "transparent",
  },
  soulVoiceBtnGoldActive: {
    backgroundColor: "rgba(255, 179, 0, 0.16)",
    borderColor: "rgba(255, 179, 0, 0.55)",
  },
  soulVoiceBtnCyanActive: {
    backgroundColor: "rgba(0, 229, 255, 0.14)",
    borderColor: "rgba(0, 229, 255, 0.55)",
  },
  soulVoiceText: {
    fontSize: 9,
    fontFamily: "JetBrainsMono_500Medium",
    color: "rgba(255, 255, 255, 0.45)",
    letterSpacing: 0.4,
  },
  soulVoiceTextGold: {
    color: JARVIS_GOLD,
  },
  soulVoiceTextCyan: {
    color: ARC_CYAN,
  },
  stateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 2,
  },
  stateDot: { width: 10, height: 10, borderRadius: 5 },
  stateLabel: {
    fontSize: 12,
    fontFamily: "JetBrainsMono_500Medium",
    letterSpacing: 1.5,
    textShadowColor: "rgba(0,0,0,0.65)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(10, 14, 20, 0.86)",
    borderWidth: 1,
    borderColor: HUD_BORDER,
    borderRadius: 14,
    paddingVertical: 4,
    paddingHorizontal: 9,
  },
  langFlag: { fontSize: 13 },
  langLabel: { fontSize: 10.5, fontFamily: "JetBrainsMono_500Medium", color: SOLAR_GLOW, letterSpacing: 0.4 },
  langOverlay: { flex: 1, backgroundColor: "rgba(2, 3, 5, 0.72)", justifyContent: "flex-start", alignItems: "flex-end", paddingRight: 16 },
  langModal: { width: 230, maxHeight: 420, backgroundColor: HUD_PANEL, borderRadius: 16, borderWidth: 1, borderColor: HUD_BORDER, overflow: "hidden" },
  langModalTitle: { fontSize: 12, fontFamily: "JetBrainsMono_500Medium", color: JARVIS_GOLD, letterSpacing: 1, textAlign: "center", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "rgba(255, 179, 0, 0.18)" },
  langList: { maxHeight: 380 },
  langRow: { flexDirection: "row", alignItems: "center", paddingVertical: 10, paddingHorizontal: 14, gap: 10 },
  langRowActive: { backgroundColor: "rgba(255, 179, 0, 0.14)" },
  langRowFlag: { fontSize: 18, width: 28, textAlign: "center" },
  langRowLabel: { flex: 1, fontSize: 14, color: "rgba(255, 240, 210, 0.82)", fontFamily: "JetBrainsMono_500Medium" },
  langRowLabelActive: { color: JARVIS_GOLD },
  langCheck: { fontSize: 14, color: JARVIS_GOLD },
  bottomHudBar: {
    position: "absolute",
    left: 12,
    right: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    zIndex: 25,
  },
  hudChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  hudChipDefault: {
    backgroundColor: "rgba(10, 14, 20, 0.85)",
    borderColor: HUD_BORDER,
  },
  hudChipBurnActive: {
    backgroundColor: "rgba(255, 59, 48, 0.16)",
    borderColor: "rgba(255, 59, 48, 0.65)",
  },
  hudChipVaultLocked: {
    backgroundColor: "rgba(10, 14, 20, 0.85)",
    borderColor: HUD_BORDER,
  },
  hudChipVaultUnlocked: {
    backgroundColor: "rgba(0, 230, 118, 0.14)",
    borderColor: "rgba(0, 230, 118, 0.55)",
  },
  hudChipText: {
    fontSize: 9,
    fontFamily: "JetBrainsMono_500Medium",
    color: SOLAR_GLOW,
    letterSpacing: 0.4,
  },
  selfTestBar: {
    position: "absolute",
    left: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    zIndex: 210,
    elevation: 210,
  },
  selfTestButton: {
    backgroundColor: "rgba(255, 179, 0, 0.16)",
    borderWidth: 1,
    borderColor: HUD_BORDER,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  selfTestButtonText: {
    color: SOLAR_GLOW,
    fontSize: 9,
    fontFamily: "JetBrainsMono_500Medium",
  },
  selfTestStatus: {
    color: SOLAR_GLOW,
    fontSize: 9,
    fontFamily: "JetBrainsMono_500Medium",
  },
  debugPanel: {
    position: "absolute",
    left: 8,
    right: 8,
    backgroundColor: OBSIDIAN_VOID,
    borderWidth: 1,
    borderColor: HUD_BORDER,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    zIndex: 200,
    elevation: 200,
    maxHeight: 230,
  },
  debugTitle: {
    color: JARVIS_GOLD,
    fontSize: 10,
    fontFamily: "JetBrainsMono_500Medium",
    marginBottom: 2,
  },
  debugMeta: {
    color: SOLAR_GLOW,
    fontSize: 8,
    lineHeight: 10,
    fontFamily: "JetBrainsMono_500Medium",
  },
  debugLog: {
    color: "rgba(255, 209, 102, 0.85)",
    fontSize: 7,
    lineHeight: 9,
    fontFamily: "JetBrainsMono_500Medium",
    marginTop: 3,
  },
});
