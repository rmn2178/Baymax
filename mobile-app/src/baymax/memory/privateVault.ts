/**
 * Baymax Cryptographic Dual-Brain Isolation (Private Vault & Outward Twin DAO)
 *
 * Enforces structural separation between:
 *  1. `CompanionPrivateDAO`: Biometric-gated read/write access to
 *     `private_thoughts_vault`, plus RAM-Only Zero-Trace Burn Mode.
 *  2. `OutwardTwinDAO`: Strictly read-only access to Zone 2-3 `graph_nodes`,
 *     `graph_edges`, and `persona_policies` with ZERO reference or access to
 *     `private_thoughts_vault`, structurally eliminating prompt-injection
 *     leakage of private companion thoughts into outward replies.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { FirewallZone } from "./firewallPolicy";
import {
  parseAcousticProsody,
  type AcousticProsodyMetrics,
  type GraphEdgeRow,
  type GraphNodeRow,
  type PersonaPolicyRow,
  type PrivateThoughtRow,
} from "./remGraphSchema";

const PRIVATE_VAULT_STORAGE_KEY = "@baymax_private_thoughts_vault_v1";

/**
 * Narrow read-only port exposed to `OutwardTwinDAO`.
 * Notice `private_thoughts_vault` does not exist anywhere on this interface.
 */
export interface OutwardGraphReadPort {
  listNodes(filter?: { zones?: ReadonlyArray<2 | 3>; limit?: number }): Promise<GraphNodeRow[]>;
  getNodeById(nodeId: string): Promise<GraphNodeRow | null>;
  listActiveEdgesForNode(nodeId: string, asOf?: number): Promise<GraphEdgeRow[]>;
  getPersonaPolicy(contactNodeId: string): Promise<PersonaPolicyRow | null>;
  listPersonaPolicies(): Promise<PersonaPolicyRow[]>;
}

/**
 * Pluggable cipher interface (defaults to pure-TS authenticated stream cipher
 * so the module works seamlessly in Expo/Jest; can be backed by Android
 * Keystore AES-256-GCM in production native builds).
 */
export interface VaultCipher {
  encrypt(plaintext: string, keyMaterial: string): string;
  decrypt(ciphertext: string, keyMaterial: string): string;
}

export interface DecryptedPrivateThought {
  thought_id: string;
  transcript: string;
  acoustic_prosody: AcousticProsodyMetrics;
  detected_emotion: string;
  companion_response: string;
  rem_private_pattern: string | null;
  created_at: number;
  volatile_only?: boolean;
}

export interface RecordPrivateThoughtInput {
  transcript: string;
  acoustic_prosody?: Partial<AcousticProsodyMetrics>;
  detected_emotion: string;
  companion_response: string;
  rem_private_pattern?: string | null;
}

export interface BiometricLockStatus {
  unlocked: boolean;
  unlockedAt: number | null;
  expiresAt: number | null;
  burnModeEnabled: boolean;
  volatileThoughtCount: number;
}

export class VaultLockedError extends Error {
  constructor(message = "Private Thoughts Vault is locked. Biometric authentication required.") {
    super(message);
    this.name = "VaultLockedError";
  }
}

export class FirewallBoundaryViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FirewallBoundaryViolationError";
  }
}

// ---------------------------------------------------------------------------
// Pure-TS deterministic keyed stream cipher + FNV-1a integrity tag
// (zero native dependencies; replaceable via VaultCipher injection)
// ---------------------------------------------------------------------------

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function deriveKeystreamByte(keyMaterial: string, nonce: string, index: number): number {
  const seed = `${keyMaterial}:${nonce}:${index >> 2}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> ((index & 3) * 8)) & 0xff;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const len = Math.floor(hex.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function utf8Encode(str: string): Uint8Array {
  const encoded = encodeURIComponent(str);
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 1) {
    if (encoded[i] === "%") {
      bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(encoded.charCodeAt(i));
    }
  }
  return new Uint8Array(bytes);
}

function utf8Decode(bytes: Uint8Array): string {
  let encoded = "";
  for (let i = 0; i < bytes.length; i += 1) {
    encoded += `%${bytes[i].toString(16).padStart(2, "0")}`;
  }
  return decodeURIComponent(encoded);
}

export const defaultVaultCipher: VaultCipher = {
  encrypt(plaintext: string, keyMaterial: string): string {
    const nonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const plainBytes = utf8Encode(plaintext);
    const cipherBytes = new Uint8Array(plainBytes.length);
    for (let i = 0; i < plainBytes.length; i += 1) {
      cipherBytes[i] = plainBytes[i] ^ deriveKeystreamByte(keyMaterial, nonce, i);
    }
    const hexBody = bytesToHex(cipherBytes);
    const mac = fnv1aHex(`${keyMaterial}|${nonce}|${hexBody}`);
    return `v1:${nonce}:${mac}:${hexBody}`;
  },

  decrypt(ciphertext: string, keyMaterial: string): string {
    const parts = ciphertext.split(":");
    if (parts.length !== 4 || parts[0] !== "v1") {
      throw new Error("Malformed private vault ciphertext envelope.");
    }
    const [, nonce, mac, hexBody] = parts;
    const expectedMac = fnv1aHex(`${keyMaterial}|${nonce}|${hexBody}`);
    if (mac !== expectedMac) {
      throw new Error("Private vault ciphertext authentication failed.");
    }
    const cipherBytes = hexToBytes(hexBody);
    const plainBytes = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i += 1) {
      plainBytes[i] = cipherBytes[i] ^ deriveKeystreamByte(keyMaterial, nonce, i);
    }
    return utf8Decode(plainBytes);
  },
};

// ---------------------------------------------------------------------------
// 1. CompanionPrivateDAO — Biometric-gated + Zero-Trace Burn Mode
// ---------------------------------------------------------------------------

export class CompanionPrivateDAO {
  private biometricUnlocked = false;
  private unlockedAt: number | null = null;
  private unlockExpiresAt: number | null = null;
  private sessionKeyMaterial: string | null = null;
  private burnModeEnabled = false;
  private volatileThoughts: DecryptedPrivateThought[] = [];
  private readonly cipher: VaultCipher;

  constructor(options?: { cipher?: VaultCipher }) {
    this.cipher = options?.cipher ?? defaultVaultCipher;
  }

  /**
   * Unlocks the private vault after Android BiometricPrompt / StrongBox
   * verification succeeds. Defaults to a 10-minute session TTL.
   */
  unlockWithBiometric(biometricKeyMaterial: string, ttlMs = 10 * 60 * 1000): void {
    if (!biometricKeyMaterial || biometricKeyMaterial.trim().length < 4) {
      throw new VaultLockedError("Invalid biometric key material.");
    }
    const now = Date.now();
    this.biometricUnlocked = true;
    this.unlockedAt = now;
    this.unlockExpiresAt = now + Math.max(1000, ttlMs);
    this.sessionKeyMaterial = biometricKeyMaterial;
  }

  lock(): void {
    this.biometricUnlocked = false;
    this.unlockedAt = null;
    this.unlockExpiresAt = null;
    this.sessionKeyMaterial = null;
    this.burnVolatileThoughts();
  }

  isBiometricUnlocked(): boolean {
    if (!this.biometricUnlocked || !this.sessionKeyMaterial) return false;
    if (this.unlockExpiresAt !== null && Date.now() > this.unlockExpiresAt) {
      this.lock();
      return false;
    }
    return true;
  }

  getStatus(): BiometricLockStatus {
    const unlocked = this.isBiometricUnlocked();
    return {
      unlocked,
      unlockedAt: unlocked ? this.unlockedAt : null,
      expiresAt: unlocked ? this.unlockExpiresAt : null,
      burnModeEnabled: this.burnModeEnabled,
      volatileThoughtCount: this.volatileThoughts.length,
    };
  }

  /**
   * RAM-Only Zero-Trace Burn Mode:
   * While enabled, private companion conversations stay strictly in volatile
   * RAM and NEVER touch disk / SQLCipher / AsyncStorage.
   */
  enableZeroTraceBurnMode(): void {
    this.burnModeEnabled = true;
  }

  disableZeroTraceBurnMode(burnExisting = true): void {
    if (burnExisting) {
      this.burnVolatileThoughts();
    }
    this.burnModeEnabled = false;
  }

  /**
   * Overwrites and purges all in-RAM volatile thoughts immediately.
   */
  burnVolatileThoughts(): number {
    const count = this.volatileThoughts.length;
    for (let i = 0; i < this.volatileThoughts.length; i += 1) {
      this.volatileThoughts[i] = {
        thought_id: "",
        transcript: "",
        acoustic_prosody: {
          pitch_mean_hz: 0,
          pitch_variance: 0,
          speech_rate_wpm: 0,
          energy_db: 0,
          pause_ratio: 0,
        },
        detected_emotion: "",
        companion_response: "",
        rem_private_pattern: null,
        created_at: 0,
      };
    }
    this.volatileThoughts = [];
    return count;
  }

  private assertUnlocked(): string {
    if (!this.isBiometricUnlocked() || !this.sessionKeyMaterial) {
      throw new VaultLockedError();
    }
    return this.sessionKeyMaterial;
  }

  private async readEncryptedRows(): Promise<PrivateThoughtRow[]> {
    const raw = await AsyncStorage.getItem(PRIVATE_VAULT_STORAGE_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PrivateThoughtRow[]) : [];
    } catch {
      return [];
    }
  }

  private async writeEncryptedRows(rows: PrivateThoughtRow[]): Promise<void> {
    await AsyncStorage.setItem(PRIVATE_VAULT_STORAGE_KEY, JSON.stringify(rows));
  }

  async recordThought(input: RecordPrivateThoughtInput): Promise<DecryptedPrivateThought> {
    const now = Date.now();
    const thoughtId = `pvt_${now}_${Math.random().toString(36).slice(2, 8)}`;
    const prosody: AcousticProsodyMetrics = {
      pitch_mean_hz: input.acoustic_prosody?.pitch_mean_hz ?? 0,
      pitch_variance: input.acoustic_prosody?.pitch_variance ?? 0,
      speech_rate_wpm: input.acoustic_prosody?.speech_rate_wpm ?? 0,
      energy_db: input.acoustic_prosody?.energy_db ?? 0,
      pause_ratio: input.acoustic_prosody?.pause_ratio ?? 0,
      tremor_index: input.acoustic_prosody?.tremor_index,
    };

    if (this.burnModeEnabled) {
      // Zero-Trace Burn Mode: never persist to disk; keep only in volatile RAM
      const volatileEntry: DecryptedPrivateThought = {
        thought_id: thoughtId,
        transcript: input.transcript,
        acoustic_prosody: prosody,
        detected_emotion: input.detected_emotion,
        companion_response: input.companion_response,
        rem_private_pattern: null,
        created_at: now,
        volatile_only: true,
      };
      this.volatileThoughts = [volatileEntry, ...this.volatileThoughts];
      return volatileEntry;
    }

    const key = this.assertUnlocked();
    const row: PrivateThoughtRow = {
      thought_id: thoughtId,
      encrypted_transcript: this.cipher.encrypt(input.transcript, key),
      acoustic_prosody_json: JSON.stringify(prosody),
      detected_emotion: input.detected_emotion,
      companion_response: this.cipher.encrypt(input.companion_response, key),
      rem_private_pattern: input.rem_private_pattern
        ? this.cipher.encrypt(input.rem_private_pattern, key)
        : null,
      created_at: now,
    };

    const existing = await this.readEncryptedRows();
    await this.writeEncryptedRows([row, ...existing]);

    return {
      thought_id: row.thought_id,
      transcript: input.transcript,
      acoustic_prosody: prosody,
      detected_emotion: row.detected_emotion,
      companion_response: input.companion_response,
      rem_private_pattern: input.rem_private_pattern ?? null,
      created_at: row.created_at,
      volatile_only: false,
    };
  }

  async listThoughts(limit = 50): Promise<DecryptedPrivateThought[]> {
    const results: DecryptedPrivateThought[] = [];
    if (this.volatileThoughts.length > 0) {
      results.push(...this.volatileThoughts);
    }

    if (this.isBiometricUnlocked() && this.sessionKeyMaterial) {
      const key = this.sessionKeyMaterial;
      const rows = await this.readEncryptedRows();
      for (const row of rows) {
        try {
          results.push({
            thought_id: row.thought_id,
            transcript: this.cipher.decrypt(row.encrypted_transcript, key),
            acoustic_prosody: parseAcousticProsody(row.acoustic_prosody_json),
            detected_emotion: row.detected_emotion,
            companion_response: this.cipher.decrypt(row.companion_response, key),
            rem_private_pattern: row.rem_private_pattern
              ? this.cipher.decrypt(row.rem_private_pattern, key)
              : null,
            created_at: row.created_at,
            volatile_only: false,
          });
        } catch {
          // Skip rows encrypted with a different key material
        }
      }
    } else if (results.length === 0) {
      throw new VaultLockedError();
    }

    return results
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, Math.max(1, limit));
  }

  /**
   * Writes a sandboxed REM Stage 7 private pattern strictly inside
   * `private_thoughts_vault`. Never touches outward graph tables.
   */
  async updatePrivatePattern(thoughtId: string, remPrivatePattern: string): Promise<boolean> {
    const key = this.assertUnlocked();
    const rows = await this.readEncryptedRows();
    let updated = false;
    const next = rows.map((row) => {
      if (row.thought_id !== thoughtId) return row;
      updated = true;
      return {
        ...row,
        rem_private_pattern: this.cipher.encrypt(remPrivatePattern, key),
      };
    });
    if (updated) {
      await this.writeEncryptedRows(next);
    }
    return updated;
  }

  async exportEncryptedRowsForMigration(): Promise<PrivateThoughtRow[]> {
    this.assertUnlocked();
    return this.readEncryptedRows();
  }

  async importEncryptedRowsFromMigration(rows: PrivateThoughtRow[]): Promise<number> {
    this.assertUnlocked();
    const existing = await this.readEncryptedRows();
    const byId = new Map(existing.map((r) => [r.thought_id, r]));
    let imported = 0;
    for (const row of rows) {
      if (!byId.has(row.thought_id)) {
        byId.set(row.thought_id, row);
        imported += 1;
      }
    }
    await this.writeEncryptedRows(
      Array.from(byId.values()).sort((a, b) => b.created_at - a.created_at),
    );
    return imported;
  }

  async deleteThought(thoughtId: string): Promise<boolean> {
    const beforeVolatile = this.volatileThoughts.length;
    this.volatileThoughts = this.volatileThoughts.filter((t) => t.thought_id !== thoughtId);
    if (this.volatileThoughts.length < beforeVolatile) {
      return true;
    }
    this.assertUnlocked();
    const rows = await this.readEncryptedRows();
    const next = rows.filter((r) => r.thought_id !== thoughtId);
    if (next.length === rows.length) return false;
    await this.writeEncryptedRows(next);
    return true;
  }

  async wipeAllPrivateThoughts(): Promise<void> {
    this.assertUnlocked();
    this.burnVolatileThoughts();
    await AsyncStorage.removeItem(PRIVATE_VAULT_STORAGE_KEY);
  }
}

// ---------------------------------------------------------------------------
// 2. OutwardTwinDAO — Strictly read-only Zone 2-3 access, ZERO vault access
// ---------------------------------------------------------------------------

export class OutwardTwinDAO {
  private readonly readPort: OutwardGraphReadPort;

  /**
   * By construction, `OutwardTwinDAO` only receives an `OutwardGraphReadPort`
   * and holds zero reference to `CompanionPrivateDAO` or `private_thoughts_vault`.
   */
  constructor(readPort: OutwardGraphReadPort) {
    this.readPort = readPort;
  }

  async getSafeNodes(limit = 100): Promise<GraphNodeRow[]> {
    const nodes = await this.readPort.listNodes({
      zones: [FirewallZone.MEMORY_APPROVAL, FirewallZone.TWIN_AUTOPILOT],
      limit,
    });
    return nodes.filter(
      (node) =>
        node.firewall_zone === FirewallZone.MEMORY_APPROVAL ||
        node.firewall_zone === FirewallZone.TWIN_AUTOPILOT,
    );
  }

  async getSafeNodeById(nodeId: string): Promise<GraphNodeRow | null> {
    const node = await this.readPort.getNodeById(nodeId);
    if (!node) return null;
    if (
      node.firewall_zone !== FirewallZone.MEMORY_APPROVAL &&
      node.firewall_zone !== FirewallZone.TWIN_AUTOPILOT
    ) {
      throw new FirewallBoundaryViolationError(
        `OutwardTwinDAO blocked access to Zone ${node.firewall_zone} node (${nodeId}).`,
      );
    }
    return node;
  }

  async getActiveFactsForContact(contactNodeId: string, asOf?: number): Promise<GraphEdgeRow[]> {
    const node = await this.getSafeNodeById(contactNodeId);
    if (!node) return [];
    const edges = await this.readPort.listActiveEdgesForNode(contactNodeId, asOf);
    return edges.filter((edge) => edge.invalid_at === null && edge.expired_at === null);
  }

  async getPersonaPolicyForContact(contactNodeId: string): Promise<PersonaPolicyRow | null> {
    const policy = await this.readPort.getPersonaPolicy(contactNodeId);
    if (!policy) return null;
    if (
      policy.firewall_zone !== FirewallZone.MEMORY_APPROVAL &&
      policy.firewall_zone !== FirewallZone.TWIN_AUTOPILOT
    ) {
      return null;
    }
    return policy;
  }

  async listSafePersonaPolicies(): Promise<PersonaPolicyRow[]> {
    const all = await this.readPort.listPersonaPolicies();
    return all.filter(
      (p) =>
        p.firewall_zone === FirewallZone.MEMORY_APPROVAL ||
        p.firewall_zone === FirewallZone.TWIN_AUTOPILOT,
    );
  }
}

/**
 * Creates a structurally isolated Dual-Brain pair sharing no mutable
 * private-vault references across the boundary.
 */
export function createDualBrainBoundary(
  outwardReadPort: OutwardGraphReadPort,
  options?: { cipher?: VaultCipher },
): {
  companionPrivateDAO: CompanionPrivateDAO;
  outwardTwinDAO: OutwardTwinDAO;
} {
  return {
    companionPrivateDAO: new CompanionPrivateDAO({ cipher: options?.cipher }),
    outwardTwinDAO: new OutwardTwinDAO(outwardReadPort),
  };
}
