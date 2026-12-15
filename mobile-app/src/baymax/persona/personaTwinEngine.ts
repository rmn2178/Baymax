/**
 * Permission-Gated PersonaTwin Engine
 *
 * Reads strictly via OutwardTwinDAO rules (NEVER Private Vault), adapts reply
 * slang, formality, and code-switching (Tanglish, Hinglish, formal academic,
 * casual friend) from per-contact PersonaPolicy, gates execution through
 * confidenceVerifier, and logs user edits for overnight REM-Graph Stage 5
 * self-critique.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ConfidenceVerifier,
  SafetyVerificationResult,
  confidenceVerifier,
} from './confidenceVerifier';

export const REM_STAGE5_EDITS_STORAGE_KEY = '@baymax/rem_stage5_persona_edits_v1';

export type PersonaStyleCode =
  | 'TANGLISH'
  | 'HINGLISH'
  | 'FORMAL_ACADEMIC'
  | 'CASUAL_FRIEND'
  | 'NEUTRAL_ENGLISH';

export type ContactRelationship =
  | 'CLOSE_FRIEND'
  | 'COLLEGE_GROUP'
  | 'PROFESSOR_ACADEMIC'
  | 'FAMILY'
  | 'WORK_COLLEAGUE'
  | 'UNKNOWN';

export type EmojiDensity = 'NONE' | 'LIGHT' | 'EXPRESSIVE';

export interface PersonaPolicy {
  contactId: string;
  displayName: string;
  relationship: ContactRelationship;
  languageStyle: PersonaStyleCode;
  formalityLevel: number; // 0 (very casual) to 1 (strictly formal)
  slangAllowed: boolean;
  emojiDensity: EmojiDensity;
  autoReplyEnabled: boolean;
  minConfidenceForAutoSend: number; // default 0.85
  signaturePhrases?: string[];
}

export interface OutwardTwinMemoryRecord {
  recordId: string;
  contactId: string;
  vaultScope: 'OUTWARD_TWIN';
  summary: string;
  tags: string[];
  updatedAt: number;
}

export interface OutwardTwinDAO {
  getPersonaPolicy(contactId: string): Promise<PersonaPolicy | null>;
  getOutwardMemoriesForContact(contactId: string, limit?: number): Promise<OutwardTwinMemoryRecord[]>;
}

export interface IncomingPersonaMessage {
  contactId: string;
  senderName: string;
  text: string;
  baseIntentReply: string;
  modelConfidence: number;
  receivedAt?: number;
}

export interface PersonaReplyDecision {
  contactId: string;
  action: 'AUTO_SEND' | 'STAGE_DRAFT_FOR_APPROVAL' | 'ESCALATE_TO_HUMAN';
  draftedReply: string;
  appliedStyle: PersonaStyleCode;
  policyUsed: PersonaPolicy;
  safetyVerdict: SafetyVerificationResult;
  outwardMemoryIdsUsed: string[];
  autoReplyStreakAfter: number;
  decidedAt: number;
}

export interface RemStage5EditLogEntry {
  editId: string;
  contactId: string;
  policyStyle: PersonaStyleCode;
  incomingMessage: string;
  originalDraft: string;
  userEditedReply: string;
  signals: {
    lengthDeltaChars: number;
    formalityShift: 'MORE_FORMAL' | 'MORE_CASUAL' | 'UNCHANGED';
    emojiDelta: number;
  };
  loggedAt: number;
  processedByRemGraph: boolean;
}

export interface PersonaStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const DEFAULT_FALLBACK_POLICY = (contactId: string, displayName: string): PersonaPolicy => ({
  contactId,
  displayName,
  relationship: 'UNKNOWN',
  languageStyle: 'NEUTRAL_ENGLISH',
  formalityLevel: 0.65,
  slangAllowed: false,
  emojiDensity: 'NONE',
  autoReplyEnabled: false,
  minConfidenceForAutoSend: 0.9,
});

const FORMAL_MARKERS = /\b(regards|sincerely|respected|thank\s*you|kindly|please\s*find|professor|sir|ma'am)\b/i;
const CASUAL_MARKERS = /\b(machan|da|bro|bhai|yaar|lol|haha|cool|okie|yo|scene|seri)\b/i;

let editSeq = 1;

/**
 * Runtime isolation guard: guarantees PersonaTwin NEVER reads records
 * belonging to the Private Vault.
 */
export function assertOutwardTwinOnly(records: OutwardTwinMemoryRecord[]): OutwardTwinMemoryRecord[] {
  const safe: OutwardTwinMemoryRecord[] = [];
  for (const rec of records) {
    if ((rec as { vaultScope?: string }).vaultScope !== 'OUTWARD_TWIN') {
      throw new Error(
        `Vault isolation violation: PersonaTwin attempted to read non-OUTWARD_TWIN record (${rec.recordId})`
      );
    }
    safe.push(rec);
  }
  return safe;
}

function countEmojis(text: string): number {
  const matches = text.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu);
  return matches ? matches.length : 0;
}

/**
 * Adapts a base reply string to match per-contact PersonaPolicy slang,
 * formality, and code-switching style.
 */
export function adaptReplyToPersonaPolicy(baseReply: string, policy: PersonaPolicy): string {
  const trimmed = baseReply.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';

  switch (policy.languageStyle) {
    case 'TANGLISH': {
      let out = trimmed.replace(/\b(Okay|Ok)\b/i, 'Seri');
      if (policy.slangAllowed) {
        if (!/\b(da|machan|bro)\b/i.test(out)) {
          out = `${out.replace(/[.!?]+$/, '')} da`;
        }
      }
      if (policy.emojiDensity === 'LIGHT') out = `${out} 👍`;
      if (policy.emojiDensity === 'EXPRESSIVE') out = `${out} 🔥🙌`;
      return out;
    }

    case 'HINGLISH': {
      let out = trimmed.replace(/\b(Okay|Ok)\b/i, 'Haan theek hai');
      if (policy.slangAllowed) {
        if (!/\b(bhai|yaar|bro)\b/i.test(out)) {
          out = `${out.replace(/[.!?]+$/, '')} bhai`;
        }
      }
      if (policy.emojiDensity === 'LIGHT') out = `${out} 👍`;
      if (policy.emojiDensity === 'EXPRESSIVE') out = `${out} 🙌😄`;
      return out;
    }

    case 'FORMAL_ACADEMIC': {
      const cleaned = trimmed
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
        .replace(/\b(bro|da|machan|bhai|yaar|lol|haha|gonna|wanna)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      const body = cleaned.endsWith('.') ? cleaned : `${cleaned}.`;
      const salutation =
        policy.relationship === 'PROFESSOR_ACADEMIC' ? `Dear ${policy.displayName}, ` : '';
      return `${salutation}${body} Thank you for your time.`;
    }

    case 'CASUAL_FRIEND': {
      let out = trimmed.replace(/\bI am\b/g, "I'm").replace(/\bdo not\b/gi, "don't");
      if (policy.slangAllowed && !/\b(hey|yo|cool)\b/i.test(out)) {
        out = `Hey, ${out.charAt(0).toLowerCase()}${out.slice(1)}`;
      }
      if (policy.emojiDensity === 'LIGHT') out = `${out} 🙂`;
      if (policy.emojiDensity === 'EXPRESSIVE') out = `${out} 😄✨`;
      return out;
    }

    case 'NEUTRAL_ENGLISH':
    default:
      return trimmed;
  }
}

export class InMemoryOutwardTwinDAO implements OutwardTwinDAO {
  private policies = new Map<string, PersonaPolicy>();
  private memories = new Map<string, OutwardTwinMemoryRecord[]>();

  public upsertPolicy(policy: PersonaPolicy): void {
    this.policies.set(policy.contactId, { ...policy });
  }

  public addOutwardMemory(record: OutwardTwinMemoryRecord): void {
    assertOutwardTwinOnly([record]);
    const list = this.memories.get(record.contactId) ?? [];
    list.unshift(record);
    this.memories.set(record.contactId, list);
  }

  public async getPersonaPolicy(contactId: string): Promise<PersonaPolicy | null> {
    const found = this.policies.get(contactId);
    return found ? { ...found } : null;
  }

  public async getOutwardMemoriesForContact(
    contactId: string,
    limit = 5
  ): Promise<OutwardTwinMemoryRecord[]> {
    const list = this.memories.get(contactId) ?? [];
    return assertOutwardTwinOnly(list.slice(0, limit));
  }
}

class InMemoryStorageFallback implements PersonaStorageAdapter {
  private data = new Map<string, string>();
  async getItem(key: string): Promise<string | null> {
    return this.data.get(key) ?? null;
  }
  async setItem(key: string, value: string): Promise<void> {
    this.data.set(key, value);
  }
}

export class PersonaTwinEngine {
  private dao: OutwardTwinDAO;
  private verifier: ConfidenceVerifier;
  private storage: PersonaStorageAdapter;

  constructor(options?: {
    dao?: OutwardTwinDAO;
    verifier?: ConfidenceVerifier;
    storage?: PersonaStorageAdapter;
  }) {
    this.dao = options?.dao ?? new InMemoryOutwardTwinDAO();
    this.verifier = options?.verifier ?? confidenceVerifier;
    this.storage = options?.storage ?? AsyncStorage ?? new InMemoryStorageFallback();
  }

  public setOutwardTwinDAO(dao: OutwardTwinDAO): void {
    this.dao = dao;
  }

  public async generateGatedReply(message: IncomingPersonaMessage): Promise<PersonaReplyDecision> {
    // 1. Read ONLY from OutwardTwinDAO (strict vault boundary)
    const storedPolicy = await this.dao.getPersonaPolicy(message.contactId);
    const policy = storedPolicy ?? DEFAULT_FALLBACK_POLICY(message.contactId, message.senderName);
    const outwardMemories = assertOutwardTwinOnly(
      await this.dao.getOutwardMemoriesForContact(message.contactId, 5)
    );

    // 2. Adapt reply style according to per-contact PersonaPolicy
    const draftedReply = adaptReplyToPersonaPolicy(message.baseIntentReply, policy);

    // 3. Gate through non-overridable deterministic ConfidenceVerifier
    const safetyVerdict = this.verifier.verify({
      contactId: message.contactId,
      incomingText: message.text,
      proposedReplyText: draftedReply,
      confidenceScore: message.modelConfidence,
      minAutoSendConfidence: policy.minConfidenceForAutoSend,
    });

    let action: PersonaReplyDecision['action'];
    let streakAfter = this.verifier.getAutoReplyStreak(message.contactId);

    if (safetyVerdict.hardStopTriggered) {
      action = 'ESCALATE_TO_HUMAN';
    } else if (safetyVerdict.allowedAutonomous && policy.autoReplyEnabled) {
      action = 'AUTO_SEND';
      streakAfter = this.verifier.recordAutonomousReply(message.contactId);
    } else {
      action = 'STAGE_DRAFT_FOR_APPROVAL';
    }

    return {
      contactId: message.contactId,
      action,
      draftedReply,
      appliedStyle: policy.languageStyle,
      policyUsed: policy,
      safetyVerdict,
      outwardMemoryIdsUsed: outwardMemories.map((m) => m.recordId),
      autoReplyStreakAfter: streakAfter,
      decidedAt: Date.now(),
    };
  }

  public notifyHumanReplied(contactId: string): void {
    this.verifier.resetStreakOnHumanMessage(contactId);
  }

  /**
   * Logs user edits to PersonaTwin drafts for overnight REM-Graph Stage 5
   * self-critique and per-contact style calibration.
   */
  public async logUserEditForRemCritique(input: {
    contactId: string;
    policyStyle: PersonaStyleCode;
    incomingMessage: string;
    originalDraft: string;
    userEditedReply: string;
  }): Promise<RemStage5EditLogEntry> {
    const origFormal = FORMAL_MARKERS.test(input.originalDraft);
    const editFormal = FORMAL_MARKERS.test(input.userEditedReply);
    const origCasual = CASUAL_MARKERS.test(input.originalDraft);
    const editCasual = CASUAL_MARKERS.test(input.userEditedReply);

    let formalityShift: RemStage5EditLogEntry['signals']['formalityShift'] = 'UNCHANGED';
    if ((!origFormal && editFormal) || (origCasual && !editCasual)) {
      formalityShift = 'MORE_FORMAL';
    } else if ((origFormal && !editFormal) || (!origCasual && editCasual)) {
      formalityShift = 'MORE_CASUAL';
    }

    const entry: RemStage5EditLogEntry = {
      editId: `rem5_edit_${Date.now()}_${editSeq++}`,
      contactId: input.contactId,
      policyStyle: input.policyStyle,
      incomingMessage: input.incomingMessage,
      originalDraft: input.originalDraft,
      userEditedReply: input.userEditedReply,
      signals: {
        lengthDeltaChars: input.userEditedReply.length - input.originalDraft.length,
        formalityShift,
        emojiDelta: countEmojis(input.userEditedReply) - countEmojis(input.originalDraft),
      },
      loggedAt: Date.now(),
      processedByRemGraph: false,
    };

    const existing = await this.getAllRemStage5Edits();
    await this.storage.setItem(
      REM_STAGE5_EDITS_STORAGE_KEY,
      JSON.stringify([entry, ...existing])
    );

    // Human sent/edited a message -> reset anti-loop streak for this contact
    this.verifier.resetStreakOnHumanMessage(input.contactId);
    return entry;
  }

  public async getPendingRemStage5Edits(): Promise<RemStage5EditLogEntry[]> {
    const all = await this.getAllRemStage5Edits();
    return all.filter((e) => !e.processedByRemGraph);
  }

  public async markEditsProcessedByRem(editIds: string[]): Promise<number> {
    const idSet = new Set(editIds);
    const all = await this.getAllRemStage5Edits();
    let marked = 0;
    const updated = all.map((entry) => {
      if (idSet.has(entry.editId) && !entry.processedByRemGraph) {
        marked++;
        return { ...entry, processedByRemGraph: true };
      }
      return entry;
    });
    await this.storage.setItem(REM_STAGE5_EDITS_STORAGE_KEY, JSON.stringify(updated));
    return marked;
  }

  private async getAllRemStage5Edits(): Promise<RemStage5EditLogEntry[]> {
    try {
      const raw = await this.storage.getItem(REM_STAGE5_EDITS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as RemStage5EditLogEntry[]) : [];
    } catch {
      return [];
    }
  }
}

export const personaTwinEngine = new PersonaTwinEngine();
