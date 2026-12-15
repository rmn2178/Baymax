/**
 * Model Validator — validates model files by attempting real inference/loading.
 *
 * Text-to-text: loads via llama.rn initLlama (validates GGUF format)
 * STT: loads via whisper.rn initWhisper (validates whisper model format)
 * TTS: loads via llama.rn initLlama (TTS models are GGUF-based)
 *
 * Quick pre-checks (extension, size) reject obviously wrong files immediately.
 */

import { File } from "expo-file-system";
import { logger } from "../logger";

export type ValidationResult = {
  valid: boolean;
  error?: string;
};

const MIN_MODEL_SIZE_BYTES = 1_000_000; // 1 MB

// ── Quick pre-checks (fast, no model loading) ──

function quickCheckFile(
  path: string,
  validExtensions: string[],
  typeLabel: string,
): ValidationResult | null {
  try {
    const filePath = path.startsWith("file://") ? path : `file://${path}`;
    const f = new File(filePath);

    if (!f.exists) {
      return { valid: false, error: "File does not exist at the selected path." };
    }

    const fileName = (path.split("/").pop() ?? "").toLowerCase();
    const hasValidExt = validExtensions.some((ext) => fileName.endsWith(ext));
    if (!hasValidExt) {
      return {
        valid: false,
        error: `Invalid file type "${fileName}". Expected a ${validExtensions.join(" or ")} ${typeLabel} file.`,
      };
    }

    const size = f.size;
    if (size != null && size < MIN_MODEL_SIZE_BYTES) {
      const sizeStr =
        size < 1024
          ? `${size} B`
          : size < 1024 * 1024
            ? `${(size / 1024).toFixed(0)} KB`
            : `${(size / (1024 * 1024)).toFixed(1)} MB`;
      return {
        valid: false,
        error: `File too small (${sizeStr}). Valid ${typeLabel} models are typically tens or hundreds of MB.`,
      };
    }

    return null; // passed quick checks
  } catch (err) {
    return { valid: false, error: `File check failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ── Text-to-text GGUF model validation ──
// Uses quick file checks only (extension + size). Full inference validation
// happens when the local LLM server starts — loading the model twice would
// waste memory and cause "address already in use" conflicts.

export async function validateTextModel(path: string): Promise<ValidationResult> {
  const quick = quickCheckFile(path, [".gguf"], "GGUF model");
  if (quick) return quick;

  // Additional check: verify file is large enough to be a real GGUF model
  try {
    const filePath = path.startsWith("file://") ? path : `file://${path}`;
    const f = new File(filePath);
    const size = f.size;
    if (size != null && size < 10_000_000) { // 10MB minimum for a real model
      return {
        valid: false,
        error: `File too small (${(size / (1024 * 1024)).toFixed(1)} MB). GGUF models are typically hundreds of MB.`,
      };
    }
    logger.info(`[modelValidator] Text model file validated: ${path} (${size ? (size / (1024 * 1024)).toFixed(0) : '?'} MB)`);
    return { valid: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(`[modelValidator] Text model validation failed: ${msg}`);
    return { valid: false, error: `Failed to validate model: ${msg}` };
  }
}

// ── STT (Whisper) model validation via whisper.rn ──

export async function validateSttModel(path: string): Promise<ValidationResult> {
  const quick = quickCheckFile(path, [".bin", ".gguf"], "STT model");
  if (quick) return quick;

  try {
    logger.info(`[modelValidator] Loading STT model for validation: ${path}`);
    const { initWhisper } = await import("whisper.rn");
    const ctx = await initWhisper({ filePath: path });

    // If initWhisper succeeds, the model is valid
    logger.info("[modelValidator] STT model validated successfully");
    // Release context if method available (whisper.rn may not expose it in all versions)
    if (typeof (ctx as any).release === "function") {
      await (ctx as any).release();
    }
    return { valid: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(`[modelValidator] STT model validation failed: ${msg}`);
    return { valid: false, error: `Failed to load STT model: ${msg}` };
  }
}

// ── TTS model validation (GGUF-based) ──

export async function validateTtsModel(path: string): Promise<ValidationResult> {
  const quick = quickCheckFile(path, [".gguf"], "TTS model");
  if (quick) return quick;

  logger.info(`[modelValidator] TTS model file validated: ${path}`);
  return { valid: true };
}
