package com.baymax.app.tools

/**
 * Short, human-friendly tool descriptions for the Tool Safety "View tools"
 * popup. Format: "Title \u2014 what it does" (em-dash separator).
 *
 * One entry per tool listed in [ToolPermissions.toolRiskLevels]. Unknown
 * tools fall back to a humanised version of the raw tool name.
 */
object ToolDisplayNames {
    private val entries: Map<String, String> = mapOf(
        // ─── LOW risk ─────────────────────────────────────────────────
        "calculator"           to "Calculator \u2014 evaluate math expressions",
        "get_battery"          to "Battery \u2014 read battery level and charge state",
        "battery_info"         to "Battery Info \u2014 report detailed battery diagnostics",
        "system_info"          to "System Info \u2014 OS, device model and runtime info",
        "storage_info"         to "Storage Info \u2014 available and used storage space",
        "network_info"         to "Network Info \u2014 Wi\u2011Fi / mobile connection details",
        "clipboard"            to "Clipboard \u2014 read or replace the clipboard",
        "set_alarm"            to "Set Alarm \u2014 schedule a device alarm",
        "set_timer"            to "Set Timer \u2014 start a countdown timer",
        "flashlight"           to "Flashlight \u2014 toggle the device torch",
        "vibrate"              to "Vibrate \u2014 trigger a haptic pulse",
        "screen_rotation"      to "Screen Rotation \u2014 read screen orientation",
        "translation"          to "Translate \u2014 translate text between languages",
        "date_time"            to "Date & Time \u2014 current date, time and zone",
        "qr_code"              to "QR Code \u2014 generate a QR code image",
        "barcode_scan"         to "Barcode Scan \u2014 decode a barcode from an image",
        "package_info"         to "Package Info \u2014 details about an installed app",
        "list_apps"            to "List Apps \u2014 enumerate installed applications",
        "app_info"             to "App Info \u2014 metadata for a single app",
        "rss_reader"           to "RSS Reader \u2014 fetch and parse an RSS feed",
        "ocr"                  to "OCR \u2014 extract text from an image",
        "tools_search"         to "Tools Search \u2014 find tools by description",
        "web_search"           to "Web Search \u2014 search the web for information",

        // ─── MEDIUM risk ──────────────────────────────────────────────
        "web_fetch"            to "Web Fetch \u2014 download a URL",
        "web_scrape"           to "Web Scrape \u2014 extract content from a web page",
        "web_api"              to "Web API \u2014 call an HTTP API endpoint",
        "open_browser"         to "Open Browser \u2014 launch a URL in the browser",
        "share_text"           to "Share Text \u2014 open the system share sheet",
        "launch_app"           to "Launch App \u2014 open another installed app",
        "brightness"           to "Brightness \u2014 adjust screen brightness",
        "volume"               to "Volume \u2014 adjust audio volume",
        "read_file"            to "Read File \u2014 read file contents from storage",
        "list_files"           to "List Files \u2014 enumerate files in a directory",
        "file_info"            to "File Info \u2014 metadata for a file or folder",
        "file_search"          to "File Search \u2014 locate files by name or content",
        "document_picker"      to "Document Picker \u2014 let the user pick a document",
        "media_gallery"        to "Media Gallery \u2014 list photos and videos",
        "pdf_reader"           to "PDF Reader \u2014 extract text from a PDF",
        "read_sms"             to "Read SMS \u2014 read inbox messages",
        "get_contacts"         to "Contacts \u2014 read the contacts list",
        "read_call_log"        to "Call Log \u2014 read recent call history",
        "calendar"             to "Calendar \u2014 read upcoming calendar events",
        "get_location"         to "Location \u2014 read current GPS location",
        "sensor"               to "Sensor \u2014 read a device sensor (accel, gyro, etc.)",
        "nfc_read"             to "NFC Read \u2014 read a nearby NFC tag",
        "camera"               to "Camera \u2014 capture a photo",
        "audio_record"         to "Audio Record \u2014 record audio from the microphone",
        "screenshot"           to "Screenshot \u2014 capture the current screen",
        "image_analyze"        to "Image Analyze \u2014 describe an image via vision LLM",
        "summarize"            to "Summarize \u2014 condense text into a shorter summary",
        "generate_image"       to "Generate Image \u2014 create an image from a prompt",
        "code_interpreter"     to "Code Interpreter \u2014 run sandboxed code",
        "compose_email"        to "Compose Email \u2014 open an email draft",
        "maps"                 to "Maps \u2014 open a map at a location",
        "music_control"        to "Music Control \u2014 play/pause media playback",
        "settings_nav"         to "Settings Nav \u2014 open a system settings screen",
        "process_list"         to "Process List \u2014 list running processes",
        "reminder"             to "Reminder \u2014 schedule a user reminder",
        "app_notifications"    to "App Notifications \u2014 read notification events",
        "body_sensor"          to "Body Sensor \u2014 read heart rate / body sensors",
        "media_location"       to "Media Location \u2014 read EXIF location of a photo",
        "phone_number"         to "Phone Number \u2014 read the device phone number",

        // ─── HIGH risk ────────────────────────────────────────────────
        "send_sms"             to "Send SMS \u2014 dispatch a text message",
        "place_call"           to "Place Call \u2014 start an outgoing phone call",
        "add_contact"          to "Add Contact \u2014 create a new contact",
        "write_file"           to "Write File \u2014 create or modify a file",
        "delete_file"          to "Delete File \u2014 permanently remove a file",
        "download_file"        to "Download File \u2014 download a URL to storage",
        "wifi"                 to "Wi\u2011Fi \u2014 toggle or configure Wi\u2011Fi",
        "bluetooth"            to "Bluetooth \u2014 toggle or configure Bluetooth",
        "fire_intent"          to "Fire Intent \u2014 send an Android intent",
        "geofence"             to "Geofence \u2014 register a location trigger",
        "cron_job"             to "Cron Job \u2014 schedule a recurring task",
        "auto_reply"           to "Auto Reply \u2014 auto-respond to messages",
        "answer_call"          to "Answer Call \u2014 answer an incoming call",
        "write_call_log"       to "Write Call Log \u2014 modify the call history",
        "social_share"         to "Social Share \u2014 share content to a social app",
        "twitter_post"         to "Twitter Post \u2014 publish a tweet",
        "instagram_share"      to "Instagram Share \u2014 post to Instagram",
        "telegram_send"        to "Telegram Send \u2014 send a Telegram message",
        "telegram_bot_send"    to "Telegram Bot Send \u2014 post via a Telegram bot",
        "whatsapp_send"        to "WhatsApp Send \u2014 send a WhatsApp message",

        // ─── CRITICAL risk ────────────────────────────────────────────
        "uninstall_app"        to "Uninstall App \u2014 remove an installed application",
        "clear_app_data"       to "Clear App Data \u2014 wipe another app's data",
        "run_shell"            to "Run Shell \u2014 execute a shell command",
        "shell"                to "Shell \u2014 run a shell command on the device",
        "shell_unrestricted"   to "Shell Unrestricted \u2014 unrestricted shell access",

        // ─── GUI agent tools ──────────────────────────────────────────
        "gui_screenshot"       to "GUI Screenshot \u2014 capture a screen via ADB",
        "gui_dump_ui"          to "GUI Dump UI \u2014 dump the on-screen view hierarchy",
        "gui_get_elements"     to "GUI Get Elements \u2014 list UI elements on screen",
        "gui_tap"              to "GUI Tap \u2014 tap a coordinate on screen",
        "gui_type_text"        to "GUI Type Text \u2014 type text into a focused field",
        "gui_swipe"            to "GUI Swipe \u2014 swipe between two points",
        "gui_key"              to "GUI Key \u2014 press a hardware key",
        "gui_start_app"        to "GUI Start App \u2014 launch an app by package",
        "gui_find_and_tap"     to "GUI Find & Tap \u2014 find an element and tap it",
        "gui_wait_for"         to "GUI Wait For \u2014 wait for a UI element to appear",
        "gui_scroll_to_find"   to "GUI Scroll To Find \u2014 scroll until an element appears",
        "gui_annotate"         to "GUI Annotate \u2014 annotate a screenshot",
        "gui_agent"            to "GUI Agent \u2014 run a multi-step GUI task",
        "gui_replay_task"      to "GUI Replay Task \u2014 replay a recorded task via FSM",
    )

    /**
     * User-facing name for [toolName]. Falls back to a humanised version of
     * the raw tool name when no explicit entry exists.
     */
    fun displayNameFor(toolName: String): String =
        entries[toolName] ?: humanize(toolName)

    /** Test hook: whether [toolName] has a curated display name. */
    fun hasEntry(toolName: String): Boolean = toolName in entries

    private fun humanize(name: String): String =
        name.split('_').joinToString(" ") { word ->
            if (word.isEmpty()) word
            else word[0].uppercaseChar() + word.substring(1)
        }
}
