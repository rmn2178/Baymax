import type { AgentRuntimeConfig, IntegrationsConfig } from "../state/baymax";
import { LOCAL_LLM_URL } from "../native/localLlmServer";
import {
  DEFAULT_LOCAL_MODEL_ID,
  isKnownLocalModelId,
  isLiteRTModel as isLiteRTModelCatalog,
} from "../native/localModelCatalog";
import { offlineSovereignGuard } from "./offlineVerifier";

export type ResolvedLocalBackend = "llama_cpp" | "litert" | null;
export type StartupProviderId = AgentRuntimeConfig["provider"] | "openai" | "litert";
export type ProviderResolutionOptions = {
  /** Defaults to offlineSovereignGuard.isOfflineEnforced() (true in Sovereign Offline Mode). */
  offlineFirst?: boolean;
};

export type NormalizedRuntimeConfig = Omit<AgentRuntimeConfig, "provider"> & {
  provider: StartupProviderId;
  resolvedLocalBackend: ResolvedLocalBackend;
  offlineEnforced: boolean;
  cloudFailoverBlocked: boolean;
};

export type ProviderPriorityDecision = {
  requestedProvider: AgentRuntimeConfig["provider"];
  resolvedProvider: StartupProviderId;
  resolvedLocalBackend: ResolvedLocalBackend;
  resolvedModel: string;
  offlineEnforced: boolean;
  cloudFailoverBlocked: boolean;
};

export function isLiteRTModel(modelId: string): boolean {
  return isLiteRTModelCatalog(modelId);
}

function isOfflineFirstActive(options?: ProviderResolutionOptions): boolean {
  if (typeof options?.offlineFirst === "boolean") {
    return options.offlineFirst;
  }
  return offlineSovereignGuard.isOfflineEnforced();
}

function pickLocalModelId(modelId: string): string {
  const trimmed = String(modelId || "").trim();
  if (trimmed && isKnownLocalModelId(trimmed)) {
    return trimmed;
  }
  return DEFAULT_LOCAL_MODEL_ID;
}

/**
 * Resolves the on-device backend (`litert` or `llama_cpp`).
 *
 * In Baymax's Offline-First Sovereign mode (default), local on-device providers
 * ALWAYS take top priority — cloud provider configurations are intercepted and
 * routed to the on-device LiteRT-LM or llama.cpp stack instead of failing over
 * to cloud APIs.
 */
export function resolveLocalBackend(
  config: Pick<AgentRuntimeConfig, "provider" | "model">,
  options?: ProviderResolutionOptions,
): ResolvedLocalBackend {
  const offlineFirst = isOfflineFirstActive(options);

  if (config.provider === "local" || offlineFirst) {
    const effectiveModel =
      config.provider === "local" ? config.model : pickLocalModelId(config.model);
    return isLiteRTModel(effectiveModel) ? "litert" : "llama_cpp";
  }

  return null;
}

export function requiresLocalLlamaServer(
  config: Pick<AgentRuntimeConfig, "provider" | "model" | "localModelPath">,
  options?: ProviderResolutionOptions,
): boolean {
  return resolveLocalBackend(config, options) === "llama_cpp" && !!config.localModelPath;
}

export function resolveProviderPriority(
  config: AgentRuntimeConfig,
  options?: ProviderResolutionOptions,
): ProviderPriorityDecision {
  const normalized = normalizeRuntimeConfigForStartup(config, options);
  return {
    requestedProvider: config.provider,
    resolvedProvider: normalized.provider,
    resolvedLocalBackend: normalized.resolvedLocalBackend,
    resolvedModel: normalized.model,
    offlineEnforced: normalized.offlineEnforced,
    cloudFailoverBlocked: normalized.cloudFailoverBlocked,
  };
}

export function normalizeRuntimeConfigForStartup(
  config: AgentRuntimeConfig,
  options?: ProviderResolutionOptions,
): NormalizedRuntimeConfig {
  const offlineFirst = isOfflineFirstActive(options);
  const backend = resolveLocalBackend(config, { offlineFirst });
  const cloudFailoverBlocked = offlineFirst && config.provider !== "local";

  if (backend === "litert") {
    const resolvedModel =
      config.provider === "local" ? config.model : pickLocalModelId(config.model);
    return {
      ...config,
      provider: "litert",
      model: resolvedModel,
      apiUrl: "",
      apiKey: "",
      resolvedLocalBackend: backend,
      offlineEnforced: offlineFirst,
      cloudFailoverBlocked,
    };
  }

  if (backend === "llama_cpp") {
    if (config.localModelPath) {
      return {
        ...config,
        provider: "openai",
        apiUrl: `${LOCAL_LLM_URL}/v1`,
        apiKey: "local",
        model: "local",
        resolvedLocalBackend: backend,
        offlineEnforced: offlineFirst,
        cloudFailoverBlocked,
      };
    }

    // Even if localModelPath is not downloaded yet, NEVER fail over to cloud APIs
    // when offline-first sovereign mode is active.
    if (offlineFirst) {
      return {
        ...config,
        provider: "local",
        model: pickLocalModelId(config.model),
        apiUrl: `${LOCAL_LLM_URL}/v1`,
        apiKey: "",
        resolvedLocalBackend: backend,
        offlineEnforced: true,
        cloudFailoverBlocked,
      };
    }
  }

  return {
    ...config,
    resolvedLocalBackend: backend,
    offlineEnforced: offlineFirst,
    cloudFailoverBlocked: false,
  };
}

export function buildAgentStartupConfig(
  runtime: AgentRuntimeConfig,
  integrations: IntegrationsConfig,
  options?: ProviderResolutionOptions,
): Record<string, any> {
  const runtimeApiKey = runtime.authMode === "oauth_token" ? "" : runtime.apiKey;
  const normalized = normalizeRuntimeConfigForStartup(
    {
      ...runtime,
      apiKey: runtimeApiKey,
    },
    options,
  );

  return {
    apiKey: normalized.apiKey,
    provider: normalized.provider,
    model: normalized.model,
    apiUrl: normalized.apiUrl,
    temperature: normalized.temperature,
    telegramToken: integrations.telegramEnabled ? integrations.telegramBotToken : "",
    telegramChatId: integrations.telegramEnabled ? integrations.telegramChatId : "",
    discordBotToken: integrations.discordEnabled ? integrations.discordBotToken : "",
    slackBotToken: integrations.slackEnabled ? integrations.slackBotToken : "",
    composioApiKey: integrations.composioEnabled ? integrations.composioApiKey : "",
    braveApiKey: normalized.offlineEnforced ? "" : normalized.braveApiKey || "",
    localModelPath: normalized.localModelPath || "",
    thinkingMode: normalized.thinkingMode ?? false,
    localToolCalling: normalized.localToolCalling ?? false,
    maxGenTokens: normalized.maxGenTokens ?? 8192,
    soulText: normalized.soulText || "",
    guiAgentEnabled: normalized.guiAgentEnabled ?? false,
    offlineEnforced: normalized.offlineEnforced,
    resolvedLocalBackend: normalized.resolvedLocalBackend,
  };
}
