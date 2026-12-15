/**
 * Resolve a picked file URI to a real filesystem path.
 *
 * For file:// URIs → strip prefix and return directly.
 * For content:// URIs → use Android ContentResolver to find the real file path.
 * NEVER copies files — models are too large to duplicate.
 */
import { NativeModules } from "react-native";

/**
 * Resolve a picked file URI to a real filesystem path that native code can open.
 * Does NOT copy the file — returns the original path.
 *
 * For content:// URIs, attempts to resolve via Android MediaStore/SAF.
 * If resolution fails, returns the content:// URI as-is (caller should handle).
 */
export async function resolvePickedModelPath(
  sourceUri: string,
  _fileName?: string,
  onProgress?: (progress: number) => void,
): Promise<string> {
  onProgress?.(0);

  if (!isContentUri(sourceUri)) {
    // Already a file path — use directly
    const cleanPath = sourceUri.replace(/^file:\/\//, "");
    onProgress?.(100);
    return cleanPath;
  }

  // Try to resolve content:// URI to real file path via native module
  try {
    const { BaymaxConfig } = NativeModules;
    if (BaymaxConfig?.resolveContentUri) {
      const realPath = await BaymaxConfig.resolveContentUri(sourceUri);
      if (realPath && !realPath.startsWith("content://")) {
        onProgress?.(100);
        return realPath.replace(/^file:\/\//, "");
      }
    }
  } catch {
    // Resolution failed — fall through
  }

  // Fallback: return the URI and let the caller handle it
  onProgress?.(100);
  return sourceUri;
}

/** @deprecated Use resolvePickedModelPath instead. Alias for backward compatibility. */
export const copyPickedModelToAppDir = resolvePickedModelPath;

/**
 * Check if a URI is a content:// URI (Android SAF).
 * These can't be directly opened by native C/C++ code.
 */
export function isContentUri(uri: string): boolean {
  return uri.startsWith("content://");
}
