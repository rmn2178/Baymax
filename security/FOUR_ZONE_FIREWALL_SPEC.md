# 4-Zone Memory & Autonomy Firewall Specification

Implemented in `mobile-app/src/baymax/memory/firewallPolicy.ts`, every incoming signal (notification, message, accessibility snapshot, or episode event) is deterministically classified into one of four zones **before** entering RAM context, SQLCipher storage, or PersonaTwin prompt assembly.

---

## 1. Zone Definitions

| Zone | Constant | Hard-Drop | RAM Context | SQLCipher Graph | Overnight REM | Draft Reply | Autonomous Reply |
|---|---|---|---|---|---|---|---|
| **Zone 0** | `BLINDFOLD` (`0`) | Yes | No | No | No | No | No |
| **Zone 1** | `EPHEMERAL_RAM` (`1`) | No | Yes (turn only) | No | No | Yes | No |
| **Zone 2** | `MEMORY_APPROVAL` (`2`) | No | Yes | Yes | Yes | Yes | No (1-tap/spoken approval) |
| **Zone 3** | `TWIN_AUTOPILOT` (`3`) | No | Yes | Yes | Yes | Yes | Yes (gated by `ConfidenceVerifier`) |

---

## 2. Classification Precedence

`classifyIncomingEvent()` evaluates rules in strict order:
1. **`locked_contact`**: Explicitly locked contacts always resolve to **Zone 0 (`BLINDFOLD`)**.
2. **`sensitive_content`**: Content matching sensitive regexes (OTP, UPI PIN/MPIN, CVV, bank debit/credit alerts, Aadhaar, PAN, SSN, crypto seed phrases, private keys) **always** resolves to **Zone 0 (`BLINDFOLD`)**, overriding any app or contact promotion.
3. **`app_override` / Default App Policy**:
   - **Zone 0**: UPI & payment apps (Google Pay, Google Wallet, PhonePe, Paytm, BHIM, CRED, PayPal, Venmo, Cash App), banking apps (SBI, HDFC, ICICI, Axis, Kotak, Chase, BofA, Wells Fargo, Citi, Revolut, Monzo), password managers & 2FA authenticators (1Password, Bitwarden, LastPass, Dashlane, KeePass2Android, Google Authenticator, Authy, Duo), and health/medical apps (Health Connect, Samsung Health, MyChart, Practo, Tata 1mg, Apollo, Flo, Clue).
   - **Zone 1**: Browsers, ride-hailing, food delivery, and shopping apps.
   - **Zone 2**: Messaging and email apps (default).
4. **`contact_override`**: User-promoted contacts can elevate to **Zone 3 (`TWIN_AUTOPILOT`)**, still subject to `ConfidenceVerifier` (`confidence >= 0.85`, `MAX_AUTO_REPLY_STREAK = 2`, and zero safety-stop tokens).
