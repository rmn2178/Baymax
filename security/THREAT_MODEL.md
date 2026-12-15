# Baymax Threat Model

Baymax (`com.baymax.app`) is an offline-first Android AI companion and digital twin. Because it processes notifications, messages, voice audio, and cross-app automation on-device, its security posture relies on **structural isolation, cryptographic storage, and deterministic non-LLM safety gates** rather than prompt-level rules.

---

## 1. Trust Boundaries

| Boundary | Components | Security Control |
|---|---|---|
| **B1 · Notification & Accessibility Ingestion** | `AgentAccessibilityService`, notification listeners, SMS/chat feeds | `classifyIncomingEvent()` (`firewallPolicy.ts`) hard-drops Zone 0 before buffering |
| **B2 · Private Vault vs. Outward Twin** | `CompanionPrivateDAO` vs. `OutwardTwinDAO` (`privateVault.ts`) | Disjoint DAOs; `OutwardTwinDAO` has zero code reference to `private_thoughts_vault` |
| **B3 · LLM / SLM Output to Action** | `ConfidenceVerifier`, `voiceAutomationCompiler.ts` | Deterministic regex & state-machine hard stops (`overridableByLlm: false`) |
| **B4 · Virtual Display Execution** | `ShadowScreenManager` (Display N) & `PipHandoffController` | Auto-pauses to `PAUSED_SAFETY_STOP` and surfaces PiP takeover on sensitive screens |
| **B5 · Network & Local Runtime** | `OfflineSovereignGuard` (`offlineVerifier.ts`) | Blocks non-loopback/non-local URIs when `sovereignOfflineMode` or Airplane Mode is active |

---

## 2. Threat Matrix & Mitigations

| Threat | Attack Vector | Structural Mitigation |
|---|---|---|
| **T1 · Indirect Prompt Injection via Incoming Message** | Malicious contact sends instructions to exfiltrate private journal entries or trigger payments | `OutwardTwinDAO` cannot query `private_thoughts_vault`; `ConfidenceVerifier` blocks financial/OTP/account actions |
| **T2 · Accidental Financial / UPI Execution** | Ambiguous user phrasing or model hallucination attempts to complete a UPI payment or checkout | Deterministic hard stop on `pay`, `upi`, `gpay`, `phonepe`, `paytm`, `checkout`, `₹`, `Rs.`, plus ShadowScreen `UPI_PAYMENT`/`CHECKOUT` PiP takeover |
| **T3 · Credential / OTP / PII Leakage into Memory** | OTP SMS, CVV, Aadhaar, PAN, or crypto seed phrases captured by ingestion | Zone 0 regexes hard-drop sensitive tokens at the boundary regardless of app/contact zone |
| **T4 · Unbounded Autonomous Reply Loops** | Two AI twins or bots replying to each other indefinitely | `MAX_AUTO_REPLY_STREAK = 2` hard cap in `ConfidenceVerifier`; requires human turn to reset |
| **T5 · Physical Device Extraction / Rooted Forensics** | Attacker dumps SQLite database or RAM from stolen device | SQLCipher 4 (`256,000` PBKDF2-HMAC-SHA512 iterations), Android Keystore / StrongBox AES-256-GCM vault, and volatile **Zero-Trace Burn Mode** |
| **T6 · Silent Cloud Telemetry / Exfiltration** | Misconfigured model URL or tool attempts outbound HTTP call | `OfflineSovereignGuard` permits only `127.0.0.1`, `localhost`, `::1`, `0.0.0.0`, `10.0.2.2`, `file://`, and `content://` |

---

## 3. India DPDP Act (2023) Alignment

- **Data Residency**: All inference, embeddings, and graph storage remain on the user's handset.
- **Granular Consent & Revocability**: Per-app/per-contact 4-Zone rules + 1-tap `MorningDreamDiffCard` approval or revert.
- **Right to Erasure**: Instant Zero-Trace Burn session wipe, individual diff rollback, or full local SQLCipher deletion.
