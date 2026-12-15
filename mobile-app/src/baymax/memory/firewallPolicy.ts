/**
 * Baymax 4-Zone Memory & Autonomy Firewall Policy
 *
 * Enforces strict data-ingestion and autonomy boundaries across apps, contacts,
 * and message content:
 *  - Zone 0 (BLINDFOLD): Hard-dropped immediately (banking, UPI, OTP SMS,
 *    password managers, health apps, locked contacts).
 *  - Zone 1 (EPHEMERAL_RAM): Volatile RAM only, wiped immediately after
 *    response, zero overnight REM-Graph storage.
 *  - Zone 2 (MEMORY_APPROVAL): Indexed locally, overnight REM-Graph
 *    consolidation, drafts replies awaiting 1-tap or spoken approval.
 *  - Zone 3 (TWIN_AUTOPILOT): Full overnight graph + style evolution,
 *    autonomous replies when the Confidence Gate passes.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import type { FirewallZoneLevel } from "./remGraphSchema";

export const FirewallZone = {
  BLINDFOLD: 0,
  EPHEMERAL_RAM: 1,
  MEMORY_APPROVAL: 2,
  TWIN_AUTOPILOT: 3,
} as const satisfies Record<string, FirewallZoneLevel>;

export type FirewallZoneName = keyof typeof FirewallZone;

export interface FirewallZoneSpec {
  zone: FirewallZoneLevel;
  name: FirewallZoneName;
  label: string;
  description: string;
  hardDrop: boolean;
  allowRamContext: boolean;
  allowGraphStorage: boolean;
  allowOvernightRem: boolean;
  allowDraftReply: boolean;
  allowAutonomousReply: boolean;
}

export const FIREWALL_ZONE_SPECS: Readonly<Record<FirewallZoneLevel, FirewallZoneSpec>> = {
  0: {
    zone: 0,
    name: "BLINDFOLD",
    label: "Zone 0 · Blindfold",
    description:
      "Hard-dropped at notification/accessibility boundary. Never read, buffered, or stored.",
    hardDrop: true,
    allowRamContext: false,
    allowGraphStorage: false,
    allowOvernightRem: false,
    allowDraftReply: false,
    allowAutonomousReply: false,
  },
  1: {
    zone: 1,
    name: "EPHEMERAL_RAM",
    label: "Zone 1 · Ephemeral RAM",
    description:
      "Volatile in-RAM handling only. Wiped immediately after turn; zero overnight graph storage.",
    hardDrop: false,
    allowRamContext: true,
    allowGraphStorage: false,
    allowOvernightRem: false,
    allowDraftReply: true,
    allowAutonomousReply: false,
  },
  2: {
    zone: 2,
    name: "MEMORY_APPROVAL",
    label: "Zone 2 · Memory + Approval",
    description:
      "Indexed locally with overnight REM-Graph consolidation. Drafts replies awaiting 1-tap or spoken approval.",
    hardDrop: false,
    allowRamContext: true,
    allowGraphStorage: true,
    allowOvernightRem: true,
    allowDraftReply: true,
    allowAutonomousReply: false,
  },
  3: {
    zone: 3,
    name: "TWIN_AUTOPILOT",
    label: "Zone 3 · Twin Autopilot",
    description:
      "Full overnight REM-Graph + persona style evolution with autonomous replies when Confidence Gate passes.",
    hardDrop: false,
    allowRamContext: true,
    allowGraphStorage: true,
    allowOvernightRem: true,
    allowDraftReply: true,
    allowAutonomousReply: true,
  },
};

export interface FirewallOverrides {
  appZones: Record<string, FirewallZoneLevel>;
  contactZones: Record<string, FirewallZoneLevel>;
  lockedContacts: string[];
  updatedAt: number;
}

export interface FirewallClassificationInput {
  appPackage?: string;
  contactId?: string;
  senderLabel?: string;
  contentPreview?: string;
  isSms?: boolean;
}

export interface FirewallDecision {
  zone: FirewallZoneLevel;
  zoneName: FirewallZoneName;
  spec: FirewallZoneSpec;
  reason: string;
  matchedRule:
    | "locked_contact"
    | "sensitive_content"
    | "app_override"
    | "contact_override"
    | "default_app_classifier"
    | "default_fallback";
}

const FIREWALL_OVERRIDES_STORAGE_KEY = "@baymax_firewall_overrides_v1";

/**
 * Default Zone 0 (BLINDFOLD) package prefixes & exact package IDs:
 * banking, UPI, password managers, authenticators, and health/medical apps.
 */
export const DEFAULT_BLINDFOLD_PACKAGES: readonly string[] = [
  // UPI & Payments
  "com.google.android.apps.nbu.paisa.user", // Google Pay (India)
  "com.google.android.apps.walletnfcrel", // Google Wallet
  "com.phonepe.app",
  "net.one97.paytm",
  "in.org.npci.upiapp", // BHIM
  "com.dreamplug.androidapp", // CRED
  "com.paypal.android.p2pmobile",
  "com.venmo",
  "com.squareup.cash",
  // Banking
  "com.sbi.lotusintouch",
  "com.snapwork.hdfc",
  "com.csam.icici.bank.imobile",
  "com.axis.mobile",
  "com.msf.kbank.mobile",
  "com.chase.sig.android",
  "com.infonow.bofa",
  "com.wf.wellsfargomobile",
  "com.citi.citimobile",
  "com.revolut.revolut",
  "com.monzo.android",
  // Password Managers & 2FA Authenticators
  "com.onepassword.android",
  "com.agilebits.onepassword",
  "com.x8bit.bitwarden",
  "com.lastpass.lpandroid",
  "com.dashlane",
  "keepass2android.keepass2android",
  "com.google.android.apps.authenticator2",
  "com.authy.authy",
  "com.azure.authenticator",
  "com.duosecurity.duomobile",
  // Health & Medical
  "com.google.android.apps.healthdata", // Health Connect
  "com.google.android.apps.fitness",
  "com.sec.android.app.shealth",
  "epic.mychart.android",
  "com.practo.fabric",
  "com.aranoah.healthkart.plus", // Tata 1mg
  "com.apollo.patientapp",
  "com.flo.health",
  "com.clue.android",
] as const;

const BLINDFOLD_PACKAGE_KEYWORDS = [
  "bank",
  "banking",
  "upi",
  "wallet",
  "paytm",
  "phonepe",
  "password",
  "keepass",
  "bitwarden",
  "1password",
  "authenticator",
  "health",
  "medical",
  "mychart",
  "pharma",
  "clinic",
] as const;

/**
 * Default Zone 1 (EPHEMERAL_RAM) packages: transient utility/delivery/browser apps
 * whose context may help in the current turn but should never enter overnight memory.
 */
export const DEFAULT_EPHEMERAL_PACKAGES: readonly string[] = [
  "com.android.chrome",
  "org.mozilla.firefox",
  "com.brave.browser",
  "com.ubercab",
  "com.olacabs.customer",
  "in.swiggy.android",
  "com.application.zomato",
  "com.amazon.mShop.android.shopping",
  "com.flipkart.android",
] as const;

/**
 * Default Zone 2 (MEMORY_APPROVAL) communication apps.
 */
export const DEFAULT_MEMORY_APPROVAL_PACKAGES: readonly string[] = [
  "com.whatsapp",
  "com.whatsapp.w4b",
  "org.telegram.messenger",
  "org.thoughtcrime.securesms", // Signal
  "com.Slack",
  "com.microsoft.teams",
  "com.discord",
  "com.google.android.gm",
  "com.google.android.apps.messaging",
  "com.instagram.android",
  "com.linkedin.android",
] as const;

/**
 * Regex patterns for OTP SMS, banking alerts, UPI PINs, and credentials
 * that must ALWAYS be hard-dropped into Zone 0 regardless of app zone.
 */
const BLINDFOLD_CONTENT_PATTERNS: readonly RegExp[] = [
  /\b(?:otp|one[- ]time[- ]password|verification code|security code|passcode|login code)\b/i,
  /\b\d{4,8}\b(?=.*(?:otp|verify|verification|code|login|auth|expires))/i,
  /(?:otp|code|pin)\s*(?:is|:|-)\s*\d{4,8}\b/i,
  /\b(?:upi\s*pin|mpin|atm\s*pin|cvv|card\s*ending|debited|credited|a\/c\s*xx?\d+|imps|neft|rtgs)\b/i,
  /\b(?:aadhaar|pan\s*card|ssn|social security|seed phrase|recovery phrase|private key)\b/i,
];

const DEFAULT_OVERRIDES: FirewallOverrides = {
  appZones: {},
  contactZones: {},
  lockedContacts: [],
  updatedAt: 0,
};

export function getFirewallZoneName(zone: FirewallZoneLevel): FirewallZoneName {
  return FIREWALL_ZONE_SPECS[zone]?.name ?? "BLINDFOLD";
}

export function isSensitiveBlindfoldContent(text?: string): boolean {
  if (!text || !text.trim()) return false;
  return BLINDFOLD_CONTENT_PATTERNS.some((pattern) => pattern.test(text));
}

export function classifyAppZone(
  appPackage?: string,
  overrides?: Partial<FirewallOverrides>,
): { zone: FirewallZoneLevel; matchedRule: FirewallDecision["matchedRule"]; reason: string } {
  if (!appPackage) {
    return {
      zone: FirewallZone.EPHEMERAL_RAM,
      matchedRule: "default_fallback",
      reason: "Unknown app package defaults to Zone 1 (Ephemeral RAM).",
    };
  }

  const normalized = appPackage.trim().toLowerCase();

  // Check explicit per-app override first, except hardcoded blindfold packages
  // cannot be escalated above Zone 0 unless explicitly overridden by exact match
  if (overrides?.appZones && normalized in overrides.appZones) {
    const overrideZone = overrides.appZones[normalized];
    return {
      zone: overrideZone,
      matchedRule: "app_override",
      reason: `User override assigned ${appPackage} to Zone ${overrideZone}.`,
    };
  }
  if (overrides?.appZones && appPackage in overrides.appZones) {
    const overrideZone = overrides.appZones[appPackage];
    return {
      zone: overrideZone,
      matchedRule: "app_override",
      reason: `User override assigned ${appPackage} to Zone ${overrideZone}.`,
    };
  }

  if (
    DEFAULT_BLINDFOLD_PACKAGES.some((pkg) => pkg.toLowerCase() === normalized) ||
    BLINDFOLD_PACKAGE_KEYWORDS.some((kw) => normalized.includes(kw))
  ) {
    return {
      zone: FirewallZone.BLINDFOLD,
      matchedRule: "default_app_classifier",
      reason: `${appPackage} matches sensitive banking/UPI/password/health Blindfold policy.`,
    };
  }

  if (DEFAULT_EPHEMERAL_PACKAGES.some((pkg) => pkg.toLowerCase() === normalized)) {
    return {
      zone: FirewallZone.EPHEMERAL_RAM,
      matchedRule: "default_app_classifier",
      reason: `${appPackage} is classified as transient Zone 1 (Ephemeral RAM).`,
    };
  }

  if (DEFAULT_MEMORY_APPROVAL_PACKAGES.some((pkg) => pkg.toLowerCase() === normalized)) {
    return {
      zone: FirewallZone.MEMORY_APPROVAL,
      matchedRule: "default_app_classifier",
      reason: `${appPackage} is classified as Zone 2 (Memory + Approval).`,
    };
  }

  return {
    zone: FirewallZone.EPHEMERAL_RAM,
    matchedRule: "default_fallback",
    reason: `Unclassified package ${appPackage} defaults safely to Zone 1 (Ephemeral RAM).`,
  };
}

export function classifyContactZone(
  contactId?: string,
  overrides?: Partial<FirewallOverrides>,
): { zone: FirewallZoneLevel | null; matchedRule: FirewallDecision["matchedRule"] | null; reason: string } {
  if (!contactId) {
    return { zone: null, matchedRule: null, reason: "No contact identifier provided." };
  }

  const normalized = contactId.trim().toLowerCase();
  const locked = (overrides?.lockedContacts ?? []).some((c) => c.trim().toLowerCase() === normalized);
  if (locked) {
    return {
      zone: FirewallZone.BLINDFOLD,
      matchedRule: "locked_contact",
      reason: `Contact ${contactId} is locked in Zone 0 (Blindfold).`,
    };
  }

  const contactZones = overrides?.contactZones ?? {};
  if (contactId in contactZones) {
    const zone = contactZones[contactId];
    return {
      zone,
      matchedRule: "contact_override",
      reason: `Contact ${contactId} has explicit Zone ${zone} override.`,
    };
  }
  if (normalized in contactZones) {
    const zone = contactZones[normalized];
    return {
      zone,
      matchedRule: "contact_override",
      reason: `Contact ${contactId} has explicit Zone ${zone} override.`,
    };
  }

  return { zone: null, matchedRule: null, reason: "No contact-specific override." };
}

/**
 * Classifies an incoming event across content, contact, and app rules.
 * Precedence:
 *  1. Locked contact -> Zone 0 (BLINDFOLD)
 *  2. Sensitive content (OTP/UPI/bank/password) -> Zone 0 (BLINDFOLD)
 *  3. Hard-blindfolded app -> Zone 0 (BLINDFOLD)
 *  4. Explicit contact override (capped by Zone 0 app blindfold)
 *  5. App zone classification
 */
export function classifyIncomingEvent(
  input: FirewallClassificationInput,
  overrides?: Partial<FirewallOverrides>,
): FirewallDecision {
  const contactResult = classifyContactZone(input.contactId, overrides);
  if (contactResult.zone === FirewallZone.BLINDFOLD) {
    const spec = FIREWALL_ZONE_SPECS[FirewallZone.BLINDFOLD];
    return {
      zone: FirewallZone.BLINDFOLD,
      zoneName: spec.name,
      spec,
      reason: contactResult.reason,
      matchedRule: "locked_contact",
    };
  }

  if (isSensitiveBlindfoldContent(input.contentPreview)) {
    const spec = FIREWALL_ZONE_SPECS[FirewallZone.BLINDFOLD];
    return {
      zone: FirewallZone.BLINDFOLD,
      zoneName: spec.name,
      spec,
      reason: "Sensitive OTP, banking, UPI, or credential pattern detected — hard-dropped.",
      matchedRule: "sensitive_content",
    };
  }

  const appResult = classifyAppZone(input.appPackage, overrides);
  if (appResult.zone === FirewallZone.BLINDFOLD) {
    const spec = FIREWALL_ZONE_SPECS[FirewallZone.BLINDFOLD];
    return {
      zone: FirewallZone.BLINDFOLD,
      zoneName: spec.name,
      spec,
      reason: appResult.reason,
      matchedRule: appResult.matchedRule,
    };
  }

  if (contactResult.zone !== null && contactResult.matchedRule) {
    const spec = FIREWALL_ZONE_SPECS[contactResult.zone];
    return {
      zone: contactResult.zone,
      zoneName: spec.name,
      spec,
      reason: contactResult.reason,
      matchedRule: contactResult.matchedRule,
    };
  }

  const spec = FIREWALL_ZONE_SPECS[appResult.zone];
  return {
    zone: appResult.zone,
    zoneName: spec.name,
    spec,
    reason: appResult.reason,
    matchedRule: appResult.matchedRule,
  };
}

export function canPersistToGraph(zone: FirewallZoneLevel): boolean {
  return FIREWALL_ZONE_SPECS[zone]?.allowGraphStorage ?? false;
}

export function canRunOvernightRem(zone: FirewallZoneLevel): boolean {
  return FIREWALL_ZONE_SPECS[zone]?.allowOvernightRem ?? false;
}

export function canAutoReplyInZone(zone: FirewallZoneLevel): boolean {
  return FIREWALL_ZONE_SPECS[zone]?.allowAutonomousReply ?? false;
}

export async function loadFirewallOverrides(): Promise<FirewallOverrides> {
  try {
    const raw = await AsyncStorage.getItem(FIREWALL_OVERRIDES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OVERRIDES, appZones: {}, contactZones: {}, lockedContacts: [] };
    const parsed = JSON.parse(raw) as Partial<FirewallOverrides> | null;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_OVERRIDES, appZones: {}, contactZones: {}, lockedContacts: [] };
    }
    return {
      appZones: parsed.appZones && typeof parsed.appZones === "object" ? parsed.appZones : {},
      contactZones:
        parsed.contactZones && typeof parsed.contactZones === "object" ? parsed.contactZones : {},
      lockedContacts: Array.isArray(parsed.lockedContacts)
        ? parsed.lockedContacts.map(String)
        : [],
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return { ...DEFAULT_OVERRIDES, appZones: {}, contactZones: {}, lockedContacts: [] };
  }
}

export async function saveFirewallOverrides(overrides: FirewallOverrides): Promise<void> {
  const payload: FirewallOverrides = {
    ...overrides,
    updatedAt: Date.now(),
  };
  await AsyncStorage.setItem(FIREWALL_OVERRIDES_STORAGE_KEY, JSON.stringify(payload));
}

export async function setAppZoneOverride(
  appPackage: string,
  zone: FirewallZoneLevel,
): Promise<FirewallOverrides> {
  const current = await loadFirewallOverrides();
  const next: FirewallOverrides = {
    ...current,
    appZones: { ...current.appZones, [appPackage.trim().toLowerCase()]: zone },
    updatedAt: Date.now(),
  };
  await saveFirewallOverrides(next);
  return next;
}

export async function removeAppZoneOverride(appPackage: string): Promise<FirewallOverrides> {
  const current = await loadFirewallOverrides();
  const nextAppZones = { ...current.appZones };
  delete nextAppZones[appPackage.trim().toLowerCase()];
  delete nextAppZones[appPackage];
  const next: FirewallOverrides = {
    ...current,
    appZones: nextAppZones,
    updatedAt: Date.now(),
  };
  await saveFirewallOverrides(next);
  return next;
}

export async function setContactZoneOverride(
  contactId: string,
  zone: FirewallZoneLevel,
): Promise<FirewallOverrides> {
  const current = await loadFirewallOverrides();
  const normalized = contactId.trim();
  const lockedContacts =
    zone === FirewallZone.BLINDFOLD
      ? Array.from(new Set([...current.lockedContacts, normalized]))
      : current.lockedContacts.filter((c) => c.toLowerCase() !== normalized.toLowerCase());
  const next: FirewallOverrides = {
    ...current,
    contactZones: { ...current.contactZones, [normalized]: zone },
    lockedContacts,
    updatedAt: Date.now(),
  };
  await saveFirewallOverrides(next);
  return next;
}

export async function removeContactZoneOverride(contactId: string): Promise<FirewallOverrides> {
  const current = await loadFirewallOverrides();
  const normalized = contactId.trim().toLowerCase();
  const nextContactZones = { ...current.contactZones };
  for (const key of Object.keys(nextContactZones)) {
    if (key.toLowerCase() === normalized) {
      delete nextContactZones[key];
    }
  }
  const next: FirewallOverrides = {
    ...current,
    contactZones: nextContactZones,
    lockedContacts: current.lockedContacts.filter((c) => c.toLowerCase() !== normalized),
    updatedAt: Date.now(),
  };
  await saveFirewallOverrides(next);
  return next;
}

export async function lockContact(contactId: string): Promise<FirewallOverrides> {
  return setContactZoneOverride(contactId, FirewallZone.BLINDFOLD);
}

export async function resetFirewallOverrides(): Promise<void> {
  await AsyncStorage.removeItem(FIREWALL_OVERRIDES_STORAGE_KEY);
}
