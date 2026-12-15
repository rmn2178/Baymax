/**
 * Baymax Core Modules Barrel
 *
 * Cleanly re-exports `memory`, `persona`, and `shadowscreen` subsystems
 * without circular dependencies or symbol collisions.
 */

export * as memory from "./memory";
export * as persona from "./persona";
export * as shadowscreen from "./shadowscreen";

export * from "./memory";
export * from "./shadowscreen";

export {
  ConfidenceVerifier,
  confidenceVerifier,
  verifySafetyGates,
  detectFinancialOrCredentialStop,
  detectEmotionalCrisis,
  HARD_SAFETY_PATTERNS,
  MAX_AUTO_REPLY_STREAK,
  PersonaTwinEngine,
  personaTwinEngine,
  InMemoryOutwardTwinDAO,
  adaptReplyToPersonaPolicy,
  assertOutwardTwinOnly,
  REM_STAGE5_EDITS_STORAGE_KEY,
  type SafetyGateCode,
  type SafetyDecisionAction,
  type HardStopMatch,
  type SafetyVerificationInput,
  type SafetyVerificationResult,
  type PersonaStyleCode,
  type ContactRelationship,
  type EmojiDensity,
  type PersonaPolicy,
  type OutwardTwinMemoryRecord,
  type OutwardTwinDAO as PersonaOutwardTwinDAO,
  type IncomingPersonaMessage,
  type PersonaReplyDecision,
  type RemStage5EditLogEntry,
  type PersonaStorageAdapter,
} from "./persona";
