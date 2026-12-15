import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, TextInput, View, Pressable, Modal, Switch } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { Text } from "../../../ui/primitives/Text";
import { theme } from "../../../ui/theme";
import { addActivity } from "../../state/activity";
import { fetchOpenRouterModels } from "../../api/baymax";
import { getProviderModels } from "../../native/baymaxConfig";
import {
  type AgentRuntimeConfig,
  type ProviderId,
} from "../../state/baymax";
import {
  getModelFileName,
  checkModelExists,
  downloadModel,
  checkLiteRTModelExists,
  downloadLiteRTModel,
} from "../../native/modelDownloader";
import {
  DEFAULT_LOCAL_MODEL_ID,
  LOCAL_MODEL_CATALOG,
  isLiteRTModel,
} from "../../native/localModelCatalog";
import { validateTextModel } from "../../native/modelValidator";
import {
  startOpenAIAuth,
  startAnthropicAuth,
  startGeminiAuth,
  startCopilotAuth,
  type OAuthToken,
} from "../../native/oauth";

// ─── Types ───────────────────────────────────────────────────────

export interface ProviderSelectorProps {
  config: AgentRuntimeConfig;
  onChange: (updates: Partial<AgentRuntimeConfig>) => void;
}

type ProviderPreset = {
  id: ProviderId;
  title: string;
  endpoint: string;
  model: string;
  supportsOauthToken: boolean;
  docsHint: string;
};

// ─── Provider & model data ───────────────────────────────────────

const MODELS_BY_PROVIDER: Record<ProviderId, string[]> = {
  local: LOCAL_MODEL_CATALOG.map((m) => m.id),
  ollama: ["gpt-oss:20b", "qwen2.5-coder:14b", "llama3.1:8b"],
  openrouter: [],
  openai: [],
  anthropic: [],
  gemini: [],
  copilot: [],
  mistral: [],
  deepseek: [],
  xai: [],
  groq: [],
  together: [],
  fireworks: [],
  perplexity: [],
  cohere: [],
  minimax: [],
  venice: [],
  moonshot: [],
  glm: [],
  qwen: [],
  "lm-studio": ["local-model"],
};

const PROVIDERS: ProviderPreset[] = [
  { id: "local", title: "100% Offline On-Device Sovereign Mode (Recommended)", endpoint: "", model: "Qwen/Qwen3.5-2B", supportsOauthToken: false, docsHint: "100% Offline On-Device Sovereign Mode — Airplane-Mode Offline Verified. Supports llama_cpp (Qwen GGUF) and litert (Google LiteRT-LM Gemma) backends automatically." },
  { id: "ollama", title: "Ollama (local)", endpoint: "http://10.0.2.2:11434", model: "gpt-oss:20b", supportsOauthToken: false, docsHint: "Local Ollama on host machine." },
  { id: "openrouter", title: "OpenRouter", endpoint: "https://openrouter.ai/api/v1", model: "openrouter/healer-alpha", supportsOauthToken: false, docsHint: "Use OpenRouter API key." },
  { id: "openai", title: "OpenAI", endpoint: "https://api.openai.com/v1", model: "gpt-4.1-mini", supportsOauthToken: true, docsHint: "API key or OAuth access token." },
  { id: "anthropic", title: "Anthropic", endpoint: "https://api.anthropic.com/v1", model: "claude-3-5-sonnet-latest", supportsOauthToken: true, docsHint: "Anthropic key or supported OAuth token." },
  { id: "gemini", title: "Google Gemini", endpoint: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-1.5-pro", supportsOauthToken: true, docsHint: "Gemini API key or OAuth token." },
  { id: "copilot", title: "GitHub Copilot", endpoint: "https://api.githubcopilot.com", model: "gpt-4o-mini", supportsOauthToken: true, docsHint: "Token for Copilot-enabled account." },
  { id: "mistral", title: "Mistral AI", endpoint: "https://api.mistral.ai/v1", model: "mistral-large-latest", supportsOauthToken: false, docsHint: "Mistral API key from console.mistral.ai." },
  { id: "deepseek", title: "DeepSeek", endpoint: "https://api.deepseek.com", model: "deepseek-chat", supportsOauthToken: false, docsHint: "DeepSeek API key from platform.deepseek.com." },
  { id: "xai", title: "xAI / Grok", endpoint: "https://api.x.ai", model: "grok-beta", supportsOauthToken: false, docsHint: "xAI API key from console.x.ai." },
  { id: "groq", title: "Groq", endpoint: "https://api.groq.com/openai", model: "llama-3.1-70b-versatile", supportsOauthToken: false, docsHint: "Groq API key from console.groq.com." },
  { id: "together", title: "Together AI", endpoint: "https://api.together.xyz", model: "meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo", supportsOauthToken: false, docsHint: "Together API key from api.together.ai." },
  { id: "fireworks", title: "Fireworks AI", endpoint: "https://api.fireworks.ai/inference/v1", model: "accounts/fireworks/models/llama-v3p1-70b-instruct", supportsOauthToken: false, docsHint: "Fireworks API key from fireworks.ai." },
  { id: "perplexity", title: "Perplexity", endpoint: "https://api.perplexity.ai", model: "llama-3.1-sonar-large-128k-online", supportsOauthToken: false, docsHint: "Perplexity API key from perplexity.ai/settings." },
  { id: "cohere", title: "Cohere", endpoint: "https://api.cohere.com/compatibility", model: "command-r-plus", supportsOauthToken: false, docsHint: "Cohere API key from dashboard.cohere.com." },
  { id: "minimax", title: "MiniMax", endpoint: "https://api.minimaxi.com/v1", model: "MiniMax-Text-01", supportsOauthToken: false, docsHint: "MiniMax API key from platform.minimaxi.com." },
  { id: "venice", title: "Venice AI", endpoint: "https://api.venice.ai", model: "llama-3.3-70b", supportsOauthToken: false, docsHint: "Venice API key from venice.ai." },
  { id: "moonshot", title: "Moonshot / Kimi", endpoint: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k", supportsOauthToken: false, docsHint: "Moonshot API key from platform.moonshot.cn." },
  { id: "glm", title: "GLM / Zhipu AI", endpoint: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4", supportsOauthToken: false, docsHint: "Zhipu AI API key from bigmodel.cn." },
  { id: "qwen", title: "Qwen / Dashscope", endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-max", supportsOauthToken: false, docsHint: "Alibaba Cloud API key from dashscope.aliyuncs.com." },
  { id: "lm-studio", title: "LM Studio (local)", endpoint: "http://10.0.2.2:1234/v1", model: "local-model", supportsOauthToken: false, docsHint: "LM Studio running locally on host machine." },
];

const OAUTH_CAPABLE_PROVIDERS: Record<string, { label: string; fn: () => Promise<OAuthToken | null> }> = {
  openai: { label: "Sign in with ChatGPT subscription", fn: startOpenAIAuth },
  anthropic: { label: "Sign in with Anthropic subscription", fn: startAnthropicAuth },
  gemini: { label: "Sign in with Google account", fn: startGeminiAuth },
  copilot: { label: "Sign in with GitHub Copilot", fn: startCopilotAuth },
};

// ─── Helpers ─────────────────────────────────────────────────────

function LabeledInput(props: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  secureTextEntry?: boolean;
  testID?: string;
  placeholder?: string;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text variant="label">{props.label}</Text>
      <TextInput
        testID={props.testID}
        value={props.value}
        onChangeText={props.onChangeText}
        secureTextEntry={props.secureTextEntry}
        placeholder={props.placeholder}
        placeholderTextColor={theme.colors.alpha.textPlaceholder}
        style={{
          minHeight: 56,
          borderRadius: theme.radii.lg,
          padding: theme.spacing.md,
          backgroundColor: theme.colors.surface.panel,
          borderWidth: 1,
          borderColor: theme.colors.stroke.subtle,
          color: theme.colors.base.text,
          fontFamily: theme.typography.body,
        }}
      />
    </View>
  );
}

// ─── Component ───────────────────────────────────────────────────

export function ProviderSelector({ config, onChange }: ProviderSelectorProps) {
  const [providerPickerOpen, setProviderPickerOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [openRouterModels, setOpenRouterModels] = useState<string[]>(MODELS_BY_PROVIDER.openrouter);
  const [openRouterLoading, setOpenRouterLoading] = useState(false);
  const [localModelStatus, setLocalModelStatus] = useState<"checking" | "not_downloaded" | "downloading" | "ready" | "validating" | "error">("checking");
  const [localModelError, setLocalModelError] = useState<string | null>(null);
  const [localDownloadProgress, setLocalDownloadProgress] = useState(0);
  const [litertStatus, setLitertStatus] = useState<"checking" | "not_downloaded" | "downloading" | "ready" | "error">("checking");
  const [litertProgress, setLitertProgress] = useState(0);
  const [litertError, setLitertError] = useState<string | null>(null);
  const [authMethod, setAuthMethod] = useState<"subscription" | "api_key">(
    config.authMode === "oauth_token" ? "subscription" : "api_key",
  );
  const [oauthLoading, setOauthLoading] = useState(false);

  // ── Derived ──
  const effectiveProvider = config.provider || "local";
  const selected = useMemo(() => PROVIDERS.find((p) => p.id === effectiveProvider) || PROVIDERS[0], [effectiveProvider]);
  const providerModels = useMemo(() => {
    if (openRouterModels.length > 0) return openRouterModels;
    return MODELS_BY_PROVIDER[config.provider] || [];
  }, [config.provider, openRouterModels]);
  const filteredModels = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return providerModels;
    return providerModels.filter((m) => m.toLowerCase().includes(query));
  }, [providerModels, modelSearch]);

  // ── Provider switch ──
  const onProvider = (provider: ProviderId) => {
    const preset = PROVIDERS.find((p) => p.id === provider) || PROVIDERS[0];
    const defaultModel = provider === "local"
      ? DEFAULT_LOCAL_MODEL_ID
      : (MODELS_BY_PROVIDER[provider]?.[0] || preset.model);
    const updatedKeys = { ...(config.providerApiKeys || {}), [config.provider]: config.apiKey };
    const restoredKey = updatedKeys[provider] ?? "";
    onChange({
      provider,
      apiUrl: preset.endpoint,
      model: defaultModel,
      authMode: "api_key",
      apiKey: restoredKey,
      providerApiKeys: updatedKeys,
    });
    void addActivity({ kind: "action", source: "settings", title: "Provider changed", detail: provider });
    setProviderPickerOpen(false);
    setAuthMethod("api_key");
  };

  const isLitertModel = (id: string) => isLiteRTModel(id);

  // ── Local model status ──
  useEffect(() => {
    if (config.provider !== "local") return;
    if (isLitertModel(config.model)) return; // handled by the litert effect below
    let cancelled = false;
    (async () => {
      setLocalModelStatus("checking");
      setLocalModelError(null);
      try {
        const { exists, path } = await checkModelExists(config.model);
        if (cancelled) return;
        if (exists) {
          if (path && config.localModelPath !== path) {
            onChange({ localModelPath: path });
          }
          const result = await validateTextModel(path);
          if (cancelled) return;
          if (result.valid) {
            setLocalModelStatus("ready");
            setLocalModelError(null);
          } else {
            setLocalModelStatus("error");
            setLocalModelError(result.error ?? "Model validation failed");
          }
        } else {
          setLocalModelStatus("not_downloaded");
        }
      } catch {
        if (!cancelled) setLocalModelStatus("not_downloaded");
      }
    })();
    return () => { cancelled = true; };
  }, [config.provider, config.model]);

  // ── LiteRT model status ──
  useEffect(() => {
    if (config.provider !== "local" || !isLitertModel(config.model)) return;
    let cancelled = false;
    (async () => {
      setLitertStatus("checking");
      setLitertError(null);
      try {
        const { exists } = await checkLiteRTModelExists(config.model);
        if (cancelled) return;
        setLitertStatus(exists ? "ready" : "not_downloaded");
      } catch {
        if (!cancelled) setLitertStatus("not_downloaded");
      }
    })();
    return () => { cancelled = true; };
  }, [config.provider, config.model]);

  const handleDownloadLiteRT = async () => {
    setLitertStatus("downloading");
    setLitertProgress(0);
    setLitertError(null);
    try {
      await downloadLiteRTModel(config.model, (p) => setLitertProgress(p));
      setLitertStatus("ready");
    } catch (error) {
      setLitertStatus("error");
      setLitertError(error instanceof Error ? error.message : String(error));
      void addActivity({ kind: "log", source: "settings", title: "LiteRT download failed", detail: error instanceof Error ? error.message : String(error) });
    }
  };

  // ── Fetch cloud models ──
  useEffect(() => {
    if (config.provider === "local" || config.provider === "lm-studio") return;
    let cancelled = false;
    setOpenRouterLoading(true);
    (async () => {
      try {
        const models = await getProviderModels({
          provider: config.provider,
          apiKey: config.apiKey || "",
          apiUrl: config.apiUrl || "",
        });
        if (!cancelled && models.length > 0) {
          setOpenRouterModels(models.map((m) => m.id));
        } else if (!cancelled) {
          if (config.provider === "openrouter") {
            const token = config.apiKey || config.oauthAccessToken;
            const orModels = await fetchOpenRouterModels(token);
            if (!cancelled && orModels.length > 0) setOpenRouterModels(orModels);
          }
        }
      } catch (error) {
        if (!cancelled) {
          if (config.provider === "openrouter") {
            try {
              const token = config.apiKey || config.oauthAccessToken;
              const orModels = await fetchOpenRouterModels(token);
              if (!cancelled && orModels.length > 0) setOpenRouterModels(orModels);
            } catch { /* ignore */ }
          }
          void addActivity({ kind: "log", source: "settings", title: "Model list sync failed", detail: error instanceof Error ? error.message : "Unknown error" });
        }
      } finally {
        if (!cancelled) setOpenRouterLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [config.provider, config.apiKey, config.oauthAccessToken]);

  // ── Download local model ──
  const handleDownloadModel = async () => {
    setLocalModelStatus("downloading");
    setLocalDownloadProgress(0);
    setLocalModelError(null);
    try {
      const path = await downloadModel(config.model, (progress) => {
        setLocalDownloadProgress(progress);
      });
      onChange({ localModelPath: path });
      setLocalModelStatus("validating");
      const result = await validateTextModel(path);
      if (result.valid) {
        setLocalModelStatus("ready");
      } else {
        setLocalModelStatus("error");
        setLocalModelError(result.error ?? "Model validation failed after download");
      }
    } catch (error) {
      setLocalModelStatus("not_downloaded");
      void addActivity({ kind: "log", source: "settings", title: "Model download failed", detail: error instanceof Error ? error.message : String(error) });
    }
  };

  // ── OAuth sign-in ──
  const handleOAuth = async () => {
    const meta = OAUTH_CAPABLE_PROVIDERS[config.provider];
    if (!meta) return;
    setOauthLoading(true);
    try {
      const token = await meta.fn();
      if (token) {
        onChange({
          oauthAccessToken: token.accessToken,
          oauthRefreshToken: "",
          oauthExpiresAtMs: token.expiresAt || 0,
          authMode: "oauth_token",
        });
      }
    } catch {
      // OAuth failure is non-fatal; user can retry
    } finally {
      setOauthLoading(false);
    }
  };

  const oauthMeta = OAUTH_CAPABLE_PROVIDERS[config.provider];
  const hasOAuth = !!oauthMeta;

  return (
    <>
      <Text variant="title">Provider</Text>
      <Text variant="muted">Dropdown list - tap to choose provider.</Text>

      {/* Provider dropdown */}
      <Pressable
        testID="provider-dropdown"
        onPress={() => setProviderPickerOpen(true)}
        style={{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.stroke.subtle, backgroundColor: theme.colors.surface.panel }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text variant="bodyMedium" style={{ flex: 1 }}>{selected.title}</Text>
          <Ionicons name="chevron-down" size={18} color="#FFB300" />
        </View>
      </Pressable>

      {/* Airplane-Mode Offline Verified Sovereign Badge */}
      {selected.id === "local" ? (
        <View
          testID="provider-airplane-mode-verified-badge"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingVertical: 8,
            paddingHorizontal: 12,
            borderRadius: theme.radii.lg,
            backgroundColor: "rgba(26, 18, 6, 0.46)",
            borderWidth: 1,
            borderColor: "rgba(255, 179, 0, 0.34)",
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
            <Ionicons name="airplane-outline" size={15} color="#00E5FF" />
            <Ionicons name="shield-checkmark" size={15} color="#FFB300" />
            <Text variant="label" style={{ color: "#FFD166" }}>
              Airplane-Mode Offline Verified • llama_cpp / litert
            </Text>
          </View>
          <Text variant="muted" style={{ color: "#00E5FF", fontSize: 11 }}>SOVEREIGN</Text>
        </View>
      ) : (
        <Pressable
          onPress={() => onProvider("local")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingVertical: 8,
            paddingHorizontal: 12,
            borderRadius: theme.radii.lg,
            backgroundColor: "rgba(26, 18, 6, 0.46)",
            borderWidth: 1,
            borderColor: "rgba(255, 179, 0, 0.34)",
          }}
        >
          <Ionicons name="airplane-outline" size={14} color="#FFB300" />
          <Text variant="muted" style={{ color: "#FFD166", flex: 1 }}>
            Switch to 100% Offline On-Device Sovereign Mode (Recommended)
          </Text>
        </Pressable>
      )}

      {/* Model dropdown */}
      <Pressable
        testID="model-dropdown"
        onPress={() => setModelPickerOpen(true)}
        style={{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: theme.radii.lg, borderWidth: 1, borderColor: theme.colors.stroke.subtle, backgroundColor: theme.colors.surface.panel }}
      >
        <Text variant="label">Model</Text>
        <Text variant="muted" style={{ marginTop: 4 }}>Searchable dropdown list</Text>
        <Text variant="bodyMedium" style={{ marginTop: 6 }}>{config.model}</Text>
        <View style={{ position: "absolute", right: 12, top: 12 }}>
          <Ionicons name="chevron-down" size={18} color={theme.colors.base.textMuted} />
        </View>
      </Pressable>

      {/* Auth method toggle — only for OAuth-capable providers */}
      {config.provider !== "local" && hasOAuth && (
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          <Pressable
            testID="auth-method-subscription"
            onPress={() => setAuthMethod("subscription")}
            style={{
              flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
              gap: theme.spacing.xs, paddingVertical: 12, paddingHorizontal: theme.spacing.md,
              borderRadius: theme.radii.lg, borderWidth: 1,
              borderColor: authMethod === "subscription" ? theme.colors.base.primary : theme.colors.stroke.subtle,
              backgroundColor: authMethod === "subscription" ? theme.colors.alpha.userBubbleBg : theme.colors.surface.panel,
            }}
          >
            <Ionicons name="card-outline" size={16} color={authMethod === "subscription" ? theme.colors.base.primary : theme.colors.base.textMuted} />
            <Text variant="bodyMedium" style={authMethod === "subscription" ? { color: theme.colors.base.primary } : undefined}>Subscription</Text>
          </Pressable>
          <Pressable
            testID="auth-method-apikey"
            onPress={() => setAuthMethod("api_key")}
            style={{
              flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
              gap: theme.spacing.xs, paddingVertical: 12, paddingHorizontal: theme.spacing.md,
              borderRadius: theme.radii.lg, borderWidth: 1,
              borderColor: authMethod === "api_key" ? theme.colors.base.primary : theme.colors.stroke.subtle,
              backgroundColor: authMethod === "api_key" ? theme.colors.alpha.userBubbleBg : theme.colors.surface.panel,
            }}
          >
            <Ionicons name="key-outline" size={16} color={authMethod === "api_key" ? theme.colors.base.primary : theme.colors.base.textMuted} />
            <Text variant="bodyMedium" style={authMethod === "api_key" ? { color: theme.colors.base.primary } : undefined}>API Billing</Text>
          </Pressable>
        </View>
      )}

      {/* OAuth sign-in — subscription mode */}
      {config.provider !== "local" && hasOAuth && authMethod === "subscription" && (
        <View style={{ gap: theme.spacing.xs }}>
          {config.authMode === "oauth_token" && config.oauthAccessToken ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.xs }}>
              <Ionicons name="checkmark-circle" size={16} color="#22C55E" />
              <Text variant="bodyMedium" style={{ color: "#22C55E" }}>Signed in via subscription</Text>
            </View>
          ) : (
            <Pressable
              testID="oauth-signin"
              onPress={handleOAuth}
              disabled={oauthLoading}
              style={{
                flexDirection: "row", alignItems: "center", gap: theme.spacing.xs,
                paddingVertical: 12, paddingHorizontal: theme.spacing.md,
                borderRadius: theme.radii.lg, borderWidth: 1,
                borderColor: theme.colors.base.primary,
                backgroundColor: theme.colors.surface.panel,
                opacity: oauthLoading ? 0.5 : 1,
              }}
            >
              <Ionicons name="log-in-outline" size={16} color={theme.colors.base.primary} />
              <Text variant="bodyMedium" style={{ color: theme.colors.base.primary }}>
                {oauthLoading ? "Authenticating..." : oauthMeta.label}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* API key & endpoint — cloud providers, api_key mode or non-OAuth */}
      {config.provider !== "local" && (!hasOAuth || authMethod === "api_key") && (
        <>
          <LabeledInput
            testID="settings-endpoint"
            label="Endpoint"
            value={config.apiUrl}
            onChangeText={(value) => onChange({ apiUrl: value })}
          />
          <LabeledInput
            testID="settings-api-key"
            label={config.provider === "openrouter" ? "OpenRouter API key" : "API key"}
            placeholder="Enter API key"
            value={config.apiKey}
            onChangeText={(value) => onChange({ apiKey: value, authMode: "api_key" })}
            secureTextEntry
          />
        </>
      )}

      {/* Local model management — llama.cpp / GGUF backend */}
      {config.provider === "local" && !isLitertModel(config.model) && (
        <View style={{ gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface.panel, borderWidth: 1, borderColor: theme.colors.stroke.subtle }}>
          <Text variant="label">On-Device Model</Text>
          <Text variant="bodyMedium">Model: {getModelFileName(config.model)}</Text>
          <Text variant="muted" style={localModelStatus === "ready" ? { color: "#22C55E" } : localModelStatus === "error" ? { color: "#FF3B30" } : undefined}>
            {localModelStatus === "checking" ? "Checking model status..." :
             localModelStatus === "validating" ? "Validating model with inference…" :
             localModelStatus === "not_downloaded" ? "Not downloaded" :
             localModelStatus === "downloading" ? `Downloading ${Math.round(localDownloadProgress)}%` :
             localModelStatus === "error" ? `✗ ${localModelError || "Validation failed"}` :
             localModelStatus === "ready" ? "✓ Model ready" :
             "Ready"}
          </Text>
          {localModelStatus === "not_downloaded" && (
            <Pressable
              onPress={handleDownloadModel}
              style={{ paddingVertical: 12, borderRadius: theme.radii.lg, alignItems: "center", backgroundColor: theme.colors.base.primary }}
            >
              <Text variant="bodyMedium" style={{ color: "#fff" }}>Download Model</Text>
            </Pressable>
          )}
          {localModelStatus === "downloading" && (
            <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.colors.stroke.subtle }}>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.colors.base.primary, width: `${localDownloadProgress}%` as any }} />
            </View>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: theme.spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Text variant="label">Thinking Mode</Text>
              <Text variant="muted">Model reasons step-by-step before answering. Better quality, slower.</Text>
            </View>
            <Switch
              testID="thinking-mode-toggle"
              value={config.thinkingMode}
              onValueChange={(value) => onChange({ thinkingMode: value })}
              trackColor={{ false: theme.colors.stroke.subtle, true: theme.colors.base.primary }}
            />
          </View>
        </View>
      )}

      {/* LiteRT-LM (on-device Gemma) management */}
      {config.provider === "local" && isLitertModel(config.model) && (
        <View style={{ gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface.panel, borderWidth: 1, borderColor: theme.colors.stroke.subtle }}>
          <Text variant="label">On-Device Gemma (LiteRT-LM)</Text>
          <Text variant="bodyMedium">Model: {config.model}</Text>
          <Text variant="muted" style={litertStatus === "ready" ? { color: "#22C55E" } : litertStatus === "error" ? { color: "#FF3B30" } : undefined}>
            {litertStatus === "checking" ? "Checking model status..." :
             litertStatus === "not_downloaded" ? "Not downloaded" :
             litertStatus === "downloading" ? `Downloading ${Math.round(litertProgress)}%` :
             litertStatus === "error" ? `✗ ${litertError || "Download failed"}` :
             "✓ Model ready"}
          </Text>
          {(litertStatus === "not_downloaded" || litertStatus === "error") && (
            <Pressable
              onPress={handleDownloadLiteRT}
              style={{ paddingVertical: 12, borderRadius: theme.radii.lg, alignItems: "center", backgroundColor: theme.colors.base.primary }}
            >
              <Text variant="bodyMedium" style={{ color: "#fff" }}>
                Download Model (~{LOCAL_MODEL_CATALOG.find((m) => m.id === config.model)?.sizeMB ?? "?"} MB)
              </Text>
            </Pressable>
          )}
          {litertStatus === "downloading" && (
            <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.colors.stroke.subtle }}>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.colors.base.primary, width: `${litertProgress}%` as any }} />
            </View>
          )}
          <Text variant="muted">On-device. First load takes ~10s. GPU/NPU not yet selectable.</Text>
        </View>
      )}

      {/* OAuth fields for supportsOauthToken providers (manual token entry) */}
      {selected.supportsOauthToken && authMethod === "api_key" && (
        <>
          <LabeledInput testID="settings-oauth-access-token" label="OAuth access token (optional)" value={config.oauthAccessToken} onChangeText={(value) => onChange({ oauthAccessToken: value, authMode: value.trim() ? "oauth_token" : "api_key" })} secureTextEntry />
          <LabeledInput label="OAuth refresh token (optional)" value={config.oauthRefreshToken} onChangeText={(value) => onChange({ oauthRefreshToken: value })} secureTextEntry />
          <LabeledInput label="OAuth expires at (epoch ms)" value={String(config.oauthExpiresAtMs || "")} onChangeText={(value) => onChange({ oauthExpiresAtMs: Number(value) || 0 })} />
          {config.provider === "openai" && <LabeledInput label="Account id (optional)" value={config.accountId} onChangeText={(value) => onChange({ accountId: value })} />}
          {config.provider === "copilot" && <LabeledInput label="Enterprise URL (optional)" value={config.enterpriseUrl} onChangeText={(value) => onChange({ enterpriseUrl: value })} />}
        </>
      )}

      {/* Model catalog status */}
      {config.provider !== "local" && config.provider !== "ollama" && config.provider !== "lm-studio" && (
        <Text variant="muted">
          {openRouterLoading ? "Fetching models from provider..." : openRouterModels.length > 0 ? `Model catalog loaded: ${openRouterModels.length} models` : "Enter API key to load models"}
        </Text>
      )}

      <Text variant="muted">{selected.docsHint}</Text>

      {/* ── Provider picker modal ── */}
      <Modal animationType="slide" transparent visible={providerPickerOpen} onRequestClose={() => setProviderPickerOpen(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: theme.colors.alpha.scrim }}>
          <View style={{ maxHeight: "70%", padding: theme.spacing.lg, borderTopLeftRadius: theme.radii.xl, borderTopRightRadius: theme.radii.xl, backgroundColor: theme.colors.base.background, gap: theme.spacing.sm }}>
            <Text variant="title">Select provider</Text>
            <ScrollView contentContainerStyle={{ gap: theme.spacing.sm }}>
              {PROVIDERS.map((provider) => (
                <Pressable
                  key={provider.id}
                  testID={`provider-option-${provider.id}`}
                  onPress={() => onProvider(provider.id)}
                  style={{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: theme.radii.lg, borderWidth: 1, borderColor: config.provider === provider.id ? theme.colors.base.primary : theme.colors.stroke.subtle, backgroundColor: config.provider === provider.id ? theme.colors.alpha.userBubbleBg : theme.colors.surface.panel }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Text variant="bodyMedium" style={{ flex: 1 }}>{provider.title}</Text>
                    {provider.id === "local" && (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: "rgba(26, 18, 6, 0.46)", borderWidth: 1, borderColor: "rgba(255, 179, 0, 0.34)" }}>
                        <Ionicons name="airplane-outline" size={12} color="#00E5FF" />
                        <Text variant="muted" style={{ color: "#FFD166", fontSize: 10 }}>Offline Verified</Text>
                      </View>
                    )}
                  </View>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={() => setProviderPickerOpen(false)} style={{ paddingVertical: 12, borderRadius: theme.radii.lg, alignItems: "center", backgroundColor: theme.colors.surface.panel }}>
              <Text variant="bodyMedium">Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Model picker modal ── */}
      <Modal animationType="slide" transparent visible={modelPickerOpen} onRequestClose={() => setModelPickerOpen(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: theme.colors.alpha.scrim }}>
          <View style={{ maxHeight: "80%", padding: theme.spacing.lg, borderTopLeftRadius: theme.radii.xl, borderTopRightRadius: theme.radii.xl, backgroundColor: theme.colors.base.background, gap: theme.spacing.sm }}>
            <Text variant="title">Select model</Text>
            <TextInput
              testID="model-search-input"
              value={modelSearch}
              onChangeText={setModelSearch}
              placeholder="Search models"
              placeholderTextColor={theme.colors.alpha.textPlaceholder}
              style={{ borderRadius: theme.radii.lg, padding: theme.spacing.md, backgroundColor: theme.colors.surface.panel, borderWidth: 1, borderColor: theme.colors.stroke.subtle, color: theme.colors.base.text, fontFamily: theme.typography.body }}
            />
            <ScrollView contentContainerStyle={{ gap: theme.spacing.sm }}>
              {filteredModels.map((modelName) => (
                <Pressable
                  key={modelName}
                  testID={`model-option-${modelName.replace(/[^a-zA-Z0-9]/g, "-")}`}
                  onPress={() => { onChange({ model: modelName }); setModelPickerOpen(false); }}
                  style={{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: theme.radii.lg, borderWidth: 1, borderColor: config.model === modelName ? theme.colors.base.secondary : theme.colors.stroke.subtle, backgroundColor: config.model === modelName ? theme.colors.surface.glass : theme.colors.surface.panel }}
                >
                  <Text variant="bodyMedium">{modelName}</Text>
                </Pressable>
              ))}
              {filteredModels.length === 0 && <Text variant="muted">No matches</Text>}
            </ScrollView>
            <Pressable onPress={() => setModelPickerOpen(false)} style={{ paddingVertical: 12, borderRadius: theme.radii.lg, alignItems: "center", backgroundColor: theme.colors.surface.panel }}>
              <Text variant="bodyMedium">Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}
