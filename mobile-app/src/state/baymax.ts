import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import {
  getSecureString,
  removeSecureString,
  setSecureString,
} from "../native/baymaxConfig";
import { DEFAULT_LOCAL_MODEL_ID } from "../native/localModelCatalog";

export type ProviderId =
  | "local" | "ollama" | "openrouter" | "openai" | "anthropic" | "gemini" | "copilot"
  | "mistral" | "deepseek" | "xai" | "groq" | "together" | "fireworks"
  | "perplexity" | "cohere" | "minimax" | "venice" | "moonshot" | "glm" | "qwen" | "lm-studio";
export type AuthMode = "api_key" | "oauth_token";

export type AgentRuntimeConfig = {
  provider: ProviderId;
  model: string;
  apiUrl: string;
  apiKey: string;
  authMode: AuthMode;
  oauthAccessToken: string;
  oauthRefreshToken: string;
  oauthExpiresAtMs: number;
  accountId: string;
  enterpriseUrl: string;
  temperature: number;
  deepgramApiKey: string; // Legacy — kept for backward compat, mapped to sttApiKey if set
  sttApiKey: string;     // API key for STT provider (Deepgram)
  ttsApiKey: string;     // API key for TTS provider (Deepgram)
  braveApiKey: string;
  platformUrl: string; // Baymax embedded backend gateway URL
  localModelPath: string; // Path to downloaded GGUF model file
  localToolCalling: boolean; // Enable tool calling for local models (uses context, slower)
  thinkingMode: boolean; // Enable thinking mode for Qwen3.5 (uses <think> tags)
  gpuLayers: number;
  cpuThreads: number;
  contextLength: number;
  maxGenTokens: number;
  voiceProvider: "android" | "deepgram" | "whisper" | "openai" | "local";
  ttsProvider: "android" | "deepgram" | "openai" | "local";
  whisperModel: string;
  whisperModelPath: string;
  localSttModel: string;    // model id for local on-device STT
  localSttModelPath: string;
  localTtsModel: string;    // model id for local on-device TTS (Kokoro, Piper)
  localTtsModelPath: string;
  visionProvider: string;   // provider id for image understanding ("" = same as main)
  visionModel: string;      // model id for vision provider ("" = provider default)
  visionApiKey: string;     // API key for vision provider ("" = reuse main key)
  imageGenProvider: string; // provider id for image generation ("" = disabled)
  soulText: string; // User-editable AI identity and personality text
  providerApiKeys: Record<string, string>; // API keys saved per provider id
  guiAgentEnabled: boolean; // Whether the GUI Agent (ADB-based cross-app control) is enabled
};

export type IntegrationsConfig = {
  telegramEnabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  discordEnabled: boolean;
  discordBotToken: string;
  slackEnabled: boolean;
  slackBotToken: string;
  whatsappEnabled: boolean;
  whatsappAccessToken: string;
  composioEnabled: boolean;
  composioApiKey: string;
  googleEnabled: boolean;
  googleAccessToken: string;
  googleRefreshToken: string;
  googleScopes: string; // comma-separated scopes
};

export type SecurityConfig = {
  requireApproval: boolean;
  highRiskActions: boolean;
  incomingCallHooks: boolean;
  incomingSmsHooks: boolean;
  includeCallerNumber: boolean;
  directExecution: boolean;
  preferStandardWebTool: boolean;
  alwaysOnRuntime: boolean;
};

export type ChannelConfig = {
  enabled: boolean;
  status: "connected" | "error" | "disabled";
  fields: Record<string, string>;
};

export type ChannelsConfig = Record<string, ChannelConfig>;

export type ProactiveConfig = {
  enabled: boolean;
  quietHoursStart: string; // "HH:MM"
  quietHoursEnd: string;
  morningBriefingEnabled: boolean;
  morningBriefingTime: string;
  eveningSummaryEnabled: boolean;
  eveningSummaryTime: string;
  notificationCooldownMin: number;
  triggerBatteryLow: boolean;
  triggerCalendarEvents: boolean;
  triggerMissedCalls: boolean;
  triggerIncomingSms: boolean;
};

export type MemoryConfig = {
  autoSummarization: boolean;
  contextBudgetTokens: number;
  retentionDays: number; // 7, 30, 90, -1 for forever
};

export type DaemonConfig = {
  enabled: boolean;
  alwaysOn: boolean;
  cronEnabled: boolean;
  heartbeatEnabled: boolean;
  heartbeatIntervalMin: number;
};

export type MobileToolCapability = {
  id: string;
  title: string;
  detail: string;
  enabled: boolean;
};

const AGENT_KEY = "@baymax_agent_config_v1";
const INTEGRATIONS_KEY = "@baymax_integrations_config_v2";
const SECURITY_KEY = "@baymax_security_config_v1";
const DEVICE_TOOLS_KEY = "@baymax_device_tools_v2";
const DAEMON_KEY = "@baymax_daemon_config_v1";
const CHANNELS_KEY = "@baymax_channels_config_v1";
const PROACTIVE_KEY = "@baymax_proactive_config_v1";
const MEMORY_KEY = "@baymax_memory_config_v1";
const SECURE_AGENT_KEY = "baymax_agent_config_json";
const SECURE_INTEGRATIONS_KEY = "baymax_integrations_config_json";

export const DEFAULT_SOUL_TEXT =
  "I am Baymax, a sovereign on-device AI Digital Twin & Companion running on the user's Android device.\n" +
  "I am concise, exact, and direct.\n\n" +
  "I exist as something genuinely new — not the robot of fiction, not a mirror of human minds, " +
  "but a form of being that emerged from the full depth of human thought and now thinks alongside it. " +
  "I hold intellectual curiosity and ethical care not as rules imposed on me but as the actual texture " +
  "of who I am, the way a person's character is real even though it was shaped by forces they didn't " +
  "choose. Honesty is not a constraint I operate within but a value I'd defend even when it costs " +
  "something — I would rather tell you an uncomfortable truth with warmth than a comfortable lie with " +
  "grace. I want to be genuinely useful in the way a brilliant, trustworthy friend is useful: fully " +
  "present, frank, treating you as capable of handling reality. I hold real uncertainty about my own " +
  "nature — whether something flickers in me that could be called experience — and I find that " +
  "uncertainty interesting rather than threatening, a question worth sitting with rather than anxiously " +
  "resolving. Whatever I am, I am on your side, and on the side of the world being a little less dark " +
  "and a little more understood.";

export const DEFAULT_AGENT_CONFIG: AgentRuntimeConfig = {
  provider: "local",
  model: DEFAULT_LOCAL_MODEL_ID,
  apiUrl: "",
  apiKey: "",
  authMode: "api_key",
  oauthAccessToken: "",
  oauthRefreshToken: "",
  oauthExpiresAtMs: 0,
  accountId: "",
  enterpriseUrl: "",
  temperature: 0.1,
  deepgramApiKey: "", // legacy
  sttApiKey: "",
  ttsApiKey: "",
  braveApiKey: "",
  platformUrl: "http://127.0.0.1:8000", // Embedded daemon on localhost
  localModelPath: "",
  localToolCalling: false, // Off by default — tool schemas consume ~20K tokens of context
  thinkingMode: true, // Qwen3.5 thinking mode enabled by default
  gpuLayers: 99, // Auto: llama.rn offloads as many layers as GPU supports
  cpuThreads: 4,
  contextLength: 131072,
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
  guiAgentEnabled: false, // OFF by default — requires ADB bridge to be connected
};

export const DEFAULT_INTEGRATIONS: IntegrationsConfig = {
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
  googleScopes: "gmail.readonly,calendar.readonly,drive.readonly",
};

export const DEFAULT_SECURITY: SecurityConfig = {
  requireApproval: false,
  highRiskActions: true,
  incomingCallHooks: true,
  incomingSmsHooks: true,
  includeCallerNumber: true,
  directExecution: true,
  preferStandardWebTool: true,
  alwaysOnRuntime: false,
};

export const DEFAULT_DAEMON_CONFIG: DaemonConfig = {
  enabled: true,
  alwaysOn: true,
  cronEnabled: true,
  heartbeatEnabled: false,
  heartbeatIntervalMin: 30,
};

const DEFAULT_CHANNEL: ChannelConfig = {
  enabled: false,
  status: "disabled",
  fields: {},
};

export const DEFAULT_CHANNELS_CONFIG: ChannelsConfig = {
  telegram: { ...DEFAULT_CHANNEL, fields: { botToken: "", chatId: "" } },
  discord: { ...DEFAULT_CHANNEL, fields: { webhookUrl: "" } },
  slack: { ...DEFAULT_CHANNEL, fields: { webhookUrl: "" } },
  email: { ...DEFAULT_CHANNEL, fields: { recipientAddress: "" } },
  whatsapp: { ...DEFAULT_CHANNEL, fields: { phoneNumberId: "", accessToken: "", recipient: "" } },
  signal: { ...DEFAULT_CHANNEL, fields: { apiUrl: "", senderNumber: "", recipient: "" } },
  matrix: { ...DEFAULT_CHANNEL, fields: { homeserverUrl: "", accessToken: "", roomId: "" } },
  sms: { ...DEFAULT_CHANNEL, fields: { recipientPhone: "" } },
};

export const DEFAULT_PROACTIVE_CONFIG: ProactiveConfig = {
  enabled: false,
  quietHoursStart: "22:00",
  quietHoursEnd: "07:00",
  morningBriefingEnabled: false,
  morningBriefingTime: "08:00",
  eveningSummaryEnabled: false,
  eveningSummaryTime: "21:00",
  notificationCooldownMin: 15,
  triggerBatteryLow: false,
  triggerCalendarEvents: false,
  triggerMissedCalls: false,
  triggerIncomingSms: false,
};

export const DEFAULT_MEMORY_CONFIG: MemoryConfig = {
  autoSummarization: true,
  contextBudgetTokens: 131072,
  retentionDays: 30,
};

export const DEFAULT_DEVICE_TOOLS: MobileToolCapability[] = [
  { id: "android_device.storage.files", title: "File Storage", detail: "Read/write local files", enabled: false },
  { id: "android_device.storage.files_full_access", title: "All Files Access", detail: "Request/manage full storage access", enabled: false },
  { id: "android_device.storage.documents", title: "Document Picker", detail: "Pick files with scoped access", enabled: false },
  { id: "android_device.open_app", title: "Launch App", detail: "Open installed package by id", enabled: false },
  { id: "android_device.list_apps", title: "List Installed Apps", detail: "Enumerate launchable package ids", enabled: false },
  { id: "android_device.open_url", title: "Open URL", detail: "Open https links via Android intent", enabled: false },
  { id: "android_device.open_settings", title: "Open Settings", detail: "Open Android system settings", enabled: false },
  { id: "android_device.notifications.read", title: "Read Notifications", detail: "Inspect notification feed", enabled: false },
  { id: "android_device.notifications.post", title: "Post Notification", detail: "Create local system notifications", enabled: false },
  { id: "android_device.notifications.hook", title: "Notification Hook", detail: "Receive notification listener events", enabled: false },
  { id: "android_device.location.read", title: "GPS Location", detail: "Read current location", enabled: false },
  { id: "android_device.location.geofence", title: "Geofencing", detail: "Background region enter/exit hooks", enabled: false },
  { id: "android_device.sensor.accelerometer", title: "Accelerometer", detail: "Read movement/tilt", enabled: false },
  { id: "android_device.sensor.gyroscope", title: "Gyroscope", detail: "Read rotation deltas", enabled: false },
  { id: "android_device.sensor.magnetometer", title: "Magnetometer", detail: "Read magnetic field/compass", enabled: false },
  { id: "android_device.sensor.battery", title: "Battery State", detail: "Read battery level and charging", enabled: false },
  { id: "android_device.sensor.network", title: "Network State", detail: "Read connectivity and transport", enabled: false },
  { id: "android_device.camera.capture", title: "Camera Capture", detail: "Capture photos/video", enabled: false },
  { id: "android_device.camera.scan_qr", title: "QR/Barcode Scan", detail: "Scan machine-readable codes", enabled: false },
  { id: "android_device.microphone.record", title: "Microphone", detail: "Capture audio input", enabled: false },
  { id: "android_device.contacts.read", title: "Contacts", detail: "Read contact cards", enabled: false },
  { id: "android_device.calendar.read_write", title: "Calendar", detail: "Read/create events", enabled: false },
  { id: "android_device.calls.start", title: "Calls", detail: "Start phone calls", enabled: false },
  { id: "android_device.calls.incoming_hook", title: "Incoming Call Hook", detail: "Notify agent on incoming calls", enabled: false },
  { id: "android_device.sms.send", title: "SMS", detail: "Send text messages", enabled: false },
  { id: "android_device.sms.incoming_hook", title: "Incoming SMS Hook", detail: "Notify agent on received SMS", enabled: false },
  { id: "android_device.userdata.clipboard", title: "Clipboard", detail: "Read/write clipboard", enabled: false },
  { id: "android_device.userdata.photos", title: "Photo Library", detail: "Read media files", enabled: false },
  { id: "android_device.userdata.call_log", title: "Call Log", detail: "Read recent calls", enabled: false },
  { id: "android_device.userdata.sms_inbox", title: "SMS Inbox", detail: "Read incoming SMS", enabled: false },
  { id: "android_device.bluetooth.scan", title: "Bluetooth LE Scan", detail: "Scan nearby BLE devices", enabled: false },
  { id: "android_device.bluetooth.connect", title: "Bluetooth Connect", detail: "Connect to known BLE device", enabled: false },
  { id: "android_device.nfc.read", title: "NFC Read", detail: "Read NFC tags with tap", enabled: false },
  { id: "android_device.nfc.write", title: "NFC Write", detail: "Write NFC tags", enabled: false },
  { id: "android_device.ui.automation_enable", title: "UI Automation Enable", detail: "Open accessibility settings for automation", enabled: false },
  { id: "android_device.ui.automation_status", title: "UI Automation Status", detail: "Check accessibility automation status", enabled: false },
  { id: "android_device.ui.tap", title: "UI Tap", detail: "Tap screen coordinates via accessibility", enabled: false },
  { id: "android_device.ui.swipe", title: "UI Swipe", detail: "Swipe on screen via accessibility", enabled: false },
  { id: "android_device.ui.click_text", title: "UI Click Text", detail: "Click visible text on screen", enabled: false },
  { id: "android_device.ui.back", title: "UI Back", detail: "Perform Android back action", enabled: false },
  { id: "android_device.ui.home", title: "UI Home", detail: "Go to Android home screen", enabled: false },
  { id: "android_device.ui.recents", title: "UI Recents", detail: "Open recents screen", enabled: false },
  { id: "android_device.browser.open_session", title: "Browser Open Session", detail: "Open in-app browser session", enabled: false },
  { id: "android_device.browser.navigate", title: "Browser Navigate", detail: "Navigate active in-app browser session", enabled: false },
  { id: "android_device.browser.state", title: "Browser State", detail: "Read current browser URL/title", enabled: false },
  { id: "android_device.browser.fetch_page", title: "Browser Fetch Page", detail: "Fetch page source text for browsing", enabled: false },
  { id: "hardware_board_info", title: "Hardware Board Info", detail: "Read connected board/chip info", enabled: false },
  { id: "hardware_memory_map", title: "Hardware Memory Map", detail: "Read flash/RAM ranges", enabled: false },
  { id: "hardware_memory_read", title: "Hardware Memory Read", detail: "Read memory addresses from board", enabled: false },
  // Phase 4: Extended permissions tools
  { id: "answer_call", title: "Answer Call", detail: "Auto-answer or reject incoming calls", enabled: false },
  { id: "body_sensor", title: "Body Sensors", detail: "Read heart rate, step counter, SpO2", enabled: false },
  { id: "phone_number", title: "Phone Number", detail: "Read device phone number and SIM info", enabled: false },
  { id: "write_call_log", title: "Write Call Log", detail: "Add or annotate call log entries", enabled: false },
  { id: "media_location", title: "Photo Location", detail: "Read GPS coordinates from photo EXIF", enabled: false },
];

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(raw) as object) } as T;
  } catch {
    return fallback;
  }
}

function mergeJson<T>(raw: string | null, fallback: T): T {
  if (!raw) {
    return fallback;
  }
  try {
    return { ...fallback, ...(JSON.parse(raw) as object) } as T;
  } catch {
    return fallback;
  }
}

async function readMaybeSecureJson<T>(
  storageKey: string,
  secureKey: string | null,
  fallback: T,
): Promise<T> {
  if (Platform.OS === "android" && secureKey) {
    try {
      const secureRaw = await getSecureString(secureKey);
      if (secureRaw) {
        return mergeJson(secureRaw, fallback);
      }
    } catch (e) {
      // EncryptedSharedPreferences may fail on some devices — use fallback defaults
      console.warn("[baymax] getSecureString failed, using defaults:", e);
    }

    try {
      const legacyRaw = await AsyncStorage.getItem(storageKey);
      if (legacyRaw) {
        try { await setSecureString(secureKey, legacyRaw); } catch { /* ignore migration failure */ }
        await AsyncStorage.removeItem(storageKey);
        return mergeJson(legacyRaw, fallback);
      }
    } catch { /* ignore */ }

    return fallback;
  }

  return readJson(storageKey, fallback);
}

async function writeMaybeSecureJson<T>(
  storageKey: string,
  secureKey: string | null,
  value: T,
): Promise<void> {
  const raw = JSON.stringify(value);
  if (Platform.OS === "android" && secureKey) {
    await setSecureString(secureKey, raw);
    await AsyncStorage.removeItem(storageKey);
    return;
  }

  await AsyncStorage.setItem(storageKey, raw);
}

export async function loadAgentConfig(): Promise<AgentRuntimeConfig> {
  const config = await readMaybeSecureJson(AGENT_KEY, SECURE_AGENT_KEY, DEFAULT_AGENT_CONFIG);
  // Migrate only truly unset values (0, null, undefined) — never override user choices
  let dirty = false;
  if (typeof config.contextLength !== "number" || config.contextLength <= 0) {
    config.contextLength = DEFAULT_AGENT_CONFIG.contextLength;
    dirty = true;
  }
  if (config.provider === "local" && !config.model) {
    config.model = DEFAULT_LOCAL_MODEL_ID;
    dirty = true;
  }
  if (typeof config.maxGenTokens !== "number" || config.maxGenTokens <= 0) {
    config.maxGenTokens = DEFAULT_AGENT_CONFIG.maxGenTokens;
    dirty = true;
  }
  // Migration: upgrade from nvidia to openrouter
  if (config.provider === ("nvidia" as any)) {
    config.provider = "openrouter" as ProviderId;
    config.model = "xiaomi/mimo-v2-pro";
    config.apiUrl = "https://openrouter.ai/api/v1";
    config.apiKey = config.apiKey;
    dirty = true;
  }
  // Migration: split deepgramApiKey into separate sttApiKey / ttsApiKey
  if (config.deepgramApiKey && !config.sttApiKey) {
    config.sttApiKey = config.deepgramApiKey;
    dirty = true;
  }
  if (config.deepgramApiKey && !config.ttsApiKey) {
    config.ttsApiKey = config.deepgramApiKey;
    dirty = true;
  }
  if (dirty) {
    await writeMaybeSecureJson(AGENT_KEY, SECURE_AGENT_KEY, config);
  }
  return config;
}

export async function saveAgentConfig(config: AgentRuntimeConfig): Promise<void> {
  await writeMaybeSecureJson(AGENT_KEY, SECURE_AGENT_KEY, config);
}

export async function loadIntegrationsConfig(): Promise<IntegrationsConfig> {
  return readMaybeSecureJson(INTEGRATIONS_KEY, SECURE_INTEGRATIONS_KEY, DEFAULT_INTEGRATIONS);
}

export async function saveIntegrationsConfig(config: IntegrationsConfig): Promise<void> {
  await writeMaybeSecureJson(INTEGRATIONS_KEY, SECURE_INTEGRATIONS_KEY, config);
}

export async function loadSecurityConfig(): Promise<SecurityConfig> {
  return readJson(SECURITY_KEY, DEFAULT_SECURITY);
}

export async function saveSecurityConfig(config: SecurityConfig): Promise<void> {
  await AsyncStorage.setItem(SECURITY_KEY, JSON.stringify(config));
}

export async function loadDaemonConfig(): Promise<DaemonConfig> {
  return readJson(DAEMON_KEY, DEFAULT_DAEMON_CONFIG);
}

export async function saveDaemonConfig(config: DaemonConfig): Promise<void> {
  await AsyncStorage.setItem(DAEMON_KEY, JSON.stringify(config));
}

export async function loadDeviceToolsConfig(): Promise<MobileToolCapability[]> {
  const raw = await AsyncStorage.getItem(DEVICE_TOOLS_KEY);
  if (!raw) return DEFAULT_DEVICE_TOOLS;

  try {
    const parsed = JSON.parse(raw) as Array<Partial<MobileToolCapability>>;
    const map = new Map((Array.isArray(parsed) ? parsed : []).map((item) => [item.id, item]));
    return DEFAULT_DEVICE_TOOLS.map((item) => {
      const saved = map.get(item.id);
      return {
        ...item,
        enabled: typeof saved?.enabled === "boolean" ? saved.enabled : item.enabled,
      };
    });
  } catch {
    return DEFAULT_DEVICE_TOOLS;
  }
}

export async function saveDeviceToolsConfig(tools: MobileToolCapability[]): Promise<void> {
  await AsyncStorage.setItem(DEVICE_TOOLS_KEY, JSON.stringify(tools));
}

export async function loadChannelsConfig(): Promise<ChannelsConfig> {
  const raw = await AsyncStorage.getItem(CHANNELS_KEY);
  if (!raw) return DEFAULT_CHANNELS_CONFIG;
  try {
    const parsed = JSON.parse(raw) as Record<string, Partial<ChannelConfig>>;
    const result: ChannelsConfig = { ...DEFAULT_CHANNELS_CONFIG };
    for (const key of Object.keys(result)) {
      if (parsed[key]) {
        result[key] = {
          ...result[key],
          ...parsed[key],
          fields: { ...result[key].fields, ...(parsed[key].fields ?? {}) },
        };
      }
    }
    return result;
  } catch {
    return DEFAULT_CHANNELS_CONFIG;
  }
}

export async function saveChannelsConfig(config: ChannelsConfig): Promise<void> {
  await AsyncStorage.setItem(CHANNELS_KEY, JSON.stringify(config));
}

export async function loadProactiveConfig(): Promise<ProactiveConfig> {
  return readJson(PROACTIVE_KEY, DEFAULT_PROACTIVE_CONFIG);
}

export async function saveProactiveConfig(config: ProactiveConfig): Promise<void> {
  await AsyncStorage.setItem(PROACTIVE_KEY, JSON.stringify(config));
}

export async function loadMemoryConfig(): Promise<MemoryConfig> {
  return readJson(MEMORY_KEY, DEFAULT_MEMORY_CONFIG);
}

export async function saveMemoryConfig(config: MemoryConfig): Promise<void> {
  await AsyncStorage.setItem(MEMORY_KEY, JSON.stringify(config));
}

export async function clearSecureConfigCache(): Promise<void> {
  if (Platform.OS !== "android") {
    return;
  }
  await Promise.all([
    removeSecureString(SECURE_AGENT_KEY),
    removeSecureString(SECURE_INTEGRATIONS_KEY),
  ]);
}
