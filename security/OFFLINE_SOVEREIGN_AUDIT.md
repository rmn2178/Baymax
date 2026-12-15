# Offline Sovereign Audit Specification

Baymax's offline sovereignty is enforced at runtime by `OfflineSovereignGuard` (`mobile-app/src/runtime/offlineVerifier.ts`) and verified in CI/local checks via `scripts/secret-scan.sh` and `scripts/verify-ci.sh`.

---

## 1. Network Boundary Enforcement (`OfflineSovereignGuard`)

When `sovereignOfflineMode` (default `true`) or `airplaneModeActive` is enabled:

- **Permitted Targets (`isLocalOrLoopbackUrl`)**:
  - Empty / local-only internal calls
  - `file://` and `content://` URIs
  - Loopback hosts: `127.0.0.1`, `localhost`, `::1`, `0.0.0.0`, and Android emulator host alias `10.0.2.2`
- **Blocked Targets**:
  - Any external `http://` or `https://` endpoint raises `SovereignOfflineBlockedError` and increments `blockedOutboundCount` with a structured `BlockedOutboundAttempt` audit record.

---

## 2. Cryptographic & Vault Audit Checklist

| Control | Expected Configuration | Verification Source |
|---|---|---|
| **SQLCipher Page Size** | `PRAGMA cipher_page_size = 4096;` | `remGraphSchema.ts` |
| **SQLCipher KDF** | `PBKDF2_HMAC_SHA512`, `kdf_iter = 256000` | `remGraphSchema.ts` |
| **SQLCipher HMAC** | `HMAC_SHA512` | `remGraphSchema.ts` |
| **Vault Cipher** | Android Keystore / StrongBox `AES-256-GCM` | `privateVault.ts` |
| **Zero-Trace Burn Mode** | Volatile RAM only; wiped on `lock()` | `privateVault.ts` |
| **DAO Air-Gap** | `OutwardTwinDAO` has zero reference to `private_thoughts_vault` | `privateVault.ts` |
| **Idle RAM Discipline** | `90s` SLM auto-unload; `< 280 MB` idle ceiling | `offlineVerifier.ts` |

---

## 3. Repository & Secret Hygiene

Run `./scripts/secret-scan.sh` before committing to verify:
- No hardcoded API keys, bearer tokens, OAuth client secrets, or private keys (`BEGIN ... PRIVATE KEY`) are tracked in the repository.
- `mobile-app/oauth.config.json` (if present locally) remains gitignored while `mobile-app/oauth.config.json.example` stays sanitized.
- Debug keystores or `.env` secrets are not committed.
