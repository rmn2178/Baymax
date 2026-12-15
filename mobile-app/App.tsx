import "react-native-gesture-handler";

import React, { useEffect, useRef, useState } from "react";
import { Platform, View, ActivityIndicator, Text, LogBox } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import * as Font from "expo-font";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { Inter_400Regular, Inter_500Medium } from "@expo-google-fonts/inter";
import { SpaceGrotesk_600SemiBold } from "@expo-google-fonts/space-grotesk";
import { JetBrainsMono_500Medium } from "@expo-google-fonts/jetbrains-mono";
import { Orbitron_700Bold } from "@expo-google-fonts/orbitron";
import { Exo2_400Regular, Exo2_500Medium, Exo2_600SemiBold } from "@expo-google-fonts/exo-2";
const ioniconsFont = require("@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf");

import { theme } from "./ui/theme";
import { ToastProvider } from "./src/state/toast";
import { ActivityProvider, addActivity } from "./src/state/activity";
import { RootNavigator } from "./src/navigation/RootNavigator";
import { log } from "./src/logger";
import { ErrorBoundary } from "./src/state/ErrorBoundary";
import { loadSecurityConfig } from "./src/state/baymax";
import { subscribeIncomingDeviceEvents } from "./src/native/incomingCalls";
import { getAndroidRuntimeBridgeStatus } from "./src/native/androidAgentBridge";
import { applyRuntimeSupervisorConfig, reportRuntimeHookEvent, startRuntimeSupervisor } from "./src/runtime/supervisor";

// Dev-only: prepopulate credentials for faster local testing
let prepopulateDevCredentials: (() => Promise<void>) | undefined;
if (__DEV__) {
  try {
    prepopulateDevCredentials = require("./scripts/prepopulate-config").prepopulateDevCredentials;
  } catch {
    // File doesn't exist in CI/production builds - that's expected
  }

  // Keep noisy, known-benign dev warnings contained without hiding all runtime issues.
  LogBox.ignoreLogs([
    "Require cycle:",
    "Non-serializable values were found in the navigation state",
  ]);
}

export default function App() {
  const lastTelegramSeenRef = useRef(0);
  const lastWebhookSuccessRef = useRef(0);
  const lastWebhookFailRef = useRef(0);
  const [initError, setInitError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  const [fontGateOpen, setFontGateOpen] = useState(false);
  const [fontsLoaded, fontError] = Font.useFonts({
    Inter_400Regular,
    Inter_500Medium,
    SpaceGrotesk_600SemiBold,
    JetBrainsMono_500Medium,
    Orbitron_700Bold,
    Exo2_400Regular,
    Exo2_500Medium,
    Exo2_600SemiBold,
    Ionicons: ioniconsFont,
    ionicons: ioniconsFont,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      setFontGateOpen(true);
      return;
    }

    const timeout = setTimeout(() => {
      console.warn("[app] font loading timed out, continuing startup");
      setFontGateOpen(true);
    }, 2500);

    return () => clearTimeout(timeout);
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    if (!fontGateOpen) return;
    console.log("[app] fonts loaded:", fontsLoaded, "error:", fontError);
    // If font error occurred, continue without custom fonts

    if (fontError) {
      console.warn("[app] font loading error (continuing with system fonts)", fontError);
      // Don't block app startup for font errors — fall through to initialization
    }

    // Initialize app
    (async () => {
      try {
        console.log("[app] initializing...");
        log("info", "app started", { platform: Platform.OS });

        // Prepopulate dev credentials if not already configured (idempotent — preserves existing)
        if (prepopulateDevCredentials) {
          console.log("[app] prepopulating dev credentials...");
          await prepopulateDevCredentials();
          log("info", "dev credentials prepopulated");
        }

        // Never block UI on agent startup.
        setIsReady(true);

        // Agent startup is handled entirely by startRuntimeSupervisor (below) and
        // ensureAgentReady (in session.ts). No direct startAgent call needed here.

        console.log("[app] initialization complete");
      } catch (err) {
        console.error("[app] initialization error", err);
        const errorMsg = err instanceof Error ? err.message : String(err);
        setInitError(errorMsg);
        log("error", "app initialization failed", { error: errorMsg });
      }
    })();
  }, [fontGateOpen, fontsLoaded, fontError]);

  useEffect(() => {
    if (!isReady) return;

    const timer = setInterval(() => {
      void (async () => {
        const status = await getAndroidRuntimeBridgeStatus();
        if (!status) return;

        if (status.telegramSeenCount > lastTelegramSeenRef.current) {
          lastTelegramSeenRef.current = status.telegramSeenCount;
          await addActivity({
            kind: "message",
            source: "runtime",
            title: "Telegram inbound received",
            detail: status.lastEventNote || "Telegram message queued in native bridge",
          });
        }

        if (status.webhookSuccessCount > lastWebhookSuccessRef.current) {
          lastWebhookSuccessRef.current = status.webhookSuccessCount;
          await addActivity({
            kind: "action",
            source: "runtime",
            title: "Bridge forwarded event",
            detail: status.lastEventNote || "Webhook delivery succeeded",
          });
        }

        if (status.webhookFailCount > lastWebhookFailRef.current) {
          lastWebhookFailRef.current = status.webhookFailCount;
          await addActivity({
            kind: "action",
            source: "runtime",
            title: "Bridge forward retry",
            detail: status.lastEventNote || "Webhook delivery failed and will retry",
          });
        }
      })();
    }, 5000);

    return () => clearInterval(timer);
  }, [isReady]);

  useEffect(() => {
    if (!isReady) return;

    const unsubscribe = subscribeIncomingDeviceEvents((event) => {
      void (async () => {
        const security = await loadSecurityConfig();
        if (!security.incomingCallHooks) return;
        const phone = security.includeCallerNumber && event.phone.trim() ? event.phone.trim() : "redacted";
        await reportRuntimeHookEvent("incoming_call", `${event.state} from ${phone}`);
        await addActivity({
          kind: "action",
          source: "device",
          title: "Incoming call hook",
          detail: `${event.state} from ${phone}`,
        });
        // Call events are handled by native Kotlin BroadcastReceiver directly
      })();
    }, (event) => {
      void (async () => {
        const security = await loadSecurityConfig();
        if (!security.incomingSmsHooks) return;
        const address = event.address || "unknown";
        await reportRuntimeHookEvent("incoming_sms", `from ${address}`);
        await addActivity({
          kind: "action",
          source: "device",
          title: "Incoming SMS hook",
          detail: `from ${address}`,
        });
        // SMS events are handled by native Kotlin BroadcastReceiver directly
      })();
    });

    return () => unsubscribe();
  }, [isReady]);

  useEffect(() => {
    if (!isReady) return;

    void startRuntimeSupervisor("app_start");
    const interval = setInterval(() => {
      void applyRuntimeSupervisorConfig("heartbeat");
    }, 30000);

    return () => {
      clearInterval(interval);
    };
  }, [isReady]);

  // Show error screen if initialization failed
  if (initError) {
    return (
      <View style={{ flex: 1, backgroundColor: "#020305", justifyContent: "center", alignItems: "center", padding: 20 }}>
        <Text style={{ color: "#CC4040", fontSize: 20, fontWeight: "bold", marginBottom: 10 }}>
          Initialization Error
        </Text>
        <Text style={{ color: "#FFF6E0", fontSize: 14, textAlign: "center" }}>
          {initError}
        </Text>
        <Text style={{ color: "#C4A676", fontSize: 12, marginTop: 20, textAlign: "center" }}>
          Check the console logs for more details
        </Text>
      </View>
    );
  }

  // Show loading screen while fonts are loading or app is initializing
  if (!fontGateOpen || !isReady) {
    return (
      <View style={{ flex: 1, backgroundColor: "#020305", justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" color="#FFB300" />
        <Text style={{ color: "#C4A676", marginTop: 20, fontSize: 14 }}>
          {!fontGateOpen ? "Loading fonts..." : "Initializing Baymax..."}
        </Text>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: theme.colors.base.background }}>
      <StatusBar style="light" />
      <SafeAreaProvider>
        <ToastProvider>
          <ActivityProvider>
            <NavigationContainer>
              <ErrorBoundary>
                <RootNavigator />
              </ErrorBoundary>
            </NavigationContainer>
          </ActivityProvider>
        </ToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
