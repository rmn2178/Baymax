# Baymax Security & Privacy Architecture

Baymax is engineered from the ground up as a **zero-cloud, sovereign AI runtime**. Security and privacy are enforced through structural isolation, cryptographic storage, and deterministic non-LLM safety gates rather than prompt instructions alone.

---

## 1. Dual-Brain DAO Air-Gap

Baymax structurally eliminates prompt-injection leakage between private emotional reflections and outward-facing PersonaTwin messaging via two disjoint Data Access Objects in `mobile-app/src/baymax/memory/privateVault.ts`:

| DAO | Accessible Tables | Access Control | Network / Twin Exposure |
|---|---|---|---|
| **`CompanionPrivateDAO`** | `private_thoughts_vault` | Android `BiometricPrompt` / StrongBox key unlock (default 10-minute session TTL) + optional **RAM-Only Zero-Trace Burn Mode** | **Never** exposed to PersonaTwin, outward channels, or ShadowScreen |
| **`OutwardTwinDAO`** | `graph_nodes`, `graph_edges`, `persona_policies` (Zones 2–3 only) | Read-only `OutwardGraphReadPort`; **zero code reference** to `private_thoughts_vault` | Scoped strictly to Zone 2–3 outward replies |

Even if a malicious incoming message attempts a prompt-injection attack against PersonaTwin, `OutwardTwinDAO` cannot query, decrypt, or even address the private thoughts table.

---

## 2. Cryptographic Storage (SQLCipher & AES-256-GCM)

- **Hardened SQLCipher 4 PRAGMAs** (`mobile-app/src/baymax/memory/remGraphSchema.ts`):
  - `PRAGMA cipher_page_size = 4096;`
  - `PRAGMA kdf_iter = 256000;`
  - `PRAGMA cipher_hmac_algorithm = HMAC_SHA512;`
  - `PRAGMA cipher_kdf_algorithm = PBKDF2_HMAC_SHA512;`
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;`
- **Vault Encryption**: `CompanionPrivateDAO` supports pluggable `VaultCipher` implementations backed by **Android Keystore / StrongBox AES-256-GCM** in production native builds, with authenticated encryption and MAC verification on every read.
- **Zero-Trace Burn Mode**: When `enableZeroTraceBurnMode()` is active, private companion turns remain strictly in volatile RAM and are wiped completely on `lock()` or session termination—never touching SQLCipher or disk.

---

## 3. 4-Zone Memory & Autonomy Firewall

Implemented in `mobile-app/src/baymax/memory/firewallPolicy.ts`, every signal is classified at ingestion:

- **Zone 0 (`BLINDFOLD`) — Hard-Dropped at Boundary**:
  - UPI & payment apps (Google Pay, Google Wallet, PhonePe, Paytm, BHIM, CRED, PayPal, Venmo, Cash App).
  - Banking apps (SBI, HDFC, ICICI, Axis, Kotak, Chase, BofA, Wells Fargo, Citi, Revolut, Monzo).
  - Password managers & 2FA authenticators (1Password, Bitwarden, LastPass, Dashlane, KeePass2Android, Google Authenticator, Authy, Duo).
  - Health & medical apps (Health Connect, Samsung Health, MyChart, Practo, Tata 1mg, Apollo, Flo, Clue).
  - Sensitive content regexes (OTP codes, UPI PIN/MPIN, CVV, bank debit/credit alerts, Aadhaar, PAN, SSN, crypto seed phrases, private keys) are **always** hard-dropped regardless of app zone.
- **Zone 1 (`EPHEMERAL_RAM`)**: Browsers, ride-hailing, food delivery, and shopping apps stay in volatile turn RAM and never enter overnight REM-Graph storage.
- **Zone 2 (`MEMORY_APPROVAL`)**: Messaging & email apps index locally and require explicit 1-tap or spoken approval before sending.
- **Zone 3 (`TWIN_AUTOPILOT`)**: User-promoted contacts eligible for autonomous replies strictly gated by `ConfidenceVerifier`.

---

## 4. Hard Deterministic UPI, OTP & Safety Stops

Implemented in `mobile-app/src/baymax/persona/confidenceVerifier.ts` and `mobile-app/src/baymax/shadowscreen/shadowScreenManager.ts`, deterministic regex and state-machine gates run outside the LLM (`overridableByLlm: false`):

1. **Financial & UPI Hard Stop**: Any mention of `pay`, `upi`, `gpay`, `google pay`, `phonepe`, `paytm`, `transfer`, `bank`, `confirm order`, `checkout`, `Rs.`, or `₹` triggers `HARD_STOP_HUMAN_TAKEOVER` (and auto-surfaces the ShadowScreen PiP window for human takeover).
2. **Credential & OTP Hard Stop**: Any mention of `otp`, `password`, `pin`, `mpin`, `cvv`, `2fa`, `passcode`, or `verification code` immediately halts autonomous execution.
3. **Destructive Account Hard Stop**: `delete account`, `deactivate account`, and `permanently delete` require human takeover.
4. **Emotional Crisis & Conflict Escalation**: Emergency/medical (`hospital`, `accident`, `ambulance`, `icu`, `crisis`) and severe conflict (`lawsuit`, `police`, `harassment`) tokens force human takeover.
5. **Anti-Loop Hard Cap**: `MAX_AUTO_REPLY_STREAK = 2` caps autonomous consecutive replies per contact at 2 turns, blocking the 3rd consecutive reply until the human sends a message.
6. **Confidence Floor**: Drafts with confidence `< 0.85` are automatically downgraded to `REQUIRE_DRAFT_APPROVAL`.
7. **Voice Automation Compile Guard**: `voiceAutomationCompiler.ts` rejects any spoken rule attempting `auto-pay`, `pay upi`, `send money`, `enter otp`, `delete account`, or `confirm order`.

---

## 5. Offline Sovereignty Verification

`mobile-app/src/runtime/offlineVerifier.ts` enforces `config.offlineOnly = true` by default, permitting only loopback and local storage schemes (`127.0.0.1`, `localhost`, `file://`, `content://`) and blocking accidental outbound cloud requests.

---

## 6. India DPDP Act (2023) Alignment

Baymax's architecture aligns by design with the **Digital Personal Data Protection Act, 2023 (India)**:
- **Data Minimization & Local Residency**: Personal data never leaves the user's Android handset; there is no NOSIH cloud server collecting, profiling, or retaining user transcripts.
- **Purpose Limitation & Granular Consent**: Per-app and per-contact 4-Zone Firewall rules plus explicit 1-tap `MorningDreamDiffCard` approval/reversion give the Data Principal continuous, revocable control over what is remembered.
- **Right to Erasure**: Users can revert any REM-Graph mutation, lock/wipe volatile Burn Mode sessions instantly, or delete local SQLCipher databases completely on-device.
- **Protection of Financial & Sensitive Identifiers**: Automatic Zone 0 blindfolding drops Aadhaar, PAN, UPI PIN, OTP, and banking SMS at the Android notification boundary.

---

## 7. Reporting a Vulnerability

If you discover a security issue (such as a firewall bypass, DAO isolation leak, unsafe tool execution, or offline-verifier escape):

1. **Do not** open a public GitHub issue with exploit details.
2. Use GitHub's **Private Vulnerability Reporting** (Security Advisories) on the repository, or contact the **NOSIH** maintainers directly with:
   - Affected file path(s) and commit SHA
   - Minimal reproduction steps or failing Jest/Kotlin test case
   - Assessed impact (e.g., Zone 0 bypass, ShadowScreen safety-stop bypass, Vault decryption issue)
3. We aim to acknowledge reports within **48 hours** and release a verified patch with regression tests promptly.
