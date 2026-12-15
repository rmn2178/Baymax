/**
 * Defensive, UI-side redaction of sensitive values in the pretty-printed
 * tool arguments shown by the approval modal.
 *
 * The Kotlin orchestrator already sanitizes values before emitting the
 * `tool_approval_required` event, but we also redact here so a backend bug
 * (or a future tool that bypasses the sanitizer) cannot leak secrets onto
 * the screen. If the input is not valid JSON we return it verbatim — the
 * modal shows a raw string rather than failing.
 */

const SECRET_KEY_RE =
  /^(authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|bearer|secret|password|passwd|pwd|client[_-]?secret|private[_-]?key)$/i;

const REDACTED = "***REDACTED***";

function redactInPlace(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((v) => redactInPlace(v));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === "string" && SECRET_KEY_RE.test(k)) {
        out[k] = REDACTED;
      } else {
        out[k] = redactInPlace(v);
      }
    }
    return out;
  }
  return value;
}

/**
 * Parse `paramsPretty` as JSON, recursively redact any string value whose
 * key matches the secret-name pattern, and return a pretty-printed JSON
 * string. Falls back to the raw input if parsing fails.
 */
export function sanitizeArgsForDisplay(paramsPretty: string): string {
  if (!paramsPretty) return paramsPretty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(paramsPretty);
  } catch {
    return paramsPretty;
  }
  if (parsed === null || typeof parsed !== "object") {
    // Not a container — nothing key-based to redact.
    return paramsPretty;
  }
  try {
    return JSON.stringify(redactInPlace(parsed), null, 2);
  } catch {
    return paramsPretty;
  }
}
