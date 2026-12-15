/**
 * Self-Compiling Voice Automations
 *
 * Compiles natural-language native-tongue rules (English, Tanglish, Hinglish)
 * into validated, editable local JSON Trigger-Action pipelines persisted in
 * AsyncStorage.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

export const VOICE_AUTOMATIONS_STORAGE_KEY = '@baymax/voice_automations_v1';

export type AutomationTriggerType =
  | 'CHARGER_CONNECTED'
  | 'CHARGER_DISCONNECTED'
  | 'TIME_SCHEDULE'
  | 'BATTERY_LEVEL'
  | 'WIFI_CONNECTED'
  | 'LOCATION_ARRIVE'
  | 'NOTIFICATION_RECEIVED'
  | 'APP_LAUNCHED'
  | 'VOICE_PHRASE';

export type AutomationConditionType =
  | 'TIME_WINDOW'
  | 'DAY_OF_WEEK'
  | 'BATTERY_BELOW'
  | 'THERMAL_BELOW'
  | 'SCREEN_OFF';

export type AutomationActionType =
  | 'SET_DND'
  | 'CHECK_WHATSAPP_GROUP'
  | 'ADJUST_ALARM'
  | 'RUN_REM_GRAPH'
  | 'CHECK_CALENDAR'
  | 'STAGE_CART'
  | 'CHECK_PORTAL'
  | 'CHECK_CAB_FARE'
  | 'SEND_WHATSAPP_REPLY'
  | 'SET_SILENT_MODE'
  | 'NOTIFY_USER';

export interface AutomationTrigger {
  type: AutomationTriggerType;
  params: Record<string, string | number | boolean>;
}

export interface AutomationCondition {
  type: AutomationConditionType;
  params: Record<string, string | number | boolean | string[]>;
}

export interface AutomationAction {
  stepOrder: number;
  type: AutomationActionType;
  label: string;
  params: Record<string, string | number | boolean>;
  requiresShadowScreen: boolean;
}

export interface RuleValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface VoiceAutomationRule {
  id: string;
  name: string;
  sourceUtterance: string;
  languageHint: 'en' | 'tanglish' | 'hinglish' | 'auto';
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  triggers: AutomationTrigger[];
  conditions: AutomationCondition[];
  actions: AutomationAction[];
  validation: RuleValidationResult;
}

export interface KeyValueStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const UNSAFE_COMPILE_ACTION_PATTERN =
  /\b(auto[\s-]*pay|pay\s+upi|send\s+money|transfer\s+money|enter\s+otp|delete\s+account|confirm\s+order)\b/i;

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
const WEEKEND = ['SAT', 'SUN'];

let ruleSeq = 1;

function parseTimeTo24Hour(raw: string): string | null {
  const match = raw.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (!match) {
    const twentyFour = raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (!twentyFour) return null;
    return `${twentyFour[1].padStart(2, '0')}:${twentyFour[2]}`;
  }
  let hours = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const meridiem = match[3].toLowerCase();
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function detectLanguageHint(utterance: string): VoiceAutomationRule['languageHint'] {
  if (/\b(machan|da|seri|panna|podu|kalai|nightu|charge\s*poda)\b/i.test(utterance)) {
    return 'tanglish';
  }
  if (/\b(bhai|yaar|jab|kar\s*dena|laga\s*dena|subah|raat|chalu)\b/i.test(utterance)) {
    return 'hinglish';
  }
  return 'en';
}

export function validateAutomationRule(
  rule: Pick<VoiceAutomationRule, 'sourceUtterance' | 'triggers' | 'conditions' | 'actions'>
): RuleValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (UNSAFE_COMPILE_ACTION_PATTERN.test(rule.sourceUtterance)) {
    errors.push(
      'Rule contains a Hard Safety Stop action (financial/UPI/OTP/destructive) which cannot be autonomously automated.'
    );
  }

  if (!rule.triggers || rule.triggers.length === 0) {
    errors.push('At least one trigger is required.');
  }

  if (!rule.actions || rule.actions.length === 0) {
    errors.push('At least one action is required.');
  }

  for (const cond of rule.conditions ?? []) {
    if (cond.type === 'TIME_WINDOW' && !cond.params.after && !cond.params.before) {
      errors.push('TIME_WINDOW condition must specify an "after" or "before" HH:MM value.');
    }
  }

  if ((rule.actions ?? []).some((a) => a.type === 'RUN_REM_GRAPH')) {
    const hasChargerTrigger = (rule.triggers ?? []).some((t) => t.type === 'CHARGER_CONNECTED');
    if (!hasChargerTrigger) {
      warnings.push('REM-Graph works best when gated on CHARGER_CONNECTED to preserve battery.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Compiles a natural-language voice instruction into a structured, editable
 * local JSON Trigger-Action pipeline.
 */
export function compileVoiceRule(
  utterance: string,
  options?: { name?: string; enabled?: boolean }
): VoiceAutomationRule {
  const text = utterance.trim();
  const triggers: AutomationTrigger[] = [];
  const conditions: AutomationCondition[] = [];
  const actions: AutomationAction[] = [];

  // 1. Parse Triggers
  if (/\b(plug\s*in|charger|charging|charge\s*poda|charge\s*pe)\b/i.test(text)) {
    triggers.push({ type: 'CHARGER_CONNECTED', params: { powerSource: 'AC_OR_USB' } });
  } else if (/\b(unplug|disconnect\s*charger)\b/i.test(text)) {
    triggers.push({ type: 'CHARGER_DISCONNECTED', params: {} });
  }

  const batteryMatch = text.match(/\bbattery\s*(?:drops?\s*below|below|under|<)\s*(\d{1,2})\s*%?/i);
  if (batteryMatch) {
    triggers.push({
      type: 'BATTERY_LEVEL',
      params: { operator: 'LTE', percent: parseInt(batteryMatch[1], 10) },
    });
  }

  if (/\b(arrive|reach|enter)\s+(home|hostel|college|office|campus)\b/i.test(text)) {
    const loc = text.match(/\b(?:arrive|reach|enter)\s+(home|hostel|college|office|campus)\b/i);
    triggers.push({
      type: 'LOCATION_ARRIVE',
      params: { placeTag: (loc?.[1] ?? 'home').toLowerCase() },
    });
  }

  const parsedTime = parseTimeTo24Hour(text);
  if (triggers.length === 0 && parsedTime) {
    triggers.push({ type: 'TIME_SCHEDULE', params: { time24h: parsedTime } });
  } else if (parsedTime) {
    const isBefore = /\bbefore\s+\d{1,2}/i.test(text);
    conditions.push({
      type: 'TIME_WINDOW',
      params: isBefore ? { before: parsedTime } : { after: parsedTime },
    });
  }

  // 2. Parse Conditions
  if (/\b(weekdays?|mon(?:day)?\s*(?:to|-)\s*fri(?:day)?)\b/i.test(text)) {
    conditions.push({ type: 'DAY_OF_WEEK', params: { days: WEEKDAYS } });
  } else if (/\b(weekends?|sat(?:urday)?\s*(?:and|&)\s*sun(?:day)?)\b/i.test(text)) {
    conditions.push({ type: 'DAY_OF_WEEK', params: { days: WEEKEND } });
  }

  // 3. Parse Actions (ordered)
  let stepOrder = 1;
  const pushAction = (
    type: AutomationActionType,
    label: string,
    params: Record<string, string | number | boolean>,
    requiresShadowScreen: boolean
  ) => {
    actions.push({ stepOrder: stepOrder++, type, label, params, requiresShadowScreen });
  };

  if (/\b(dnd|do\s*not\s*disturb)\b/i.test(text)) {
    pushAction('SET_DND', 'Enable Do Not Disturb', { enabled: true }, false);
  }
  if (/\b(silent\s*mode|mute\s*phone)\b/i.test(text)) {
    pushAction('SET_SILENT_MODE', 'Enable Silent Mode', { enabled: true }, false);
  }
  if (/\b(college\s*group|whatsapp\s*group|class\s*changes?|group\s*messages?)\b/i.test(text)) {
    const groupMatch = text.match(/\bcheck\s+([a-z0-9\s]+?group)\b/i);
    pushAction(
      'CHECK_WHATSAPP_GROUP',
      'Check WhatsApp group for updates',
      {
        groupQuery: groupMatch ? groupMatch[1].trim() : 'college group',
        lookFor: /class\s*changes?|morning\s*class/i.test(text)
          ? 'morning_class_changes'
          : 'important_updates',
      },
      true
    );
  }
  if (/\b(adjust\s*alarm|set\s*alarm|update\s*alarm|morning\s*alarm)\b/i.test(text)) {
    pushAction(
      'ADJUST_ALARM',
      'Adjust morning alarm based on schedule',
      { syncWithSchedule: true },
      false
    );
  }
  if (/\b(calendar|timetable|schedule\s*update)\b/i.test(text)) {
    pushAction('CHECK_CALENDAR', 'Sync calendar events', { windowHours: 24 }, true);
  }
  if (/\b(cab\s*fare|uber|ola|rapido)\b/i.test(text)) {
    pushAction('CHECK_CAB_FARE', 'Compare cab fares headlessly', {}, true);
  }
  if (/\b(portal|attendance|lms|moodle)\b/i.test(text)) {
    pushAction('CHECK_PORTAL', 'Check student/web portal', {}, true);
  }
  if (/\b(rem[\s-]*graph|sleep\s*consolidat|overnight\s*memory)\b/i.test(text)) {
    pushAction(
      'RUN_REM_GRAPH',
      'Run overnight REM-Graph consolidation',
      { includeStage5PersonaCritique: true },
      false
    );
  }

  const validation = validateAutomationRule({
    sourceUtterance: text,
    triggers,
    conditions,
    actions,
  });

  const now = Date.now();
  const autoName =
    options?.name ??
    (actions.length > 0
      ? `${triggers[0]?.type ?? 'Voice'} -> ${actions.map((a) => a.type).slice(0, 2).join(' + ')}`
      : 'Custom Voice Automation');

  return {
    id: `vauto_${now}_${ruleSeq++}`,
    name: autoName,
    sourceUtterance: text,
    languageHint: detectLanguageHint(text),
    enabled: options?.enabled ?? validation.valid,
    createdAt: now,
    updatedAt: now,
    triggers,
    conditions,
    actions,
    validation,
  };
}

class InMemoryFallbackStorage implements KeyValueStorageAdapter {
  private store = new Map<string, string>();
  async getItem(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  async setItem(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }
}

export class VoiceAutomationCompiler {
  private storage: KeyValueStorageAdapter;
  private storageKey: string;

  constructor(
    storage: KeyValueStorageAdapter = AsyncStorage ?? new InMemoryFallbackStorage(),
    storageKey = VOICE_AUTOMATIONS_STORAGE_KEY
  ) {
    this.storage = storage;
    this.storageKey = storageKey;
  }

  public compile(utterance: string, options?: { name?: string; enabled?: boolean }): VoiceAutomationRule {
    return compileVoiceRule(utterance, options);
  }

  public async compileAndSave(
    utterance: string,
    options?: { name?: string; enabled?: boolean }
  ): Promise<VoiceAutomationRule> {
    const compiled = this.compile(utterance, options);
    const existing = await this.listRules();
    const updated = [compiled, ...existing];
    await this.persistRules(updated);
    return compiled;
  }

  public async listRules(): Promise<VoiceAutomationRule[]> {
    try {
      const raw = await this.storage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as VoiceAutomationRule[]) : [];
    } catch {
      return [];
    }
  }

  public async updateRule(
    ruleId: string,
    patch: Partial<Pick<VoiceAutomationRule, 'name' | 'enabled' | 'triggers' | 'conditions' | 'actions'>>
  ): Promise<VoiceAutomationRule | null> {
    const rules = await this.listRules();
    const idx = rules.findIndex((r) => r.id === ruleId);
    if (idx === -1) return null;

    const merged: VoiceAutomationRule = {
      ...rules[idx],
      ...patch,
      updatedAt: Date.now(),
    };
    merged.validation = validateAutomationRule(merged);
    if (!merged.validation.valid) {
      merged.enabled = false;
    }

    rules[idx] = merged;
    await this.persistRules(rules);
    return merged;
  }

  public async deleteRule(ruleId: string): Promise<boolean> {
    const rules = await this.listRules();
    const filtered = rules.filter((r) => r.id !== ruleId);
    if (filtered.length === rules.length) return false;
    await this.persistRules(filtered);
    return true;
  }

  public async exportRulesJson(): Promise<string> {
    const rules = await this.listRules();
    return JSON.stringify(rules, null, 2);
  }

  private async persistRules(rules: VoiceAutomationRule[]): Promise<void> {
    await this.storage.setItem(this.storageKey, JSON.stringify(rules));
  }
}

export const voiceAutomationCompiler = new VoiceAutomationCompiler();
