# Available Tools Reference

BAYMAX has 108 registered tools that let her interact with your device, the web, other apps, and the GUI of any Android app. Tools are invoked automatically when BAYMAX determines they are needed to fulfill your request.

## How Tools Work

When you ask BAYMAX to do something (e.g., "set an alarm for 7 AM"), the AI model selects the appropriate tool, provides the parameters, and BAYMAX executes it. Tool results are fed back to the model for composing the response.

Each tool has:
- A JSON schema defining its parameters
- A risk level (LOW, MEDIUM, HIGH, CRITICAL)
- Required Android permissions (requested on first use)
- Rate limiting to prevent abuse
- Audit logging for review

### Permissions

Tools that access sensitive device features require Android permissions. BAYMAX requests these at runtime when a tool is first needed. You can revoke permissions at any time in Android Settings > Apps > BAYMAX > Permissions.

### Approval Mode

Some high-impact tools (sending messages, making calls, deleting files) can be configured to require your approval before execution. Enable this in **Settings** > **Agent** > **Require Approval for Sensitive Actions**.

---

## GUI Agent Tools (v0.2.0) ★

Tools for observing and controlling any Android app's UI. The GUI agent can navigate apps, tap buttons, type text, scroll, and complete multi-step tasks — all without Accessibility services.

### Core Agent

| Tool | Description | Risk |
|------|-------------|------|
| `gui_agent` | Autonomous GUI agent — observe→reason→act→verify loop with LLM | HIGH |
| `task_replay` | Replay a compiled task from App Knowledge (0 LLM calls) | MEDIUM |

### Observation Tools

| Tool | Description | Risk |
|------|-------------|------|
| `gui_screenshot` | Capture the current screen as PNG | LOW |
| `gui_dump_ui` | Dump UI hierarchy via uiautomator (XML) | LOW |
| `gui_get_elements` | Parse UI hierarchy into structured element list | LOW |
| `gui_annotate` | Overlay numbered bounding boxes on screenshot | LOW |

### Action Tools

| Tool | Description | Risk |
|------|-------------|------|
| `gui_tap` | Tap an element by ID or coordinates | MEDIUM |
| `gui_type_text` | Type text into the focused field | MEDIUM |
| `gui_swipe` | Swipe in a direction or between coordinates | MEDIUM |
| `gui_key` | Press a named key (HOME, BACK, ENTER, etc. — 28 keys) | MEDIUM |
| `gui_start_app` | Launch an app by package name | MEDIUM |

### Compound Tools

| Tool | Description | Risk |
|------|-------------|------|
| `gui_find_and_tap` | Find an element by text/description and tap it | MEDIUM |
| `gui_wait_for` | Wait for an element to appear on screen | LOW |
| `gui_scroll_to_find` | Scroll until a target element is found | MEDIUM |

### Unrestricted Shell

| Tool | Description | Risk |
|------|-------------|------|
| `shell_unrestricted` | Execute any shell command via ADB bridge (no whitelist) | CRITICAL |

**How it works:**

The GUI agent uses an ADB bridge for all privileged operations. On emulator, the bridge runs on the host machine (`scripts/adb_bridge.py`) and the app connects via `10.0.2.2:7200`. On physical devices, wireless ADB pairing is used.

All GUI actions are recorded in the **App Knowledge Graph** — screens visited, transitions discovered, elements interacted with. When the same task is requested again, it can be replayed mechanically from the compiled task FSM without any LLM calls.

**Safety:**

- `ActionVerifier` blocks actions in financial apps, payment buttons, and destructive actions
- `ScreenshotPrivacyFilter` masks passwords, credit card numbers, SSNs, and banking screens before sending to LLM
- Shell toggle and GUI agent toggle in Settings
- All actions logged in tool audit

**Examples:**
- "Open Settings and turn on Bluetooth" → uses `gui_agent` with `com.android.settings`
- "Send a message to Alice in Telegram" → uses `gui_agent` with `org.telegram.messenger`
- "Check my email in Gmail" → uses `gui_agent` with `com.google.android.gm`

---

## Device Tools

Tools for controlling device hardware and accessing device data.

| Tool | Description | Permissions |
|------|-------------|-------------|
| `sms_send` | Send an SMS message | SEND_SMS |
| `sms_read` | Read SMS messages | READ_SMS |
| `call_place` | Place a phone call | CALL_PHONE |
| `call_log` | Read call history | READ_CALL_LOG |
| `contacts_search` | Search contacts | READ_CONTACTS |
| `contacts_create` | Create a contact | WRITE_CONTACTS |
| `calendar_query` | Query calendar events | READ_CALENDAR |
| `calendar_create` | Create a calendar event | WRITE_CALENDAR |
| `camera_capture` | Capture a photo or video | CAMERA |
| `location_get` | Get current GPS location | ACCESS_FINE_LOCATION |
| `location_geocode` | Convert address to coordinates | None |
| `sensor_read` | Read device sensors (accelerometer, gyro, light, proximity, step counter) | None |
| `battery_status` | Get battery level, charging state, health | None |
| `network_status` | Get WiFi/cellular status, SSID, signal strength | None |
| `bluetooth_scan` | Scan for nearby BLE devices | BLUETOOTH_SCAN |
| `bluetooth_connect` | Connect to a BLE device | BLUETOOTH_CONNECT |
| `nfc_read` | Read NFC tag | NFC |
| `nfc_write` | Write to NFC tag | NFC |
| `clipboard_get` | Get clipboard content | None |
| `clipboard_set` | Set clipboard content | None |
| `vibrate` | Trigger haptic vibration pattern | None |
| `flashlight_toggle` | Toggle the flashlight on/off | None |
| `screen_brightness` | Set screen brightness | None |
| `volume_set` | Set media/ring/alarm volume | None |

---

## App Management Tools

| Tool | Description | Permissions |
|------|-------------|-------------|
| `app_launch` | Launch any app by package name | None |
| `app_list` | List installed apps with metadata | None |
| `intent_fire` | Fire an arbitrary Android Intent | None |
| `alarm_set` | Set an alarm via AlarmClock Intent | None |
| `alarm_cancel` | Cancel an alarm | None |
| `timer_set` | Start a countdown timer | None |
| `reminder_create` | Create a reminder | None |
| `email_compose` | Compose an email via Intent | None |
| `email_read` | Read emails | None |
| `browser_open` | Open a URL in the system browser | None |
| `maps_navigate` | Open maps with directions | None |
| `maps_search` | Search for a place on maps | None |
| `music_control` | Play, pause, skip, or control media playback | None |
| `settings_open` | Open a specific Android settings page | None |
| `share_content` | Share content via the Android share sheet | None |
| `download_file` | Download a file from a URL | WRITE_EXTERNAL_STORAGE |

---

## Communication Tools

| Tool | Description |
|------|-------------|
| `twitter_post` | Compose a tweet via deep link |
| `instagram_share` | Share an image to Instagram |
| `telegram_send` | Send a message via Telegram deep link |
| `telegram_bot_send` | Send a message via Telegram Bot API |
| `whatsapp_send` | Send a message via WhatsApp deep link |
| `social_share` | Universal social share via chooser |

---

## File Management Tools

| Tool | Description | Permissions |
|------|-------------|-------------|
| `file_read` | Read file content (text or binary info) | READ_EXTERNAL_STORAGE |
| `file_write` | Write or create a file | WRITE_EXTERNAL_STORAGE |
| `file_search` | Search files by name, content, or type | READ_EXTERNAL_STORAGE |
| `document_pick` | Open the system document picker (SAF) | None |
| `media_browse` | Browse photos and videos from MediaStore | READ_MEDIA_IMAGES |
| `pdf_read` | Extract text from a PDF file | READ_EXTERNAL_STORAGE |

---

## Web Tools

| Tool | Description |
|------|-------------|
| `web_search` | Search the web (via Brave Search or Google Custom Search) |
| `web_fetch` | Fetch a URL and convert HTML to markdown |
| `web_scrape` | Extract structured data from a web page using CSS selectors |
| `web_browser_session` | Interactive headless browser session (via WebView) |
| `rss_read` | Parse RSS/Atom feeds |
| `web_api` | Call a REST API with custom headers and JSON body |

---

## AI-Powered Tools

| Tool | Description |
|------|-------------|
| `image_analyze` | Analyze an image using a vision model |
| `ocr` | Extract text from an image (via Google ML Kit) |
| `translate` | Translate text between languages |
| `calculator` | Evaluate mathematical expressions safely |
| `code_interpret` | Execute code snippets in a sandboxed environment |
| `summarize` | Summarize long text using the AI model |
| `qr_generate` | Generate a QR code from text |
| `qr_read` | Read and decode a QR code from an image |
| `barcode_scan` | Scan barcodes (via ML Kit) |
| `image_generate` | Generate images from text descriptions |

---

## Automation Tools

| Tool | Description |
|------|-------------|
| `reminder_set` | Set a one-time or recurring reminder |
| `cron_create` | Create a scheduled task with cron-like timing |
| `cron_list` | List active scheduled tasks |
| `cron_delete` | Delete a scheduled task |
| `geofence_create` | Create a geofence trigger |
| `auto_reply_set` | Set an auto-reply for incoming messages |
| `auto_reply_clear` | Clear auto-reply rules |

---

## System Tools

| Tool | Description | Permissions |
|------|-------------|-------------|
| `system_info` | Get device model, OS version, storage, RAM, CPU | None |
| `package_info` | Get app info (version, size, permissions) | None |
| `wifi_manage` | Connect/disconnect WiFi networks | ACCESS_FINE_LOCATION |
| `datetime` | Get current date, time, timezone, or do calendar math | None |
| `shell_execute` | Execute shell commands (sandboxed) | None |

---

## Memory Tools

| Tool | Description |
|------|-------------|
| `manage_memory` | Store, retrieve, or search facts in memory |
| `recall` | Recall memories relevant to a query |

---

## Tool Rate Limiting

To prevent runaway tool execution, BAYMAX enforces rate limits:
- Default: 30 tool calls per minute per session
- Configurable in **Settings** > **Agent** > **Tool Rate Limit**

## Tool Audit Log

All tool executions are logged for your review. View the log in **Settings** > **Agent** > **Tool Audit Log**. Each entry shows the tool name, parameters, result, and timestamp.
