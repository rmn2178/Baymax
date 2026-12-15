import { NativeModules, Platform } from "react-native";

type NativeBaymaxConfig = {
  getProviderModels(config: Record<string, unknown>): Promise<Array<Record<string, unknown>>>;
  getProviderHealth(config: Record<string, unknown>): Promise<boolean>;
  getSecureString(key: string): Promise<string | null>;
  setSecureString(key: string, value: string): Promise<boolean>;
  removeSecureString(key: string): Promise<boolean>;
  getToolSafetyModes?(): Promise<Record<string, string>>;
  setToolSafetyMode?(riskLevel: string, mode: string): Promise<boolean>;
  getToolsByRisk?(): Promise<Record<string, Array<{ name: string; displayName: string }>>>;
  getAllToolsInfo?(): Promise<Array<Record<string, unknown>>>;
  setToolSafetyModeForTool?(toolName: string, mode: string | null): Promise<boolean>;
};

export type ToolRiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type ToolSafetyMode =
  | "ALWAYS_ALLOW"
  | "ASK_ONCE_PER_SESSION"
  | "ALWAYS_ASK"
  | "ALWAYS_DENY";

export type ToolSafetyModes = Record<ToolRiskLevel, ToolSafetyMode>;

export type ToolInfo = { name: string; displayName: string };

export type ToolDetail = {
  name: string;
  displayName: string;
  description: string;
  riskLevel: ToolRiskLevel;
  searchKeywords: string;
  override: ToolSafetyMode | null;
};

export type ToolsByRisk = Record<ToolRiskLevel, ToolInfo[]>;

const DEFAULT_SAFETY_MODES: ToolSafetyModes = {
  LOW: "ALWAYS_ALLOW",
  MEDIUM: "ASK_ONCE_PER_SESSION",
  HIGH: "ALWAYS_ASK",
  CRITICAL: "ALWAYS_ASK",
};

const RISK_LEVELS: ToolRiskLevel[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export const TOOL_SAFETY_NATIVE_UNAVAILABLE =
  "Tool safety native module is unavailable in this build";

export type ProviderModelInfo = {
  id: string;
  name: string;
};

export type ProviderProbeConfig = {
  provider: string;
  apiKey?: string;
  oauthAccessToken?: string;
  apiUrl?: string;
};

const moduleRef = (NativeModules.BaymaxConfig || null) as NativeBaymaxConfig | null;

function toNativeProbeConfig(config: ProviderProbeConfig): Record<string, unknown> {
  // Do NOT pass oauthAccessToken as apiKey — the native ConfigBridge
  // resolves OAuth tokens itself (including projectId for Google).
  // Passing the raw token here bypasses the JSON encoding needed for
  // Cloud Code Assist API.
  return {
    provider: config.provider,
    apiKey: config.apiKey || "",
    apiUrl: config.apiUrl || "",
  };
}

export async function getProviderModels(config: ProviderProbeConfig): Promise<ProviderModelInfo[]> {
  if (Platform.OS !== "android" || !moduleRef?.getProviderModels) {
    return [];
  }

  const raw = await moduleRef.getProviderModels(toNativeProbeConfig(config));
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw
    .map((entry) => ({
      id: String(entry.id || ""),
      name: String(entry.name || entry.id || ""),
    }))
    .filter((entry) => entry.id.length > 0);
}

export async function getProviderHealth(config: ProviderProbeConfig): Promise<boolean> {
  if (Platform.OS !== "android" || !moduleRef?.getProviderHealth) {
    return false;
  }
  return Boolean(await moduleRef.getProviderHealth(toNativeProbeConfig(config)));
}

export async function getSecureString(key: string): Promise<string | null> {
  if (Platform.OS !== "android" || !moduleRef?.getSecureString) {
    return null;
  }
  const value = await moduleRef.getSecureString(key);
  return typeof value === "string" ? value : null;
}

export async function setSecureString(key: string, value: string): Promise<void> {
  if (Platform.OS !== "android" || !moduleRef?.setSecureString) {
    return;
  }
  await moduleRef.setSecureString(key, value);
}

export async function removeSecureString(key: string): Promise<void> {
  if (Platform.OS !== "android" || !moduleRef?.removeSecureString) {
    return;
  }
  await moduleRef.removeSecureString(key);
}

function isValidMode(s: string): s is ToolSafetyMode {
  return (
    s === "ALWAYS_ALLOW" ||
    s === "ASK_ONCE_PER_SESSION" ||
    s === "ALWAYS_ASK" ||
    s === "ALWAYS_DENY"
  );
}

export async function getToolSafetyModes(): Promise<ToolSafetyModes> {
  if (Platform.OS !== "android" || !moduleRef?.getToolSafetyModes) {
    return { ...DEFAULT_SAFETY_MODES };
  }
  const raw = (await moduleRef.getToolSafetyModes()) || {};
  const out: ToolSafetyModes = { ...DEFAULT_SAFETY_MODES };
  for (const risk of RISK_LEVELS) {
    const v = raw[risk];
    if (typeof v === "string" && isValidMode(v)) {
      out[risk] = v;
    }
  }
  return out;
}

export async function setToolSafetyMode(
  riskLevel: ToolRiskLevel,
  mode: ToolSafetyMode
): Promise<void> {
  if (Platform.OS !== "android" || !moduleRef?.setToolSafetyMode) {
    throw new Error(TOOL_SAFETY_NATIVE_UNAVAILABLE);
  }
  await moduleRef.setToolSafetyMode(riskLevel, mode);
}

function isValidRisk(s: string): s is ToolRiskLevel {
  return s === "LOW" || s === "MEDIUM" || s === "HIGH" || s === "CRITICAL";
}

export async function getAllToolsInfo(): Promise<ToolDetail[]> {
  if (Platform.OS !== "android" || !moduleRef?.getAllToolsInfo) {
    return [];
  }
  const raw = await moduleRef.getAllToolsInfo();
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: ToolDetail[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const name = String((entry as any).name ?? "");
    const riskStr = String((entry as any).riskLevel ?? "");
    if (!name || !isValidRisk(riskStr)) continue;
    const overrideRaw = (entry as any).override;
    let override: ToolSafetyMode | null = null;
    if (typeof overrideRaw === "string" && isValidMode(overrideRaw)) {
      override = overrideRaw;
    }
    out.push({
      name,
      displayName: String((entry as any).displayName ?? name),
      description: String((entry as any).description ?? ""),
      riskLevel: riskStr,
      searchKeywords: String((entry as any).searchKeywords ?? ""),
      override,
    });
  }
  return out;
}

export async function setToolSafetyModeForTool(
  toolName: string,
  mode: ToolSafetyMode | null
): Promise<void> {
  if (Platform.OS !== "android" || !moduleRef?.setToolSafetyModeForTool) {
    throw new Error(TOOL_SAFETY_NATIVE_UNAVAILABLE);
  }
  await moduleRef.setToolSafetyModeForTool(toolName, mode);
}

export async function getToolsByRisk(): Promise<ToolsByRisk> {
  const empty: ToolsByRisk = { LOW: [], MEDIUM: [], HIGH: [], CRITICAL: [] };
  if (Platform.OS !== "android" || !moduleRef?.getToolsByRisk) {
    return empty;
  }
  const raw = (await moduleRef.getToolsByRisk()) || {};
  const out: ToolsByRisk = { LOW: [], MEDIUM: [], HIGH: [], CRITICAL: [] };
  for (const risk of RISK_LEVELS) {
    const list = raw[risk];
    if (Array.isArray(list)) {
      out[risk] = list
        .map((item) => ({
          name: String(item?.name ?? ""),
          displayName: String(item?.displayName ?? item?.name ?? ""),
        }))
        .filter((x) => x.name.length > 0);
    }
  }
  return out;
}
