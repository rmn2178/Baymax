import { File, Directory, Paths } from "expo-file-system";
import * as FileSystemLegacy from "expo-file-system/legacy";
import {
  LOCAL_MODEL_CATALOG,
  getLocalModelDownloadUrl,
  getLocalModelEntry,
  getLocalModelFileName,
} from "./localModelCatalog";

const MODEL_DIR_NAME = ".baymax/models";

const LLAMA_CPP_MODEL_ENTRIES = LOCAL_MODEL_CATALOG.filter((entry) => entry.backend === "llama_cpp");
const LITERT_MODEL_ENTRIES = LOCAL_MODEL_CATALOG.filter((entry) => entry.backend === "litert");

const MODEL_URLS: Record<string, string> = Object.fromEntries(
  LLAMA_CPP_MODEL_ENTRIES.map((entry) => [entry.id, entry.downloadUrl]),
);

const MODEL_FILENAMES: Record<string, string> = Object.fromEntries(
  LLAMA_CPP_MODEL_ENTRIES.map((entry) => [entry.id, entry.fileName]),
);

const TOKENIZER_URLS: Record<string, string> = {};

const WHISPER_MODEL_URLS: Record<string, string> = {
  "whisper-tiny": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
  "whisper-base": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
  "whisper-small": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
};

const WHISPER_MODEL_FILENAMES: Record<string, string> = {
  "whisper-tiny": "ggml-tiny.bin",
  "whisper-base": "ggml-base.bin",
  "whisper-small": "ggml-small.bin",
};

// ── TTS models (on-device via llama.rn vocoder) ──
// OuteTTS is the primary GGUF-based TTS model supported by llama.rn's vocoder API.
// Requires two files: the main LLM GGUF + a vocoder GGUF.
export const TTS_MODEL_URLS: Record<string, string> = {
  "outetts-0.3-500m": "https://huggingface.co/OuteAI/OuteTTS-0.3-500M-GGUF/resolve/main/OuteTTS-0.3-500M-Q8_0.gguf",
  "outetts-0.3-500m-vocoder": "https://huggingface.co/OuteAI/OuteTTS-0.3-500M-GGUF/resolve/main/wavtokenizer-large-75-f16.gguf",
  "outetts-0.2-500m": "https://huggingface.co/OuteAI/OuteTTS-0.2-500M-GGUF/resolve/main/OuteTTS-0.2-500M-FP16.gguf",
  "outetts-0.2-500m-vocoder": "https://huggingface.co/OuteAI/OuteTTS-0.2-500M-GGUF/resolve/main/wavtokenizer-large-75-f16.gguf",
};

export const TTS_MODEL_FILENAMES: Record<string, string> = {
  "outetts-0.3-500m": "OuteTTS-0.3-500M-Q8_0.gguf",
  "outetts-0.3-500m-vocoder": "wavtokenizer-large-75-f16.gguf",
  "outetts-0.2-500m": "OuteTTS-0.2-500M-FP16.gguf",
  "outetts-0.2-500m-vocoder": "wavtokenizer-large-75-f16-v02.gguf",
};

export const TTS_MODEL_INFO: Array<{ id: string; label: string; sizeMB: number; vocoderModelId?: string }> = [
  { id: "outetts-0.3-500m", label: "OuteTTS 0.3 (500M) — Best quality", sizeMB: 530, vocoderModelId: "outetts-0.3-500m-vocoder" },
  { id: "outetts-0.2-500m", label: "OuteTTS 0.2 (500M) — Faster", sizeMB: 1000, vocoderModelId: "outetts-0.2-500m-vocoder" },
];

// ── STT models (on-device via whisper.rn) ──
export const STT_MODEL_INFO: Array<{ id: string; label: string; sizeMB: number }> = [
  { id: "whisper-tiny", label: "Whisper Tiny English — 77 MB (fastest)", sizeMB: 77 },
  { id: "whisper-base", label: "Whisper Base English — 148 MB (balanced)", sizeMB: 148 },
  { id: "whisper-small", label: "Whisper Small English — 488 MB (accurate)", sizeMB: 488 },
  { id: "whisper-tiny-multi", label: "Whisper Tiny Multilingual — 77 MB", sizeMB: 77 },
  { id: "whisper-base-multi", label: "Whisper Base Multilingual — 148 MB", sizeMB: 148 },
  { id: "whisper-small-multi", label: "Whisper Small Multilingual — 488 MB", sizeMB: 488 },
  { id: "whisper-medium", label: "Whisper Medium — 1.5 GB (high accuracy)", sizeMB: 1500 },
  { id: "whisper-large-v3-turbo", label: "Whisper Large v3 Turbo — 1.6 GB (best)", sizeMB: 1600 },
];

// Extended whisper model URLs
Object.assign(WHISPER_MODEL_URLS, {
  "whisper-tiny-multi": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
  "whisper-base-multi": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
  "whisper-small-multi": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
  "whisper-medium": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin",
  "whisper-large-v3-turbo": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin",
});
Object.assign(WHISPER_MODEL_FILENAMES, {
  "whisper-tiny-multi": "ggml-tiny.bin",
  "whisper-base-multi": "ggml-base.bin",
  "whisper-small-multi": "ggml-small.bin",
  "whisper-medium": "ggml-medium.bin",
  "whisper-large-v3-turbo": "ggml-large-v3-turbo.bin",
});

// ── LiteRT-LM (.litertlm) Gemma models — on-device via Google AI Edge ──
export const LITERTLM_MODEL_URLS: Record<string, string> = Object.fromEntries(
  LITERT_MODEL_ENTRIES.map((entry) => [entry.id, entry.downloadUrl]),
);

export const LITERTLM_MODEL_FILENAMES: Record<string, string> = Object.fromEntries(
  LITERT_MODEL_ENTRIES.map((entry) => [entry.id, entry.fileName]),
);

export const LITERTLM_MODEL_INFO: Array<{
  id: string;
  label: string;
  sizeMB: number;
  capabilities: string[];
}> = LITERT_MODEL_ENTRIES.map((entry) => ({
  id: entry.id,
  label: entry.label,
  sizeMB: entry.sizeMB,
  capabilities: entry.capabilities,
}));

function getModelDir(): Directory {
  return new Directory(Paths.document, MODEL_DIR_NAME);
}

/** Ensure model directory exists and return its file:// URI */
function ensureModelDirUri(): string {
  const dir = getModelDir();
  if (!dir.exists) {
    dir.create({ intermediates: true });
  }
  return dir.uri;
}

export function getModelDownloadUrl(modelId: string): string {
  const entry = getLocalModelEntry(modelId);
  return entry?.backend === "llama_cpp" ? getLocalModelDownloadUrl(modelId) : "";
}

export function getModelFileName(modelId: string): string {
  const entry = getLocalModelEntry(modelId);
  return entry?.backend === "llama_cpp" ? getLocalModelFileName(modelId) : modelId;
}

function getModelFile(modelId: string): File | null {
  const entry = getLocalModelEntry(modelId);
  if (!entry || entry.backend !== "llama_cpp") return null;
  return new File(getModelDir(), entry.fileName);
}

export async function checkModelExists(modelId: string): Promise<{ exists: boolean; path: string }> {
  const file = getModelFile(modelId);
  if (!file) return { exists: false, path: "" };
  try {
    const exists = file.exists;
    return { exists, path: exists ? file.uri.replace(/^file:\/\//, "") : "" };
  } catch {
    return { exists: false, path: "" };
  }
}

/**
 * Download a model with real progress reporting.
 * Uses the legacy expo-file-system createDownloadResumable API which
 * provides totalBytesWritten / totalBytesExpectedToWrite callbacks.
 *
 * @param onProgress Called with percentage (0–100) as download progresses
 */
export async function downloadModel(
  modelId: string,
  onProgress?: (progress: number) => void,
): Promise<string> {
  const url = getModelDownloadUrl(modelId);
  if (!url) throw new Error(`Unknown model: ${modelId}`);

  const entry = getLocalModelEntry(modelId);
  if (!entry || entry.backend !== "llama_cpp") {
    throw new Error(`Model is not available for llama.cpp download: ${modelId}`);
  }
  const filename = entry.fileName;

  const dirUri = ensureModelDirUri();
  const destUri = `${dirUri}/${filename}`;

  onProgress?.(0);

  const downloadResumable = FileSystemLegacy.createDownloadResumable(
    url,
    destUri,
    {},
    (data) => {
      if (data.totalBytesExpectedToWrite > 0) {
        const pct = Math.round((data.totalBytesWritten / data.totalBytesExpectedToWrite) * 100);
        onProgress?.(Math.min(pct, 99)); // Cap at 99 until fully done
      }
    },
  );

  const result = await downloadResumable.downloadAsync();
  if (!result?.uri) throw new Error("Download failed — no result URI");

  onProgress?.(100);

  // Return plain filesystem path (strip file:// prefix) for JNI compatibility
  return result.uri.replace(/^file:\/\//, "");
}

export async function deleteModel(modelId: string): Promise<void> {
  const file = getModelFile(modelId);
  if (!file) return;
  try {
    if (file.exists) file.delete();
  } catch {}
}

/**
 * Download a Whisper model with real progress reporting.
 */
export async function downloadWhisperModel(
  modelId: string,
  onProgress?: (progress: number) => void,
): Promise<string> {
  const url = WHISPER_MODEL_URLS[modelId];
  if (!url) throw new Error(`Unknown whisper model: ${modelId}`);
  const filename = WHISPER_MODEL_FILENAMES[modelId];
  if (!filename) throw new Error(`No filename: ${modelId}`);

  const dirUri = ensureModelDirUri();
  const destUri = `${dirUri}/${filename}`;

  onProgress?.(0);

  const downloadResumable = FileSystemLegacy.createDownloadResumable(
    url,
    destUri,
    {},
    (data) => {
      if (data.totalBytesExpectedToWrite > 0) {
        const pct = Math.round((data.totalBytesWritten / data.totalBytesExpectedToWrite) * 100);
        onProgress?.(Math.min(pct, 99));
      }
    },
  );

  const result = await downloadResumable.downloadAsync();
  if (!result?.uri) throw new Error("Whisper download failed — no result URI");

  onProgress?.(100);
  return result.uri.replace(/^file:\/\//, "");
}

export async function checkWhisperModelExists(
  modelId: string,
): Promise<{ exists: boolean; path: string }> {
  const filename = WHISPER_MODEL_FILENAMES[modelId];
  if (!filename) return { exists: false, path: "" };
  const file = new File(getModelDir(), filename);
  try {
    return { exists: file.exists, path: file.exists ? file.uri.replace(/^file:\/\//, "") : "" };
  } catch { return { exists: false, path: "" }; }
}

/**
 * Download a TTS model with progress reporting.
 */
export async function downloadTTSModel(
  modelId: string,
  onProgress?: (progress: number) => void,
): Promise<string> {
  const url = TTS_MODEL_URLS[modelId];
  if (!url) throw new Error(`Unknown TTS model: ${modelId}`);
  const filename = TTS_MODEL_FILENAMES[modelId];
  if (!filename) throw new Error(`No filename: ${modelId}`);

  const dirUri = ensureModelDirUri();
  const destUri = `${dirUri}/${filename}`;

  onProgress?.(0);

  const downloadResumable = FileSystemLegacy.createDownloadResumable(
    url,
    destUri,
    {},
    (data) => {
      if (data.totalBytesExpectedToWrite > 0) {
        const pct = Math.round((data.totalBytesWritten / data.totalBytesExpectedToWrite) * 100);
        onProgress?.(Math.min(pct, 99));
      }
    },
  );

  const result = await downloadResumable.downloadAsync();
  if (!result?.uri) throw new Error("TTS model download failed");

  onProgress?.(100);
  return result.uri.replace(/^file:\/\//, "");
}

/**
 * Download a LiteRT-LM (.litertlm) Gemma model with progress reporting.
 * Stored in the same `.baymax/models` dir as GGUF/whisper models so the
 * Kotlin LiteRTModelRegistry can find it without path translation.
 */
export async function downloadLiteRTModel(
  modelId: string,
  onProgress?: (progress: number) => void,
): Promise<string> {
  const url = LITERTLM_MODEL_URLS[modelId];
  if (!url) throw new Error(`Unknown LiteRT model: ${modelId}`);
  const filename = LITERTLM_MODEL_FILENAMES[modelId];
  if (!filename) throw new Error(`No filename: ${modelId}`);

  const dirUri = ensureModelDirUri();
  const destUri = `${dirUri}/${filename}`;

  onProgress?.(0);

  const downloadResumable = FileSystemLegacy.createDownloadResumable(
    url,
    destUri,
    {},
    (data) => {
      if (data.totalBytesExpectedToWrite > 0) {
        const pct = Math.round((data.totalBytesWritten / data.totalBytesExpectedToWrite) * 100);
        onProgress?.(Math.min(pct, 99));
      }
    },
  );

  const cleanupPartial = () => {
    try { new File(getModelDir(), filename).delete(); } catch { /* ignore */ }
  };

  let result;
  try {
    result = await downloadResumable.downloadAsync();
  } catch (err) {
    cleanupPartial();
    throw err;
  }
  if (!result?.uri) {
    cleanupPartial();
    throw new Error("LiteRT model download failed");
  }

  // Sanity-check that the downloaded file is large enough to be a real model.
  // (HuggingFace returns a small HTML/JSON error body on 404 with HTTP 200 from the CDN,
  // which would otherwise be saved to disk and look like a successful download.)
  try {
    const f = new File(getModelDir(), filename);
    const size = (f as any).size as number | null | undefined;
    if (!isLiteRTFileSizeValid(size)) {
      cleanupPartial();
      throw new Error(
        typeof size === "number"
          ? `LiteRT model download incomplete (${Math.round(size / 1024 / 1024)} MB) — please retry`
          : "LiteRT model download could not be verified — please retry",
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("LiteRT model download")) throw err;
    cleanupPartial();
    throw new Error("LiteRT model download could not be verified — please retry");
  }

  onProgress?.(100);
  return result.uri.replace(/^file:\/\//, "");
}

/** Minimum size (bytes) below which a .litertlm file is treated as a partial/stub download. */
const LITERTLM_MIN_BYTES = 100 * 1024 * 1024; // 100 MB

export function isLiteRTFileSizeValid(size: number | null | undefined): boolean {
  return typeof size === "number" && Number.isFinite(size) && size >= LITERTLM_MIN_BYTES;
}

export async function checkLiteRTModelExists(
  modelId: string,
): Promise<{ exists: boolean; path: string }> {
  const filename = LITERTLM_MODEL_FILENAMES[modelId];
  if (!filename) return { exists: false, path: "" };
  const file = new File(getModelDir(), filename);
  try {
    if (!file.exists) return { exists: false, path: "" };
    // Unknown size is not trusted for LiteRT: treat it as invalid and delete the stub.
    const size = (file as any).size as number | null | undefined;
    if (!isLiteRTFileSizeValid(size)) {
      try { file.delete(); } catch { /* ignore */ }
      return { exists: false, path: "" };
    }
    return { exists: true, path: file.uri.replace(/^file:\/\//, "") };
  } catch { return { exists: false, path: "" }; }
}

export async function checkTTSModelExists(
  modelId: string,
): Promise<{ exists: boolean; path: string }> {
  const filename = TTS_MODEL_FILENAMES[modelId];
  if (!filename) return { exists: false, path: "" };
  const file = new File(getModelDir(), filename);
  try {
    return { exists: file.exists, path: file.exists ? file.uri.replace(/^file:\/\//, "") : "" };
  } catch { return { exists: false, path: "" }; }
}
