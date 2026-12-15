import { useCallback, useEffect, useRef, useState } from "react";
import { NativeModules, NativeEventEmitter, Platform, PermissionsAndroid } from "react-native";
import { Buffer } from "buffer";
import LiveAudioStream from "react-native-live-audio-stream";

import { log } from "../logger";

/**
 * Get the device's primary locale as a BCP-47 tag (e.g. "en-US", "de-DE").
 */
export function getDeviceLocale(): string {
  try {
    if (Platform.OS === "android") {
      const constants =
        NativeModules.I18nManager?.getConstants?.() ??
        NativeModules.I18nManager ??
        {};
      const tag = constants.localeIdentifier;
      if (typeof tag === "string" && tag.length >= 2) return tag.replace(/_/g, "-");
    }
  } catch { /* ignore */ }
  return "en-US";
}

export function getLangCode(localeTag: string): string {
  return localeTag.split("-")[0].toLowerCase();
}

const { AndroidSTT, SoulVoice, BaymaxVoice, RNLiveAudioStream: NativeLAS } = NativeModules;
const localSoulVoice = SoulVoice ?? BaymaxVoice ?? null;
const androidSTTEmitter = AndroidSTT ? new NativeEventEmitter(AndroidSTT) : null;

if (!NativeLAS) {
  log("error", "RNLiveAudioStream native module is NOT linked!");
} else {
  log("info", "RNLiveAudioStream native module is available");
}

type DeepgramResult = {
  type?: string;
  is_final?: boolean;
  speech_final?: boolean;
  channel?: { alternatives?: Array<{ transcript?: string }> };
};

export type VoiceState = "idle" | "recording" | "transcribing";

/**
 * Simplified voice recording hook.
 *
 * Contract:
 *   - `start()` → begins listening, sets state to "recording"
 *   - When a final transcript is ready: sets `transcript`, sets state to "idle"
 *   - The consumer (VoiceScreen) observes `transcript` + `state === "idle"` to act
 *   - `cancel()` → stops everything, resets to idle
 *
 * For Android STT:
 *   Android SpeechRecognizer fires `onResults` once per utterance, then stops.
 *   We do NOT auto-restart inside this hook. The consumer controls the lifecycle.
 *
 * For Deepgram:
 *   WebSocket stays open. `speech_final` triggers the idle transition.
 */
export function useVoiceRecording(config: {
  voiceProvider: "deepgram" | "android" | "openai" | "local" | "whisper";
  deepgramApiKey?: string;
  whisperModelPath?: string;
  localSttModelPath?: string;
  language?: string;
}) {
  const [state, setState] = useState<VoiceState>("idle");
  const [volume, setVolume] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [interimText, setInterimText] = useState("");
  const [debugInfo, setDebugInfo] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const streamSubRef = useRef<{ remove?: () => void } | null>(null);
  const finalChunksRef = useRef<string[]>([]);
  const interimChunkRef = useRef("");
  const startedRef = useRef(false);
  const androidListenersRef = useRef<Array<{ remove: () => void }>>([]);
  const debugIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const deepgramFinalizeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debugLinesRef = useRef<string[]>([]);
  const liveAudioActiveRef = useRef(false);

  const pushDebug = useCallback((line: string) => {
    const stamp = new Date().toISOString().slice(11, 19);
    const entry = `${stamp} ${line}`;
    debugLinesRef.current = [...debugLinesRef.current.slice(-11), entry];
    setDebugInfo(debugLinesRef.current.join("\n"));
    log("info", `VoiceHook ${line}`);
  }, []);

  const sttLocale = (!config.language || config.language === "auto") ? getDeviceLocale() : config.language;
  const sttLangCode = getLangCode(sttLocale);

  const composeText = () => {
    const finalText = finalChunksRef.current.join(" ").trim();
    const interim = interimChunkRef.current.trim();
    return `${finalText} ${interim}`.trim();
  };

  const stopLiveAudio = useCallback((reason: string) => {
    if (!liveAudioActiveRef.current) {
      pushDebug(`mic stop-skip reason=${reason}`);
      return;
    }
    try {
      LiveAudioStream.stop();
      pushDebug(`mic stopped reason=${reason}`);
    } catch (err) {
      pushDebug(`mic stop-error reason=${reason} err=${String(err).slice(0, 60)}`);
    } finally {
      liveAudioActiveRef.current = false;
    }
  }, [pushDebug]);

  const startLiveAudio = useCallback(() => {
    stopLiveAudio("pre-start-reset");
    try {
      const audioSource = 6; // VOICE_RECOGNITION
      LiveAudioStream.init({
        sampleRate: 16000,
        channels: 1,
        bitsPerSample: 16,
        audioSource,
        bufferSize: 8192,
      } as any);
      LiveAudioStream.start();
      liveAudioActiveRef.current = true;
      pushDebug(`mic started source=${audioSource} buffer=8192`);
      return true;
    } catch (err) {
      liveAudioActiveRef.current = false;
      pushDebug(`mic start-error ${String(err).slice(0, 80)}`);
      return false;
    }
  }, [pushDebug, stopLiveAudio]);

  const cleanupStream = (alsoStopRecording = true) => {
    if (alsoStopRecording) {
      stopLiveAudio("cleanupStream");
    }
    try { streamSubRef.current?.remove?.(); } catch { /* ignore */ }
    streamSubRef.current = null;
  };

  const setVoiceState = useCallback((next: VoiceState, reason: string) => {
    pushDebug(`HOOK state=${next} reason=${reason}`);
    setState(next);
  }, [pushDebug]);

  const cleanupAndroidListeners = () => {
    for (const sub of androidListenersRef.current) {
      try { sub.remove(); } catch { /* ignore */ }
    }
    androidListenersRef.current = [];
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupAndroidListeners();
      cleanupStream();
      try { wsRef.current?.close(); } catch { /* ignore */ }
    };
  }, []);

  // ── Android Built-in STT ──
  const startAndroidSTT = useCallback(async (preferOffline = false): Promise<boolean> => {
    log("info", `startAndroidSTT: locale=${sttLocale}`);
    pushDebug(`STT android:start locale=${sttLocale}`);
    if (!AndroidSTT || !androidSTTEmitter) {
      log("warn", "Android STT native module not available");
      return false;
    }

    // Always clean up previous session
    cleanupAndroidListeners();
    try { await AndroidSTT.cancel(); } catch { /* ignore */ }

    try {
      const available = await AndroidSTT.isAvailable();
      if (!available) {
        setInterimText("Speech recognition not available");
        return false;
      }
    } catch (err) {
      log("error", "Android STT availability check failed", { error: String(err) });
      return false;
    }

    // Set up listeners BEFORE starting
    const resultSub = androidSTTEmitter.addListener("androidSTT_result", (event: any) => {
      if (!startedRef.current) return;
      const text = event.transcript || "";

      if (event.isFinal) {
        if (text) finalChunksRef.current.push(text);
        interimChunkRef.current = "";
        const finalTranscript = composeText();
        log("info", `AndroidSTT final: "${finalTranscript}"`);
        pushDebug(`STT android:final ${finalTranscript.slice(0, 80)}`);

        // Done — signal consumer. Do NOT call AndroidSTT.cancel() here —
        // the recognizer naturally stops after onResults. Destroying it now
        // can cause the next cycle's startListening to collide with the
        // destroy on the UI thread, leading to ERROR_RECOGNIZER_BUSY.
        // The next startAndroidSTT will cleanly destroy and recreate.
        startedRef.current = false;
        cleanupAndroidListeners();
        setTranscript(finalTranscript);
        setInterimText(finalTranscript);
        setVoiceState("idle", "android-final");
        setVolume(0);
      } else {
        // Partial result — update live display
        interimChunkRef.current = text;
        const live = composeText();
        if (text) pushDebug(`STT android:partial ${text.slice(0, 60)}`);
        setInterimText(live || "Listening…");
      }
    });

    const readySub = androidSTTEmitter.addListener("androidSTT_ready", () => {
      pushDebug("STT android:ready");
      setInterimText("Listening…");
    });

    const rmsSub = androidSTTEmitter.addListener("androidSTT_rmsChanged", (event: any) => {
      if (!startedRef.current) return;
      const rms = event.rmsDb ?? -60;
      const normalized = Math.max(0, Math.min(1, (rms + 12) / 22));
      setVolume(normalized);
      try {
        const { voiceAmplitude } = require("../swarm/audio/VoiceAmplitude");
        voiceAmplitude.feedNormalized(normalized);
      } catch { /* ignore */ }
    });

    const errorSub = androidSTTEmitter.addListener("androidSTT_error", (event: any) => {
      if (!startedRef.current) return;
      const code = event.errorCode;

      // Silence timeouts (6, 7) and busy (11) — restart transparently
      // Use longer delay for busy (11) to let the recognizer fully release
      if (code === 6 || code === 7 || code === 11) {
        log("debug", `AndroidSTT silence/timeout error ${code} — restarting`);
        const delay = code === 11 ? 500 : 200;
        setTimeout(async () => {
          if (!startedRef.current) return;
          try {
            // Always do a full startListening (which destroys and recreates recognizer)
            // restartListening can fail on Samsung devices
            await AndroidSTT.startListening({ language: sttLocale, offline: preferOffline });
          } catch (err2) {
            log("warn", "AndroidSTT restart failed", { error: String(err2) });
            startedRef.current = false;
            setVoiceState("idle", "android-final");
            setVolume(0);
          }
        }, delay);
        return;
      }

      // Network errors (1 = NETWORK_TIMEOUT, 2 = NETWORK) — automatically retry in 100% offline mode
      if ((code === 1 || code === 2) && !preferOffline) {
        log("info", `AndroidSTT network error ${code} — switching to offline on-device recognition`);
        pushDebug(`STT android:offline-fallback code=${code}`);
        setTimeout(async () => {
          if (!startedRef.current) return;
          try {
            await AndroidSTT.startListening({ language: sttLocale, offline: true });
          } catch (offlineErr) {
            log("warn", "AndroidSTT offline fallback failed", { error: String(offlineErr) });
            startedRef.current = false;
            cleanupAndroidListeners();
            setInterimText("Offline speech ready — tap mic to retry");
            setVoiceState("idle", "android-offline-fail");
            setVolume(0);
          }
        }, 200);
        return;
      }

      // Real error — stop
      log("warn", `AndroidSTT error: code=${code} msg=${event.errorMessage}`);
      pushDebug(`STT android:error code=${code} ${String(event.errorMessage || "")}`);
      startedRef.current = false;
      cleanupAndroidListeners();
      setInterimText(event.errorMessage || "Recognition error");
      setVoiceState("idle", "android-error");
      setVolume(0);
    });

    const endSub = androidSTTEmitter.addListener("androidSTT_speechEnd", () => {
      // Wait for onResults to fire
    });

    androidListenersRef.current = [resultSub, readySub, rmsSub, errorSub, endSub];

    try {
      // Set startedRef BEFORE calling startListening. The native SpeechRecognizer
      // can fire onError synchronously during startListening (e.g. ERROR_RECOGNIZER_BUSY).
      // If startedRef is false when the error event arrives, the error handler
      // silently ignores it and the mic appears stuck (never starts).
      startedRef.current = true;
      setVoiceState("recording", "android-started");
      setInterimText("Listening…");

      await AndroidSTT.startListening({ language: sttLocale, offline: preferOffline });
      log("info", "AndroidSTT started");
      pushDebug("STT android:listening");
      return true;
    } catch (err) {
      log("error", "AndroidSTT start failed", { error: String(err) });
      startedRef.current = false;
      cleanupAndroidListeners();
      setVoiceState("idle", "android-start-fail");
      return false;
    }
  }, [sttLocale]);

  // ── Local SoulVoice / Offline Sovereign STT Fallback ──
  const startOfflineSoulVoice = useCallback(async (reason: string): Promise<boolean> => {
    pushDebug(`STT offline-fallback:start reason=${reason}`);
    if (localSoulVoice && typeof localSoulVoice.startListening === "function") {
      try {
        startedRef.current = true;
        setVoiceState("recording", `soulvoice-${reason}`);
        setInterimText("Listening offline (SoulVoice)…");
        const result = await localSoulVoice.startListening({
          language: sttLocale,
          modelPath: config.localSttModelPath || config.whisperModelPath || "",
          offline: true,
        });
        if (typeof result === "string" && result.trim()) {
          startedRef.current = false;
          setTranscript(result.trim());
          setInterimText(result.trim());
          setVoiceState("idle", "soulvoice-final");
          setVolume(0);
        }
        return true;
      } catch (err) {
        log("warn", "SoulVoice local STT failed — falling back to offline AndroidSTT", {
          error: String(err),
        });
      }
    }
    return startAndroidSTT(true);
  }, [config.localSttModelPath, config.whisperModelPath, pushDebug, setVoiceState, startAndroidSTT, sttLocale]);

  // ── Deepgram STT ──
  const startDeepgram = useCallback(async (): Promise<boolean> => {
    const key = String(config.deepgramApiKey || "").trim();
    pushDebug(`STT deepgram:start locale=${sttLocale} lang=${sttLangCode}`);
    if (!key) {
      pushDebug("STT deepgram:missing-key -> offline-fallback");
      return startOfflineSoulVoice("deepgram-no-key");
    }

    if (deepgramFinalizeTimerRef.current) {
      clearTimeout(deepgramFinalizeTimerRef.current);
      deepgramFinalizeTimerRef.current = null;
    }

    // Remove old data listener but keep LiveAudioStream running
    try { streamSubRef.current?.remove?.(); } catch { /* ignore */ }
    streamSubRef.current = null;
    // Close old WebSocket
    try { wsRef.current?.close(); } catch { /* ignore */ }
    wsRef.current = null;
    if (debugIntervalRef.current) { clearInterval(debugIntervalRef.current); debugIntervalRef.current = null; }

    setInterimText("Connecting…");

    const dgLang = (!config.language || config.language === "auto") ? "en" : sttLangCode;
    const wsUrl =
      "wss://api.deepgram.com/v1/listen" +
      `?model=nova-3&language=${dgLang}&interim_results=true` +
      `&endpointing=1200&punctuate=true&smart_format=true` +
      "&encoding=linear16&sample_rate=16000&channels=1";

    const WebSocketAny = WebSocket as any;
    const ws: WebSocket = new WebSocketAny(wsUrl, null, {
      headers: { Authorization: `Token ${key}` },
    });

    // Start a fresh mic capture session every cycle.
    // Reusing LiveAudioStream across turns can leave the stream in a bad state
    // on emulators/devices after the first utterance.
    if (!startLiveAudio()) {
      log("error", "LiveAudioStream init/start FAILED");
      return false;
    }
    log("info", "LiveAudioStream started (fresh cycle)");
    pushDebug("STT deepgram:mic-started");

    let chunksSent = 0;
    let msgsReceived = 0;
    let emptyResultsAfterText = 0;
    let nearSilentChunkStreak = 0;
    let recoveredFromSilentMic = false;
    let saturatedChunkStreak = 0;
    let saturatedRetries = 0;

    // Attach new data listener that sends to THIS websocket
    streamSubRef.current = (LiveAudioStream as any).on("data", (base64Chunk: string) => {
      if (!startedRef.current) return;
      const chunk = Buffer.from(base64Chunk, "base64");

      // Volume for display
      let sumSquares = 0;
      const samples = chunk.length / 2;
      for (let i = 0; i < chunk.length - 1; i += 2) {
        const s = chunk.readInt16LE(i) / 32768.0;
        sumSquares += s * s;
      }
      const rms = Math.sqrt(sumSquares / (samples || 1));
      setVolume(Math.min(1, rms * 8));

      try {
        const { voiceAmplitude } = require("../swarm/audio/VoiceAmplitude");
        voiceAmplitude.feedNormalized(Math.min(1, rms * 8));
      } catch { /* ignore */ }



      nearSilentChunkStreak = rms < 0.003 ? (nearSilentChunkStreak + 1) : 0;
      if (!recoveredFromSilentMic && chunksSent > 40 && nearSilentChunkStreak > 40 && composeText().length === 0) {
        recoveredFromSilentMic = true;
        pushDebug(`STT deepgram:mic-silent-recover rms=${rms.toFixed(4)} streak=${nearSilentChunkStreak}`);
        setTimeout(() => {
          if (!startedRef.current) return;
          startedRef.current = false;
          try { ws.close(); } catch { /* ignore */ }
          stopLiveAudio("silent-mic-recover");
          cleanupStream(false);
          setVoiceState("idle", "deepgram-silent-mic-recover");
        }, 0);
        return;
      }

      // Detect saturated/clipped mic — rms ≈ 0.7071 (sqrt(0.5)) means AudioRecord
      // is returning garbage data (common on emulators after TTS playback).
      // Recovery: force-release then re-init. Give up after 5 retries.
      saturatedChunkStreak = rms > 0.69 ? (saturatedChunkStreak + 1) : 0;
      if (saturatedChunkStreak >= 5 && composeText().length === 0) {
        saturatedRetries++;
        if (saturatedRetries > 5) {
          log("error", `Mic stuck saturated after ${saturatedRetries} retries — mic hardware needs reset`);
          pushDebug(`STT deepgram:mic-stuck — toggle mic off/on in emulator`);
          setInterimText("Mic unavailable — toggle mic in emulator settings");
          // Stop trying — don't burn CPU/battery in an infinite loop
          startedRef.current = false;
          try { ws.close(); } catch { /* ignore */ }
          try { (LiveAudioStream as any).forceRelease?.(); } catch { /* ignore */ }
          stopLiveAudio("saturated-mic-stuck");
          cleanupStream(false);
          setVoiceState("idle", "deepgram-saturated-mic-stuck");
          return;
        }
        log("warn", `Mic saturated (rms=${rms.toFixed(4)}) — forceRelease + re-init (retry ${saturatedRetries}/5)`);
        pushDebug(`STT deepgram:mic-saturated reinit ${saturatedRetries}/5`);
        try { (LiveAudioStream as any).forceRelease?.(); } catch { /* ignore */ }
        setTimeout(() => {
          if (!startedRef.current) return;
          if (!startLiveAudio()) {
            log("error", "Mic re-init failed after forceRelease");
          }
        }, 500);
        saturatedChunkStreak = 0;
        chunksSent = 0;
        return;
      }
      // Reset retry counter once we get good data
      if (rms > 0.001 && rms < 0.5 && saturatedRetries > 0) {
        saturatedRetries = 0;
      }

      if (chunksSent % 50 === 0) {
        const s0 = chunk.readInt16LE(0), s1 = chunk.readInt16LE(2), s2 = chunk.readInt16LE(4);
        log("info", `Mic #${chunksSent}: rms=${rms.toFixed(4)} s=[${s0},${s1},${s2}]`);
        pushDebug(`STT deepgram:mic rms=${rms.toFixed(4)} sent=${chunksSent} recv=${msgsReceived}`);
      }

      if (ws.readyState === 1) {
        try {
          ws.send(chunk as any);
          chunksSent++;
        } catch (sendErr) {
          log("error", "WS send failed", { error: String(sendErr) });
        }
      }
    });

    const finalizeDeepgram = () => {
      const finalText = composeText();
      if (!finalText) return;
      log("info", `Deepgram finalize: \"${finalText}\"`);
      pushDebug(`STT deepgram:final ${finalText.slice(0, 80)}`);
      startedRef.current = false;
      stopLiveAudio("deepgram-finalize");
      try { streamSubRef.current?.remove?.(); } catch { /* ignore */ }
      streamSubRef.current = null;
      try { ws.send(JSON.stringify({ type: "CloseStream" })); } catch { /* ignore */ }
      try { ws.close(); } catch { /* ignore */ }
      wsRef.current = null;
      if (debugIntervalRef.current) { clearInterval(debugIntervalRef.current); debugIntervalRef.current = null; }
      if (deepgramFinalizeTimerRef.current) {
        clearTimeout(deepgramFinalizeTimerRef.current);
        deepgramFinalizeTimerRef.current = null;
      }
      setTranscript(finalText);
      setInterimText(finalText);
      setVoiceState("idle", "deepgram-finalize");
      setVolume(0);
    };

    const scheduleDeepgramFinalize = (delayMs = 2500) => {
      if (deepgramFinalizeTimerRef.current) {
        clearTimeout(deepgramFinalizeTimerRef.current);
      }
      pushDebug(`STT deepgram:finalize-scheduled ${delayMs}ms compose=${composeText().slice(0, 40) || "-"}`);
      deepgramFinalizeTimerRef.current = setTimeout(() => {
        if (!startedRef.current) return;
        if (composeText().length === 0) return;
        pushDebug(`STT deepgram:finalize-timer ${delayMs}ms compose=${composeText().slice(0, 40)}`);
        finalizeDeepgram();
      }, delayMs);
    };

    ws.onopen = () => {
      log("info", "Deepgram WS connected");
      pushDebug("STT deepgram:ws-open");
      setInterimText("Listening…");
      debugIntervalRef.current = setInterval(() => {
        log("info", `Deepgram stats: sent=${chunksSent} recv=${msgsReceived} ws=${ws.readyState}`);
      }, 5000);
    };

    ws.onmessage = (event) => {
      if (!startedRef.current) return;
      msgsReceived++;
      try {
        const raw = String(event.data || "{}");
        const json = JSON.parse(raw) as DeepgramResult;
        const text = String(json.channel?.alternatives?.[0]?.transcript || "").trim();
        // Log ALL messages including empty ones
        const msgType = (json as any).type || "unknown";
        if (text) {
          emptyResultsAfterText = 0;
          log("info", `DG: type=${msgType} is_final=${json.is_final} speech_final=${json.speech_final} "${text.slice(0,60)}"`);
          pushDebug(`STT deepgram:${msgType} final=${json.is_final ? 1 : 0} speechFinal=${json.speech_final ? 1 : 0} text=${text.slice(0, 50)}`);
        } else {
          const composed = composeText();
          if (msgType === "UtteranceEnd" && composed.length > 0) {
            log("info", "Deepgram UtteranceEnd");
            pushDebug(`STT deepgram:UtteranceEnd compose=${composed.slice(0, 50)}`);
            finalizeDeepgram();
            return;
          }
          if (msgType === "Results" && composed.length > 0) {
            emptyResultsAfterText += 1;
            if (emptyResultsAfterText >= 2) {
              pushDebug(`STT deepgram:empty-after-text streak=${emptyResultsAfterText} compose=${composed.slice(0, 40)}`);
              scheduleDeepgramFinalize(1400);
            }
          }
          if (msgsReceived <= 5 || msgsReceived % 20 === 0 || json.speech_final || json.is_final) {
            log("info", `DG: type=${msgType} (empty) final=${json.is_final} speechFinal=${json.speech_final} raw=${raw.slice(0,300)}`);
            pushDebug(`STT deepgram:${msgType} empty compose=${composed.slice(0, 40) || "-"}`);
          }
          return;
        }

        if (json.is_final) {
          finalChunksRef.current.push(text);
          interimChunkRef.current = "";
          scheduleDeepgramFinalize(1200);
        } else {
          interimChunkRef.current = text;
          scheduleDeepgramFinalize(1800);
        }

        const live = composeText();
        setInterimText(live || "Listening…");

        if (json.speech_final && composeText().length > 0) {
          log("info", "Deepgram speech_final");
          pushDebug(`STT deepgram:speech_final compose=${composeText().slice(0, 50)}`);
          finalizeDeepgram();
        }
      } catch (err) {
        log("error", "Deepgram parse error", { error: String(err) });
      }
    };

    ws.onerror = (event: any) => {
      log("warn", "Deepgram WS error — switching to offline SoulVoice fallback", { error: String(event?.message || "ws error") });
      pushDebug(`STT deepgram:ws-error -> offline-fallback`);
      startedRef.current = false;
      cleanupStream();
      if (deepgramFinalizeTimerRef.current) {
        clearTimeout(deepgramFinalizeTimerRef.current);
        deepgramFinalizeTimerRef.current = null;
      }
      void startOfflineSoulVoice("deepgram-ws-error");
    };

    ws.onclose = () => {
      pushDebug("STT deepgram:ws-close");
      if (debugIntervalRef.current) { clearInterval(debugIntervalRef.current); debugIntervalRef.current = null; }
      if (deepgramFinalizeTimerRef.current) { clearTimeout(deepgramFinalizeTimerRef.current); deepgramFinalizeTimerRef.current = null; }
    };

    wsRef.current = ws;

    // Timeout: if WS not open after 10s, fail
    setTimeout(() => {
      if (ws.readyState === 0) {
        log("error", "Deepgram WS timeout");
        setInterimText("Connection timeout.");
        ws.close();
      }
    }, 10000);

    startedRef.current = true;
    setVoiceState("recording", "deepgram-started");
    return true;
  }, [config.deepgramApiKey, config.language, sttLangCode, startOfflineSoulVoice]);

  // ── Main start ──
  const start = useCallback(async (): Promise<boolean> => {
    // Reset state
    setTranscript("");
    setInterimText("");
    setVolume(0);
    debugLinesRef.current = [];
    setDebugInfo("");
    pushDebug(`STT start provider=${config.voiceProvider}`);
    finalChunksRef.current = [];
    interimChunkRef.current = "";

    if (config.voiceProvider === "android") {
      return startAndroidSTT();
    }

    // Mic permission for Deepgram/Whisper
    if (Platform.OS === "android") {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          {
            title: "Microphone Permission",
            message: "Baymax needs microphone for voice commands.",
            buttonPositive: "Allow",
          },
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          pushDebug("STT permission:record_audio denied");
          setInterimText("Microphone permission required");
          return false;
        }
      } catch { /* ignore */ }
    }

    if (config.voiceProvider === "local" || config.voiceProvider === "whisper") {
      return startOfflineSoulVoice(config.voiceProvider);
    }

    if (config.voiceProvider === "deepgram") {
      return startDeepgram();
    }

    // Any other provider (e.g., openai when offline) falls back cleanly to local SoulVoice / offline AndroidSTT
    return startOfflineSoulVoice(config.voiceProvider || "offline");
  }, [config.voiceProvider, startAndroidSTT, startDeepgram, startOfflineSoulVoice]);

  // ── Cancel ──
  // Important: cancel() is called by VoiceScreen.processSpeech() between cycles.
  // We must NOT destroy the SpeechRecognizer here — just stop listening and
  // clean up JS state. The next startAndroidSTT() will destroy + recreate.
  // Destroying here causes a race with the next startListening on the UI thread.
  const cancel = useCallback(async () => {
    pushDebug("STT cancel");
    startedRef.current = false;
    cleanupAndroidListeners();
    // Only cancel (stop listening), don't destroy — next start will recreate
    try { await AndroidSTT?.stopListening(); } catch { /* ignore */ }
    try { await localSoulVoice?.stopListening?.(); } catch { /* ignore */ }
    stopLiveAudio("cancel");
    try { streamSubRef.current?.remove?.(); } catch { /* ignore */ }
    streamSubRef.current = null;
    try { wsRef.current?.close(); } catch { /* ignore */ }
    wsRef.current = null;
    if (debugIntervalRef.current) { clearInterval(debugIntervalRef.current); debugIntervalRef.current = null; }
    if (deepgramFinalizeTimerRef.current) { clearTimeout(deepgramFinalizeTimerRef.current); deepgramFinalizeTimerRef.current = null; }
    setVoiceState("idle", "cancel");
    setVolume(0);
    setInterimText("");
    setTranscript("");
  }, []);

  // ── Stop (explicit) ──
  const stop = useCallback(async (): Promise<string> => {
    pushDebug("STT stop");
    startedRef.current = false;
    const text = composeText();
    cleanupAndroidListeners();
    try { await AndroidSTT?.stopListening(); } catch { /* ignore */ }
    try { await localSoulVoice?.stopListening?.(); } catch { /* ignore */ }
    stopLiveAudio("cancel");
    try { streamSubRef.current?.remove?.(); } catch { /* ignore */ }
    streamSubRef.current = null;
    try { wsRef.current?.close(); } catch { /* ignore */ }
    wsRef.current = null;
    if (debugIntervalRef.current) { clearInterval(debugIntervalRef.current); debugIntervalRef.current = null; }
    if (deepgramFinalizeTimerRef.current) { clearTimeout(deepgramFinalizeTimerRef.current); deepgramFinalizeTimerRef.current = null; }
    setTranscript(text);
    setVoiceState("idle", "stop");
    setVolume(0);
    return text;
  }, []);

  return { state, volume, transcript, interimText, debugInfo, start, stop, cancel } as const;
}
