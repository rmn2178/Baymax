/**
 * Shared permission definitions and hook used by both onboarding (PermissionsStep)
 * and settings (PermissionsPanel). Add, remove, or rename permissions here and
 * both UIs update automatically.
 */

import { useState, useCallback, useEffect } from "react";
import { Platform, PermissionsAndroid, AppState, Linking, Alert } from "react-native";
import { checkAndroidPermission } from "../../native/baymaxAgent";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../theme/colors";

// ─── Types ───────────────────────────────────────────────────────────────────

export type PermissionDef = {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  name: string;
  /** Shown to the user when requesting and in onboarding reason text. */
  reason: string;
  androidPermission?: string;
  minApi?: number;
  group: string;
  /**
   * When true the permission is hidden during onboarding.
   * Use for permissions that require a special system flow (e.g. Background Location
   * on API 30+ which can only be granted via system Settings, not a dialog).
   */
  hideInOnboarding?: boolean;
};

export type GroupMeta = {
  dotColor: string;
  description: string;
};

// ─── API level ───────────────────────────────────────────────────────────────

const API = Platform.OS === "android" ? Number(Platform.Version) : 0;

// ─── Special permissions (granted via system Settings screens) ──────────────

const MANAGE_EXTERNAL_STORAGE = "android.permission.MANAGE_EXTERNAL_STORAGE";
const NOTIFICATION_LISTENER = "baymax.special.NOTIFICATION_LISTENER";
const WRITE_SETTINGS = "android.permission.WRITE_SETTINGS";
const SYSTEM_ALERT_WINDOW = "android.permission.SYSTEM_ALERT_WINDOW";

const SPECIAL_PERMISSIONS: ReadonlySet<string> = new Set([
  MANAGE_EXTERNAL_STORAGE,
  NOTIFICATION_LISTENER,
  WRITE_SETTINGS,
  SYSTEM_ALERT_WINDOW,
]);

export function isSpecialPermission(permission: string): boolean {
  return SPECIAL_PERMISSIONS.has(permission);
}

type SpecialSpec = {
  title: string;
  hint: string;
  openSettings: () => Promise<void>;
};

const SPECIAL_SPECS: Record<string, SpecialSpec> = {
  [MANAGE_EXTERNAL_STORAGE]: {
    title: "All Files Access",
    hint: 'On the next screen, toggle "Allow access to manage all files" for Baymax.',
    openSettings: async () => {
      try {
        await Linking.sendIntent("android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION", [
          { key: "package", value: "com.baymax.app" },
        ]);
      } catch {
        await Linking.openSettings().catch(() => undefined);
      }
    },
  },
  [NOTIFICATION_LISTENER]: {
    title: "Notification Access",
    hint: "On the next screen, enable Notification access for Baymax.",
    openSettings: async () => {
      // ACTION_NOTIFICATION_LISTENER_SETTINGS works on API 22+.
      try {
        await Linking.sendIntent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
      } catch {
        try {
          await Linking.sendIntent("android.settings.NOTIFICATION_LISTENER_SETTINGS");
        } catch {
          await Linking.openSettings().catch(() => undefined);
        }
      }
    },
  },
  [WRITE_SETTINGS]: {
    title: "Modify System Settings",
    hint: 'On the next screen, toggle "Allow modifying system settings" for Baymax.',
    openSettings: async () => {
      try {
        await Linking.sendIntent("android.settings.action.MANAGE_WRITE_SETTINGS", [
          { key: "package", value: "com.baymax.app" },
        ]);
      } catch {
        await Linking.openSettings().catch(() => undefined);
      }
    },
  },
  [SYSTEM_ALERT_WINDOW]: {
    title: "Display Over Other Apps",
    hint: 'On the next screen, toggle "Allow display over other apps" for Baymax.',
    openSettings: async () => {
      try {
        await Linking.sendIntent("android.settings.action.MANAGE_OVERLAY_PERMISSION", [
          { key: "package", value: "com.baymax.app" },
        ]);
      } catch {
        await Linking.openSettings().catch(() => undefined);
      }
    },
  },
};

// ─── Master permission list ───────────────────────────────────────────────────
// Edit this array to add/remove/rename permissions across the whole app.

export const ALL_PERMISSION_DEFS: PermissionDef[] = ([
  // ── Essential ──
  {
    key: "microphone",
    icon: "mic-outline",
    name: "Microphone",
    reason: "Voice commands, dictation, and speech-to-text",
    androidPermission: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    group: "Essential",
  },
  {
    key: "notifications",
    icon: "notifications-outline",
    name: "Notifications",
    reason: "Agent responses, scheduled task alerts, proactive suggestions",
    androidPermission: API >= 33 ? "android.permission.POST_NOTIFICATIONS" : undefined,
    minApi: 33,
    group: "Essential",
  },
  {
    key: "phone_state",
    icon: "phone-portrait-outline",
    name: "Phone State",
    reason: "Detect incoming calls for auto-reply and call hooks",
    androidPermission: PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
    group: "Essential",
  },
  // ── Communication ──
  {
    key: "contacts",
    icon: "people-outline",
    name: "Contacts",
    reason: "Find and call contacts by name, add new contacts",
    androidPermission: PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
    group: "Communication",
  },
  {
    key: "call_phone",
    icon: "call-outline",
    name: "Make Calls",
    reason: "Place phone calls on your behalf",
    androidPermission: PermissionsAndroid.PERMISSIONS.CALL_PHONE,
    group: "Communication",
  },
  {
    key: "answer_calls",
    icon: "phone-landscape-outline",
    name: "Answer Calls",
    reason: "Auto-answer or reject incoming calls",
    androidPermission: API >= 26 ? "android.permission.ANSWER_PHONE_CALLS" : undefined,
    minApi: 26,
    group: "Communication",
  },
  {
    key: "call_log",
    icon: "time-outline",
    name: "Call Log",
    reason: "View and annotate call history",
    androidPermission: PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
    group: "Communication",
  },
  {
    key: "read_sms",
    icon: "chatbox-outline",
    name: "Read SMS",
    reason: "Read incoming text messages for hooks and context",
    androidPermission: PermissionsAndroid.PERMISSIONS.READ_SMS,
    group: "Communication",
  },
  {
    key: "send_sms",
    icon: "chatbubble-outline",
    name: "Send SMS",
    reason: "Send text messages on your behalf",
    androidPermission: PermissionsAndroid.PERMISSIONS.SEND_SMS,
    group: "Communication",
  },
  // ── Productivity ──
  {
    key: "calendar",
    icon: "calendar-outline",
    name: "Calendar",
    reason: "Create, read, and manage calendar events",
    androidPermission: PermissionsAndroid.PERMISSIONS.READ_CALENDAR,
    group: "Productivity",
  },
  // Granular media permissions (API 33+) vs legacy single storage permission (API ≤ 32)
  ...(API >= 33
    ? [
        {
          key: "photos",
          icon: "images-outline" as keyof typeof Ionicons.glyphMap,
          name: "Photos & Images",
          reason: "Access photos for analysis, sharing, and gallery tools",
          androidPermission: "android.permission.READ_MEDIA_IMAGES",
          minApi: 33,
          group: "Productivity",
        },
        {
          key: "videos",
          icon: "videocam-outline" as keyof typeof Ionicons.glyphMap,
          name: "Videos",
          reason: "Access video files for playback and analysis",
          androidPermission: "android.permission.READ_MEDIA_VIDEO",
          minApi: 33,
          group: "Productivity",
        },
        {
          key: "music",
          icon: "musical-notes-outline" as keyof typeof Ionicons.glyphMap,
          name: "Music & Audio",
          reason: "Access audio files for playback and music control",
          androidPermission: "android.permission.READ_MEDIA_AUDIO",
          minApi: 33,
          group: "Productivity",
        },
        {
          key: "media_location",
          icon: "map-outline" as keyof typeof Ionicons.glyphMap,
          name: "Photo Locations",
          reason: "Read GPS coordinates embedded in photo EXIF data",
          androidPermission: "android.permission.ACCESS_MEDIA_LOCATION",
          minApi: 29,
          group: "Productivity",
        },
      ]
    : [
        {
          key: "storage",
          icon: "folder-outline" as keyof typeof Ionicons.glyphMap,
          name: "Storage",
          reason: "Access files, photos, videos, and audio",
          androidPermission: PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE,
          group: "Productivity",
        },
      ]),
  // "All Files Access" — special permission, must be granted via system Settings
  // (cannot be shown via PermissionsAndroid.request dialog). Hidden during
  // onboarding because it requires a multi-step system flow.
  {
    key: "all_files_access",
    icon: "file-tray-full-outline",
    name: "All Files Access",
    reason:
      "Let the agent search and read files across your entire device storage. On Android 11+, enable this in system Settings → All files access.",
    androidPermission: "android.permission.MANAGE_EXTERNAL_STORAGE",
    minApi: 30,
    group: "Productivity",
    hideInOnboarding: true,
  },
  // ── Device & Sensors ──
  {
    key: "camera",
    icon: "camera-outline",
    name: "Camera",
    reason: "Photo capture, QR/barcode scanning, and OCR",
    androidPermission: PermissionsAndroid.PERMISSIONS.CAMERA,
    group: "Device & Sensors",
  },
  {
    key: "location",
    icon: "location-outline",
    name: "Location",
    reason: "Location-aware commands, geofencing, and maps",
    androidPermission: PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    group: "Device & Sensors",
  },
  {
    key: "bluetooth",
    icon: "bluetooth-outline",
    name: "Bluetooth",
    reason: "Scan and connect to nearby Bluetooth devices",
    androidPermission: API >= 31 ? "android.permission.BLUETOOTH_CONNECT" : undefined,
    minApi: 31,
    group: "Device & Sensors",
  },
  {
    key: "nearby_wifi",
    icon: "wifi-outline",
    name: "Nearby Wi-Fi Devices",
    reason: "Discover and connect to nearby Wi-Fi devices for swarm",
    androidPermission: API >= 33 ? "android.permission.NEARBY_WIFI_DEVICES" : undefined,
    minApi: 33,
    group: "Device & Sensors",
  },
  {
    key: "body_sensors",
    icon: "heart-outline",
    name: "Body Sensors",
    reason: "Read heart rate, SpO2, and other body sensors",
    androidPermission: "android.permission.BODY_SENSORS",
    group: "Device & Sensors",
  },
  {
    key: "activity",
    icon: "fitness-outline",
    name: "Physical Activity",
    reason: "Step counting and activity detection for context",
    androidPermission: API >= 29 ? "android.permission.ACTIVITY_RECOGNITION" : undefined,
    minApi: 29,
    group: "Device & Sensors",
  },
  // Background Location: not requestable via standard dialog on API 30+.
  // Users must manually enable "Allow all the time" in system Settings → App → Location.
  // Hidden during onboarding — too advanced; shown only in the Settings panel.
  {
    key: "background_location",
    icon: "navigate-outline",
    name: "Background Location",
    reason: 'Allow location access even when the app is in the background. On Android 10+, select "Allow all the time" in system Settings.',
    androidPermission: "android.permission.ACCESS_BACKGROUND_LOCATION",
    minApi: 29,
    group: "Device & Sensors",
    hideInOnboarding: true,
  },
  // ── Special Access (granted via system Settings, not runtime dialog) ──
  {
    key: "notification_access",
    icon: "notifications-circle-outline",
    name: "Notification Access",
    reason:
      "Read notifications from other apps so Baymax can summarize, filter, or react to them. Enable in system Settings → Apps → Special access → Notification access.",
    androidPermission: "baymax.special.NOTIFICATION_LISTENER",
    group: "Special Access",
  },
  {
    key: "modify_system_settings",
    icon: "options-outline",
    name: "Modify System Settings",
    reason:
      "Change system settings like screen brightness on your behalf. Enable in system Settings → Apps → Can modify system settings.",
    androidPermission: "android.permission.WRITE_SETTINGS",
    group: "Special Access",
  },
  {
    key: "overlay",
    icon: "albums-outline",
    name: "Display Over Other Apps",
    reason:
      "Show floating controls on top of other apps for proactive suggestions and GUI overlays. Enable in system Settings → Apps → Display over other apps.",
    androidPermission: "android.permission.SYSTEM_ALERT_WINDOW",
    group: "Special Access",
  },
] as PermissionDef[]).filter((d) => !d.minApi || API >= d.minApi);

// ─── Group metadata ───────────────────────────────────────────────────────────

export const GROUP_META: Record<string, GroupMeta> = {
  Essential: {
    dotColor: colors.semantic.success,
    description: "Required for core app functionality",
  },
  Communication: {
    dotColor: colors.accent.cyan,
    description: "Messaging, calls, and contacts",
  },
  Productivity: {
    dotColor: colors.semantic.warning,
    description: "Calendar, files, and organization",
  },
  "Device & Sensors": {
    dotColor: colors.text.tertiary,
    description: "Camera, location, Bluetooth, and sensors",
  },
  "Special Access": {
    dotColor: colors.accent.amber,
    description: "Advanced grants enabled in system Settings",
  },
};

export const GROUP_ORDER = [
  "Essential",
  "Communication",
  "Productivity",
  "Device & Sensors",
  "Special Access",
];

// ─── Shared hook ─────────────────────────────────────────────────────────────

/** Manages grant-state, checking, and requesting for a given set of permission defs. */
export function usePermissions(defs: PermissionDef[]) {
  const [granted, setGranted] = useState<Record<string, boolean>>({});

  const recheck = useCallback(async () => {
    if (Platform.OS !== "android") return;
    const updated: Record<string, boolean> = {};
    for (const def of defs) {
      if (!def.androidPermission) {
        updated[def.key] = true;
        continue;
      }
      try {
        if (isSpecialPermission(def.androidPermission)) {
          // Special permissions are not checkable via PermissionsAndroid.
          updated[def.key] = await checkAndroidPermission(def.androidPermission);
        } else {
          updated[def.key] = await PermissionsAndroid.check(def.androidPermission as any);
        }
      } catch {
        updated[def.key] = false;
      }
    }
    setGranted(updated);
  }, [defs]);

  // Check on mount
  useEffect(() => { recheck(); }, [recheck]);

  // Re-check whenever the user returns from system Settings
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") recheck();
    });
    return () => sub.remove();
  }, [recheck]);

  const request = useCallback(async (def: PermissionDef) => {
    if (Platform.OS !== "android") {
      setGranted((prev) => ({ ...prev, [def.key]: true }));
      return;
    }
    if (!def.androidPermission) {
      setGranted((prev) => ({ ...prev, [def.key]: true }));
      return;
    }
    // Special Access permissions: cannot be granted via runtime dialog —
    // must open a system Settings screen and toggle the per-app switch.
    if (isSpecialPermission(def.androidPermission)) {
      const spec = SPECIAL_SPECS[def.androidPermission];
      Alert.alert(
        spec?.title ?? def.name,
        spec?.hint ?? `Enable ${def.name} for Baymax on the next screen.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Open Settings",
            onPress: () => {
              void (spec?.openSettings?.() ?? Linking.openSettings().catch(() => undefined));
            },
          },
        ],
      );
      return;
    }

    // Background Location: requires foreground location first;
    // on API 30+ the standard dialog is not shown — must open Settings.
    if (def.androidPermission === "android.permission.ACCESS_BACKGROUND_LOCATION") {
      const fgGranted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      if (!fgGranted) {
        Alert.alert(
          "Location Required First",
          "Please grant Location permission before enabling Background Location.",
        );
        return;
      }
      if (API >= 30) {
        Alert.alert(
          "Background Location",
          'To allow background location, select "Allow all the time" on the next screen.',
          [
            { text: "Cancel", style: "cancel" },
            { text: "Open Settings", onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }
    }
    try {
      const result = await PermissionsAndroid.request(def.androidPermission as any, {
        title: `${def.name} Permission`,
        message: def.reason,
        buttonPositive: "Grant",
        buttonNegative: "Deny",
      });
      if (result === PermissionsAndroid.RESULTS.GRANTED) {
        setGranted((prev) => ({ ...prev, [def.key]: true }));
      } else if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        setGranted((prev) => ({ ...prev, [def.key]: false }));
        Alert.alert(
          "Permission Denied",
          `${def.name} was permanently denied. Please enable it in Settings.`,
          [
            { text: "Cancel", style: "cancel" },
            { text: "Open Settings", onPress: () => Linking.openSettings() },
          ],
        );
      } else {
        setGranted((prev) => ({ ...prev, [def.key]: false }));
      }
    } catch {
      // ignore
    }
  }, []);

  const requestAll = useCallback(
    async (currentGranted: Record<string, boolean>) => {
      if (defs.every((d) => currentGranted[d.key])) {
        Alert.alert("All Granted", "All permissions are already enabled.");
        return;
      }
      // Request regular permissions first; background location needs foreground granted first.
      const regular = defs.filter(
        (d) =>
          !currentGranted[d.key] &&
          d.androidPermission !== "android.permission.ACCESS_BACKGROUND_LOCATION",
      );
      const bgLocation = defs.find(
        (d) =>
          !currentGranted[d.key] &&
          d.androidPermission === "android.permission.ACCESS_BACKGROUND_LOCATION",
      );
      for (const def of regular) {
        await request(def);
      }
      if (bgLocation) {
        await request(bgLocation);
      }
      await recheck();
    },
    [defs, request, recheck],
  );

  return { granted, request, requestAll };
}
