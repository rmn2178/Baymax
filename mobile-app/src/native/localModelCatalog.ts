export type LocalModelBackend = "llama_cpp" | "litert" | "onnx";

export type BaymaxModelTier =
  | "resident_spine"
  | "daytime_executor"
  | "emotional_companion"
  | "rem_graph_thinker";

export type BaymaxTierLevel = 0 | 1 | 2 | 3;

export type BaymaxTierSpec = {
  tier: BaymaxModelTier;
  level: BaymaxTierLevel;
  title: string;
  subtitle: string;
  targetRamMB: number;
  alwaysResident: boolean;
  nightBypassChargingOnly: boolean;
};

export type LocalModelCatalogEntry = {
  id: string;
  label: string;
  backend: LocalModelBackend;
  tier: BaymaxModelTier;
  tierLevel: BaymaxTierLevel;
  quantization: string;
  downloadUrl: string;
  fileName: string;
  sizeMB: number;
  ramFootprintMB: number;
  capabilities: string[];
  recommended?: boolean;
  alwaysResident?: boolean;
  nightBypassChargingOnly?: boolean;
};

export const BAYMAX_TIER_SPECS: Record<BaymaxModelTier, BaymaxTierSpec> = {
  resident_spine: {
    tier: "resident_spine",
    level: 0,
    title: "Tier 0 · Resident Spine",
    subtitle: "Silero VAD + multilingual-e5-small INT8 (~150 MB always-on)",
    targetRamMB: 150,
    alwaysResident: true,
    nightBypassChargingOnly: false,
  },
  daytime_executor: {
    tier: "daytime_executor",
    level: 1,
    title: "Tier 1 · Daytime Executor",
    subtitle: "Fast on-device tool calling & daily reasoning (1.1–2.0 GB)",
    targetRamMB: 2048,
    alwaysResident: false,
    nightBypassChargingOnly: false,
  },
  emotional_companion: {
    tier: "emotional_companion",
    level: 2,
    title: "Tier 2 · Emotional Companion",
    subtitle: "Nuanced empathy, Indic code-switching & deep dialogue (2.7–2.9 GB)",
    targetRamMB: 2900,
    alwaysResident: false,
    nightBypassChargingOnly: false,
  },
  rem_graph_thinker: {
    tier: "rem_graph_thinker",
    level: 3,
    title: "Tier 3 · REM Graph Thinker",
    subtitle: "Overnight memory consolidation & graph synthesis (Night / Bypass Charging ONLY)",
    targetRamMB: 4900,
    alwaysResident: false,
    nightBypassChargingOnly: true,
  },
};

export const LOCAL_MODEL_CATALOG: LocalModelCatalogEntry[] = [
  // ── Tier 0: Resident Spine (~150 MB combined) ──────────────────────────
  {
    id: "baymax/silero-vad-v5",
    label: "Silero VAD v5 – INT8 (~2 MB, Tier 0 Resident Voice Activity)",
    backend: "onnx",
    tier: "resident_spine",
    tierLevel: 0,
    quantization: "INT8",
    downloadUrl:
      "https://huggingface.co/snakers4/silero-vad/resolve/main/files/silero_vad.onnx",
    fileName: "silero_vad_v5_int8.onnx",
    sizeMB: 2,
    ramFootprintMB: 8,
    capabilities: ["vad", "audio", "resident"],
    recommended: true,
    alwaysResident: true,
  },
  {
    id: "intfloat/multilingual-e5-small",
    label: "multilingual-e5-small – INT8 (~148 MB, Tier 0 Resident Embeddings)",
    backend: "onnx",
    tier: "resident_spine",
    tierLevel: 0,
    quantization: "INT8",
    downloadUrl:
      "https://huggingface.co/intfloat/multilingual-e5-small/resolve/main/onnx/model_quint8_avx2.onnx",
    fileName: "multilingual-e5-small-int8.onnx",
    sizeMB: 148,
    ramFootprintMB: 142,
    capabilities: ["embeddings", "multilingual", "indic", "resident"],
    recommended: true,
    alwaysResident: true,
  },

  // ── Tier 1: Daytime Executor ───────────────────────────────────────────
  {
    id: "meta-llama/Llama-3.2-3B-Instruct",
    label: "Llama-3.2-3B-Instruct – Q4_K_M (~2.0 GB, Tier 1 Daytime Executor)",
    backend: "llama_cpp",
    tier: "daytime_executor",
    tierLevel: 1,
    quantization: "Q4_K_M",
    downloadUrl:
      "https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf",
    fileName: "Llama-3.2-3B-Instruct-Q4_K_M.gguf",
    sizeMB: 2048,
    ramFootprintMB: 2300,
    capabilities: ["text", "tools", "daytime"],
    recommended: true,
  },
  {
    id: "gemma-4-E2B-it",
    label: "Gemma-4-E2B-IT – LiteRT-LM (~1.5 GB, Tier 1 NPU/GPU Recommended)",
    backend: "litert",
    tier: "daytime_executor",
    tierLevel: 1,
    quantization: "LiteRT-LM INT4",
    downloadUrl:
      "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm",
    fileName: "gemma-4-E2B-it.litertlm",
    sizeMB: 1500,
    ramFootprintMB: 1750,
    capabilities: ["text", "tools", "daytime", "npu"],
    recommended: true,
  },
  {
    id: "Qwen/Qwen3-1.7B",
    label: "Qwen3-1.7B – Q4_K_M (~1.1 GB, Tier 1 Ultra-Fast)",
    backend: "llama_cpp",
    tier: "daytime_executor",
    tierLevel: 1,
    quantization: "Q4_K_M",
    downloadUrl:
      "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf",
    fileName: "Qwen3-1.7B-Q4_K_M.gguf",
    sizeMB: 1100,
    ramFootprintMB: 1350,
    capabilities: ["text", "tools", "daytime", "thinking"],
  },

  // ── Tier 2: Emotional Companion ────────────────────────────────────────
  {
    id: "microsoft/Phi-4-Mini-3.8B",
    label: "Phi-4-Mini-3.8B – Q4_K_M (~2.7 GB, Tier 2 Emotional Companion)",
    backend: "llama_cpp",
    tier: "emotional_companion",
    tierLevel: 2,
    quantization: "Q4_K_M",
    downloadUrl:
      "https://huggingface.co/bartowski/microsoft_Phi-4-mini-instruct-GGUF/resolve/main/microsoft_Phi-4-mini-instruct-Q4_K_M.gguf",
    fileName: "Phi-4-Mini-3.8B-Q4_K_M.gguf",
    sizeMB: 2700,
    ramFootprintMB: 3050,
    capabilities: ["text", "tools", "companion", "empathy"],
    recommended: true,
  },
  {
    id: "gemma-4-E4B-it",
    label: "Gemma-4-E4B-IT – LiteRT-LM (~2.9 GB, Tier 2 Companion NPU)",
    backend: "litert",
    tier: "emotional_companion",
    tierLevel: 2,
    quantization: "LiteRT-LM INT4",
    downloadUrl:
      "https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/main/gemma-4-E4B-it.litertlm",
    fileName: "gemma-4-E4B-it.litertlm",
    sizeMB: 2900,
    ramFootprintMB: 3250,
    capabilities: ["text", "tools", "companion", "multilingual", "npu"],
  },

  // ── Tier 3: REM Graph Thinker (Night / Bypass Charging ONLY) ───────────
  {
    id: "mistralai/Ministral-3-8B",
    label: "Ministral-3-8B – Q4_K_M (~4.9 GB, Tier 3 REM Night / Bypass Charging ONLY)",
    backend: "llama_cpp",
    tier: "rem_graph_thinker",
    tierLevel: 3,
    quantization: "Q4_K_M",
    downloadUrl:
      "https://huggingface.co/bartowski/Ministral-3-8B-Instruct-GGUF/resolve/main/Ministral-3-8B-Instruct-Q4_K_M.gguf",
    fileName: "Ministral-3-8B-Q4_K_M.gguf",
    sizeMB: 4900,
    ramFootprintMB: 5400,
    capabilities: ["text", "graph_consolidation", "rem_sleep", "reasoning"],
    nightBypassChargingOnly: true,
  },
];

export const DEFAULT_LOCAL_MODEL_ID =
  LOCAL_MODEL_CATALOG.find(
    (entry) =>
      entry.tier === "daytime_executor" &&
      entry.recommended &&
      entry.backend === "llama_cpp",
  )?.id ?? "meta-llama/Llama-3.2-3B-Instruct";

export const DEFAULT_LITERT_MODEL_ID =
  LOCAL_MODEL_CATALOG.find(
    (entry) =>
      entry.tier === "daytime_executor" &&
      entry.recommended &&
      entry.backend === "litert",
  )?.id ?? "gemma-4-E2B-it";

export function getLocalModelEntry(modelId: string): LocalModelCatalogEntry | undefined {
  return LOCAL_MODEL_CATALOG.find((entry) => entry.id === modelId);
}

export function isKnownLocalModelId(modelId: string): boolean {
  return !!getLocalModelEntry(modelId);
}

export function isLiteRTModel(modelId: string): boolean {
  return getLocalModelEntry(modelId)?.backend === "litert";
}

export function isResidentSpineModel(modelId: string): boolean {
  return getLocalModelEntry(modelId)?.tier === "resident_spine";
}

export function isRemNightOnlyModel(modelId: string): boolean {
  return Boolean(getLocalModelEntry(modelId)?.nightBypassChargingOnly);
}

export function getTierForModel(modelId: string): BaymaxModelTier {
  return getLocalModelEntry(modelId)?.tier ?? "daytime_executor";
}

export function getModelsByTier(tier: BaymaxModelTier): LocalModelCatalogEntry[] {
  return LOCAL_MODEL_CATALOG.filter((entry) => entry.tier === tier);
}

export function getChatLocalModels(): LocalModelCatalogEntry[] {
  return LOCAL_MODEL_CATALOG.filter(
    (entry) => entry.backend === "llama_cpp" || entry.backend === "litert",
  );
}

export function getLocalModelFileName(modelId: string): string {
  return getLocalModelEntry(modelId)?.fileName ?? modelId;
}

export function getLocalModelDownloadUrl(modelId: string): string {
  return getLocalModelEntry(modelId)?.downloadUrl ?? "";
}

export function getLocalModelOptions(): Array<{
  label: string;
  value: string;
  tier: BaymaxModelTier;
  tierLevel: BaymaxTierLevel;
  backend: LocalModelBackend;
  sizeMB: number;
  nightBypassChargingOnly?: boolean;
}> {
  return getChatLocalModels().map((entry) => ({
    label: entry.label,
    value: entry.id,
    tier: entry.tier,
    tierLevel: entry.tierLevel,
    backend: entry.backend,
    sizeMB: entry.sizeMB,
    nightBypassChargingOnly: entry.nightBypassChargingOnly,
  }));
}

export function getLocalModelFileNames(): string[] {
  return LOCAL_MODEL_CATALOG.map((entry) => entry.fileName);
}
