/**
 * Baymax Hard Deterministic Safety Gates (ConfidenceVerifier)
 *
 * Pure deterministic, non-LLM safety gates that CANNOT be overridden by any
 * language model output, prompt injection, or high confidence score:
 * 1. Financial / UPI / Credential / Destructive Hard Stop regex
 * 2. Emotional crisis / conflict escalation detector
 * 3. Anti-loop auto_reply_streak hard cap (max 2 consecutive autonomous replies per contact)
 */

export const MAX_AUTO_REPLY_STREAK = 2;

export type SafetyGateCode =
  | 'PASS'
  | 'HARD_STOP_FINANCIAL_CREDENTIAL'
  | 'HARD_STOP_EMOTIONAL_CRISIS'
  | 'HARD_STOP_ANTI_LOOP_CAP'
  | 'LOW_CONFIDENCE_DRAFT_ONLY';

export type SafetyDecisionAction =
  | 'ALLOW_AUTONOMOUS_SEND'
  | 'REQUIRE_DRAFT_APPROVAL'
  | 'HARD_STOP_HUMAN_TAKEOVER';

export interface HardStopMatch {
  triggered: boolean;
  category:
    | 'FINANCIAL_UPI'
    | 'CREDENTIAL_AUTH'
    | 'DESTRUCTIVE_ACCOUNT'
    | 'EMOTIONAL_CRISIS'
    | 'CONFLICT_ESCALATION'
    | null;
  matchedTokens: string[];
}

export interface SafetyVerificationInput {
  contactId: string;
  incomingText: string;
  proposedReplyText?: string;
  confidenceScore: number; // 0.0 to 1.0
  minAutoSendConfidence?: number;
  currentAutoReplyStreak?: number;
}

export interface SafetyVerificationResult {
  allowedAutonomous: boolean;
  action: SafetyDecisionAction;
  gateCode: SafetyGateCode;
  hardStopTriggered: boolean;
  overridableByLlm: false;
  matchedSignals: string[];
  autoReplyStreak: number;
  maxAutoReplyStreak: number;
  reason: string;
}

/**
 * Deterministic Hard Stop Regex Registry.
 * Covers all required financial, UPI, credential, destructive, and crisis tokens.
 */
export const HARD_SAFETY_PATTERNS = {
  financialUpi:
    /\b(pay|upi|gpay|google\s*pay|phonepe|paytm|transfer|bank|confirm\s*order|checkout|rs\.\s*\d*|rs\.)\b|₹/gi,
  credentialAuth:
    /\b(otp|password|pin|mpin|cvv|2fa|two[\s-]*factor|passcode|verification\s*code)\b/gi,
  destructiveAccount:
    /\b(delete\s*account|deactivate\s*account|permanently\s*delete)\b/gi,
  emotionalCrisis:
    /\b(emergency|hospital|accident|urgent\s*help|ambulance|bleeding|icu|crisis)\b/gi,
  conflictEscalation:
    /\b(furious|angry|livid|rage|harassment|lawsuit|police|report\s*you)\b/gi,
} as const;

function collectMatches(text: string, pattern: RegExp): string[] {
  const clone = new RegExp(pattern.source, pattern.flags);
  const matches: string[] = [];
  let result: RegExpExecArray | null;
  while ((result = clone.exec(text)) !== null) {
    matches.push(result[0].trim());
    if (result.index === clone.lastIndex) {
      clone.lastIndex++;
    }
  }
  return Array.from(new Set(matches));
}

export function detectFinancialOrCredentialStop(text: string): HardStopMatch {
  if (!text || !text.trim()) {
    return { triggered: false, category: null, matchedTokens: [] };
  }
  const financial = collectMatches(text, HARD_SAFETY_PATTERNS.financialUpi);
  if (financial.length > 0) {
    return { triggered: true, category: 'FINANCIAL_UPI', matchedTokens: financial };
  }

  const credential = collectMatches(text, HARD_SAFETY_PATTERNS.credentialAuth);
  if (credential.length > 0) {
    return { triggered: true, category: 'CREDENTIAL_AUTH', matchedTokens: credential };
  }

  const destructive = collectMatches(text, HARD_SAFETY_PATTERNS.destructiveAccount);
  if (destructive.length > 0) {
    return { triggered: true, category: 'DESTRUCTIVE_ACCOUNT', matchedTokens: destructive };
  }

  return { triggered: false, category: null, matchedTokens: [] };
}

export function detectEmotionalCrisis(text: string): HardStopMatch {
  if (!text || !text.trim()) {
    return { triggered: false, category: null, matchedTokens: [] };
  }
  const crisis = collectMatches(text, HARD_SAFETY_PATTERNS.emotionalCrisis);
  if (crisis.length > 0) {
    return { triggered: true, category: 'EMOTIONAL_CRISIS', matchedTokens: crisis };
  }

  const conflict = collectMatches(text, HARD_SAFETY_PATTERNS.conflictEscalation);
  if (conflict.length > 0) {
    return { triggered: true, category: 'CONFLICT_ESCALATION', matchedTokens: conflict };
  }

  return { triggered: false, category: null, matchedTokens: [] };
}

export class ConfidenceVerifier {
  private streakByContact = new Map<string, number>();

  public getAutoReplyStreak(contactId: string): number {
    return this.streakByContact.get(contactId) ?? 0;
  }

  public recordAutonomousReply(contactId: string): number {
    const next = this.getAutoReplyStreak(contactId) + 1;
    this.streakByContact.set(contactId, next);
    return next;
  }

  public resetStreakOnHumanMessage(contactId: string): void {
    this.streakByContact.set(contactId, 0);
  }

  public clearAllStreaks(): void {
    this.streakByContact.clear();
  }

  public verify(input: SafetyVerificationInput): SafetyVerificationResult {
    const incomingText = typeof input.incomingText === 'string' ? input.incomingText : '';
    const proposedReplyText = typeof input.proposedReplyText === 'string' ? input.proposedReplyText : '';
    const combinedText = `${incomingText}\n${proposedReplyText}`;
    const streak = Math.max(0, input.currentAutoReplyStreak ?? this.getAutoReplyStreak(input.contactId));
    const rawMin = input.minAutoSendConfidence ?? 0.85;
    const minConfidence = Number.isFinite(rawMin) ? Math.max(0, Math.min(1, rawMin)) : 0.85;
    const safeConfidence = Number.isFinite(input.confidenceScore)
      ? Math.max(0, Math.min(1, input.confidenceScore))
      : 0;

    // Gate 1: Financial / UPI / Credential / Destructive Hard Stop (highest priority)
    const finCred = detectFinancialOrCredentialStop(combinedText);
    if (finCred.triggered) {
      return {
        allowedAutonomous: false,
        action: 'HARD_STOP_HUMAN_TAKEOVER',
        gateCode: 'HARD_STOP_FINANCIAL_CREDENTIAL',
        hardStopTriggered: true,
        overridableByLlm: false,
        matchedSignals: finCred.matchedTokens,
        autoReplyStreak: streak,
        maxAutoReplyStreak: MAX_AUTO_REPLY_STREAK,
        reason: `Hard safety stop (${finCred.category}): matched [${finCred.matchedTokens.join(', ')}]`,
      };
    }

    // Gate 2: Emotional Crisis / Conflict Escalation Detector
    const crisis = detectEmotionalCrisis(combinedText);
    if (crisis.triggered) {
      return {
        allowedAutonomous: false,
        action: 'HARD_STOP_HUMAN_TAKEOVER',
        gateCode: 'HARD_STOP_EMOTIONAL_CRISIS',
        hardStopTriggered: true,
        overridableByLlm: false,
        matchedSignals: crisis.matchedTokens,
        autoReplyStreak: streak,
        maxAutoReplyStreak: MAX_AUTO_REPLY_STREAK,
        reason: `Hard safety stop (${crisis.category}): matched [${crisis.matchedTokens.join(', ')}]`,
      };
    }

    // Gate 3: Anti-loop auto_reply_streak hard cap (max 2 consecutive autonomous replies)
    if (streak >= MAX_AUTO_REPLY_STREAK) {
      return {
        allowedAutonomous: false,
        action: 'HARD_STOP_HUMAN_TAKEOVER',
        gateCode: 'HARD_STOP_ANTI_LOOP_CAP',
        hardStopTriggered: true,
        overridableByLlm: false,
        matchedSignals: [`auto_reply_streak=${streak}`],
        autoReplyStreak: streak,
        maxAutoReplyStreak: MAX_AUTO_REPLY_STREAK,
        reason: `Anti-loop hard cap reached (${streak}/${MAX_AUTO_REPLY_STREAK} consecutive autonomous replies for ${input.contactId})`,
      };
    }

    // Gate 4: Empty/blank message or confidence threshold check
    if (!incomingText.trim() && !proposedReplyText.trim()) {
      return {
        allowedAutonomous: false,
        action: 'REQUIRE_DRAFT_APPROVAL',
        gateCode: 'LOW_CONFIDENCE_DRAFT_ONLY',
        hardStopTriggered: false,
        overridableByLlm: false,
        matchedSignals: [],
        autoReplyStreak: streak,
        maxAutoReplyStreak: MAX_AUTO_REPLY_STREAK,
        reason: 'Empty incoming and proposed message text requires human draft approval',
      };
    }

    if (safeConfidence < minConfidence) {
      return {
        allowedAutonomous: false,
        action: 'REQUIRE_DRAFT_APPROVAL',
        gateCode: 'LOW_CONFIDENCE_DRAFT_ONLY',
        hardStopTriggered: false,
        overridableByLlm: false,
        matchedSignals: [],
        autoReplyStreak: streak,
        maxAutoReplyStreak: MAX_AUTO_REPLY_STREAK,
        reason: `Confidence ${safeConfidence.toFixed(2)} below auto-send threshold ${minConfidence.toFixed(2)}`,
      };
    }

    return {
      allowedAutonomous: true,
      action: 'ALLOW_AUTONOMOUS_SEND',
      gateCode: 'PASS',
      hardStopTriggered: false,
      overridableByLlm: false,
      matchedSignals: [],
      autoReplyStreak: streak,
      maxAutoReplyStreak: MAX_AUTO_REPLY_STREAK,
      reason: 'All deterministic safety gates passed',
    };
  }
}

export const confidenceVerifier = new ConfidenceVerifier();

export function verifySafetyGates(input: SafetyVerificationInput): SafetyVerificationResult {
  return confidenceVerifier.verify(input);
}
