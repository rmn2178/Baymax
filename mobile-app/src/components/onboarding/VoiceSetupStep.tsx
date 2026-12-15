/**
 * VoiceSetupStep — "How Baymax Listens & Speaks" onboarding step.
 *
 * Design matches ProviderSetupStep exactly: same heading, subheading, GlassDropdown,
 * GlassButton, progress bars, hint text, skip/continue actions.
 */
import React, { useState, useCallback, useEffect, useRef } from "react";
import { View, Text, Pressable, Switch, StyleSheet, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { GlassButton, GlassDropdown, GlassInput, GlassSlider } from "../glass";
import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";
import {
  saveAgentConfig,
  loadAgentConfig,
  DEFAULT_AGENT_CONFIG,
  type AgentRuntimeConfig,
} from "../../state/baymax";
import {
  getModelPath,
  isModelDownloaded,
  downloadModel,
  type WhisperModelSize,
} from "../../voice/whisperModelManager";
import { log } from "../../logger";

type Props = {
  onNext: () => void;
  onSkip: () => void;
};

const STT_OPTIONS = [
  { label: "🎙️  Android Built-in (Free)", value: "android" },
  { label: "📱  Local Model (On-Device)", value: "local" },
  { label: "☁️  Deepgram Nova-3 (Cloud)", value: "deepgram" },
  { label: "☁️  OpenAI Whisper (Cloud)", value: "openai" },
];

const TTS_OPTIONS = [
  { label: "🔊  Android Built-in (Free)", value: "android" },
  { label: "📱  Local Model (On-Device)", value: "local" },
  { label: "☁️  Deepgram Aura-2 (Cloud)", value: "deepgram" },
  { label: "☁️  OpenAI TTS (Cloud)", value: "openai" },
];

const WHISPER_MODELS: { label: string; value: WhisperModelSize; sizeMB: number }[] = [
  { label: "🧠  Tiny English — 77 MB (fastest)", value: "tiny.en", sizeMB: 77 },
  { label: "🧠  Base English — 148 MB (balanced)", value: "base.en", sizeMB: 148 },
  { label: "🧠  Small English — 488 MB (accurate)", value: "small.en", sizeMB: 488 },
  { label: "🌐  Tiny Multilingual — 77 MB", value: "tiny", sizeMB: 77 },
  { label: "🌐  Base Multilingual — 148 MB", value: "base", sizeMB: 148 },
];

export function VoiceSetupStep({ onNext, onSkip }: Props) {
  const [config, setConfig] = useState<AgentRuntimeConfig>({ ...DEFAULT_AGENT_CONFIG });
  const [saving, setSaving] = useState(false);

  // Whisper download state
  const [selectedWhisperModel, setSelectedWhisperModel] = useState<WhisperModelSize>("tiny.en");
  const [whisperStatus, setWhisperStatus] = useState<"idle" | "checking" | "downloading" | "ready">("idle");
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadedModels, setDownloadedModels] = useState<Set<WhisperModelSize>>(new Set());
  const downloadRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Load existing config + check Whisper models
  useEffect(() => {
    (async () => {
      const saved = await loadAgentConfig();
      if (saved) setConfig(saved);

      const downloaded = new Set<WhisperModelSize>();
      for (const m of WHISPER_MODELS) {
        if (await isModelDownloaded(m.value)) downloaded.add(m.value);
      }
      if (mountedRef.current) {
        setDownloadedModels(downloaded);
        if (downloaded.size > 0) setWhisperStatus("ready");
      }
    })();
  }, []);

  const updateConfig = useCallback((key: keyof AgentRuntimeConfig, value: any) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  }, []);

  // Check Whisper model when selection changes
  useEffect(() => {
    if (config.voiceProvider !== "whisper") return;
    if (downloadedModels.has(selectedWhisperModel)) {
      setWhisperStatus("ready");
    } else {
      setWhisperStatus("idle");
    }
  }, [selectedWhisperModel, downloadedModels, config.voiceProvider]);

  const handleDownloadWhisper = useCallback(async () => {
    if (downloadRef.current) return;
    downloadRef.current = true;
    setWhisperStatus("downloading");
    setDownloadProgress(0);
    try {
      const path = await downloadModel(selectedWhisperModel, (p) => {
        if (mountedRef.current) setDownloadProgress(Math.round(p * 100));
      });
      if (mountedRef.current) {
        setDownloadedModels((prev) => new Set([...prev, selectedWhisperModel]));
        setWhisperStatus("ready");
        setConfig((prev) => ({
          ...prev,
          voiceProvider: "whisper",
          whisperModel: selectedWhisperModel,
          whisperModelPath: path,
        }));
      }
    } catch (err) {
      log("error", `Whisper download failed: ${err}`);
      if (mountedRef.current) setWhisperStatus("idle");
    } finally {
      downloadRef.current = false;
    }
  }, [selectedWhisperModel]);

  // Use ref to avoid stale closure in handleSave
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const toSave = configRef.current;
      log("info", `VoiceSetup saving config: voiceProvider=${toSave.voiceProvider} ttsProvider=${toSave.ttsProvider}`);
      await saveAgentConfig(toSave);
    } catch (e) {
      log("error", `VoiceSetup save failed: ${e}`);
    }
    setSaving(false);
    onNext();
  }, [onNext]);

  const canContinue =
    config.voiceProvider === "android" ||
    config.voiceProvider === "local" ||
    config.voiceProvider === "deepgram" ||
    config.voiceProvider === "openai" ||
    (config.voiceProvider === "whisper" && downloadedModels.size > 0);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="always"
    >
      <Text style={styles.heading}>How Baymax Listens & Speaks</Text>
      <Text style={styles.subheading}>
        Choose how the AI hears your voice and talks back. You can change this later in Settings.
      </Text>

      {/* ── 🎤 Speech-to-Text ── */}
      <Text style={styles.sectionLabel}>🎤 Speech-to-Text</Text>

      <GlassDropdown
        label="Engine"
        value={config.voiceProvider}
        options={STT_OPTIONS}
        onValueChange={(v) => updateConfig("voiceProvider", v as any)}
        testID="wizard-stt-dropdown"
      />

      {config.voiceProvider === "android" && (
        <Text style={styles.hintText}>Uses your device's built-in speech recognition — works offline on most devices.</Text>
      )}
      {config.voiceProvider === "local" && (
        <Text style={styles.hintText}>Uses a local STT model via on-device inference. Configure in Settings → Local Intelligence.</Text>
      )}

      {(config.voiceProvider === "deepgram" || config.voiceProvider === "openai") && (
        <>
          <GlassInput
            label="API Key"
            value={config.sttApiKey || config.deepgramApiKey || ""}
            onChangeText={(v) => { updateConfig("sttApiKey", v); updateConfig("deepgramApiKey", v || config.ttsApiKey || ""); }}
            placeholder="Enter your API key..."
            secureTextEntry
            testID="wizard-stt-key"
          />
          <Text style={styles.hintText}>
            {config.voiceProvider === "deepgram"
              ? "Deepgram Nova-3 offers superior accuracy. Get a key at deepgram.com."
              : "OpenAI Whisper cloud transcription. Uses your OpenAI or OpenRouter API key."}
          </Text>
        </>
      )}

      {/* ── Whisper on-device model ── */}
      {config.voiceProvider === "whisper" && (
        <>
          <GlassDropdown
            label="Whisper model"
            value={selectedWhisperModel}
            options={WHISPER_MODELS.map((m) => ({
              label: downloadedModels.has(m.value) ? `✅ ${m.label}` : m.label,
              value: m.value,
            }))}
            onValueChange={(v) => setSelectedWhisperModel(v as WhisperModelSize)}
            testID="wizard-whisper-model-dropdown"
          />
          {whisperStatus === "downloading" && (
            <View style={styles.progressContainer}>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${downloadProgress}%` }]} />
              </View>
              <Text style={styles.progressLabel}>{downloadProgress}%</Text>
            </View>
          )}
          {whisperStatus === "ready" && downloadedModels.has(selectedWhisperModel) && (
            <Text style={styles.modelReadyText}>✓ Model ready</Text>
          )}
          {!downloadedModels.has(selectedWhisperModel) && whisperStatus !== "downloading" && (
            <GlassButton
              title={whisperStatus === "checking" ? "Checking…" : `Download model (${WHISPER_MODELS.find((m) => m.value === selectedWhisperModel)?.sizeMB ?? ""} MB)`}
              onPress={handleDownloadWhisper}
              variant="secondary"
              icon="download-outline"
              loading={whisperStatus === "checking"}
              disabled={whisperStatus === "checking"}
            />
          )}
          <Text style={styles.hintText}>Whisper runs 100% on-device — no internet needed.</Text>
        </>
      )}

      {/* ── 🔊 Text-to-Speech ── */}
      <View style={{ height: 1, backgroundColor: "rgba(255, 179, 0, 0.14)", marginVertical: spacing.md }} />
      <Text style={styles.sectionLabel}>🔊 Text-to-Speech</Text>

      <GlassDropdown
        label="Engine"
        value={config.ttsProvider ?? "android"}
        options={TTS_OPTIONS}
        onValueChange={(v) => updateConfig("ttsProvider", v as any)}
        testID="wizard-tts-dropdown"
      />

      {(config.ttsProvider ?? "android") === "android" && (
        <Text style={styles.hintText}>Uses your device's built-in voices — free and works offline.</Text>
      )}
      {config.ttsProvider === "local" && (
        <Text style={styles.hintText}>Uses a local TTS model (e.g. Kokoro, Piper) via on-device inference. Configure in Settings → Local Intelligence.</Text>
      )}

      {(config.ttsProvider === "deepgram" || config.ttsProvider === "openai") && (
        <>
          <GlassInput
            label="API Key"
            value={config.ttsApiKey || config.deepgramApiKey || ""}
            onChangeText={(v) => { updateConfig("ttsApiKey", v); updateConfig("deepgramApiKey", config.sttApiKey || v || ""); }}
            placeholder="Enter your API key..."
            secureTextEntry
            testID="wizard-tts-key"
          />
          <Text style={styles.hintText}>
            {config.ttsProvider === "deepgram"
              ? "Deepgram Aura-2 offers natural-sounding voices via cloud."
              : "OpenAI TTS offers high-quality voices. Uses your OpenAI or OpenRouter API key."}
          </Text>
        </>
      )}

      {/* ── Actions ── */}
      <View style={styles.actions}>
        <GlassButton
          title={saving ? "Saving..." : "Continue"}
          onPress={handleSave}
          loading={saving}
          disabled={!canContinue || saving}
          icon="checkmark-circle-outline"
          testID="wizard-voice-continue"
        />
        {!canContinue && config.voiceProvider === "whisper" && (
          <Text style={styles.hintText}>Download a Whisper model to continue</Text>
        )}
      </View>

      <Pressable onPress={onSkip} style={styles.skipButton} testID="onboarding-skip-voice">
        <Text style={styles.skipText}>Skip for now</Text>
      </Pressable>
    </ScrollView>
  );
}

// ── Styles: exact match of ProviderSetupStep ──
const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  container: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxl,
    gap: spacing.md,
  },
  heading: {
    fontFamily: typography.display.fontFamily,
    fontSize: 22,
    color: colors.text.primary,
    textAlign: "center",
  },
  subheading: {
    fontFamily: typography.body.fontFamily,
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: "center",
    marginBottom: spacing.sm,
    lineHeight: 20,
  },
  progressContainer: {
    gap: spacing.xs,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 3,
    backgroundColor: colors.accent.cyan,
  },
  progressLabel: {
    fontFamily: typography.mono.fontFamily,
    fontSize: 12,
    color: colors.text.secondary,
    textAlign: "right",
  },
  modelReadyText: {
    color: colors.semantic.success,
    fontSize: 13,
    fontFamily: typography.bodySemiBold.fontFamily,
  },
  hintText: {
    fontFamily: typography.body.fontFamily,
    fontSize: 12,
    color: colors.text.tertiary,
    textAlign: "center",
  },
  sectionLabel: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 14,
    color: colors.text.secondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  actions: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  skipButton: {
    alignSelf: "center",
    paddingVertical: spacing.md,
  },
  skipText: {
    fontFamily: typography.bodyMedium.fontFamily,
    fontSize: 15,
    color: colors.text.tertiary,
  },
});
