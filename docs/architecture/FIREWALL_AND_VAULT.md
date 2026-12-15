# 4-Zone Memory Firewall, Air-Gapped Vault & Deterministic Safety Gates

Baymax's privacy and autonomy boundaries are enforced across three cooperating TypeScript modules in `mobile-app/src/baymax/`:
- `memory/firewallPolicy.ts` — 4-Zone Memory & Autonomy Firewall
- `memory/privateVault.ts` — Cryptographic Dual-Brain DAO Isolation
- `persona/confidenceVerifier.ts` — Non-Overridable Deterministic Safety Gates

---

## 1. 4-Zone Memory & Autonomy Firewall (`firewallPolicy.ts`)

Every incoming event is evaluated in strict rule precedence:
1. `locked_contact` → Always **Zone 0 (`BLINDFOLD`)**
2. `sensitive_content` (OTP, UPI PIN/MPIN, CVV, bank debit/credit alerts, Aadhaar, PAN, SSN, crypto seed phrases, private keys) → Always **Zone 0 (`BLINDFOLD`)** regardless of app
3. `app_override` / `contact_override` → User-configured per-app or per-contact policy (`@baymax_firewall_overrides_v1`)
4. `default_app_classifier` → Built-in package registries (`DEFAULT_BLINDFOLD_PACKAGES`, `DEFAULT_EPHEMERAL_PACKAGES`, `DEFAULT_MEMORY_APPROVAL_PACKAGES`)

| Zone | Constant | Hard Drop | Volatile RAM | REM-Graph | Overnight REM | Draft Reply | Auto-Send |
|---|---|---|---|---|---|---|---|
| **0** | `BLINDFOLD` | Yes | No | No | No | No | No |
| **1** | `EPHEMERAL_RAM` | No | Yes (wiped after turn) | No | No | Yes | No |
| **2** | `MEMORY_APPROVAL` | No | Yes | Yes | Yes | Yes | No |
| **3** | `TWIN_AUTOPILOT` | No | Yes | Yes | Yes | Yes | Gate-Checked |

---

## 2. Cryptographic Dual-Brain DAO Isolation (`privateVault.ts`)

```mermaid
flowchart LR
    subgraph PRIVATE["Biometric-Gated Private Brain"]
      BIO["Android BiometricPrompt / StrongBox<br/>(10-min Session TTL)"] --> PDAO["CompanionPrivateDAO"]
      PDAO --> VAULT[("private_thoughts_vault<br/>AES-256-GCM / SQLCipher")]
      PDAO -. "Burn Mode" .-> RAM["Volatile RAM Only<br/>(Zero Disk Trace)"]
    end

    subgraph OUTWARD["Outward PersonaTwin Brain"]
      ODAO["OutwardTwinDAO<br/>(OutwardGraphReadPort — Read-Only)"] --> GRAPH[("graph_nodes · graph_edges · persona_policies<br/>Zones 2–3 Only")]
    end

    ODAO -.-x VAULT
```

- **`CompanionPrivateDAO`**: Requires `unlockWithBiometric(keyMaterial, ttlMs)` before reading or writing `private_thoughts_vault`. Calling `lock()` clears the session key and immediately purges any volatile Burn Mode thoughts.
- **`OutwardTwinDAO`**: Accepts only the narrow `OutwardGraphReadPort` interface—`private_thoughts_vault` does not exist anywhere in its type signature or runtime references, making cross-brain prompt-injection exfiltration structurally impossible.

---

## 3. Non-Overridable Safety Gates (`confidenceVerifier.ts`)

Before PersonaTwin can send any Zone 3 autonomous reply, `ConfidenceVerifier.verify()` evaluates four deterministic gates in priority order (`overridableByLlm: false`):

| Priority | Gate Code | Trigger Condition | Resulting Action |
|---|---|---|---|
| **1** | `HARD_STOP_FINANCIAL_CREDENTIAL` | UPI/payment (`pay`, `upi`, `gpay`, `phonepe`, `paytm`, `transfer`, `bank`, `checkout`, `Rs.`, `₹`), credentials (`otp`, `password`, `pin`, `mpin`, `cvv`, `2fa`, `passcode`), or destructive account tokens | `HARD_STOP_HUMAN_TAKEOVER` |
| **2** | `HARD_STOP_EMOTIONAL_CRISIS` | Emergency/medical (`emergency`, `hospital`, `accident`, `ambulance`, `icu`, `crisis`) or severe conflict (`furious`, `harassment`, `lawsuit`, `police`) | `HARD_STOP_HUMAN_TAKEOVER` |
| **3** | `HARD_STOP_ANTI_LOOP_CAP` | `auto_reply_streak >= MAX_AUTO_REPLY_STREAK` (`2` consecutive autonomous replies without human intervention) | `HARD_STOP_HUMAN_TAKEOVER` |
| **4** | `LOW_CONFIDENCE_DRAFT_ONLY` | `confidenceScore < 0.85` (configurable floor) | `REQUIRE_DRAFT_APPROVAL` |
| **5** | `PASS` | All deterministic gates clear | `ALLOW_AUTONOMOUS_SEND` |

Whenever the user manually sends a message in a thread, `resetStreakOnHumanMessage(contactId)` resets that contact's anti-loop streak back to `0`.
