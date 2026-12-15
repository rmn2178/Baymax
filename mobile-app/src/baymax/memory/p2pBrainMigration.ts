/**
 * Baymax Zero-Cloud P2P Brain Migration (Wi-Fi Direct / Local Ephemeral TLS)
 *
 * Exports and imports an end-to-end encrypted Baymax REM-Graph + Firewall +
 * optional biometric-gated Private Vault bundle directly between two devices
 * over Wi-Fi Direct or a local ephemeral TLS 1.3 channel — zero cloud storage,
 * zero relay servers.
 */

import {
  loadFirewallOverrides,
  saveFirewallOverrides,
  type FirewallOverrides,
} from "./firewallPolicy";
import {
  defaultVaultCipher,
  type CompanionPrivateDAO,
  type VaultCipher,
} from "./privateVault";
import type { RemGraphEngine, RemGraphSnapshot } from "./remGraphEngine";
import {
  REM_GRAPH_SCHEMA_VERSION,
  type PrivateThoughtRow,
} from "./remGraphSchema";

export const P2P_MIGRATION_PROTOCOL_VERSION = "baymax-p2p-brain/1.0";

export type P2PTransportMode = "wifi_direct" | "local_ephemeral_tls";

export type MigrationScope =
  | "graph_nodes"
  | "graph_edges"
  | "persona_policies"
  | "rem_precomputed_insights"
  | "firewall_overrides"
  | "private_thoughts_vault";

export interface MigrationPairingSession {
  session_id: string;
  protocol: typeof P2P_MIGRATION_PROTOCOL_VERSION;
  transport: P2PTransportMode;
  source_device_name: string;
  ephemeral_peer_address: string;
  ephemeral_tls_pin_sha256: string;
  pairing_code: string;
  session_key: string;
  created_at: number;
  expires_at: number;
}

export interface PairingQrPayload {
  protocol: typeof P2P_MIGRATION_PROTOCOL_VERSION;
  session_id: string;
  transport: P2PTransportMode;
  peer: string;
  tls_pin: string;
  code: string;
  exp: number;
}

export interface MigrationChunkManifest {
  chunk_index: number;
  byte_length: number;
  checksum: string;
  encrypted_chunk: string;
}

export interface MigrationManifest {
  protocol: typeof P2P_MIGRATION_PROTOCOL_VERSION;
  schema_version: number;
  export_id: string;
  session_id: string;
  transport: P2PTransportMode;
  source_device_name: string;
  ephemeral_tls_pin_sha256: string;
  included_scopes: MigrationScope[];
  record_counts: {
    graph_nodes: number;
    graph_edges: number;
    persona_policies: number;
    rem_precomputed_insights: number;
    private_thoughts_vault: number;
  };
  chunk_count: number;
  payload_checksum: string;
  created_at: number;
  expires_at: number;
}

export interface EncryptedMigrationBundle {
  manifest: MigrationManifest;
  chunks: MigrationChunkManifest[];
}

export interface ExportBrainOptions {
  session: MigrationPairingSession;
  includeFirewallOverrides?: boolean;
  includePrivateVault?: boolean;
  privateDAO?: CompanionPrivateDAO;
  chunkSizeChars?: number;
  cipher?: VaultCipher;
}

export interface VerifyBundleResult {
  valid: boolean;
  errors: string[];
}

export interface ImportBrainOptions {
  merge?: boolean;
  importFirewallOverrides?: boolean;
  importPrivateVault?: boolean;
  privateDAO?: CompanionPrivateDAO;
  cipher?: VaultCipher;
}

export interface MigrationImportResult {
  imported: boolean;
  export_id: string;
  counts: {
    graph_nodes: number;
    graph_edges: number;
    persona_policies: number;
    rem_precomputed_insights: number;
    firewall_overrides_applied: boolean;
    private_thoughts_imported: number;
  };
  warnings: string[];
}

interface DecryptedBrainPayload {
  schema_version: number;
  graph: RemGraphSnapshot;
  firewall_overrides?: FirewallOverrides;
  private_thoughts?: PrivateThoughtRow[];
}

function stableChecksum(input: string): string {
  // Dual FNV-1a 64-bit-style hex digest (pure TS, zero external deps)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function randomHex(length: number): string {
  let out = "";
  while (out.length < length) {
    out += Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, "0");
  }
  return out.slice(0, length);
}

/**
 * Generates an ephemeral zero-cloud Wi-Fi Direct or local TLS pairing session
 * and QR payload valid for 10 minutes by default.
 */
export function createMigrationPairingSession(
  sourceDeviceName: string,
  options?: {
    transport?: P2PTransportMode;
    localPeerAddress?: string;
    ttlMs?: number;
  },
): { session: MigrationPairingSession; qrPayload: PairingQrPayload } {
  const now = Date.now();
  const ttlMs = options?.ttlMs ?? 10 * 60 * 1000;
  const transport: P2PTransportMode = options?.transport ?? "wifi_direct";
  const sessionId = `p2p_${now.toString(36)}_${randomHex(8)}`;
  const tlsPin = randomHex(64);
  const pairingCode = String(100000 + Math.floor(Math.random() * 900000));
  const sessionKey = `vsp_${randomHex(32)}_${pairingCode}`;
  const peerAddress =
    options?.localPeerAddress ??
    (transport === "wifi_direct" ? "p2p://192.168.49.1:49443" : "https://192.168.1.1:49443");

  const session: MigrationPairingSession = {
    session_id: sessionId,
    protocol: P2P_MIGRATION_PROTOCOL_VERSION,
    transport,
    source_device_name: sourceDeviceName,
    ephemeral_peer_address: peerAddress,
    ephemeral_tls_pin_sha256: tlsPin,
    pairing_code: pairingCode,
    session_key: sessionKey,
    created_at: now,
    expires_at: now + ttlMs,
  };

  const qrPayload: PairingQrPayload = {
    protocol: P2P_MIGRATION_PROTOCOL_VERSION,
    session_id: sessionId,
    transport,
    peer: peerAddress,
    tls_pin: tlsPin,
    code: pairingCode,
    exp: session.expires_at,
  };

  return { session, qrPayload };
}

/**
 * Exports an encrypted, chunked, integrity-checked P2P migration bundle
 * directly from the local REM-Graph engine (and optionally the biometric-unlocked
 * Private Thoughts Vault).
 */
export async function exportBrainManifest(
  engine: RemGraphEngine,
  options: ExportBrainOptions,
): Promise<EncryptedMigrationBundle> {
  await engine.hydrate();
  const cipher = options.cipher ?? defaultVaultCipher;
  const graph = engine.exportSnapshot();
  const includedScopes: MigrationScope[] = [
    "graph_nodes",
    "graph_edges",
    "persona_policies",
    "rem_precomputed_insights",
  ];

  const payload: DecryptedBrainPayload = {
    schema_version: REM_GRAPH_SCHEMA_VERSION,
    graph,
  };

  if (options.includeFirewallOverrides !== false) {
    payload.firewall_overrides = await loadFirewallOverrides();
    includedScopes.push("firewall_overrides");
  }

  let privateThoughtsCount = 0;
  if (options.includePrivateVault && options.privateDAO) {
    const encryptedPrivateRows = await options.privateDAO.exportEncryptedRowsForMigration();
    payload.private_thoughts = encryptedPrivateRows;
    privateThoughtsCount = encryptedPrivateRows.length;
    includedScopes.push("private_thoughts_vault");
  }

  const serialized = JSON.stringify(payload);
  const payloadChecksum = stableChecksum(serialized);
  const encryptedFull = cipher.encrypt(serialized, options.session.session_key);

  const chunkSize = Math.max(256, options.chunkSizeChars ?? 16384);
  const chunks: MigrationChunkManifest[] = [];
  for (let offset = 0, idx = 0; offset < encryptedFull.length; offset += chunkSize, idx += 1) {
    const slice = encryptedFull.slice(offset, offset + chunkSize);
    chunks.push({
      chunk_index: idx,
      byte_length: slice.length,
      checksum: stableChecksum(slice),
      encrypted_chunk: slice,
    });
  }

  const now = Date.now();
  const manifest: MigrationManifest = {
    protocol: P2P_MIGRATION_PROTOCOL_VERSION,
    schema_version: REM_GRAPH_SCHEMA_VERSION,
    export_id: `exp_${now.toString(36)}_${randomHex(6)}`,
    session_id: options.session.session_id,
    transport: options.session.transport,
    source_device_name: options.session.source_device_name,
    ephemeral_tls_pin_sha256: options.session.ephemeral_tls_pin_sha256,
    included_scopes: includedScopes,
    record_counts: {
      graph_nodes: graph.nodes.length,
      graph_edges: graph.edges.length,
      persona_policies: graph.personaPolicies.length,
      rem_precomputed_insights: graph.insights.length,
      private_thoughts_vault: privateThoughtsCount,
    },
    chunk_count: chunks.length,
    payload_checksum: payloadChecksum,
    created_at: now,
    expires_at: options.session.expires_at,
  };

  return { manifest, chunks };
}

/**
 * Verifies manifest protocol version, expiry, chunk hashes, and decryption
 * integrity before touching the destination device's local database.
 */
export function verifyMigrationBundle(
  bundle: EncryptedMigrationBundle,
  sessionKey: string,
  options?: { now?: number; cipher?: VaultCipher },
): VerifyBundleResult {
  const errors: string[] = [];
  const now = options?.now ?? Date.now();
  const cipher = options?.cipher ?? defaultVaultCipher;

  if (bundle.manifest.protocol !== P2P_MIGRATION_PROTOCOL_VERSION) {
    errors.push(`Unsupported protocol version: ${bundle.manifest.protocol}`);
  }
  if (bundle.manifest.expires_at < now) {
    errors.push("Migration bundle session has expired.");
  }
  if (bundle.chunks.length !== bundle.manifest.chunk_count) {
    errors.push(
      `Chunk count mismatch: expected ${bundle.manifest.chunk_count}, received ${bundle.chunks.length}.`,
    );
  }

  const ordered = [...bundle.chunks].sort((a, b) => a.chunk_index - b.chunk_index);
  for (let i = 0; i < ordered.length; i += 1) {
    const chunk = ordered[i];
    if (chunk.chunk_index !== i) {
      errors.push(`Missing or out-of-order chunk at index ${i}.`);
    }
    if (stableChecksum(chunk.encrypted_chunk) !== chunk.checksum) {
      errors.push(`Checksum verification failed for chunk ${chunk.chunk_index}.`);
    }
  }

  if (errors.length === 0) {
    try {
      const reassembled = ordered.map((c) => c.encrypted_chunk).join("");
      const plaintext = cipher.decrypt(reassembled, sessionKey);
      if (stableChecksum(plaintext) !== bundle.manifest.payload_checksum) {
        errors.push("Decrypted payload checksum does not match manifest.");
      }
    } catch (err) {
      errors.push(
        `Decryption failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Verifies and imports a zero-cloud P2P brain migration bundle into the
 * destination device's REM-Graph engine, firewall policy, and (if unlocked)
 * Private Thoughts Vault.
 */
export async function importBrainManifest(
  engine: RemGraphEngine,
  bundle: EncryptedMigrationBundle,
  sessionKey: string,
  options?: ImportBrainOptions,
): Promise<MigrationImportResult> {
  const cipher = options?.cipher ?? defaultVaultCipher;
  const verification = verifyMigrationBundle(bundle, sessionKey, { cipher });
  if (!verification.valid) {
    throw new Error(`Migration bundle verification failed: ${verification.errors.join("; ")}`);
  }

  const ordered = [...bundle.chunks].sort((a, b) => a.chunk_index - b.chunk_index);
  const reassembled = ordered.map((c) => c.encrypted_chunk).join("");
  const plaintext = cipher.decrypt(reassembled, sessionKey);
  const payload = JSON.parse(plaintext) as DecryptedBrainPayload;

  const warnings: string[] = [];
  await engine.importSnapshot(payload.graph, options?.merge ?? true);

  let firewallApplied = false;
  if (options?.importFirewallOverrides !== false && payload.firewall_overrides) {
    await saveFirewallOverrides(payload.firewall_overrides);
    firewallApplied = true;
  }

  let privateThoughtsImported = 0;
  if (payload.private_thoughts && payload.private_thoughts.length > 0) {
    if (options?.importPrivateVault !== false && options?.privateDAO?.isBiometricUnlocked()) {
      privateThoughtsImported = await options.privateDAO.importEncryptedRowsFromMigration(
        payload.private_thoughts,
      );
    } else {
      warnings.push(
        "Private Thoughts Vault records were skipped because biometric unlock was not active on destination device.",
      );
    }
  }

  return {
    imported: true,
    export_id: bundle.manifest.export_id,
    counts: {
      graph_nodes: payload.graph.nodes.length,
      graph_edges: payload.graph.edges.length,
      persona_policies: payload.graph.personaPolicies.length,
      rem_precomputed_insights: payload.graph.insights.length,
      firewall_overrides_applied: firewallApplied,
      private_thoughts_imported: privateThoughtsImported,
    },
    warnings,
  };
}
