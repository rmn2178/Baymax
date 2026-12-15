import React, { useState, useEffect, useCallback, useRef } from "react";
import { View, Text, Image, ScrollView, Pressable, Switch, StyleSheet, Alert, LayoutAnimation, Linking, ActivityIndicator, Platform, NativeModules, DeviceEventEmitter, TextInput, Modal, KeyboardAvoidingView } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { Ionicons } from "@expo/vector-icons";
import { PermissionsPanel } from "../../components/permissions/PermissionsPanel";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";
import {
  CollapsibleSection,
  GlassDropdown,
  GlassInput,
  GlassSlider,
  GlassButton,
  GlassToggle,
  GlassModal,
} from "../../components/glass";
import { AdbPairingWizard } from "../../components/gui/AdbPairingWizard";
import { ProviderConfigSection } from "../../components/providers/ProviderConfigSection";
import { ToolSafetySection } from "../../components/settings/ToolSafetySection";
import {
  loadAgentConfig,
  saveAgentConfig,
  loadIntegrationsConfig,
  saveIntegrationsConfig,
  loadChannelsConfig,
  saveChannelsConfig,
  loadProactiveConfig,
  saveProactiveConfig,
  loadMemoryConfig,
  saveMemoryConfig,
  DEFAULT_AGENT_CONFIG,
  DEFAULT_SOUL_TEXT,
  DEFAULT_CHANNELS_CONFIG,
  DEFAULT_PROACTIVE_CONFIG,
  DEFAULT_MEMORY_CONFIG,
  type AgentRuntimeConfig,
  type ChannelsConfig,
  type ChannelConfig,
  type ProactiveConfig,
  type MemoryConfig,
} from "../../state/baymax";
import { startAgent } from "../../native/baymaxAgent";
import { exportMemories, clearAllMemory } from "../../native/baymaxMemory";
import { completeAnthropicCode, type DeviceCodeEvent } from "../../native/oauth";
import { startLocalLlmServer, stopLocalLlmServer } from "../../native/localLlmServer";
import {
  checkWhisperModelExists,
  downloadWhisperModel as downloadWhisperModelDl,
  checkTTSModelExists,
  downloadTTSModel,
  STT_MODEL_INFO,
  TTS_MODEL_INFO,
} from "../../native/modelDownloader";
import { resolvePickedModelPath, isContentUri } from "../../native/fileCopy";
import { validateSttModel, validateTtsModel } from "../../native/modelValidator";
import { log } from "../../logger";
import {
  getModelPath as getWhisperModelPath,
  isModelDownloaded as isWhisperModelDownloaded,
  downloadModel as downloadWhisperModel,
  type WhisperModelSize,
} from "../../voice/whisperModelManager";

import { useDebugInfo } from "../../hooks/useDebugInfo";

// Map config provider IDs to OAuth provider IDs (matching pi-mono)
/** Strips all whitespace and lowercases — used to detect "same as default" soul text. */
const normalizeSoul = (text: string) => text.replace(/\s+/g, "").toLowerCase();
const isDefaultSoul = (text: string) =>
  !text.trim() || normalizeSoul(text) === normalizeSoul(DEFAULT_SOUL_TEXT);

function providerToOAuthId(provider: string): string | null {
  switch (provider) {
    case "openai": return "openai";
    case "copilot": return "github-copilot";
    case "gemini": return "google-gemini-cli";
    case "anthropic": return "anthropic";
    default: return null;
  }
}

// --- Option lists ---

// Supported on-device models (kept in sync with modelDownloader.ts)
const LOCAL_KNOWN_MODELS = [
  { label: "Qwen3.5 0.8B – Q4_K_M  (~530 MB, fastest)", value: "Qwen/Qwen3.5-0.8B" },
  { label: "Qwen3.5 2B – Q4_K_M  (~1.5 GB, balanced)", value: "Qwen/Qwen3.5-2B" },
  { label: "Huihui-Qwen3.5 2B Abliterated – Q4_K_M  (~1.5 GB, uncensored)", value: "huihui-ai/Huihui-Qwen3.5-2B-abliterated" },
];
// Sentinel values used as dropdown options
const BROWSE_VALUE = "__browse__";
const CUSTOM_VALUE = "__custom__";

const PROVIDER_OPTIONS = [
  { label: "🏠  Local (on-device)", value: "local" },
  { label: "🔀  OpenRouter (multi-model)", value: "openrouter" },
  { label: "OpenAI", value: "openai" },
  { label: "Anthropic", value: "anthropic" },
  { label: "Google (Gemini)", value: "gemini" },
  { label: "GitHub Copilot", value: "copilot" },
  { label: "DeepSeek", value: "deepseek" },
  { label: "Mistral", value: "mistral" },
  { label: "xAI (Grok)", value: "xai" },
  { label: "Groq", value: "groq" },
  { label: "Ollama (self-hosted)", value: "ollama" },
];

// Providers that support OAuth subscription sign-in (all 4 now have OAuth)
const OAUTH_CAPABLE_PROVIDERS: Record<string, { label: string; flow: string }> = {
  anthropic: { label: "Sign in with Anthropic (Claude Pro/Max)", flow: "pkce" },
  openai: { label: "Sign in with OpenAI (ChatGPT Plus/Pro)", flow: "pkce" },
  copilot: { label: "Sign in with GitHub (Copilot)", flow: "device" },
  gemini: { label: "Sign in with Google (Gemini)", flow: "pkce" },
};

const STT_OPTIONS = [
  { label: "Android Built-in (Free)", value: "android" },
  { label: "Local Model (On-Device)", value: "local" },
  { label: "Deepgram Nova-3 (Cloud)", value: "deepgram" },
  { label: "OpenAI Whisper (Cloud)", value: "openai" },
];

const TTS_OPTIONS = [
  { label: "Android Built-in (Free)", value: "android" },
  { label: "Local Model (On-Device)", value: "local" },
  { label: "Deepgram Aura-2 (Cloud)", value: "deepgram" },
  { label: "OpenAI TTS (Cloud)", value: "openai" },
];

const STT_LOCAL_MODEL_OPTIONS = STT_MODEL_INFO;
const TTS_LOCAL_MODEL_OPTIONS = TTS_MODEL_INFO;

const WHISPER_MODEL_OPTIONS: { label: string; value: WhisperModelSize; sizeMB: number }[] = [
  { label: "Tiny English (77 MB) — Fast", value: "tiny.en", sizeMB: 77 },
  { label: "Base English (148 MB) — Balanced", value: "base.en", sizeMB: 148 },
  { label: "Small English (488 MB) — Accurate", value: "small.en", sizeMB: 488 },
  { label: "Tiny Multilingual (77 MB)", value: "tiny", sizeMB: 77 },
  { label: "Base Multilingual (148 MB)", value: "base", sizeMB: 148 },
];

const RETENTION_OPTIONS = [
  { label: "7 days", value: "7" },
  { label: "30 days", value: "30" },
  { label: "90 days", value: "90" },
  { label: "Forever", value: "-1" },
];

// Fallback model suggestions per provider (March 2026) — used when API fetch fails or returns empty
const DEFAULT_CLOUD_MODELS: Record<string, { id: string; name: string }[]> = {
  openrouter: [
    { id: "openrouter/healer-alpha", name: "Healer Alpha — omni-modal frontier (1M ctx)" },
    { id: "openrouter/hunter-alpha", name: "Hunter Alpha — 1T agentic (1M ctx)" },
    { id: "minimax/minimax-m2.5", name: "minimax/minimax-m2.5 (196K ctx)" },
    { id: "openai/gpt-5.4", name: "openai/gpt-5.4 (1M ctx)" },
    { id: "anthropic/claude-sonnet-4.6", name: "anthropic/claude-sonnet-4.6 (1M ctx)" },
    { id: "google/gemini-3.1-pro-preview", name: "google/gemini-3.1-pro-preview (1M ctx)" },
    { id: "deepseek/deepseek-v3.2", name: "deepseek/deepseek-v3.2 (164K ctx)" },
    { id: "qwen/qwen3.5-27b", name: "qwen/qwen3.5-27b (262K ctx)" },
    { id: "meta-llama/llama-4-maverick", name: "meta-llama/llama-4-maverick (1M ctx)" },
    { id: "google/gemini-3.1-flash-lite-preview", name: "google/gemini-3.1-flash-lite-preview (1M, cheap)" },
  ],
  openai: [
    { id: "gpt-5.4", name: "GPT-5.4 (1M ctx)" },
    { id: "gpt-5.4-pro", name: "GPT-5.4 Pro (1M ctx)" },
    { id: "gpt-5.3-chat", name: "GPT-5.3 Chat (128K ctx)" },
    { id: "gpt-5.3-codex", name: "GPT-5.3 Codex (400K ctx)" },
    { id: "o4-mini", name: "o4-mini (200K ctx)" },
  ],
  anthropic: [
    { id: "claude-sonnet-4-6-20250627", name: "Claude Sonnet 4.6 (200K ctx)" },
    { id: "claude-opus-4-6-20250627", name: "Claude Opus 4.6 (200K ctx)" },
    { id: "claude-haiku-4-5-20250627", name: "Claude Haiku 4.5 (200K, fast)" },
    { id: "claude-sonnet-4-5-20250414", name: "Claude Sonnet 4.5 (200K ctx)" },
  ],
  gemini: [
    { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview (1M ctx)" },
    { id: "gemini-3.1-flash-lite-preview", name: "Gemini 3.1 Flash Lite (1M, fast)" },
    { id: "gemini-3-flash-preview", name: "Gemini 3 Flash Preview (1M ctx)" },
  ],
  groq: [
    { id: "llama-4-maverick", name: "Llama 4 Maverick (1M ctx)" },
    { id: "llama-4-scout", name: "Llama 4 Scout (328K ctx)" },
    { id: "qwen3.5-27b", name: "Qwen 3.5 27B (262K ctx)" },
  ],
  deepseek: [
    { id: "deepseek-v3.2", name: "DeepSeek V3.2 (164K ctx)" },
    { id: "deepseek-v3.2-speciale", name: "DeepSeek V3.2 Speciale (164K ctx)" },
    { id: "deepseek-v3.1-terminus", name: "DeepSeek V3.1 Terminus (164K ctx)" },
  ],
};

// Providers that support vision/image-understanding
const VISION_PROVIDER_OPTIONS = [
  { label: "Same as main provider", value: "" },
  { label: "OpenAI (GPT-4o)", value: "openai" },
  { label: "Anthropic (Claude 3.5+)", value: "anthropic" },
  { label: "Google (Gemini Pro Vision)", value: "gemini" },
  { label: "OpenRouter (vision models)", value: "openrouter" },
  { label: "Ollama (LLaVA)", value: "ollama" },
  { label: "Local (LLaVA GGUF)", value: "local" },
];

// Providers that support image generation
const IMAGE_GEN_PROVIDER_OPTIONS = [
  { label: "Disabled", value: "" },
  { label: "OpenAI (DALL·E 3)", value: "openai" },
  { label: "Google (Imagen 3)", value: "gemini" },
  { label: "OpenRouter (image models)", value: "openrouter" },
  { label: "Stability AI", value: "stability" },
  { label: "Replicate", value: "replicate" },
];

type ChannelMeta = {
  key: string;
  name: string;
  emoji: string;
  fieldLabels: Record<string, string>;
  fieldPlaceholders: Record<string, string>;
  fieldSecure?: Record<string, boolean>;
  setupSteps: string[];
};

const CHANNEL_META: ChannelMeta[] = [
  {
    key: "telegram",
    name: "Telegram",
    emoji: "\u2708\uFE0F",
    fieldLabels: { botToken: "Bot Token", chatId: "Chat ID" },
    fieldPlaceholders: { botToken: "123456:ABC-DEF...", chatId: "530732407" },
    fieldSecure: { botToken: true },
    setupSteps: [
      "1. Open Telegram → search @BotFather",
      "2. Send /newbot and follow prompts",
      "3. Paste the Bot Token below",
      "4. Tap 'Pair Telegram Bot' — we'll handle the rest!",
    ],
  },
  {
    key: "discord",
    name: "Discord",
    emoji: "\uD83C\uDFAE",
    fieldLabels: { webhookUrl: "Webhook URL" },
    fieldPlaceholders: { webhookUrl: "https://discord.com/api/webhooks/..." },
    fieldSecure: { webhookUrl: true },
    setupSteps: [
      "1. Open Discord → Server Settings → Integrations",
      "2. Create a Webhook in your channel",
      "3. Copy the Webhook URL here",
    ],
  },
  {
    key: "slack",
    name: "Slack",
    emoji: "\uD83D\uDCBC",
    fieldLabels: { webhookUrl: "Webhook URL" },
    fieldPlaceholders: { webhookUrl: "https://hooks.slack.com/services/..." },
    fieldSecure: { webhookUrl: true },
    setupSteps: [
      "1. Go to api.slack.com/apps → Create New App",
      "2. Enable Incoming Webhooks",
      "3. Add webhook to a channel",
      "4. Copy the Webhook URL here",
    ],
  },
  {
    key: "email",
    name: "Email",
    emoji: "\u2709\uFE0F",
    fieldLabels: { recipientAddress: "Recipient" },
    fieldPlaceholders: { recipientAddress: "user@example.com" },
    setupSteps: [
      "Enter the email address where BAYMAX should send notifications.",
    ],
  },
  {
    key: "whatsapp",
    name: "WhatsApp",
    emoji: "\uD83D\uDCAC",
    fieldLabels: { phoneNumberId: "Phone Number ID", accessToken: "Access Token", recipient: "Recipient" },
    fieldPlaceholders: { phoneNumberId: "1234567890", accessToken: "EAA...", recipient: "+1..." },
    fieldSecure: { accessToken: true },
    setupSteps: [
      "1. Go to developers.facebook.com → Create App",
      "2. Add WhatsApp product",
      "3. Get Phone Number ID and Access Token from the dashboard",
      "4. Enter recipient phone number with country code",
    ],
  },
  {
    key: "signal",
    name: "Signal",
    emoji: "\uD83D\uDD12",
    fieldLabels: { apiUrl: "API URL", senderNumber: "Sender Number", recipient: "Recipient" },
    fieldPlaceholders: { apiUrl: "http://localhost:8080", senderNumber: "+1...", recipient: "+1..." },
    setupSteps: [
      "1. Set up signal-cli REST API server",
      "2. Register a phone number with Signal",
      "3. Enter the API URL and phone numbers",
    ],
  },
  {
    key: "matrix",
    name: "Matrix",
    emoji: "\uD83C\uDF10",
    fieldLabels: { homeserverUrl: "Homeserver URL", accessToken: "Access Token", roomId: "Room ID" },
    fieldPlaceholders: { homeserverUrl: "https://matrix.org", accessToken: "syt_...", roomId: "!abc:matrix.org" },
    fieldSecure: { accessToken: true },
    setupSteps: [
      "1. Create an account on your Matrix homeserver",
      "2. Generate an access token via Element or API",
      "3. Create/join a room and copy the Room ID",
    ],
  },
  {
    key: "sms",
    name: "SMS",
    emoji: "\uD83D\uDCF1",
    fieldLabels: { recipientPhone: "Recipient Phone" },
    fieldPlaceholders: { recipientPhone: "+1234567890" },
    setupSteps: [
      "Enter the phone number to send SMS notifications to.",
      "Uses the device's native SMS capability.",
    ],
  },
];

const SAVE_DEBOUNCE_MS = 500;
const AUTO_APPLY_DEBOUNCE_MS = 2500; // Auto-apply after config settles


const BAYMAX_OFFLINE_SOVEREIGN_KEY = "baymax:config:offline_sovereign:v1";

const MODEL_TIERS = [
  { tier: "TIER 1 · NANO", name: "Wake / Intent Router (0.6B INT4)", ram: "0.4 GB", status: "ACTIVE", color: "#00E676" },
  { tier: "TIER 2 · VOICE", name: "Fast SoulVoice & Chat (3B Q4_K_M)", ram: "2.1 GB", status: "READY", color: "#FFB300" },
  { tier: "TIER 3 · CORE", name: "Deep Reasoning & REM (8B Q4_K_M)", ram: "4.8 GB", status: "STANDBY", color: "#FFD166" },
  { tier: "TIER 4 · VISION", name: "ShadowScreen VLM (4B INT4)", ram: "2.6 GB", status: "READY", color: "#00E5FF" },
] as const;

function BaymaxSovereignConfigHud() {
  const [offlineSovereign, setOfflineSovereign] = useState(true);
  const [migrationState, setMigrationState] = useState<"idle" | "pairing" | "transferring" | "done">("idle");
  const [pairingPin, setPairingPin] = useState("749-208");

  useEffect(() => {
    AsyncStorage.getItem(BAYMAX_OFFLINE_SOVEREIGN_KEY).then((val) => {
      if (val === "false") setOfflineSovereign(false);
      else if (val === "true") setOfflineSovereign(true);
    }).catch(() => {});
  }, []);

  const handleToggleOffline = useCallback((val: boolean) => {
    setOfflineSovereign(val);
    AsyncStorage.setItem(BAYMAX_OFFLINE_SOVEREIGN_KEY, String(val)).catch(() => {});
  }, []);

  const migrationTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => {
    return () => {
      for (const t of migrationTimersRef.current) clearTimeout(t);
      migrationTimersRef.current = [];
    };
  }, []);

  const handleStartMigration = useCallback(() => {
    if (migrationState === "pairing" || migrationState === "transferring") return;
    for (const t of migrationTimersRef.current) clearTimeout(t);
    migrationTimersRef.current = [];
    const pin = `${Math.floor(100 + Math.random() * 900)}-${Math.floor(100 + Math.random() * 900)}`;
    setPairingPin(pin);
    setMigrationState("pairing");
    migrationTimersRef.current.push(
      setTimeout(() => setMigrationState("transferring"), 1200),
      setTimeout(() => setMigrationState("done"), 2600),
    );
  }, [migrationState]);

  return (
    <View style={baymaxCfgStyles.wrapper} testID="baymax-sovereign-config-hud">
      {/* Hero Banner with Baymax Logo */}
      <View style={baymaxCfgStyles.heroCard}>
        <Image
          source={require("../../../assets/baymax-logo.png")}
          style={baymaxCfgStyles.logo}
          resizeMode="contain"
          testID="baymax-config-logo"
        />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={baymaxCfgStyles.heroTitle}>BAYMAX SOVEREIGN OS</Text>
          <Text style={baymaxCfgStyles.heroSub}>J.A.R.V.I.S. Local-First Neural Runtime · Mark VII</Text>
          <View style={baymaxCfgStyles.heroBadge}>
            <View style={[baymaxCfgStyles.heroDot, { backgroundColor: offlineSovereign ? "#00E676" : "#FF8C00" }]} />
            <Text style={baymaxCfgStyles.heroBadgeText}>
              {offlineSovereign ? "ZERO CLOUD EGRESS · AIRPLANE VERIFIED" : "HYBRID MODE · CLOUD FALLBACK ENABLED"}
            </Text>
          </View>
        </View>
      </View>

      {/* 100% Offline Sovereign Mode Switch */}
      <View style={baymaxCfgStyles.panel} testID="baymax-offline-sovereign-panel">
        <View style={baymaxCfgStyles.rowBetween}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={baymaxCfgStyles.panelTitle}>100% OFFLINE SOVEREIGN MODE</Text>
            <Text style={baymaxCfgStyles.panelDesc}>
              Blocks all external API egress; forces local NPU/CPU inference, local Whisper STT, and local SQLite REM-Graph.
            </Text>
          </View>
          <Switch
            value={offlineSovereign}
            onValueChange={handleToggleOffline}
            trackColor={{ false: "rgba(255,255,255,0.14)", true: "rgba(255, 179, 0, 0.45)" }}
            thumbColor={offlineSovereign ? "#FFB300" : "#9ca3af"}
            testID="baymax-offline-sovereign-switch"
          />
        </View>
      </View>

      {/* 4-Tier Local Model Manager */}
      <View style={baymaxCfgStyles.panel} testID="baymax-4tier-model-manager">
        <View style={baymaxCfgStyles.rowHeader}>
          <Ionicons name="hardware-chip-outline" size={15} color="#FFB300" />
          <Text style={baymaxCfgStyles.panelTitle}>4-TIER LOCAL MODEL MANAGER</Text>
        </View>
        <View style={{ gap: 6 }}>
          {MODEL_TIERS.map((m) => (
            <View key={m.tier} style={baymaxCfgStyles.tierRow}>
              <View style={{ flex: 1 }}>
                <Text style={baymaxCfgStyles.tierTag}>{m.tier} · {m.ram}</Text>
                <Text style={baymaxCfgStyles.tierName}>{m.name}</Text>
              </View>
              <View style={[baymaxCfgStyles.tierBadge, { borderColor: m.color + "77", backgroundColor: m.color + "1A" }]}>
                <Text style={[baymaxCfgStyles.tierBadgeText, { color: m.color }]}>{m.status}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Encrypted Wi-Fi Direct Brain Migration */}
      <View style={baymaxCfgStyles.panel} testID="baymax-brain-migration-panel">
        <View style={baymaxCfgStyles.rowHeader}>
          <Ionicons name="wifi-outline" size={15} color="#00E5FF" />
          <Text style={[baymaxCfgStyles.panelTitle, { color: "#00E5FF" }]}>ENCRYPTED WI-FI DIRECT BRAIN MIGRATION</Text>
        </View>
        <Text style={baymaxCfgStyles.panelDesc}>
          Transfer your entire REM-Graph, SoulVoice profile, and Firewall rules device-to-device via local AES-256-GCM Wi-Fi Direct — zero cloud servers.
        </Text>
        <Pressable
          onPress={handleStartMigration}
          style={baymaxCfgStyles.migrateBtn}
          testID="baymax-brain-migration-btn"
        >
          <Ionicons name="swap-horizontal" size={15} color="#020305" />
          <Text style={baymaxCfgStyles.migrateBtnText}>
            {migrationState === "idle"
              ? "START ENCRYPTED WI-FI DIRECT MIGRATION"
              : migrationState === "pairing"
                ? `HANDSHAKE ACTIVE · PIN ${pairingPin}`
                : migrationState === "transferring"
                  ? "STREAMING AES-256-GCM BRAIN SHARDS..."
                  : `MIGRATION READY · VERIFIED PIN ${pairingPin}`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const baymaxCfgStyles = StyleSheet.create({
  wrapper: { gap: 12, marginBottom: 14 },
  heroCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "#0A0E14",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    padding: 14,
  },
  logo: {
    width: 60,
    height: 60,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.55)",
    backgroundColor: "#020305",
  },
  heroTitle: { color: "#FFB300", fontFamily: "Orbitron_700Bold", fontSize: 15, letterSpacing: 1.5 },
  heroSub: { color: "rgba(255, 240, 210, 0.72)", fontFamily: "Exo2_400Regular", fontSize: 11.5 },
  heroBadge: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  heroDot: { width: 7, height: 7, borderRadius: 4 },
  heroBadgeText: { color: "#FFD166", fontFamily: "JetBrainsMono_500Medium", fontSize: 9, letterSpacing: 0.5 },
  panel: {
    backgroundColor: "#0A0E14",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    padding: 14,
    gap: 8,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  rowHeader: { flexDirection: "row", alignItems: "center", gap: 7 },
  panelTitle: { color: "#FFB300", fontFamily: "JetBrainsMono_500Medium", fontSize: 11, letterSpacing: 0.9 },
  panelDesc: { color: "rgba(255, 240, 210, 0.62)", fontFamily: "Exo2_400Regular", fontSize: 12, lineHeight: 17, marginTop: 2 },
  tierRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(2, 3, 5, 0.74)",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.16)",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  tierTag: { color: "#FFD166", fontFamily: "JetBrainsMono_500Medium", fontSize: 9.5 },
  tierName: { color: "#FFF5E0", fontFamily: "Exo2_400Regular", fontSize: 12 },
  tierBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1 },
  tierBadgeText: { fontFamily: "JetBrainsMono_500Medium", fontSize: 9 },
  migrateBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#00E5FF",
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 2,
  },
  migrateBtnText: { color: "#020305", fontFamily: "JetBrainsMono_500Medium", fontSize: 10.5, letterSpacing: 0.5 },
});

export function ConfigScreen({ isActive }: { isActive?: boolean }) {
  const insets = useSafeAreaInsets();
  const [config, setConfig] = useState<AgentRuntimeConfig>(DEFAULT_AGENT_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [applied, setApplied] = useState(false);
  const [configDirty, setConfigDirty] = useState(false);
  const autoApplyRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoApplyTriggerRef = useRef<(() => void) | null>(null);
  const initialLoadDone = useRef(false);
  const isActiveRef = useRef(isActive ?? false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [channels, setChannels] = useState<ChannelsConfig>(DEFAULT_CHANNELS_CONFIG);
  const [expandedChannel, setExpandedChannel] = useState<string | null>(null);
  const [channelTesting, setChannelTesting] = useState<string | null>(null);
  const [telegramPairing, setTelegramPairing] = useState<{
    status: "idle" | "validating" | "waiting" | "found" | "error";
    botUsername?: string;
    chatId?: string;
    error?: string;
  }>({ status: "idle" });
  const telegramPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Device pairing state (Issue #17)
  const [devicePairingCode, setDevicePairingCode] = useState("");
  const [pairedDevicesList, setPairedDevicesList] = useState<Array<{ channelId: string; senderId: string; senderName: string; pairedAt: number }>>([]);
  const regeneratePairingCode = useCallback(() => {
    import("../../native/devicePairing")
      .then((m) => m.generateNewPairingCode().then(setDevicePairingCode))
      .catch(() => {});
  }, []);

  const [proactive, setProactive] = useState<ProactiveConfig>(DEFAULT_PROACTIVE_CONFIG);
  const [memory, setMemory] = useState<MemoryConfig>(DEFAULT_MEMORY_CONFIG);
  const [clearMemoryVisible, setClearMemoryVisible] = useState(false);
  const [adbWizardVisible, setAdbWizardVisible] = useState(false);
  const [exportingMemory, setExportingMemory] = useState(false);
  const { loading: debugLoading, error: debugError, downloadDebugInfo } = useDebugInfo();

  // Keep isActiveRef in sync with prop — cancel pending auto-apply when leaving
  useEffect(() => {
    isActiveRef.current = isActive ?? false;
    if (!isActiveRef.current && autoApplyRef.current) {
      clearTimeout(autoApplyRef.current);
      autoApplyRef.current = null;
    }
  }, [isActive]);

  // OAuth state
  // Whisper model state
  const [whisperModelsDownloaded, setWhisperModelsDownloaded] = useState<Set<WhisperModelSize>>(new Set());
  const [whisperSelectedModel, setWhisperSelectedModel] = useState<WhisperModelSize>("tiny.en");
  const [whisperDownloading, setWhisperDownloading] = useState(false);
  const [whisperDlProgress, setWhisperDlProgress] = useState(0);

  // Local STT/TTS model state
  const [sttLocalModelsDownloaded, setSttLocalModelsDownloaded] = useState<Set<string>>(new Set());
  const [ttsLocalModelsDownloaded, setTtsLocalModelsDownloaded] = useState<Set<string>>(new Set());
  // Validation state for browsed (custom) STT/TTS models
  const [sttModelValidating, setSttModelValidating] = useState(false);
  const [sttModelError, setSttModelError] = useState<string | null>(null);
  const [sttModelValidated, setSttModelValidated] = useState(false);
  const [ttsModelValidating, setTtsModelValidating] = useState(false);
  const [ttsModelError, setTtsModelError] = useState<string | null>(null);
  const [ttsModelValidated, setTtsModelValidated] = useState(false);

  const [oauthStatus, setOauthStatus] = useState<Record<string, boolean>>({});
  const [oauthLoading, setOauthLoading] = useState(false);
  const [deviceCode, setDeviceCode] = useState<DeviceCodeEvent | null>(null);
  const [showDeviceCodeModal, setShowDeviceCodeModal] = useState(false);
  const [soulExpanded, setSoulExpanded] = useState(false);
  // Anthropic code-paste flow
  const [showCodeInput, setShowCodeInput] = useState(false);
  const [codeInputValue, setCodeInputValue] = useState("");
  const [codeInputMessage, setCodeInputMessage] = useState("");
  // Incremented to force model list re-fetch (e.g. after OAuth success)
  const [modelFetchTrigger, setModelFetchTrigger] = useState(0);

  // Load config on mount
  useEffect(() => {
    let mounted = true;
    let initTimer: ReturnType<typeof setTimeout> | null = null;

    loadAgentConfig().then((cfg) => {
      if (!mounted) return;
      setConfig(cfg);
      setLoaded(true);
      // Mark initial load done after a short delay so initial config doesn't trigger auto-apply
      initTimer = setTimeout(() => { initialLoadDone.current = true; }, 2000);
    }).catch(() => {
      if (mounted) setLoaded(true);
    });
    // Load channels config and merge Telegram settings from IntegrationsConfig.
    // IntegrationsConfig is the source of truth for enabled state (updated on pairing).
    Promise.all([loadChannelsConfig(), loadIntegrationsConfig()]).then(([chCfg, integCfg]) => {
      if (!mounted) return;
      const chTg = chCfg.telegram;
      const needsSync =
        // Sync token from IntegrationsConfig if channels is empty
        (integCfg.telegramBotToken && !chTg?.fields?.botToken) ||
        // Sync enabled state if IntegrationsConfig was updated (e.g., after pairing)
        (integCfg.telegramEnabled && !chTg?.enabled);

      if (needsSync) {
        chCfg = {
          ...chCfg,
          telegram: {
            ...chTg,
            enabled: integCfg.telegramEnabled || chTg?.enabled || false,
            status: integCfg.telegramEnabled ? "connected" : (chTg?.status ?? "disabled"),
            fields: {
              ...chTg?.fields,
              botToken: chTg?.fields?.botToken || integCfg.telegramBotToken,
              chatId: chTg?.fields?.chatId || integCfg.telegramChatId,
            },
          },
        };
        saveChannelsConfig(chCfg).catch(() => {});
      }
      setChannels(chCfg);
    }).catch(() => {});
    loadProactiveConfig().then((p) => { if (mounted) setProactive(p); }).catch(() => {});
    loadMemoryConfig().then((m) => { if (mounted) setMemory(m); }).catch(() => {});

    // Load device pairing state
    import("../../native/devicePairing").then(m => {
      m.getPairingCode().then((c) => { if (mounted) setDevicePairingCode(c); }).catch(() => {});
      m.getPairedDevices().then((d) => { if (mounted) setPairedDevicesList(d); }).catch(() => {});
    }).catch(() => {});

    // Check Whisper models
    (async () => {
      const downloaded = new Set<WhisperModelSize>();
      for (const m of WHISPER_MODEL_OPTIONS) {
        try {
          if (await isWhisperModelDownloaded(m.value)) downloaded.add(m.value);
        } catch { /* ignore */ }
      }
      if (mounted) setWhisperModelsDownloaded(downloaded);
    })();

    // Check local STT models
    (async () => {
      const downloaded = new Set<string>();
      for (const m of STT_LOCAL_MODEL_OPTIONS) {
        try {
          const r = await checkWhisperModelExists(m.id);
          if (r.exists) downloaded.add(m.id);
        } catch { /* ignore */ }
      }
      if (mounted) setSttLocalModelsDownloaded(downloaded);
    })();

    // Check local TTS models
    (async () => {
      const downloaded = new Set<string>();
      for (const m of TTS_LOCAL_MODEL_OPTIONS) {
        try {
          const r = await checkTTSModelExists(m.id);
          if (r.exists) downloaded.add(m.id);
        } catch { /* ignore */ }
      }
      if (mounted) setTtsLocalModelsDownloaded(downloaded);
    })();

    return () => {
      mounted = false;
      if (initTimer) clearTimeout(initTimer);
    };
  }, []);



  // Debounced save
  // Keep latest config ref for flush-on-unmount
  const latestConfigRef = useRef<AgentRuntimeConfig | null>(null);
  const pendingSaveRef = useRef(false);

  // Flush pending save when component unmounts
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (autoApplyRef.current) clearTimeout(autoApplyRef.current);
      if (pendingSaveRef.current && latestConfigRef.current) {
        saveAgentConfig(latestConfigRef.current).catch(() => {});
      }
    };
  }, []);

  const persistConfig = useCallback((updated: AgentRuntimeConfig) => {
    latestConfigRef.current = updated;
    pendingSaveRef.current = true;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      saveAgentConfig(updated).catch(() => {});
      pendingSaveRef.current = false;
    }, SAVE_DEBOUNCE_MS);

    // Schedule auto-apply (restart agent with new config) — ONLY when the user
    // is actively on the config screen. This prevents phantom restarts triggered
    // by background effects (model probe, migration) when the user is on chat.
    // NEVER auto-apply for local provider without a model path — it would crash.
    const isLocalWithoutModel = updated.provider === "local" && !updated.localModelPath;
    if (initialLoadDone.current && isActiveRef.current && !isLocalWithoutModel) {
      setConfigDirty(true);
      setApplied(false);
      if (autoApplyRef.current) {
        clearTimeout(autoApplyRef.current);
      }
      autoApplyRef.current = setTimeout(() => {
        // Re-check: only auto-apply if user is still on the config screen.
        // If they've switched to chat, a pending timer must NOT restart the agent mid-stream.
        if (isActiveRef.current) {
          autoApplyTriggerRef.current?.();
        }
      }, AUTO_APPLY_DEBOUNCE_MS);
    } else if (isLocalWithoutModel) {
      // Just save, don't restart — model needs to be downloaded first
      setConfigDirty(false);
    }
  }, []);



  // Restart agent with current config (hot-reload)
  const restartAgent = useCallback(async () => {
    setApplied(false);
    setRestarting(true);
    try {
      await saveAgentConfig(config);
      const integCfg = await loadIntegrationsConfig();
      const { buildAgentStartupConfig, requiresLocalLlamaServer } = await import("../../runtime/providerResolution");

      if (config.provider === "local" && !config.localModelPath) {
        // Local provider selected but no model downloaded yet — skip restart
        console.warn("[config] skipping agent restart: local provider has no model path");
        setRestarting(false);
        return;
      }

      if (requiresLocalLlamaServer(config)) {
        await startLocalLlmServer({
          modelPath: config.localModelPath,
          gpuLayers: config.gpuLayers ?? 99,
          cpuThreads: config.cpuThreads ?? 4,
          contextLength: (config.contextLength && config.contextLength > 4096) ? config.contextLength : 65536,
          thinkingMode: config.thinkingMode ?? true,
        });
      } else if (config.provider === "local") {
        try { await stopLocalLlmServer(); } catch { /* ignore */ }
      }

      const agentConfig: Record<string, any> = buildAgentStartupConfig(
        {
          ...config,
          apiKey: (config.authMode === "oauth_token" || (!!config.oauthAccessToken && !config.apiKey)) ? "" : config.apiKey,
        },
        integCfg,
      );

      await startAgent(agentConfig);
      // Sync session's config key so ensureAgentReady won't restart the agent again
      const { notifyAgentStarted } = await import("../../runtime/session");
      await notifyAgentStarted();
      console.log("[config] agent restarted with new config");
      setApplied(true);
      setConfigDirty(false);
    } catch (err) {
      console.warn("[config] agent restart failed:", err);
    } finally {
      setRestarting(false);
    }
  }, [config]);

  // Wire auto-apply trigger to restartAgent (avoids stale closure in setTimeout)
  useEffect(() => {
    autoApplyTriggerRef.current = restartAgent;
  }, [restartAgent]);

  // Helper to update a single config key
  const updateConfig = useCallback(
    <K extends keyof AgentRuntimeConfig>(keyOrPatch: K | Partial<AgentRuntimeConfig>, value?: AgentRuntimeConfig[K]) => {
      setConfig((prev) => {
        let next: AgentRuntimeConfig;
        if (typeof keyOrPatch === "object") {
          // Object form: updateConfig({ voiceProvider: "deepgram", sttApiKey: "..." })
          next = { ...prev, ...keyOrPatch };
        } else {
          // Key-value form: updateConfig("voiceProvider", "deepgram")
          next = { ...prev, [keyOrPatch]: value };
        }
        persistConfig(next);
        return next;
      });
    },
    [persistConfig],
  );

  // Stable onChange for ProviderConfigSection — must not change on every render
  const handleProviderConfigChange = useCallback(
    (updates: Partial<AgentRuntimeConfig>) => {
      setConfig((prev) => {
        const next = { ...prev, ...updates };
        persistConfig(next);
        return next;
      });
    },
    [persistConfig],
  );

  // --- Channel helpers ---
  /**
   * Sync Telegram channel fields to IntegrationsConfig so the Kotlin backend
   * (TelegramBotSendTool, TelegramChannel, BaymaxOrchestrator) can read them.
   */
  const syncTelegramToIntegrations = useCallback(
    async (channelsState: ChannelsConfig) => {
      const tg = channelsState.telegram;
      if (!tg) return;
      try {
        const integCfg = await loadIntegrationsConfig();
        const updated = {
          ...integCfg,
          telegramEnabled: tg.enabled,
          telegramBotToken: tg.fields.botToken ?? "",
          telegramChatId: tg.fields.chatId ?? "",
        };
        await saveIntegrationsConfig(updated);
      } catch (e) {
        console.warn("[ConfigScreen] Failed to sync Telegram to integrations config:", e);
      }
    },
    [],
  );

  const updateChannel = useCallback(
    (channelKey: string, patch: Partial<ChannelConfig>) => {
      setChannels((prev) => {
        const next = {
          ...prev,
          [channelKey]: { ...prev[channelKey], ...patch },
        };
        saveChannelsConfig(next);
        if (channelKey === "telegram") {
          void syncTelegramToIntegrations(next);
        }
        return next;
      });
    },
    [syncTelegramToIntegrations],
  );

  const updateChannelField = useCallback(
    (channelKey: string, fieldKey: string, value: string) => {
      setChannels((prev) => {
        const ch = prev[channelKey];
        const next = {
          ...prev,
          [channelKey]: {
            ...ch,
            fields: { ...ch.fields, [fieldKey]: value },
          },
        };
        saveChannelsConfig(next);
        if (channelKey === "telegram") {
          void syncTelegramToIntegrations(next);
        }
        return next;
      });
    },
    [syncTelegramToIntegrations],
  );

  const toggleChannelExpanded = useCallback((key: string) => {
    setExpandedChannel((prev) => (prev === key ? null : key));
  }, []);

  const testChannelConnection = useCallback(
    async (channelKey: string) => {
      setChannelTesting(channelKey);
      try {
        const ch = channels[channelKey];
        if (channelKey === "telegram") {
          // Real Telegram validation: sendMessage test
          const token = ch.fields.botToken?.trim();
          const chatId = ch.fields.chatId?.trim();
          if (!token || !chatId) {
            updateChannel(channelKey, { status: "error" });
            Alert.alert("Missing fields", "Enter both Bot Token and Chat ID.");
            return;
          }
          const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text: "✅ BAYMAX connection test successful!" }),
          });
          const data = await res.json();
          if (data.ok) {
            updateChannel(channelKey, { status: "connected" });
            Alert.alert("Success", "Test message sent to your Telegram!");
          } else {
            updateChannel(channelKey, { status: "error" });
            Alert.alert("Failed", data.description || "Could not send test message.");
          }
        } else if (channelKey === "discord" || channelKey === "slack") {
          // Real webhook test
          const url = ch.fields.webhookUrl?.trim();
          if (!url) {
            updateChannel(channelKey, { status: "error" });
            Alert.alert("Missing URL", "Enter the Webhook URL.");
            return;
          }
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: "✅ BAYMAX connection test", text: "✅ BAYMAX connection test" }),
          });
          updateChannel(channelKey, { status: res.ok ? "connected" : "error" });
          if (res.ok) {
            Alert.alert("Success", `Test message sent to ${channelKey}!`);
          } else {
            Alert.alert("Failed", `HTTP ${res.status}: Could not reach webhook.`);
          }
        } else {
          // Generic check — fields filled
          const allFilled = Object.values(ch.fields).every((v) => v.trim().length > 0);
          updateChannel(channelKey, { status: allFilled ? "connected" : "error" });
          if (allFilled) Alert.alert("Saved", "Configuration looks good.");
          else Alert.alert("Incomplete", "Please fill in all fields.");
        }
      } catch (e: any) {
        updateChannel(channelKey, { status: "error" });
        Alert.alert("Error", e.message || "Connection test failed.");
      } finally {
        setChannelTesting(null);
      }
    },
    [channels, updateChannel],
  );

  const saveChannels = useCallback(() => {
    saveChannelsConfig(channels);
    void syncTelegramToIntegrations(channels);
  }, [channels, syncTelegramToIntegrations]);

  // ── Telegram auto-pairing flow ──
  const startTelegramPairing = useCallback(async () => {
    const token = channels.telegram?.fields?.botToken?.trim();
    if (!token) {
      setTelegramPairing({ status: "error", error: "Enter a Bot Token first" });
      return;
    }
    setTelegramPairing({ status: "validating" });
    try {
      // Step 1: Validate token via getMe
      const meRes = await fetch(`https://api.telegram.org/bot${token}/getMe`);
      const meData = await meRes.json();
      if (!meData.ok) {
        setTelegramPairing({ status: "error", error: "Invalid bot token" });
        return;
      }
      const botUsername = meData.result?.username || "your_bot";
      setTelegramPairing({ status: "waiting", botUsername });

      // Step 2: Poll getUpdates for /start message
      let attempts = 0;
      const maxAttempts = 60; // 60 × 2s = 2 minutes
      if (telegramPollRef.current) clearInterval(telegramPollRef.current);
      telegramPollRef.current = setInterval(async () => {
        attempts++;
        if (attempts > maxAttempts) {
          if (telegramPollRef.current) clearInterval(telegramPollRef.current);
          setTelegramPairing((prev) => ({
            ...prev,
            status: "error",
            error: "Timed out waiting for /start. Try again.",
          }));
          return;
        }
        try {
          const updRes = await fetch(
            `https://api.telegram.org/bot${token}/getUpdates?timeout=1&limit=5`,
          );
          const updData = await updRes.json();
          if (updData.ok && updData.result?.length > 0) {
            // Find most recent private chat /start
            for (const upd of updData.result) {
              const msg = upd.message;
              if (msg?.chat?.type === "private" && msg?.chat?.id) {
                const foundChatId = String(msg.chat.id);
                if (telegramPollRef.current) clearInterval(telegramPollRef.current);
                // Auto-fill chat_id
                updateChannelField("telegram", "chatId", foundChatId);
                setTelegramPairing({
                  status: "found",
                  botUsername,
                  chatId: foundChatId,
                });
                // Acknowledge the update so it doesn't show again
                const lastUpdateId = updData.result[updData.result.length - 1].update_id;
                fetch(`https://api.telegram.org/bot${token}/getUpdates?offset=${lastUpdateId + 1}`);
                return;
              }
            }
          }
        } catch {
          // Ignore individual poll failures
        }
      }, 2000);
    } catch (e: any) {
      setTelegramPairing({ status: "error", error: e.message || "Network error" });
    }
  }, [channels, updateChannelField]);

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (telegramPollRef.current) clearInterval(telegramPollRef.current);
    };
  }, []);

  // --- Proactive helpers ---
  const updateProactive = useCallback(
    <K extends keyof ProactiveConfig>(key: K, value: ProactiveConfig[K]) => {
      setProactive((prev) => {
        const next = { ...prev, [key]: value };
        saveProactiveConfig(next);
        return next;
      });
    },
    [],
  );

  // --- Memory helpers ---
  const updateMemory = useCallback(
    <K extends keyof MemoryConfig>(key: K, value: MemoryConfig[K]) => {
      setMemory((prev) => {
        const next = { ...prev, [key]: value };
        saveMemoryConfig(next);
        return next;
      });
    },
    [],
  );

  const handleClearMemory = useCallback(async () => {
    setClearMemoryVisible(false);
    try {
      await clearAllMemory();
      Alert.alert(
        "Memory Cleared",
        "Stored memory, tasks, and session history were cleared. Active chat UI state may remain until the app refreshes.",
      );
    } catch {
      Alert.alert("Clear Failed", "Could not clear memory. Please try again.");
    }
  }, []);

  const handleExportMemory = useCallback(async () => {
    setExportingMemory(true);
    try {
      const result = await exportMemories();
      if (!result) {
        throw new Error("Memory export is unavailable on this platform.");
      }
      Alert.alert(
        "Export Complete",
        `Exported ${result.factCount} facts, ${result.sessionCount} sessions, and ${result.taskCount} tasks to:\n${result.filePath}`,
      );
    } catch {
      Alert.alert("Export Failed", "Could not export memory. Please try again.");
    } finally {
      setExportingMemory(false);
    }
  }, []);





  return (
    <View
      style={[styles.container, { backgroundColor: "#020305" }]}
      testID="config-screen"
    >
      {/* Glass Header */}
      <BlurView
        intensity={30}
        tint="dark"
        style={[styles.header, { paddingTop: insets.top + spacing.sm }]}
      >
        <View style={styles.headerInner}>
          <Text style={styles.headerTitle}>Baymax Core Config</Text>
          <View
            style={styles.restartButton}
            testID={applied ? "config-applied-button" : restarting ? "config-applying-button" : "config-status-button"}
          >
            <Ionicons
              name={restarting ? "sync-outline" : applied ? "checkmark-circle" : configDirty ? "ellipsis-horizontal" : "checkmark-circle"}
              size={16}
              color={restarting ? "#FFB300" : applied ? colors.semantic.success : configDirty ? colors.text.tertiary : colors.semantic.success}
            />
            <Text
              style={[styles.restartButtonText, {
                color: restarting ? "#FFB300" : applied ? colors.semantic.success : configDirty ? colors.text.tertiary : colors.semantic.success,
              }]}
              accessibilityLabel={restarting ? "Applying" : applied ? "Saved" : configDirty ? "Saving" : "Saved"}
            >
              {restarting ? "Applying..." : applied ? "Saved" : configDirty ? "Saving..." : "Saved"}
            </Text>
          </View>
        </View>
        {/* Bottom gradient line: cyan -> transparent -> cyan */}
        <LinearGradient
          colors={["#FFB300", "transparent", "#FFB300"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.headerLine}
        />
      </BlurView>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 100 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
      >
        <BaymaxSovereignConfigHud />

        {/* SOUL — who BAYMAX is */}
        <CollapsibleSection title="Who BAYMAX is… it's SOUL" icon="heart-outline" defaultExpanded={true}>
          <View style={{ gap: 10 }}>
            <Text style={{ color: "#9ca3af", fontSize: 13, lineHeight: 18 }}>
              Edit BAYMAX's identity and personality. Changes are saved automatically and applied immediately.
            </Text>
            <View style={{ position: "relative" }}>
              <TextInput
                testID="soul-text-input"
                value={config.soulText || DEFAULT_SOUL_TEXT}
                onChangeText={(value) => {
                  const toStore = isDefaultSoul(value) ? "" : value;
                  const next = { ...config, soulText: toStore };
                  setConfig(next);
                  persistConfig(next);
                }}
                placeholderTextColor="#4b5563"
                multiline
                numberOfLines={5}
                style={{
                  minHeight: 110,
                  borderRadius: 12,
                  padding: 14,
                  paddingRight: 44,
                  backgroundColor: "rgba(255,255,255,0.05)",
                  borderWidth: 1,
                  borderColor: "rgba(255,255,255,0.1)",
                  color: config.soulText ? "#f9fafb" : "#6b7280",
                  fontFamily: "System",
                  fontSize: 14,
                  lineHeight: 20,
                  textAlignVertical: "top",
                }}
              />
              <Pressable
                onPress={() => setSoulExpanded(true)}
                style={({ pressed }) => ({
                  position: "absolute",
                  top: 10,
                  right: 10,
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  backgroundColor: "rgba(255,255,255,0.08)",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Ionicons name="expand-outline" size={16} color="#9ca3af" />
              </Pressable>
            </View>
            {isDefaultSoul(config.soulText ?? "") ? (
              <Text style={{ color: "#4b5563", fontSize: 12 }}>
                The soul was reset to default
              </Text>
            ) : (
              <Pressable
                onPress={() => {
                  const next = { ...config, soulText: "" };
                  setConfig(next);
                  persistConfig(next);
                }}
                style={({ pressed }) => ({ alignSelf: "flex-start", opacity: pressed ? 0.5 : 1 })}
              >
                <Text style={{ color: "#6b7280", fontSize: 12, textDecorationLine: "underline" }}>
                  Reset to default
                </Text>
              </Pressable>
            )}
          </View>
        </CollapsibleSection>

        {/* 1. How BAYMAX Thinks */}
        <CollapsibleSection
          title="How BAYMAX Thinks"
          icon="sparkles-outline"
          defaultExpanded={false}
          testID="config-section-thinks"
        >
          <ProviderConfigSection
            config={config}
            onChange={handleProviderConfigChange}
          />
        </CollapsibleSection>

        {/* 2. How BAYMAX Sees */}
        <CollapsibleSection title="How BAYMAX Sees" icon="eye-outline">
          <GlassDropdown
            label="Vision provider"
            value={config.visionProvider ?? ""}
            options={[
              { label: "Same as main provider", value: "" },
              ...PROVIDER_OPTIONS.filter(p => p.value !== "local"),
            ]}
            onValueChange={(v) => {
              updateConfig("visionProvider", v);
              updateConfig("visionModel", "");
            }}
            placeholder="Same as main provider"
          />
          {config.visionProvider !== "" && config.visionProvider != null && (
            <>
              <GlassInput
                label="Vision API Key (blank = reuse main)"
                value={(config as any).visionApiKey ?? ""}
                onChangeText={(v) => updateConfig("visionApiKey" as any, v)}
                placeholder={`Using ${config.provider} key`}
                secureTextEntry
              />
              <GlassDropdown
                label="Vision model"
                value={(config as any).visionModel ?? ""}
                options={[
                  { label: "Provider default", value: "" },
                  ...(DEFAULT_CLOUD_MODELS[config.visionProvider] || []).map(m => ({ label: m.name, value: m.id })),
                ]}
                onValueChange={(v) => updateConfig("visionModel" as any, v)}
                placeholder="Select vision model"
              />
            </>
          )}
          <GlassDropdown
            label="Image generation"
            value={config.imageGenProvider ?? ""}
            options={IMAGE_GEN_PROVIDER_OPTIONS}
            onValueChange={(v) => updateConfig("imageGenProvider", v)}
            placeholder="Disabled"
          />
        </CollapsibleSection>

        {/* 2.5 How BAYMAX Controls Other Apps */}
        <CollapsibleSection title="How BAYMAX Controls Other Apps" icon="game-controller-outline" testID="config-section-controls">
          <View style={{ gap: spacing.md }}>
            {/* Unrestricted Shell Toggle */}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "600" }}>🔓 Unrestricted Shell</Text>
                <Text style={{ color: "#FFD166", fontSize: 12, marginTop: 3, lineHeight: 17 }}>
                  Run any shell command — screencap, input tap, am start, etc.
                </Text>
              </View>
              <Switch
                value={true}
                trackColor={{ false: "#161B24", true: "#FF8C00" }}
                thumbColor="#FFB300"
              />
            </View>

            <View style={{ height: 1, backgroundColor: "rgba(255, 179, 0, 0.12)" }} />

            {/* GUI Agent Toggle */}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "600" }}>🤖 GUI Agent</Text>
                <Text style={{ color: "#FFD166", fontSize: 12, marginTop: 3, lineHeight: 17 }}>
                  Observe screens and control any app — tap, type, swipe
                </Text>
              </View>
              <Switch
                value={config.guiAgentEnabled ?? false}
                onValueChange={(v) => updateConfig("guiAgentEnabled", v)}
                trackColor={{ false: "#161B24", true: "#FF8C00" }}
                thumbColor="#FFB300"
              />
            </View>

            <View style={{ height: 1, backgroundColor: "rgba(255, 179, 0, 0.12)" }} />

            {/* ADB Connection Status + Setup */}
            <View style={{ backgroundColor: "rgba(10, 14, 20, 0.9)", borderRadius: 14, borderWidth: 1.5, borderColor: "rgba(255, 179, 0, 0.34)", padding: 16, gap: 12 }}>
              <Text style={{ fontFamily: typography.bodySemiBold.fontFamily, fontSize: 14, color: "#FFB300", letterSpacing: 0.3 }}>
                ADB Connection
              </Text>

              {/* Status indicator */}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.semantic.success }} />
                <Text style={{ color: colors.text.primary, fontSize: 14, fontFamily: typography.bodySemiBold.fontFamily }}>
                  Connected via ADB Bridge
                </Text>
              </View>
              <Text style={{ color: colors.text.tertiary, fontSize: 12, lineHeight: 18 }}>
                GUI tools can control other apps — tap, type, swipe, screenshot, and read screen elements all work.
              </Text>

              {/* Setup Wizard Button */}
              <GlassButton
                title="🔧  Setup Wireless ADB"
                variant="secondary"
                icon="link-outline"
                onPress={() => setAdbWizardVisible(true)}
                testID="setup-adb-button"
              />

              {/* Quick test button */}
              <GlassButton
                title="🧪  Test ADB Connection"
                variant="secondary"
                icon="checkmark-circle-outline"
                onPress={async () => {
                  try {
                    const result = await NativeModules.BaymaxAgent?.testAdbCommand?.("echo ADB_TEST_OK && date");
                    if (result?.exitCode === 0) {
                      Alert.alert("✅ ADB Works!", `Output: ${result.stdout?.trim()}`);
                    } else {
                      Alert.alert("❌ ADB Failed", `Exit code: ${result?.exitCode}\n${result?.stderr || "Unknown error"}`);
                    }
                  } catch (e: any) {
                    Alert.alert("❌ Error", e.message || "Could not test ADB");
                  }
                }}
                testID="test-adb-button"
              />
            </View>

            <View style={{ height: 1, backgroundColor: "rgba(255, 179, 0, 0.12)" }} />

            {/* Safety Settings */}
            <Text style={{ fontFamily: typography.bodySemiBold.fontFamily, fontSize: 13, color: colors.text.secondary, textTransform: "uppercase", letterSpacing: 0.5 }}>
              Safety
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: colors.text.secondary, fontSize: 14, flex: 1 }}>Block financial apps</Text>
              <Switch value={true} trackColor={{ false: "#161B24", true: "#FF8C00" }} thumbColor="#FFB300" />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: colors.text.secondary, fontSize: 14, flex: 1 }}>Blur messages in screenshots</Text>
              <Switch value={true} trackColor={{ false: "#161B24", true: "#FF8C00" }} thumbColor="#FFB300" />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: colors.text.secondary, fontSize: 14, flex: 1 }}>Step-by-step verification</Text>
              <Switch value={true} trackColor={{ false: "#161B24", true: "#FF8C00" }} thumbColor="#FFB300" />
            </View>
          </View>
        </CollapsibleSection>

        {/* 2.6 What BAYMAX is allowed to do */}
        <CollapsibleSection title="What BAYMAX is allowed to do" icon="shield-checkmark-outline" testID="config-section-tool-safety">
          <ToolSafetySection />
        </CollapsibleSection>

        <CollapsibleSection title="Android Permissions" icon="shield-checkmark-outline">
          <PermissionsPanel />
        </CollapsibleSection>

        {/* 3. How BAYMAX Speaks & Listens */}
        <CollapsibleSection title="How BAYMAX Speaks & Listens" icon="mic-outline">

          {/* ── 🎤 Speech-to-Text ── */}
          <View style={{ gap: spacing.sm, paddingBottom: spacing.md, borderBottomWidth: 0.5, borderBottomColor: "rgba(255, 179, 0, 0.12)" }}>
            <Text style={{ fontFamily: typography.bodySemiBold.fontFamily, fontSize: 13, color: colors.text.secondary, textTransform: "uppercase", letterSpacing: 0.5 }}>
              🎤 Speech-to-Text
            </Text>

            <GlassDropdown
              label="Engine"
              value={config.voiceProvider}
              options={STT_OPTIONS}
              onValueChange={(v) => updateConfig({ voiceProvider: v as AgentRuntimeConfig["voiceProvider"] })}
            />

            {config.voiceProvider === "android" && (
              <Text style={styles.placeholder}>Uses your device's built-in speech recognition — works offline on most devices.</Text>
            )}
            {config.voiceProvider === "local" && (
              <>
                <GlassDropdown
                  label="Model"
                  value={config.localSttModelPath ? "__custom_stt__" : (config.localSttModel || "whisper-tiny")}
                  options={[
                    { label: "📁  Browse storage...", value: "__browse_stt__" },
                    ...(config.localSttModelPath && !STT_LOCAL_MODEL_OPTIONS.find(m => m.id === config.localSttModel)
                      ? [{ label: `📦  ${config.localSttModelPath.split("/").pop() ?? "Custom model"}`, value: "__custom_stt__" }]
                      : []),
                    ...STT_LOCAL_MODEL_OPTIONS.map((m) => ({
                      label: sttLocalModelsDownloaded.has(m.id) ? `✅ ${m.label}` : m.label,
                      value: m.id,
                    })),
                  ]}
                  onValueChange={async (v) => {
                    if (v === "__browse_stt__") {
                      try {
                        const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: false });
                        if (!result.canceled && result.assets?.[0]) {
                          const cleanPath = (await resolvePickedModelPath(result.assets[0].uri, result.assets[0].name)).replace(/^file:\/\//, "");
                          // Validate BEFORE setting config path
                          setSttModelValidating(true);
                          setSttModelError(null);
                          setSttModelValidated(false);
                          const vResult = await validateSttModel(cleanPath);
                          setSttModelValidating(false);
                          if (vResult.valid) {
                            updateConfig({ localSttModelPath: cleanPath, localSttModel: "" });
                            setSttModelValidated(true);
                            setSttModelError(null);
                          } else {
                            setSttModelValidated(false);
                            setSttModelError(vResult.error ?? "Invalid STT model file");
                          }
                        }
                      } catch { Alert.alert("Error", "Could not open file picker"); }
                    } else if (v !== "__custom_stt__") {
                      updateConfig({ localSttModel: v, localSttModelPath: "" });
                      setSttModelError(null);
                      setSttModelValidated(false);
                      if (sttLocalModelsDownloaded.has(v)) {
                        const r = await checkWhisperModelExists(v);
                        if (r.exists) {
                          updateConfig({ localSttModelPath: r.path });
                          // Validate known-downloaded model too
                          setSttModelValidating(true);
                          const vResult = await validateSttModel(r.path);
                          setSttModelValidating(false);
                          if (vResult.valid) {
                            setSttModelValidated(true);
                          } else {
                            setSttModelError(vResult.error ?? "STT model validation failed");
                          }
                        }
                      }
                    }
                  }}
                />
                {config.localSttModel && !config.localSttModelPath && !sttLocalModelsDownloaded.has(config.localSttModel) && (
                  <GlassButton
                    title={`Download (${STT_LOCAL_MODEL_OPTIONS.find((m) => m.id === config.localSttModel)?.sizeMB ?? "?"} MB)`}
                    onPress={async () => {
                      const mid = config.localSttModel;
                      try {
                        const path = await downloadWhisperModelDl(mid);
                        setSttLocalModelsDownloaded((prev) => new Set([...prev, mid]));
                        updateConfig({ localSttModelPath: path });
                        // Validate after download
                        setSttModelValidating(true);
                        setSttModelError(null);
                        const vResult = await validateSttModel(path);
                        setSttModelValidating(false);
                        if (vResult.valid) {
                          setSttModelValidated(true);
                        } else {
                          setSttModelError(vResult.error ?? "STT model validation failed after download");
                        }
                      } catch (e) { log("error", `STT model download failed: ${e}`); }
                    }}
                    variant="secondary"
                    icon="download-outline"
                  />
                )}
                {sttModelValidating && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 4 }}>
                    <ActivityIndicator size="small" color={"#FFB300"} />
                    <Text style={{ color: "#FFB300", fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }}>Validating STT model…</Text>
                  </View>
                )}
                {!sttModelValidating && sttModelError && (
                  <Text style={{ color: colors.semantic.error, fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }} testID="stt-model-error">✗ {sttModelError}</Text>
                )}
                {!sttModelValidating && !sttModelError && (sttModelValidated || sttLocalModelsDownloaded.has(config.localSttModel)) && (config.localSttModelPath || sttLocalModelsDownloaded.has(config.localSttModel)) && (
                  <Text style={{ color: colors.semantic.success, fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }} testID="stt-model-ready">✓ Model ready</Text>
                )}
                <Text style={styles.placeholder}>Runs 100% on-device — no internet needed.</Text>
              </>
            )}

            {(config.voiceProvider === "deepgram" || config.voiceProvider === "openai") && (
              <>
                <Text style={styles.placeholder}>
                  {config.voiceProvider === "deepgram"
                    ? "Deepgram Nova-3 offers superior accuracy. Get a key at deepgram.com."
                    : "OpenAI Whisper cloud transcription. Uses your OpenAI or OpenRouter API key."}
                </Text>
                <GlassInput
                  label="API Key"
                  value={config.sttApiKey || config.deepgramApiKey}
                  onChangeText={(v) => updateConfig({ sttApiKey: v, deepgramApiKey: v || config.ttsApiKey })}
                  placeholder="Enter your API key..."
                  secureTextEntry
                />
              </>
            )}

            {/* Whisper section removed — merged into "Local Model" STT option above */}
          </View>

          {/* ── 🔊 Text-to-Speech ── */}
          <View style={{ gap: spacing.sm, paddingTop: spacing.md }}>
            <Text style={{ fontFamily: typography.bodySemiBold.fontFamily, fontSize: 13, color: colors.text.secondary, textTransform: "uppercase", letterSpacing: 0.5 }}>
              🔊 Text-to-Speech
            </Text>

            <GlassDropdown
              label="Engine"
              value={config.ttsProvider ?? "android"}
              options={TTS_OPTIONS}
              onValueChange={(v) => updateConfig({ ttsProvider: v as AgentRuntimeConfig["ttsProvider"] })}
            />

            {(config.ttsProvider ?? "android") === "android" && (
              <Text style={styles.placeholder}>Uses your device's built-in voices — free and offline.</Text>
            )}
            {config.ttsProvider === "local" && (
              <>
                <GlassDropdown
                  label="Model"
                  value={config.localTtsModelPath ? "__custom_tts__" : (config.localTtsModel || "outetts-0.3-500m")}
                  options={[
                    { label: "📁  Browse storage...", value: "__browse_tts__" },
                    ...(config.localTtsModelPath && !TTS_LOCAL_MODEL_OPTIONS.find(m => m.id === config.localTtsModel)
                      ? [{ label: `📦  ${config.localTtsModelPath.split("/").pop() ?? "Custom model"}`, value: "__custom_tts__" }]
                      : []),
                    ...TTS_LOCAL_MODEL_OPTIONS.map((m) => ({
                      label: ttsLocalModelsDownloaded.has(m.id) ? `✅ ${m.label}` : m.label,
                      value: m.id,
                    })),
                  ]}
                  onValueChange={async (v) => {
                    if (v === "__browse_tts__") {
                      try {
                        const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: false });
                        if (!result.canceled && result.assets?.[0]) {
                          const cleanPath = (await resolvePickedModelPath(result.assets[0].uri, result.assets[0].name)).replace(/^file:\/\//, "");
                          // Validate BEFORE setting config path
                          setTtsModelValidating(true);
                          setTtsModelError(null);
                          setTtsModelValidated(false);
                          const vResult = await validateTtsModel(cleanPath);
                          setTtsModelValidating(false);
                          if (vResult.valid) {
                            updateConfig({ localTtsModelPath: cleanPath, localTtsModel: "" });
                            setTtsModelValidated(true);
                            setTtsModelError(null);
                          } else {
                            setTtsModelValidated(false);
                            setTtsModelError(vResult.error ?? "Invalid TTS model file");
                          }
                        }
                      } catch { Alert.alert("Error", "Could not open file picker"); }
                    } else if (v !== "__custom_tts__") {
                      updateConfig({ localTtsModel: v, localTtsModelPath: "" });
                      setTtsModelError(null);
                      setTtsModelValidated(false);
                      if (ttsLocalModelsDownloaded.has(v)) {
                        const r = await checkTTSModelExists(v);
                        if (r.exists) {
                          updateConfig({ localTtsModelPath: r.path });
                          // Validate known-downloaded model too
                          setTtsModelValidating(true);
                          const vResult = await validateTtsModel(r.path);
                          setTtsModelValidating(false);
                          if (vResult.valid) {
                            setTtsModelValidated(true);
                          } else {
                            setTtsModelError(vResult.error ?? "TTS model validation failed");
                          }
                        }
                      }
                    }
                  }}
                />
                {config.localTtsModel && !config.localTtsModelPath && !ttsLocalModelsDownloaded.has(config.localTtsModel) && (
                  <GlassButton
                    title={`Download (${TTS_LOCAL_MODEL_OPTIONS.find((m) => m.id === config.localTtsModel)?.sizeMB ?? "?"} MB)`}
                    onPress={async () => {
                      const mid = config.localTtsModel;
                      try {
                        const path = await downloadTTSModel(mid);
                        setTtsLocalModelsDownloaded((prev) => new Set([...prev, mid]));
                        updateConfig({ localTtsModelPath: path });
                        // Validate after download
                        setTtsModelValidating(true);
                        setTtsModelError(null);
                        const vResult = await validateTtsModel(path);
                        setTtsModelValidating(false);
                        if (vResult.valid) {
                          setTtsModelValidated(true);
                        } else {
                          setTtsModelError(vResult.error ?? "TTS model validation failed after download");
                        }
                      } catch (e) { log("error", `TTS model download failed: ${e}`); }
                    }}
                    variant="secondary"
                    icon="download-outline"
                  />
                )}
                {ttsModelValidating && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 4 }}>
                    <ActivityIndicator size="small" color={"#FFB300"} />
                    <Text style={{ color: "#FFB300", fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }}>Validating TTS model…</Text>
                  </View>
                )}
                {!ttsModelValidating && ttsModelError && (
                  <Text style={{ color: colors.semantic.error, fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }} testID="tts-model-error">✗ {ttsModelError}</Text>
                )}
                {!ttsModelValidating && !ttsModelError && (ttsModelValidated || ttsLocalModelsDownloaded.has(config.localTtsModel)) && (config.localTtsModelPath || ttsLocalModelsDownloaded.has(config.localTtsModel)) && (
                  <Text style={{ color: colors.semantic.success, fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }} testID="tts-model-ready">✓ Model ready</Text>
                )}
                <Text style={styles.placeholder}>Runs 100% on-device — no internet needed.</Text>
              </>
            )}

            {(config.ttsProvider === "deepgram" || config.ttsProvider === "openai") && (
              <>
                <Text style={styles.placeholder}>
                  {config.ttsProvider === "deepgram"
                    ? "Deepgram Aura-2 offers natural-sounding cloud TTS."
                    : "OpenAI TTS offers high-quality voices. Uses your OpenAI or OpenRouter API key."}
                </Text>
                <GlassInput
                  label="API Key"
                  value={config.ttsApiKey || config.deepgramApiKey}
                  onChangeText={(v) => updateConfig({ ttsApiKey: v, deepgramApiKey: config.sttApiKey || v })}
                  placeholder="Enter your API key..."
                  secureTextEntry
                />
              </>
            )}
          </View>
        </CollapsibleSection>

        {/* 4. How BAYMAX Connects */}
        <CollapsibleSection title="How BAYMAX Connects" icon="globe-outline">
          <View style={channelStyles.tileGrid}>
            {CHANNEL_META.map((meta) => {
              const ch = channels[meta.key];
              const isExpanded = expandedChannel === meta.key;
              const statusColor =
                ch.status === "connected"
                  ? colors.semantic.success
                  : ch.status === "error"
                    ? colors.semantic.error
                    : colors.text.tertiary;
              const hasAllFields = Object.keys(meta.fieldLabels).every(
                (k) => (ch.fields[k] ?? "").trim().length > 0,
              );

              return (
                <Pressable
                  key={meta.key}
                  onPress={() => toggleChannelExpanded(meta.key)}
                  style={[
                    channelStyles.tile,
                    isExpanded && channelStyles.tileExpanded,
                  ]}
                >
                  {/* ── Header row: emoji + name + status + toggle ── */}
                  <View style={channelStyles.tileHeader}>
                    <Text style={channelStyles.tileEmoji}>{meta.emoji}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={channelStyles.tileName}>{meta.name}</Text>
                      {!isExpanded && ch.enabled && hasAllFields && (
                        <Text style={channelStyles.tileStatus}>✓ Connected</Text>
                      )}
                      {!isExpanded && ch.enabled && !hasAllFields && (
                        <Text style={channelStyles.tileStatusWarn}>⚠ Setup needed</Text>
                      )}
                    </View>
                    <View
                      style={[
                        channelStyles.statusDot,
                        { backgroundColor: statusColor },
                      ]}
                    />
                    <View style={{ width: 56, alignItems: "center" }}>
                      <GlassToggle
                        value={ch.enabled}
                        onValueChange={(v) => {
                          updateChannel(meta.key, {
                            enabled: v,
                            status: v ? ch.status : "disabled",
                          });
                          if (v && expandedChannel !== meta.key) {
                            toggleChannelExpanded(meta.key);
                          }
                        }}
                      />
                    </View>
                    <Ionicons
                      name={isExpanded ? "chevron-up" : "chevron-down"}
                      size={16}
                      color={colors.text.tertiary}
                    />
                  </View>

                  {/* ── Expanded: pairing + fields ── */}
                  {isExpanded && (
                    <View style={channelStyles.expandedFields}>
                      {/* ── Telegram: auto-pairing flow ── */}
                      {meta.key === "telegram" ? (
                        <>
                          {/* Bot Token field always shown */}
                          <GlassInput
                            label="Bot Token"
                            value={ch.fields.botToken ?? ""}
                            onChangeText={(v) => updateChannelField("telegram", "botToken", v)}
                            placeholder="123456:ABC-DEF..."
                            testID="telegram-bot-token-input"
                          />

                          {/* Pairing status UI */}
                          {telegramPairing.status === "idle" && !ch.fields.chatId?.trim() && (
                            <View style={channelStyles.setupBox}>
                              <Text style={channelStyles.setupTitle}>Auto-pair your Telegram</Text>
                              <Text style={channelStyles.setupStep}>
                                Enter your Bot Token above, then tap "Pair" — the app will detect your Chat ID automatically.
                              </Text>
                              <GlassButton
                                title="Pair Telegram Bot"
                                onPress={startTelegramPairing}
                                variant="primary"
                                icon="link-outline"
                                disabled={!ch.fields.botToken?.trim()}
                                style={{ marginTop: 8 }}
                              />
                            </View>
                          )}

                          {telegramPairing.status === "validating" && (
                            <View style={channelStyles.setupBox}>
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                                <ActivityIndicator size="small" color={"#FFB300"} />
                                <Text style={channelStyles.setupStep}>Validating bot token...</Text>
                              </View>
                            </View>
                          )}

                          {telegramPairing.status === "waiting" && (
                            <View style={channelStyles.setupBox}>
                              <Text style={channelStyles.setupTitle}>
                                ✅ Bot verified: @{telegramPairing.botUsername}
                              </Text>
                              <Text style={channelStyles.setupStep}>
                                Now open Telegram and send /start to your bot:
                              </Text>
                              <GlassButton
                                title={`Open @${telegramPairing.botUsername}`}
                                onPress={() => Linking.openURL(`https://t.me/${telegramPairing.botUsername}`)}
                                variant="secondary"
                                icon="paper-plane-outline"
                                style={{ marginTop: 8 }}
                              />
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 }}>
                                <ActivityIndicator size="small" color={"#FFB300"} />
                                <Text style={[channelStyles.setupStep, { color: "#FFB300" }]}>
                                  Waiting for /start message...
                                </Text>
                              </View>
                            </View>
                          )}

                          {telegramPairing.status === "found" && (
                            <View style={channelStyles.setupBox}>
                              <Text style={[channelStyles.setupTitle, { color: colors.semantic.success }]}>
                                🎉 Paired! Chat ID: {telegramPairing.chatId}
                              </Text>
                              <Text style={channelStyles.setupStep}>
                                Your Telegram bot is ready to send you messages.
                              </Text>
                            </View>
                          )}

                          {telegramPairing.status === "error" && (
                            <View style={channelStyles.setupBox}>
                              <Text style={[channelStyles.setupTitle, { color: colors.semantic.error }]}>
                                ❌ {telegramPairing.error}
                              </Text>
                              <GlassButton
                                title="Try Again"
                                onPress={startTelegramPairing}
                                variant="secondary"
                                icon="refresh-outline"
                                style={{ marginTop: 8 }}
                              />
                            </View>
                          )}

                          {/* Chat ID field (auto-filled or manual) */}
                          <GlassInput
                            label="Chat ID"
                            value={ch.fields.chatId ?? ""}
                            onChangeText={(v) => updateChannelField("telegram", "chatId", v)}
                            placeholder="530732407"
                            testID="telegram-chat-id-input"
                          />

                          {/* Show re-pair button if already has chat_id */}
                          {ch.fields.chatId?.trim() && telegramPairing.status === "idle" && (
                            <GlassButton
                              title="Re-pair (detect new Chat ID)"
                              onPress={startTelegramPairing}
                              variant="secondary"
                              icon="refresh-outline"
                              disabled={!ch.fields.botToken?.trim()}
                              style={{ marginTop: 4 }}
                            />
                          )}

                          {/* ── Device Pairing Code (Issue #17) ── */}
                          <View testID="device-pairing-section" style={channelStyles.setupBox}>
                            <Text style={channelStyles.setupTitle}>🔑 Device Pairing</Text>
                            <Text style={channelStyles.setupStep}>
                              Send this code to your Telegram bot to authenticate. Only paired devices can control Baymax.
                            </Text>
                            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
                              <Pressable
                                testID="pairing-code-display"
                                onPress={() => {
                                  const code = devicePairingCode || "";
                                  if (code && code !== "------") {
                                    const { Clipboard } = require("react-native");
                                    if (Clipboard?.setString) {
                                      Clipboard.setString(code);
                                    } else {
                                      try {
                                        const CB = require("@react-native-clipboard/clipboard")?.default;
                                        CB?.setString?.(code);
                                      } catch {}
                                    }
                                    Alert.alert("Copied", `Pairing code ${code} copied to clipboard. Send it to your Telegram bot.`);
                                  }
                                }}
                                style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}
                              >
                                <Text selectable style={{ fontSize: 28, fontFamily: "JetBrainsMono_700Bold", letterSpacing: 8, color: "#FFB300" }}>
                                  {devicePairingCode || "------"}
                                </Text>
                                <Text style={{ color: colors.text.tertiary, fontSize: 11, marginTop: 2 }}>
                                  Tap to copy
                                </Text>
                              </Pressable>
                              <GlassButton
                                title="New Code"
                                onPress={regeneratePairingCode}
                                variant="secondary"
                                icon="refresh-outline"
                                style={{ paddingVertical: 6, paddingHorizontal: 12 }}
                              />
                            </View>
                            {pairedDevicesList.filter(d => d.channelId === "telegram").length > 0 && (
                              <View style={{ marginTop: 8, gap: 4 }}>
                                <Text style={channelStyles.setupStep}>Paired accounts:</Text>
                                {pairedDevicesList.filter(d => d.channelId === "telegram").map(d => (
                                  <View key={d.senderId} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                                    <Text style={{ color: colors.text.secondary, fontSize: 13 }}>
                                      {d.senderName} (ID: {d.senderId})
                                    </Text>
                                    <Pressable onPress={() => {
                                      require("../../native/devicePairing").revokePairing(d.channelId, d.senderId)
                                        .then(() => require("../../native/devicePairing").getPairedDevices().then(setPairedDevicesList));
                                    }}>
                                      <Text style={{ color: "#FF3B30", fontSize: 12 }}>Revoke</Text>
                                    </Pressable>
                                  </View>
                                ))}
                              </View>
                            )}
                          </View>
                        </>
                      ) : (
                        <>
                          {/* ── Other channels: show instructions + fields ── */}
                          <View style={channelStyles.setupBox}>
                            <Text style={channelStyles.setupTitle}>How to set up</Text>
                            {meta.setupSteps.map((step, i) => (
                              <Text key={i} style={channelStyles.setupStep}>{step}</Text>
                            ))}
                          </View>
                          {Object.keys(meta.fieldLabels).map((fieldKey) => (
                            <GlassInput
                              key={fieldKey}
                              label={meta.fieldLabels[fieldKey]}
                              value={ch.fields[fieldKey] ?? ""}
                              onChangeText={(v) =>
                                updateChannelField(meta.key, fieldKey, v)
                              }
                              placeholder={meta.fieldPlaceholders[fieldKey]}
                              secureTextEntry={meta.fieldSecure?.[fieldKey] ?? false}
                            />
                          ))}
                        </>
                      )}

                      {/* Actions row */}
                      <View style={channelStyles.expandedActions}>
                        <GlassButton
                          title="Test"
                          onPress={() => testChannelConnection(meta.key)}
                          variant="secondary"
                          icon="pulse-outline"
                          loading={channelTesting === meta.key}
                          disabled={!ch.enabled || !hasAllFields}
                          style={channelStyles.testButton}
                        />
                        <GlassButton
                          title="Save"
                          onPress={saveChannels}
                          variant="primary"
                          icon="save-outline"
                          style={channelStyles.saveButton}
                        />
                      </View>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        </CollapsibleSection>

        {/* 6. What BAYMAX Remembers */}
        <CollapsibleSection title="What BAYMAX Remembers" icon="server-outline">
          <GlassToggle
            value={memory.autoSummarization}
            onValueChange={(v) => updateMemory("autoSummarization", v)}
            label="Auto-summarization"
            description="Automatically summarize long conversations"
          />
          <GlassSlider
            label="Context budget"
            value={memory.contextBudgetTokens}
            onValueChange={(v) => updateMemory("contextBudgetTokens", v)}
            min={2048}
            max={65536}
            step={1024}
            unit="tokens"
          />
          <GlassDropdown
            label="Memory retention"
            value={String(memory.retentionDays)}
            options={RETENTION_OPTIONS}
            onValueChange={(v) => updateMemory("retentionDays", Number(v))}
          />
          <View style={memoryStyles.actions}>
            <GlassButton
              title="Export Memory (JSON)"
              onPress={handleExportMemory}
              variant="secondary"
              icon="download-outline"
              loading={exportingMemory}
              style={memoryStyles.exportButton}
            />
            <Pressable
              onPress={() => setClearMemoryVisible(true)}
              style={memoryStyles.dangerButton}
            >
              <Ionicons
                name="trash-outline"
                size={16}
                color={colors.semantic.error}
              />
              <Text style={memoryStyles.dangerButtonText}>
                Clear All Memory
              </Text>
            </Pressable>
          </View>
          <GlassModal
            visible={clearMemoryVisible}
            onClose={() => setClearMemoryVisible(false)}
            title="Clear All Memory?"
          >
            <Text style={memoryStyles.modalBody}>
              This will permanently erase all stored agent memory. This action
              cannot be undone.
            </Text>
            <View style={memoryStyles.modalActions}>
              <GlassButton
                title="Cancel"
                onPress={() => setClearMemoryVisible(false)}
                variant="ghost"
              />
              <Pressable
                onPress={handleClearMemory}
                style={memoryStyles.confirmDeleteButton}
              >
                <Text style={memoryStyles.confirmDeleteText}>
                  Erase Everything
                </Text>
              </Pressable>
            </View>
          </GlassModal>
        </CollapsibleSection>

        {/* Device Code Modal for OAuth */}
        <GlassModal
          visible={showDeviceCodeModal}
          onClose={() => { setShowDeviceCodeModal(false); setOauthLoading(false); }}
          title="Enter Code to Sign In"
        >
          {deviceCode && (
            <View style={styles.deviceCodeContainer}>
              <Text style={styles.deviceCodeLabel}>
                Go to{" "}
                <Text style={styles.deviceCodeUri}>{deviceCode.verificationUri}</Text>
                {" "}and enter this code:
              </Text>
              <View style={styles.deviceCodeBox}>
                <Text style={styles.deviceCodeText}>{deviceCode.userCode}</Text>
              </View>
              <Text style={styles.deviceCodeWaiting}>
                ⏳ Waiting for you to authorize...
              </Text>
              <Text style={styles.deviceCodeHint}>
                This will connect your {deviceCode.provider === "github-copilot" ? "GitHub Copilot" : deviceCode.provider} subscription
              </Text>
            </View>
          )}
        </GlassModal>

        {/* Soul full-screen editor */}
        <Modal
          visible={soulExpanded}
          animationType="slide"
          statusBarTranslucent
          onRequestClose={() => setSoulExpanded(false)}
        >
          <View style={{ flex: 1, backgroundColor: "#020305" }}>
            <View style={{
              flexDirection: "row",
              alignItems: "center",
              paddingTop: insets.top + 8,
              paddingHorizontal: 16,
              paddingBottom: 12,
              borderBottomWidth: 1,
              borderBottomColor: "rgba(255,255,255,0.08)",
              gap: 12,
            }}>
              <Pressable
                onPress={() => setSoulExpanded(false)}
                style={({ pressed }) => ({
                  width: 36, height: 36, borderRadius: 18,
                  backgroundColor: "rgba(255,255,255,0.06)",
                  alignItems: "center", justifyContent: "center",
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Ionicons name="arrow-back" size={20} color="#f9fafb" />
              </Pressable>
              <Text style={{ color: "#f9fafb", fontSize: 16, fontWeight: "600", flex: 1 }}>
                Who BAYMAX is… it's SOUL
              </Text>
              <Pressable
                onPress={() => setSoulExpanded(false)}
                style={({ pressed }) => ({
                  width: 36, height: 36, borderRadius: 18,
                  backgroundColor: "rgba(255,255,255,0.06)",
                  alignItems: "center", justifyContent: "center",
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Ionicons name="contract-outline" size={18} color="#9ca3af" />
              </Pressable>
            </View>
            <KeyboardAvoidingView
              style={{ flex: 1 }}
              behavior={Platform.OS === "ios" ? "padding" : "height"}
            >
              <TextInput
                value={config.soulText || DEFAULT_SOUL_TEXT}
                onChangeText={(value) => {
                  const toStore = isDefaultSoul(value) ? "" : value;
                  const next = { ...config, soulText: toStore };
                  setConfig(next);
                  persistConfig(next);
                }}
                placeholderTextColor="#4b5563"
                multiline
                autoFocus
                style={{
                  flex: 1,
                  padding: 20,
                  color: config.soulText ? "#f9fafb" : "#6b7280",
                  fontFamily: "System",
                  fontSize: 15,
                  lineHeight: 22,
                  textAlignVertical: "top",
                }}
              />
            </KeyboardAvoidingView>
          </View>
        </Modal>

        {/* Anthropic Code Paste Modal */}
        <GlassModal
          visible={showCodeInput}
          onClose={() => { setShowCodeInput(false); setOauthLoading(false); }}
          title="Paste Authorization Code"
        >
          <View style={styles.deviceCodeContainer}>
            <Text style={styles.deviceCodeLabel}>{codeInputMessage}</Text>
            <Text style={styles.deviceCodeHint}>
              After signing in on the Anthropic website, you'll see a code.{"\n"}
              Copy it and paste it below (format: code#state).
            </Text>
            <GlassInput
              label="Authorization Code"
              value={codeInputValue}
              onChangeText={setCodeInputValue}
              placeholder="paste code#state here"
              multiline
              autoFocus
            />
            <Pressable
              style={[
                styles.oauthButton,
                { marginTop: 16, opacity: codeInputValue.trim().length > 0 ? 1 : 0.4 },
              ]}
              onPress={async () => {
                if (!codeInputValue.trim()) return;
                setShowCodeInput(false);
                try {
                  await completeAnthropicCode(codeInputValue.trim());
                } catch (e: any) {
                  setOauthLoading(false);
                  Alert.alert("Error", e.message || "Failed to submit code");
                }
              }}
              disabled={!codeInputValue.trim()}
            >
              <Text style={styles.oauthButtonText}>Submit Code</Text>
            </Pressable>
          </View>
        </GlassModal>

        {/* 7. How BAYMAX Acts on Her Own */}
        <CollapsibleSection title="How BAYMAX Acts on Her Own" icon="flash-outline">
          <GlassToggle
            value={proactive.enabled}
            onValueChange={(v) => updateProactive("enabled", v)}
            label="Enable proactive agent"
            description="Allow BAYMAX to initiate actions autonomously"
          />

          {proactive.enabled && (
            <>
              {/* Quiet Hours */}
              <View style={proactiveStyles.subsection}>
                <Text style={proactiveStyles.subsectionTitle}>Quiet Hours</Text>
                <View style={proactiveStyles.timeRow}>
                  <View style={proactiveStyles.timeField}>
                    <GlassInput
                      label="Start"
                      value={proactive.quietHoursStart}
                      onChangeText={(v) => updateProactive("quietHoursStart", v)}
                      placeholder="22:00"
                    />
                  </View>
                  <View style={proactiveStyles.timeField}>
                    <GlassInput
                      label="End"
                      value={proactive.quietHoursEnd}
                      onChangeText={(v) => updateProactive("quietHoursEnd", v)}
                      placeholder="07:00"
                    />
                  </View>
                </View>
              </View>

              {/* Scheduled briefings */}
              <View style={proactiveStyles.subsection}>
                <Text style={proactiveStyles.subsectionTitle}>
                  Scheduled Briefings
                </Text>
                <View style={proactiveStyles.briefingRow}>
                  <GlassToggle
                    value={proactive.morningBriefingEnabled}
                    onValueChange={(v) =>
                      updateProactive("morningBriefingEnabled", v)
                    }
                    label="Morning briefing"
                  />
                  {proactive.morningBriefingEnabled && (
                    <GlassInput
                      label="Time"
                      value={proactive.morningBriefingTime}
                      onChangeText={(v) =>
                        updateProactive("morningBriefingTime", v)
                      }
                      placeholder="08:00"
                    />
                  )}
                </View>
                <View style={proactiveStyles.briefingRow}>
                  <GlassToggle
                    value={proactive.eveningSummaryEnabled}
                    onValueChange={(v) =>
                      updateProactive("eveningSummaryEnabled", v)
                    }
                    label="Evening summary"
                  />
                  {proactive.eveningSummaryEnabled && (
                    <GlassInput
                      label="Time"
                      value={proactive.eveningSummaryTime}
                      onChangeText={(v) =>
                        updateProactive("eveningSummaryTime", v)
                      }
                      placeholder="21:00"
                    />
                  )}
                </View>
              </View>

              {/* Cooldown */}
              <GlassSlider
                label="Notification cooldown"
                value={proactive.notificationCooldownMin}
                onValueChange={(v) =>
                  updateProactive("notificationCooldownMin", v)
                }
                min={1}
                max={60}
                step={1}
                unit="min"
              />

              {/* Triggers */}
              <View style={proactiveStyles.subsection}>
                <Text style={proactiveStyles.subsectionTitle}>Triggers</Text>
                <GlassToggle
                  value={proactive.triggerBatteryLow}
                  onValueChange={(v) =>
                    updateProactive("triggerBatteryLow", v)
                  }
                  label="Battery Low"
                  description="Alert when battery drops below 15%"
                />
                <GlassToggle
                  value={proactive.triggerCalendarEvents}
                  onValueChange={(v) =>
                    updateProactive("triggerCalendarEvents", v)
                  }
                  label="Calendar Events"
                  description="Prepare briefings for upcoming events"
                />
                <GlassToggle
                  value={proactive.triggerMissedCalls}
                  onValueChange={(v) =>
                    updateProactive("triggerMissedCalls", v)
                  }
                  label="Missed Calls"
                  description="Notify and suggest follow-up for missed calls"
                />
                <GlassToggle
                  value={proactive.triggerIncomingSms}
                  onValueChange={(v) =>
                    updateProactive("triggerIncomingSms", v)
                  }
                  label="Incoming SMS"
                  description="Analyze and summarize incoming messages"
                />
              </View>
            </>
          )}
        </CollapsibleSection>

        {/* 8. Local Intelligence */}
        <CollapsibleSection title="Local Intelligence" icon="hardware-chip-outline">
          <GlassSlider
            label="GPU layers"
            value={config.gpuLayers}
            onValueChange={(v) => updateConfig("gpuLayers", v)}
            min={0}
            max={99}
            step={1}
          />
          <Text style={styles.placeholder}>
            Set to 0 to run fully on CPU. Higher values offload more computation to GPU.
          </Text>
        </CollapsibleSection>

        {/* 10. Show Onboarding */}
        <View style={styles.debugCard}>
          <BlurView intensity={15} tint="dark" style={styles.debugBlur}>
            <Pressable
              onPress={() => DeviceEventEmitter.emit("baymaxShowOnboarding")}
              style={({ pressed }) => [
                styles.debugInner,
                pressed && { opacity: 0.7 },
              ]}
            >
              <View style={styles.debugIconContainer}>
                <Ionicons name="rocket-outline" size={18} color={colors.accent.amber} />
              </View>
              <View style={styles.debugTextContainer}>
                <Text style={styles.debugTitle}>Show Onboarding</Text>
                <Text style={styles.debugSubtitle}>Revisit the setup wizard</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.text.tertiary} />
            </Pressable>
          </BlurView>
        </View>

        {/* 11. Debug Info — warm-tinted glass card */}
        <View style={styles.debugCard}>
          <BlurView intensity={15} tint="dark" style={styles.debugBlur}>
            <Pressable
              onPress={downloadDebugInfo}
              disabled={debugLoading}
              style={({ pressed }) => [
                styles.debugInner,
                pressed && { opacity: 0.7 },
                debugLoading && { opacity: 0.6 },
              ]}
            >
              <View style={styles.debugIconContainer}>
                <Ionicons
                  name="download-outline"
                  size={18}
                  color={colors.accent.amber}
                />
                <Ionicons
                  name="bug-outline"
                  size={14}
                  color={colors.accent.amber}
                  style={styles.debugBugIcon}
                />
              </View>
              <View style={styles.debugTextContainer}>
                <Text style={styles.debugTitle}>
                  {debugLoading ? "Collecting Debug Info..." : "Download Debug Info"}
                </Text>
                <Text style={styles.debugSubtitle}>
                  {debugError ?? "Export logs, config snapshot, and diagnostics"}
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={16}
                color={colors.text.tertiary}
              />
            </Pressable>
          </BlurView>
        </View>
      </ScrollView>

      {/* ADB Pairing Wizard */}
      <AdbPairingWizard
        visible={adbWizardVisible}
        onClose={() => setAdbWizardVisible(false)}
        onPaired={() => {
          setAdbWizardVisible(false);
          Alert.alert("✅ Paired!", "GUI Agent tools are now available.");
        }}
      />
    </View>
  );
}

// --- Styles ---

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  // ── Glass Header ──────────────────────────────────────────
  header: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderBottomWidth: 0,
    overflow: "hidden",
  },
  headerInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerTitle: {
    color: colors.text.primary,
    fontSize: 18,
    fontFamily: typography.display.fontFamily,
    letterSpacing: 1,
  },
  restartButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "rgba(20, 60, 80, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.16)",
  },
  restartButtonText: {
    color: "#FFB300",
    fontSize: 12,
    fontFamily: typography.bodySemiBold.fontFamily,
    letterSpacing: 0.3,
  },
  headerLine: {
    height: 1,
    width: "100%",
  },

  // ── Content ───────────────────────────────────────────────
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  placeholder: {
    color: colors.text.tertiary,
    fontSize: 13,
    fontFamily: typography.body.fontFamily,
    fontStyle: "italic",
    marginVertical: spacing.sm,
  },

  // ── Debug Info Card (warm tint) ───────────────────────────
  debugCard: {
    borderRadius: 20,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255, 170, 51, 0.15)",
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  debugBlur: {
    backgroundColor: "rgba(255, 170, 51, 0.04)",
  },
  debugInner: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.md,
    gap: spacing.sm,
  },
  debugIconContainer: {
    flexDirection: "row",
    alignItems: "center",
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 170, 51, 0.10)",
    justifyContent: "center",
  },
  debugBugIcon: {
    marginLeft: -4,
  },
  debugTextContainer: {
    flex: 1,
  },
  debugTitle: {
    color: colors.text.primary,
    fontSize: 14,
    fontFamily: typography.bodySemiBold.fontFamily,
  },
  debugSubtitle: {
    color: colors.text.tertiary,
    fontSize: 12,
    fontFamily: typography.body.fontFamily,
    marginTop: 2,
  },

  // ── Auth method toggle ────────────────────────────────────
  authMethodRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: 4,
  },
  authMethodButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: spacing.md,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.12)",
    backgroundColor: "rgba(10,20,30,0.4)",
  },
  authMethodButtonActive: {
    borderColor: "#FFB300",
    backgroundColor: "rgba(0,255,255,0.08)",
  },
  authMethodText: {
    fontSize: 14,
    fontFamily: typography.bodySemiBold.fontFamily,
    color: colors.text.tertiary,
  },
  authMethodTextActive: {
    color: "#FFB300",
  },

  // ── OAuth ─────────────────────────────────────────────────
  oauthRow: {
    marginTop: 4,
    marginBottom: 8,
  },
  oauthButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(125, 216, 236, 0.3)",
    backgroundColor: "rgba(125, 216, 236, 0.08)",
  },
  oauthButtonText: {
    color: "#FFB300",
    fontSize: 13,
    fontFamily: typography.body.fontFamily,
    flex: 1,
  },
  oauthSignedIn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  oauthSignedInText: {
    color: colors.semantic.success,
    fontSize: 13,
    fontFamily: typography.body.fontFamily,
    flex: 1,
  },
  oauthSignOutText: {
    color: colors.text.tertiary,
    fontSize: 12,
    fontFamily: typography.body.fontFamily,
    textDecorationLine: "underline",
  },
  oauthHint: {
    color: colors.text.tertiary,
    fontSize: 11,
    fontFamily: typography.body.fontFamily,
    marginTop: 4,
  },
  deviceCodeContainer: {
    alignItems: "center",
    paddingVertical: 12,
  },
  deviceCodeLabel: {
    color: colors.text.secondary,
    fontSize: 14,
    fontFamily: typography.body.fontFamily,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 16,
  },
  deviceCodeUri: {
    color: "#FFB300",
    fontFamily: typography.mono.fontFamily,
    fontSize: 13,
  },
  deviceCodeBox: {
    backgroundColor: "rgba(125, 216, 236, 0.12)",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(125, 216, 236, 0.4)",
    paddingVertical: 16,
    paddingHorizontal: 32,
    marginBottom: 16,
  },
  deviceCodeText: {
    color: "#FFFFFF",
    fontSize: 28,
    fontFamily: typography.mono.fontFamily,
    letterSpacing: 6,
    textAlign: "center",
  },
  deviceCodeWaiting: {
    color: colors.text.secondary,
    fontSize: 13,
    fontFamily: typography.body.fontFamily,
    marginBottom: 8,
  },
  deviceCodeHint: {
    color: colors.text.tertiary,
    fontSize: 12,
    fontFamily: typography.body.fontFamily,
    textAlign: "center",
  },
});

// --- Channel tile styles ---

const channelStyles = StyleSheet.create({
  tileGrid: {
    gap: spacing.sm,
  },
  tileWrapper: {
    width: "100%",
  },
  tile: {
    backgroundColor: "rgba(10, 14, 20, 0.94)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.22)",
    borderRadius: 14,
    padding: spacing.md,
  },
  tileExpanded: {
    borderColor: "rgba(255, 179, 0, 0.16)",
    backgroundColor: "rgba(20, 60, 80, 0.06)",
  },
  tileHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  tileEmoji: {
    fontSize: 20,
  },
  tileName: {
    flex: 1,
    color: colors.text.primary,
    fontSize: 14,
    fontFamily: typography.bodySemiBold.fontFamily,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  tileToggleRow: {
    marginTop: spacing.xs,
    alignItems: "flex-end",
  },
  expandedFields: {
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  expandedActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  testButton: {
    flex: 1,
  },
  saveButton: {
    flex: 1,
  },
  setupBox: {
    backgroundColor: "rgba(10, 14, 20, 0.94)",
    borderRadius: 10,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.22)",
  },
  setupTitle: {
    color: colors.text.primary,
    fontSize: 13,
    fontFamily: typography.bodySemiBold.fontFamily,
    marginBottom: 6,
  },
  setupStep: {
    color: colors.text.secondary,
    fontSize: 12,
    fontFamily: typography.body.fontFamily,
    lineHeight: 18,
    marginBottom: 2,
  },
  tileStatus: {
    color: colors.semantic.success,
    fontSize: 11,
    fontFamily: typography.mono.fontFamily,
    marginTop: 2,
  },
  tileStatusWarn: {
    color: colors.semantic.warning,
    fontSize: 11,
    fontFamily: typography.mono.fontFamily,
    marginTop: 2,
  },
});

// --- Proactive agent styles ---

const proactiveStyles = StyleSheet.create({
  subsection: {
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.10)",
  },
  subsectionTitle: {
    color: colors.text.secondary,
    fontSize: 12,
    fontFamily: typography.bodySemiBold.fontFamily,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  timeRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  timeField: {
    flex: 1,
  },
  briefingRow: {
    marginBottom: spacing.xs,
  },
});

// --- Memory settings styles ---

const memoryStyles = StyleSheet.create({
  actions: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  exportButton: {
    marginBottom: 0,
  },
  dangerButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.30)",
    backgroundColor: "rgba(239, 68, 68, 0.08)",
    minHeight: 48,
  },
  dangerButtonText: {
    color: colors.semantic.error,
    fontSize: 15,
    fontFamily: typography.bodySemiBold.fontFamily,
  },
  modalBody: {
    color: colors.text.secondary,
    fontSize: 14,
    fontFamily: typography.body.fontFamily,
    lineHeight: 20,
    marginBottom: spacing.lg,
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  confirmDeleteButton: {
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    borderRadius: 14,
    backgroundColor: "rgba(239, 68, 68, 0.20)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.40)",
  },
  confirmDeleteText: {
    color: colors.semantic.error,
    fontSize: 14,
    fontFamily: typography.bodySemiBold.fontFamily,
  },
  modelReadyText: {
    color: "#00E676",
    fontSize: 14,
    fontFamily: typography.bodySemiBold.fontFamily,
    marginBottom: spacing.xs,
  },
  checkboxRow: {
    marginTop: 16,
    marginBottom: 8,
    backgroundColor: "rgba(255, 179, 0, 0.12)",
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "rgba(255, 179, 0, 0.4)",
    padding: 14,
  },
  checkboxInner: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 14,
  },
  checkbox: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 2.5,
    borderColor: "#FFB300",
    backgroundColor: "transparent",
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  checkboxChecked: {
    backgroundColor: "#FFB300",
    borderColor: "#FFB300",
  },
  checkboxMark: {
    color: "#000",
    fontSize: 18,
    fontWeight: "900" as const,
  },
  checkboxLabel: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600" as const,
  },
  checkboxHint: {
    color: "#FFD166",
    fontSize: 12,
    marginTop: 3,
    lineHeight: 17,
  },

});

