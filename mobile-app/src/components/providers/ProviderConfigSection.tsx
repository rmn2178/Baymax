import React, { useEffect, useRef, useState, useCallback } from "react";
import { View, Text, Pressable, Switch, StyleSheet, Alert, ActivityIndicator, Linking } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";
import {
  GlassDropdown,
  GlassInput,
  GlassSlider,
  GlassButton,
  GlassModal,
} from "../glass";
import { type AgentRuntimeConfig } from "../../state/baymax";
import {
  getProviderHealth,
  getProviderModels,
  type ProviderModelInfo,
} from "../../native/baymaxConfig";
import {
  checkModelExists,
  downloadModel,
  getModelFileName,
  checkLiteRTModelExists,
  downloadLiteRTModel,
} from "../../native/modelDownloader";
import {
  DEFAULT_LOCAL_MODEL_ID,
  getLocalModelFileNames,
  getLocalModelOptions,
  isLiteRTModel,
} from "../../native/localModelCatalog";
import { resolvePickedModelPath } from "../../native/fileCopy";

const isLiteRTModelId = (id: string) => isLiteRTModel(id);
import { validateTextModel } from "../../native/modelValidator";
import {
  startAnthropicAuth,
  startOpenAIAuth,
  startCopilotAuth,
  startGeminiAuth,
  hasToken,
  getToken,
  clearToken,
  addAuthListeners,
  completeAnthropicCode,
  type DeviceCodeEvent,
  type PromptCodeEvent,
} from "../../native/oauth";

// ─── Constants ───────────────────────────────────────────────────

const LOCAL_KNOWN_MODELS = getLocalModelOptions();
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

// Fallback model suggestions per provider — used when API fetch fails or returns empty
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

// Map config provider IDs to OAuth provider IDs (matching pi-mono)
function providerToOAuthId(provider: string): string | null {
  switch (provider) {
    case "openai": return "openai";
    case "copilot": return "github-copilot";
    case "gemini": return "google-gemini-cli";
    case "anthropic": return "anthropic";
    default: return null;
  }
}

// ─── Props ───────────────────────────────────────────────────────

export interface ProviderConfigSectionProps {
  config: AgentRuntimeConfig;
  onChange: (updates: Partial<AgentRuntimeConfig>) => void;
}

// ─── Component ───────────────────────────────────────────────────

export function ProviderConfigSection({ config, onChange }: ProviderConfigSectionProps) {
  // OAuth state
  const [oauthStatus, setOauthStatus] = useState<Record<string, boolean>>({});
  const [oauthLoading, setOauthLoading] = useState(false);

  // Local model state
  const [localModelStatus, setLocalModelStatus] = useState<
    "idle" | "checking" | "not_downloaded" | "downloading" | "ready" | "validating" | "error"
  >("idle");
  const [localModelError, setLocalModelError] = useState<string | null>(null);
  const [localDownloadProgress, setLocalDownloadProgress] = useState(0);
  const localModelProbeRef = useRef(0);
  const localModelDownloadRef = useRef(false);

  // Provider models state
  const [providerModels, setProviderModels] = useState<ProviderModelInfo[]>([]);
  const [providerModelsLoading, setProviderModelsLoading] = useState(false);
  const [providerHealthy, setProviderHealthy] = useState<boolean | null>(null);
  const [providerProbeError, setProviderProbeError] = useState<string | null>(null);

  // Model fetch trigger (incremented after OAuth to re-fetch)
  const [modelFetchTrigger, setModelFetchTrigger] = useState(0);

  // Per-provider model cache — keyed by provider ID
  const [modelCache, setModelCache] = useState<Record<string, ProviderModelInfo[]>>({});

  // Stable refs to break effect dependency cycles
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  const configModelRef = useRef(config.model);
  useEffect(() => { configModelRef.current = config.model; }, [config.model]);

  // Providers that can work without an API key
  const NO_KEY_PROVIDERS = new Set(["local", "ollama", "lm-studio"]);

  // Device code modal (for GitHub Copilot OAuth)
  const [deviceCode, setDeviceCode] = useState<DeviceCodeEvent | null>(null);
  const [showDeviceCodeModal, setShowDeviceCodeModal] = useState(false);

  // Anthropic code-paste flow
  const [showCodeInput, setShowCodeInput] = useState(false);
  const [codeInputValue, setCodeInputValue] = useState("");
  const [codeInputMessage, setCodeInputMessage] = useState("");

  // ── Check OAuth status for current provider ──
  useEffect(() => {
    const providerOAuthId = providerToOAuthId(config.provider);
    if (providerOAuthId) {
      hasToken(providerOAuthId).then((has) =>
        setOauthStatus((prev) => ({ ...prev, [providerOAuthId]: has }))
      );
    }
  }, [config.provider]);

  // ── Listen for OAuth events (device codes etc.) ──
  useEffect(() => {
    const unsub = addAuthListeners({
      onDeviceCode: (event) => {
        if (event.userCode !== "...") {
          setDeviceCode(event);
          setShowDeviceCodeModal(true);
        }
      },
      onSuccess: async (provider) => {
        setOauthLoading(false);
        setShowDeviceCodeModal(false);
        setShowCodeInput(false);
        setDeviceCode(null);
        setOauthStatus((prev) => ({ ...prev, [provider]: true }));
        // Fetch the actual OAuth token from native storage and store in config
        try {
          const tokenInfo = await getToken(provider);
          if (tokenInfo?.accessToken) {
            onChange({ authMode: "oauth_token" as any, oauthAccessToken: tokenInfo.accessToken });
          }
        } catch (e) {
          console.warn("[ProviderConfigSection] Failed to fetch OAuth token after sign-in:", e);
          onChange({ authMode: "oauth_token" as any });
        }
        // Trigger model list re-fetch now that we have credentials
        setModelFetchTrigger((prev) => prev + 1);
        Alert.alert("✅ Signed In", `Successfully authenticated with ${provider}`);
      },
      onError: (provider, error) => {
        setOauthLoading(false);
        setShowDeviceCodeModal(false);
        setShowCodeInput(false);
        Alert.alert("Authentication Failed", error);
      },
      onPromptCode: (event: PromptCodeEvent) => {
        setCodeInputMessage(event.message);
        setCodeInputValue("");
        setShowCodeInput(true);
      },
    });
    return unsub;
  }, [onChange]);

  // ── Provider models fetch ──
  // Deps: only things that should actually trigger a new fetch.
  // config.model and onChange are intentionally excluded — they are read
  // via refs inside to avoid dependency-cycle re-fetches.
  useEffect(() => {
    if (config.provider === "local") {
      setProviderModels([]);
      setProviderHealthy(null);
      setProviderProbeError(null);
      setProviderModelsLoading(false);
      return;
    }

    // If provider needs a key and has none, skip fetch and say why
    const needsKey = !NO_KEY_PROVIDERS.has(config.provider);
    const hasCredentials = !!(config.apiKey?.trim() || config.oauthAccessToken?.trim());
    if (needsKey && !hasCredentials) {
      setProviderModels([]);
      setProviderHealthy(null);
      setProviderProbeError(null);
      setProviderModelsLoading(false);
      return;
    }

    let cancelled = false;
    setProviderModelsLoading(true);
    setProviderProbeError(null);

    const timer = setTimeout(() => {
      void (async () => {
        try {
          // Only pass a custom apiUrl for local-endpoint providers.
          // Cloud providers must use their backend-default URL; passing a stale
          // Ollama/LM-Studio URL here would make them return wrong models.
          const CUSTOM_URL_PROVIDERS = new Set(["ollama", "lm-studio"]);
          const probeConfig = {
            provider: config.provider,
            apiKey: config.apiKey,
            oauthAccessToken: config.oauthAccessToken,
            apiUrl: CUSTOM_URL_PROVIDERS.has(config.provider) ? config.apiUrl : "",
          };
          const [models, healthy] = await Promise.all([
            getProviderModels(probeConfig),
            getProviderHealth(probeConfig),
          ]);

          if (cancelled) return;

          const effectiveModels = models.length > 0
            ? models
            : (DEFAULT_CLOUD_MODELS[config.provider] || []).map((m) => ({ id: m.id, name: m.name }));

          setProviderModels(effectiveModels);
          setModelCache((prev) => ({ ...prev, [config.provider]: effectiveModels }));
          setProviderHealthy(healthy);

          // Auto-select first model only if current model is not in the list
          // (use ref to avoid adding config.model to deps which causes re-fetch loops)
          if (effectiveModels.length > 0 && !effectiveModels.some((m) => m.id === configModelRef.current)) {
            onChangeRef.current({ model: effectiveModels[0].id });
          }
        } catch (err) {
          if (cancelled) return;
          const fallback = (DEFAULT_CLOUD_MODELS[config.provider] || []).map((m) => ({ id: m.id, name: m.name }));
          if (fallback.length > 0) {
            setProviderModels(fallback);
            setModelCache((prev) => ({ ...prev, [config.provider]: fallback }));
            setProviderHealthy(false);
            if (!fallback.some((m) => m.id === configModelRef.current)) {
              onChangeRef.current({ model: fallback[0].id });
            }
          } else {
            setProviderModels([]);
            setProviderHealthy(false);
          }
          setProviderProbeError(err instanceof Error ? err.message : String(err));
        } finally {
          if (!cancelled) setProviderModelsLoading(false);
        }
      })();
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.apiKey, config.apiUrl, config.oauthAccessToken, config.provider, modelFetchTrigger]);

  // ── Local model probe ──
  useEffect(() => {
    if (config.provider !== "local") {
      setLocalModelStatus("idle");
      setLocalDownloadProgress(0);
      return;
    }

    let cancelled = false;
    const probeId = ++localModelProbeRef.current;

    (async () => {
      setLocalModelStatus("checking");
      setLocalModelError(null);
      try {
        // 0. LiteRT models: always verify via checkLiteRTModelExists. This is
        //    the ONLY source of truth for "is this exact model on disk?" — we
        //    must NOT short-circuit on a stale localModelPath (which might
        //    point at a different model that was downloaded earlier).
        const selectedId = config.model || "";
        if (isLiteRTModelId(selectedId)) {
          const { exists: litExists, path: litPath } = await checkLiteRTModelExists(selectedId);
          if (cancelled || localModelProbeRef.current !== probeId) return;
          if (litExists) {
            setLocalModelStatus("ready");
            setLocalModelError(null);
            setLocalDownloadProgress(100);
            if (litPath && config.localModelPath !== litPath) {
              onChange({ localModelPath: litPath });
            }
          } else {
            // Clear any stale path so the dropdown won't render a phantom
            // "📦 Custom file" row from a previous model.
            if (config.localModelPath) onChange({ localModelPath: "" });
            setLocalModelStatus("not_downloaded");
            setLocalDownloadProgress(0);
          }
          return;
        }

        // 1. If a custom localModelPath is set, verify the file exists and is valid
        if (config.localModelPath) {
          // Content URIs are valid — the system content resolver handles access
          if (config.localModelPath.startsWith("content://")) {
            if (!cancelled && localModelProbeRef.current === probeId) {
              setLocalModelStatus("ready");
              setLocalModelError(null);
              setLocalDownloadProgress(100);
            }
            return;
          }
          const { File: ExpoFile } = await import("expo-file-system");
          try {
            const f = new ExpoFile(config.localModelPath.startsWith("file://") ? config.localModelPath : `file://${config.localModelPath}`);
            if (f.exists) {
              if (cancelled || localModelProbeRef.current !== probeId) return;
              // LiteRT (.litertlm) files are not GGUFs — skip the llama.cpp validator.
              if (isLiteRTModelId(config.model || "") || config.localModelPath.endsWith(".litertlm")) {
                setLocalModelStatus("ready");
                setLocalModelError(null);
                setLocalDownloadProgress(100);
                return;
              }
              setLocalModelStatus("validating");
              const result = await validateTextModel(config.localModelPath);
              if (cancelled || localModelProbeRef.current !== probeId) return;
              if (result.valid) {
                setLocalModelStatus("ready");
                setLocalModelError(null);
                setLocalDownloadProgress(100);
              } else {
                setLocalModelStatus("error");
                setLocalModelError(result.error ?? "Invalid model file");
              }
              return;
            }
          } catch { /* fall through */ }

          // File doesn't exist — clear the stale path
          console.warn("[ProviderConfigSection] localModelPath no longer exists, clearing:", config.localModelPath);
          if (!cancelled && localModelProbeRef.current === probeId) {
            onChange({ localModelPath: "" });
          }
        }

        // 2. Check if the selected model exists in the download directory
        const selectedModelId = config.model || DEFAULT_LOCAL_MODEL_ID;
        const useLiteRT = isLiteRTModelId(selectedModelId);
        const { exists, path } = useLiteRT
          ? await checkLiteRTModelExists(selectedModelId)
          : await checkModelExists(selectedModelId);
        if (cancelled || localModelDownloadRef.current || localModelProbeRef.current !== probeId) return;

        if (exists) {
          // LiteRT models are not GGUFs — skip the llama.cpp validator and trust the file.
          if (useLiteRT) {
            setLocalModelStatus("ready");
            setLocalModelError(null);
            setLocalDownloadProgress(100);
            if (path && config.localModelPath !== path) {
              onChange({ localModelPath: path });
            }
            return;
          }
          setLocalModelStatus("validating");
          const result = await validateTextModel(path);
          if (cancelled || localModelProbeRef.current !== probeId) return;
          if (result.valid) {
            setLocalModelStatus("ready");
            setLocalModelError(null);
            setLocalDownloadProgress(100);
            if (path && config.localModelPath !== path) {
              onChange({ localModelPath: path });
            }
          } else {
            setLocalModelStatus("error");
            setLocalModelError(result.error ?? "Model validation failed");
          }
          return;
        }
      } catch {
        if (cancelled || localModelDownloadRef.current || localModelProbeRef.current !== probeId) return;
      }

      setLocalModelStatus("not_downloaded");
      setLocalDownloadProgress(0);
    })();

    return () => { cancelled = true; };
  }, [config.localModelPath, config.model, config.provider, onChange]);

  // ── Start OAuth ──
  const startOAuth = useCallback(async () => {
    const oauthId = providerToOAuthId(config.provider);
    if (!oauthId) return;
    setOauthLoading(true);
    try {
      if (oauthId === "anthropic") {
        await startAnthropicAuth();
      } else if (oauthId === "openai") {
        await startOpenAIAuth();
      } else if (oauthId === "github-copilot") {
        await startCopilotAuth();
      } else if (oauthId === "google-gemini-cli") {
        await startGeminiAuth();
      }
    } catch (e: any) {
      setOauthLoading(false);
      Alert.alert("Error", e.message || "OAuth failed");
    }
  }, [config.provider]);

  // ── Sign out ──
  const signOut = useCallback(async () => {
    const oauthId = providerToOAuthId(config.provider);
    if (!oauthId) return;
    await clearToken(oauthId);
    setOauthStatus((prev) => ({ ...prev, [oauthId]: false }));
    onChange({ authMode: "api_key" as any, oauthAccessToken: "" });
  }, [config.provider, onChange]);

  // ── Download local model ──
  const handleLocalModelDownload = useCallback(async () => {
    const modelId = config.model || DEFAULT_LOCAL_MODEL_ID;
    localModelProbeRef.current += 1;
    localModelDownloadRef.current = true;
    setLocalModelStatus("downloading");
    setLocalDownloadProgress(0);

    try {
      if (isLiteRTModelId(modelId)) {
        // LiteRT-LM (.litertlm) — different downloader, no GGUF validator.
        const modelPath = await downloadLiteRTModel(modelId, setLocalDownloadProgress);
        onChange({ localModelPath: modelPath });
        setLocalModelStatus("ready");
        setLocalModelError(null);
      } else {
        const modelPath = await downloadModel(modelId, setLocalDownloadProgress);
        setLocalModelStatus("validating");
        setLocalModelError(null);
        const result = await validateTextModel(modelPath);
        if (result.valid) {
          onChange({ localModelPath: modelPath });
          setLocalModelStatus("ready");
          setLocalModelError(null);
        } else {
          setLocalModelStatus("error");
          setLocalModelError(result.error ?? "Model validation failed after download");
        }
      }
    } catch (err) {
      console.warn("[ProviderConfigSection] local model download failed:", err);
      setLocalModelStatus("not_downloaded");
      setLocalDownloadProgress(0);
    } finally {
      localModelDownloadRef.current = false;
    }
  }, [config.model, onChange]);

  // ── Derived labels ──
  const providerStatusLabel =
    config.provider === "local"
      ? "On-device inference uses the downloaded local model."
      : providerModelsLoading
        ? "Checking provider health and fetching available models..."
        : providerProbeError
          ? `Provider probe failed: ${providerProbeError}`
          : providerHealthy === true
            ? providerModels.length > 0
              ? `${providerModels.length} models available from provider.`
              : "Provider connected. Enter a model manually if needed."
            : providerModels.length > 0
              ? "Fetched models, but provider health check did not fully pass."
              : "Provider unavailable or awaiting valid credentials.";

  const providerModelOptions = providerModels.map((model) => ({
    label: model.name,
    value: model.id,
  }));

  return (
    <>
      <GlassDropdown
        label="Provider"
        value={config.provider}
        options={PROVIDER_OPTIONS}
        onValueChange={(v) => {
          // Show cached models instantly; start loading if none cached
          const cached = modelCache[v as string];
          if (cached && cached.length > 0) {
            setProviderModels(cached);
            setProviderModelsLoading(false);
          } else {
            setProviderModels([]);
            // Show loading spinner immediately (effect will confirm later)
            setProviderModelsLoading(v !== "local");
          }
          setProviderHealthy(null);
          setProviderProbeError(null);
          // Check if new provider has OAuth token stored
          const newOAuthId = providerToOAuthId(v);
          const newProviderHasOAuth = newOAuthId ? oauthStatus[newOAuthId] : false;
          const isLocal = v === "local";
          // Save current api key under current provider, restore saved key for new provider
          const updatedKeys = { ...(config.providerApiKeys || {}), [config.provider]: config.apiKey };
          const restoredKey = updatedKeys[v as string] ?? "";
          onChange({
            provider: v as AgentRuntimeConfig["provider"],
            apiKey: restoredKey,
            providerApiKeys: updatedKeys,
            model: isLocal ? DEFAULT_LOCAL_MODEL_ID : "",
            // Clear apiUrl when leaving custom-URL providers (Ollama/LM-Studio).
            // Cloud providers must use their own default endpoints — passing the Ollama
            // URL here would cause model fetches to hit the local Ollama server instead.
            apiUrl: v === "ollama" ? (config.apiUrl || "http://10.0.2.2:11434")
              : v === "lm-studio" ? (config.apiUrl || "http://10.0.2.2:1234")
              : "",
            authMode: newProviderHasOAuth ? ("oauth_token" as any) : restoredKey ? ("api_key" as any) : "api_key" as any,
            // Local models: lower temperature, smaller generation budget
            ...(isLocal ? { temperature: 0.3, maxGenTokens: 2048 } : {}),
            // Cloud models: restore defaults if coming from local
            ...(!isLocal && config.provider === "local" ? { temperature: 0.1, maxGenTokens: 8192 } : {}),
          });
        }}
        testID="provider-dropdown"
      />

      {/* Auth method toggle — only for OAuth-capable providers */}
      {config.provider !== "local" && OAUTH_CAPABLE_PROVIDERS[config.provider] && (
        <View style={styles.authMethodRow}>
          <Pressable
            style={[styles.authMethodButton, config.authMode === "oauth_token" && styles.authMethodButtonActive]}
            onPress={() => onChange({ authMode: "oauth_token" as any })}
            testID="config-auth-subscription"
          >
            <Ionicons name="card-outline" size={16} color={config.authMode === "oauth_token" ? colors.accent.cyan : colors.text.tertiary} />
            <Text style={[styles.authMethodText, config.authMode === "oauth_token" && styles.authMethodTextActive]}>Subscription</Text>
          </Pressable>
          <Pressable
            style={[styles.authMethodButton, config.authMode === "api_key" && styles.authMethodButtonActive]}
            onPress={() => onChange({ authMode: "api_key" as any })}
            testID="config-auth-apikey"
          >
            <Ionicons name="key-outline" size={16} color={config.authMode === "api_key" ? colors.accent.cyan : colors.text.tertiary} />
            <Text style={[styles.authMethodText, config.authMode === "api_key" && styles.authMethodTextActive]}>API Billing</Text>
          </Pressable>
        </View>
      )}

      {/* API Key — shown for non-local, non-OAuth-capable providers, or when api_key mode is selected */}
      {config.provider !== "local" && (!OAUTH_CAPABLE_PROVIDERS[config.provider] || config.authMode === "api_key") && (
        <GlassInput
          label="API Key"
          value={config.apiKey}
          onChangeText={(v) => onChange({ apiKey: v, providerApiKeys: { ...(config.providerApiKeys || {}), [config.provider]: v } })}
          placeholder="sk-..."
          secureTextEntry
          testID="config-api-key-input"
        />
      )}

      {config.provider === "ollama" && (
        <GlassInput
          label="Ollama Server URL"
          value={config.apiUrl || "http://10.0.2.2:11434"}
          onChangeText={(v) => onChange({ apiUrl: v })}
          testID="config-ollama-url-input"
        />
      )}

      {/* OAuth sign-in — only visible when subscription mode is selected */}
      {config.provider !== "local" && OAUTH_CAPABLE_PROVIDERS[config.provider] && config.authMode === "oauth_token" && (
        <View style={styles.oauthRow}>
          {oauthStatus[providerToOAuthId(config.provider) || ""] ? (
            <View style={styles.oauthSignedIn}>
              <Ionicons name="checkmark-circle" size={16} color={colors.semantic.success} />
              <Text style={styles.oauthSignedInText}>Signed in via subscription</Text>
              <Pressable onPress={signOut} hitSlop={20} testID="oauth-sign-out">
                <Text style={styles.oauthSignOutText}>Sign out</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [
                styles.oauthButton,
                pressed && { opacity: 0.7 },
                oauthLoading && { opacity: 0.5 },
              ]}
              onPress={startOAuth}
              disabled={oauthLoading}
              testID="config-oauth-signin"
            >
              <Ionicons name="log-in-outline" size={16} color={colors.accent.cyan} />
              <Text style={styles.oauthButtonText}>
                {oauthLoading ? "Authenticating..." : OAUTH_CAPABLE_PROVIDERS[config.provider].label}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Local model section */}
      {config.provider === "local" ? (
        <>
          {/*
            Dropdown source of truth = config.model.
            CUSTOM_VALUE only appears when the user *browsed* a file that
            doesn't match any known model basename.
          */}
          <GlassDropdown
            label="Local model"
            value={(() => {
              const basename = config.localModelPath?.split("/").pop() ?? "";
              const knownBasenames = new Set<string>([
                ...LOCAL_KNOWN_MODELS
                  .filter((m) => !isLiteRTModelId(m.value))
                  .map((m) => getModelFileName(m.value)),
                ...getLocalModelFileNames().filter((name) => name.endsWith(".litertlm")),
              ]);
              const customBrowsed = !!config.localModelPath && !knownBasenames.has(basename);
              return customBrowsed ? CUSTOM_VALUE : (config.model || LOCAL_KNOWN_MODELS[0].value);
            })()}
            options={(() => {
              const basename = config.localModelPath?.split("/").pop() ?? "";
              const knownBasenames = new Set<string>([
                ...LOCAL_KNOWN_MODELS
                  .filter((m) => !isLiteRTModelId(m.value))
                  .map((m) => getModelFileName(m.value)),
                ...getLocalModelFileNames().filter((name) => name.endsWith(".litertlm")),
              ]);
              const customBrowsed = !!config.localModelPath && !knownBasenames.has(basename);
              return [
                { label: "📁  Browse storage for .gguf file…", value: BROWSE_VALUE },
                ...(customBrowsed
                  ? [{ label: `📦  ${basename || "Custom file"}`, value: CUSTOM_VALUE }]
                  : []),
                ...LOCAL_KNOWN_MODELS,
              ];
            })()}
            onValueChange={async (v) => {
              if (v === BROWSE_VALUE) {
                try {
                  const result = await DocumentPicker.getDocumentAsync({
                    type: "*/*",
                    copyToCacheDirectory: false,
                  });
                  if (!result.canceled && result.assets?.[0]) {
                    const asset = result.assets[0];
                    const fileName = asset.name || `model-${Date.now()}.gguf`;
                    try {
                      const realPath = await resolvePickedModelPath(asset.uri, fileName);
                      const cleanPath = realPath.replace(/^file:\/\//, "");
                      localModelProbeRef.current += 1;
                      setLocalModelStatus("validating");
                      setLocalModelError(null);
                      const vResult = await validateTextModel(cleanPath);
                      if (vResult.valid) {
                        onChange({ localModelPath: cleanPath });
                        setLocalModelStatus("ready");
                        setLocalModelError(null);
                      } else {
                        setLocalModelStatus("error");
                        setLocalModelError(vResult.error ?? "Invalid model file");
                      }
                    } catch (err) {
                      Alert.alert("Error", `Could not resolve model path: ${err}`);
                      setLocalModelStatus("not_downloaded");
                    }
                  }
                } catch {
                  Alert.alert("Error", "Could not open file picker");
                }
              } else if (v !== CUSTOM_VALUE) {
                onChange({ model: v, localModelPath: "" });
                setLocalModelStatus("idle");
              }
            }}
            testID="config-model-dropdown"
          />

          {/* Download button / progress for known models */}
          {!config.localModelPath && localModelStatus !== "ready" && localModelStatus !== "validating" && localModelStatus !== "error" && (
            localModelStatus === "downloading" ? (
              <View style={{ gap: 6, marginVertical: 4 }}>
                <Text style={{ color: colors.accent.cyan, fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }}>
                  Downloading… {localDownloadProgress}%
                </Text>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.accent.cyan, width: `${localDownloadProgress}%` }} />
                </View>
              </View>
            ) : (
              <GlassButton
                title={localModelStatus === "checking" ? "Checking…" : "Download selected model"}
                onPress={handleLocalModelDownload}
                variant="secondary"
                icon="download-outline"
                disabled={localModelStatus === "checking"}
              />
            )
          )}

          {localModelStatus === "validating" && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 4 }}>
              <ActivityIndicator size="small" color={colors.accent.cyan} />
              <Text style={{ color: colors.accent.cyan, fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }}>Validating model with inference…</Text>
            </View>
          )}

          {localModelStatus === "ready" && (
            <Text style={styles.modelReadyText} testID="local-model-ready">✓ Model ready</Text>
          )}

          {localModelStatus === "error" && localModelError && (
            <Text style={{ color: colors.semantic.error, fontSize: 13, fontFamily: typography.bodySemiBold.fontFamily }} testID="local-model-error">✗ {localModelError}</Text>
          )}

          {/* Tool calling toggle for local models */}
          <View
            testID="local-tool-calling-toggle"
            style={{ marginTop: 12, marginBottom: 4, borderRadius: 12, borderWidth: 1.5, borderColor: "rgba(255, 179, 0, 0.34)", backgroundColor: "rgba(26, 18, 6, 0.62)", padding: 14, flexDirection: "row", alignItems: "center", gap: 12 }}
          >
            <Switch
              testID="local-tool-calling-switch"
              value={config.localToolCalling ?? false}
              onValueChange={(v) => {
                onChange({ localToolCalling: v });
                // Hot-swap tool calling in running orchestrator immediately
                try {
                  const { NativeModules } = require("react-native");
                  NativeModules.BaymaxAgent?.setLocalToolCalling?.(v);
                } catch {}
              }}
              trackColor={{ false: "#0A0E14", true: "#FF8C00" }}
              thumbColor={config.localToolCalling ? "#FFB300" : "#7A6A4F"}
            />
            <View style={{ flex: 1 }}>
              <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "600" }}>Enable tool calling</Text>
              <Text style={{ color: "#E8D4A8", fontSize: 12, marginTop: 3, lineHeight: 17 }}>
                {config.localToolCalling
                  ? "✅ BM25 selects ~10 relevant tools per query. Minimal context overhead."
                  : "Tools disabled — faster responses, more context for conversation."}
              </Text>
            </View>
          </View>
        </>
      ) : providerModelOptions.length > 0 ? (
        <GlassDropdown
          label="Model"
          value={config.model}
          options={providerModelOptions}
          onValueChange={(v) => onChange({ model: v })}
          placeholder="Select model"
          testID="config-model-dropdown"
        />
      ) : providerModelsLoading ? (
        <View style={styles.modelStatusRow}>
          <ActivityIndicator size="small" color={colors.accent.cyan} />
          <Text style={styles.modelStatusText}>Loading models…</Text>
        </View>
      ) : !NO_KEY_PROVIDERS.has(config.provider) && !(config.apiKey?.trim() || config.oauthAccessToken?.trim()) ? (
        <Text style={styles.modelStatusText}>Enter an API key above to load available models.</Text>
      ) : providerProbeError ? (
        <Text style={[styles.modelStatusText, { color: colors.semantic.error }]}>
          Could not load models: {providerProbeError}
        </Text>
      ) : (
        <GlassInput
          label="Model"
          value={config.model}
          onChangeText={(v) => onChange({ model: v })}
          placeholder="e.g. openrouter/healer-alpha"
          testID="config-model-input"
        />
      )}

      <Text style={styles.placeholder}>{providerStatusLabel}</Text>

      <GlassSlider
        label="Temperature"
        value={config.temperature}
        onValueChange={(v) => onChange({ temperature: v })}
        min={0.0}
        max={2.0}
        step={0.1}
      />
      <GlassSlider
        label="Context window"
        value={config.contextLength ?? 65536}
        onValueChange={(v) => onChange({ contextLength: v })}
        min={4096}
        max={262144}
        step={4096}
        unit="tokens"
        testID="config-context-length-slider"
      />
      <GlassSlider
        label="Max generation tokens"
        value={config.maxGenTokens ?? 8192}
        onValueChange={(v) => onChange({ maxGenTokens: v })}
        min={256}
        max={16384}
        step={256}
        unit="tokens"
        testID="config-max-gen-tokens-slider"
      />

      {/* Daily budget — only for API-key-charged providers, not local or OAuth subscriptions */}
      {config.provider !== "local" && !oauthStatus[providerToOAuthId(config.provider) || ""] && config.apiKey?.trim() && (
        <GlassInput
          label="Daily budget"
          value="$5.00"
          onChangeText={() => {}}
          placeholder="$5.00/day"
        />
      )}

      {/* Device code modal (GitHub Copilot OAuth) */}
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
    </>
  );
}

// ─── Styles ──────────────────────────────────────────────────────

const styles = StyleSheet.create({
  placeholder: {
    color: colors.text.tertiary,
    fontSize: 13,
    fontFamily: typography.body.fontFamily,
    fontStyle: "italic",
    marginVertical: spacing.sm,
  },

  // Auth method toggle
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
    backgroundColor: "rgba(26, 18, 6, 0.46)",
  },
  authMethodButtonActive: {
    borderColor: colors.accent.cyan,
    backgroundColor: "rgba(255, 179, 0, 0.10)",
  },
  authMethodText: {
    fontSize: 14,
    fontFamily: typography.bodySemiBold.fontFamily,
    color: colors.text.tertiary,
  },
  authMethodTextActive: {
    color: colors.accent.cyan,
  },

  // OAuth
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
    borderColor: "rgba(255, 179, 0, 0.34)",
    backgroundColor: "rgba(255, 179, 0, 0.10)",
  },
  oauthButtonText: {
    color: colors.accent.cyan,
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

  // Model status row (loading / no-key / error)
  modelStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.sm,
    paddingVertical: spacing.sm,
  },
  modelStatusText: {
    color: colors.text.tertiary,
    fontSize: 13,
    fontFamily: typography.body.fontFamily,
    fontStyle: "italic",
    marginBottom: spacing.sm,
  },

  // Model ready
  modelReadyText: {
    color: "#7FFFB0",
    fontSize: 14,
    fontFamily: typography.bodySemiBold.fontFamily,
    marginBottom: spacing.xs,
  },

  // Device code modal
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
    color: colors.accent.cyan,
    fontFamily: typography.mono.fontFamily,
    fontSize: 13,
  },
  deviceCodeBox: {
    backgroundColor: "rgba(255, 179, 0, 0.14)",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.42)",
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
