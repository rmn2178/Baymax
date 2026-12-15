jest.mock("../../native/localLlmServer", () => ({
  LOCAL_LLM_URL: "http://127.0.0.1:8888",
}));

import type { AgentRuntimeConfig, IntegrationsConfig } from "../../state/baymax";
import {
  buildAgentStartupConfig,
  isLiteRTModel,
  normalizeRuntimeConfigForStartup,
  requiresLocalLlamaServer,
  resolveLocalBackend,
  resolveProviderPriority,
} from "../providerResolution";

function runtimeConfig(overrides: Partial<AgentRuntimeConfig> = {}): AgentRuntimeConfig {
  return {
    provider: "local",
    model: "meta-llama/Llama-3.2-3B-Instruct",
    apiUrl: "",
    apiKey: "secret",
    authMode: "api_key",
    oauthAccessToken: "",
    oauthRefreshToken: "",
    oauthExpiresAtMs: 0,
    accountId: "",
    enterpriseUrl: "",
    temperature: 0.3,
    deepgramApiKey: "",
    sttApiKey: "",
    ttsApiKey: "",
    braveApiKey: "",
    platformUrl: "http://127.0.0.1:8000",
    localModelPath: "/models/local.bin",
    localToolCalling: false,
    thinkingMode: true,
    gpuLayers: 0,
    cpuThreads: 4,
    contextLength: 65536,
    maxGenTokens: 8192,
    voiceProvider: "android",
    ttsProvider: "android",
    whisperModel: "tiny",
    whisperModelPath: "",
    localSttModel: "",
    localSttModelPath: "",
    localTtsModel: "",
    localTtsModelPath: "",
    visionProvider: "",
    visionModel: "",
    visionApiKey: "",
    imageGenProvider: "",
    soulText: "",
    providerApiKeys: {},
    guiAgentEnabled: false,
    ...overrides,
  };
}

function integrationsConfig(overrides: Partial<IntegrationsConfig> = {}): IntegrationsConfig {
  return {
    telegramEnabled: false,
    telegramBotToken: "",
    telegramChatId: "",
    discordEnabled: false,
    discordBotToken: "",
    slackEnabled: false,
    slackBotToken: "",
    whatsappEnabled: false,
    whatsappAccessToken: "",
    composioEnabled: false,
    composioApiKey: "",
    googleEnabled: false,
    googleAccessToken: "",
    googleRefreshToken: "",
    googleScopes: "",
    ...overrides,
  };
}

describe("providerResolution (Baymax Offline-First Sovereign)", () => {
  it("detects LiteRT model ids via the 4-tier local catalog", () => {
    expect(isLiteRTModel("gemma-4-E2B-it")).toBe(true);
    expect(isLiteRTModel("gemma-4-E4B-it")).toBe(true);
    expect(isLiteRTModel("meta-llama/Llama-3.2-3B-Instruct")).toBe(false);
    expect(isLiteRTModel("Qwen/Qwen3-1.7B")).toBe(false);
  });

  it("prioritizes local backends over cloud providers in offline-first mode", () => {
    expect(resolveLocalBackend(runtimeConfig({ model: "gemma-4-E2B-it" }))).toBe("litert");
    expect(resolveLocalBackend(runtimeConfig({ model: "Qwen/Qwen3-1.7B" }))).toBe("llama_cpp");
    // In offline-first sovereign mode, cloud providers are intercepted to local llama_cpp
    expect(
      resolveLocalBackend(runtimeConfig({ provider: "openai", model: "gpt-4.1-mini" })),
    ).toBe("llama_cpp");
    // Only when offlineFirst is explicitly disabled can cloud providers bypass local routing
    expect(
      resolveLocalBackend(
        runtimeConfig({ provider: "openai", model: "gpt-4.1-mini" }),
        { offlineFirst: false },
      ),
    ).toBeNull();
  });

  it("never fails over to cloud APIs even when localModelPath is missing in offline-first mode", () => {
    const decision = resolveProviderPriority(
      runtimeConfig({ provider: "anthropic", model: "claude-3.5-sonnet", localModelPath: "" }),
      { offlineFirst: true },
    );

    expect(decision.offlineEnforced).toBe(true);
    expect(decision.cloudFailoverBlocked).toBe(true);
    expect(decision.resolvedProvider).toBe("local");
    expect(decision.resolvedLocalBackend).toBe("llama_cpp");
  });

  it("requires llama server only for local llama.cpp models with a path", () => {
    expect(
      requiresLocalLlamaServer(
        runtimeConfig({ model: "Qwen/Qwen3-1.7B", localModelPath: "/tmp/qwen.gguf" }),
      ),
    ).toBe(true);
    expect(
      requiresLocalLlamaServer(runtimeConfig({ model: "Qwen/Qwen3-1.7B", localModelPath: "" })),
    ).toBe(false);
    expect(
      requiresLocalLlamaServer(
        runtimeConfig({ model: "gemma-4-E2B-it", localModelPath: "/tmp/gemma.litertlm" }),
      ),
    ).toBe(false);
  });

  it("normalizes LiteRT startup without dropping localModelPath", () => {
    const normalized = normalizeRuntimeConfigForStartup(
      runtimeConfig({
        model: "gemma-4-E2B-it",
        localModelPath: "/tmp/gemma.litertlm",
        apiKey: "secret",
        apiUrl: "https://x",
      }),
    );

    expect(normalized.provider).toBe("litert");
    expect(normalized.model).toBe("gemma-4-E2B-it");
    expect(normalized.apiKey).toBe("");
    expect(normalized.apiUrl).toBe("");
    expect(normalized.localModelPath).toBe("/tmp/gemma.litertlm");
    expect(normalized.resolvedLocalBackend).toBe("litert");
  });

  it("normalizes llama.cpp startup through the local OpenAI shim", () => {
    const normalized = normalizeRuntimeConfigForStartup(
      runtimeConfig({
        model: "meta-llama/Llama-3.2-3B-Instruct",
        localModelPath: "/tmp/llama32.gguf",
        apiKey: "secret",
      }),
    );

    expect(normalized.provider).toBe("openai");
    expect(normalized.model).toBe("local");
    expect(normalized.apiKey).toBe("local");
    expect(normalized.apiUrl).toBe("http://127.0.0.1:8888/v1");
    expect(normalized.localModelPath).toBe("/tmp/llama32.gguf");
    expect(normalized.resolvedLocalBackend).toBe("llama_cpp");
  });

  it("builds startup config from normalized runtime config", () => {
    const startup = buildAgentStartupConfig(
      runtimeConfig({ model: "gemma-4-E2B-it", localModelPath: "/tmp/gemma.litertlm", apiKey: "" }),
      integrationsConfig({ telegramEnabled: true, telegramBotToken: "tg", telegramChatId: "123" }),
    );

    expect(startup.provider).toBe("litert");
    expect(startup.model).toBe("gemma-4-E2B-it");
    expect(startup.apiKey).toBe("");
    expect(startup.localModelPath).toBe("/tmp/gemma.litertlm");
    expect(startup.offlineEnforced).toBe(true);
    expect(startup.telegramToken).toBe("tg");
    expect(startup.telegramChatId).toBe("123");
  });
});
