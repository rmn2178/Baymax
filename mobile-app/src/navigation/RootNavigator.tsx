import React, { useState, useEffect, useCallback, useMemo } from "react";
import { View, StatusBar, ActivityIndicator, StyleSheet, DeviceEventEmitter } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { LayoutProvider, useLayoutContext } from "../state/layout";
import { FloatingDock, type DockTab } from "../components/dock/FloatingDock";
import { SideRail } from "../components/dock/SideRail";
import { SwarmCanvas } from "../swarm/SwarmCanvas";

import { VoiceScreen } from "../screens/tabs/VoiceScreen";
import { ChatScreen } from "../screens/tabs/ChatScreen";
import { CommandScreen } from "../screens/tabs/CommandScreen";
import { SwarmScreen } from "../screens/tabs/SwarmScreen";
import { ConfigScreen } from "../screens/tabs/ConfigScreen";
import { MemoryScreen } from "../screens/tabs/MemoryScreen";
import {
  OnboardingScreen,
  ONBOARDING_COMPLETE_KEY,
} from "../screens/OnboardingScreen";

import { getTotalUnreadCount, CHAT_STORAGE_UPDATED_EVENT } from "../utils/chatHistoryStorage";
import { startWorldWideSwarmChatBridge } from "../utils/swarmActivityChat";
import { ToolApprovalModal } from "../components/permissions/ToolApprovalModal";

const JARVIS_GOLD = "#FFB300";
const OBSIDIAN_VOID = "#020305";
const HUD_PANEL = "#0A0E14";

const BASE_TABS: DockTab[] = [
  { key: "voice", icon: "\uD83C\uDF99", label: "Voice" },
  { key: "chat", icon: "\uD83D\uDCAC", label: "Chat" },
  { key: "command", icon: "\u26A1", label: "Command" },
  { key: "memory", icon: "\uD83E\uDDE0", label: "Memory" },
  { key: "swarm", icon: "\uD83C\uDF10", label: "Swarm" },
  { key: "config", icon: "\u2699", label: "Config" },
];

const SCREENS: Record<string, React.ComponentType<{ isActive: boolean }>> = {
  voice: VoiceScreen,
  chat: ChatScreen,
  command: CommandScreen,
  memory: MemoryScreen as React.ComponentType<{ isActive: boolean }>,
  swarm: SwarmScreen,
  config: ConfigScreen,
};

const RAIL_WIDTH = 72;

/**
 * Screens that should show the neural swarm at full opacity behind them.
 * Voice = fullscreen swarm. Chat = swarm recedes to far background.
 * Other screens use their own J.A.R.V.I.S. obsidian HUD backgrounds.
 */
const SWARM_OPACITY: Record<string, number> = {
  voice: 1.0,
  chat: 0.15,
  command: 0.08,
  memory: 0.06,
  swarm: 0.05,
  config: 0.05,
};

function NavigatorContent() {
  const { useSidebar } = useLayoutContext();
  const [activeTab, setActiveTab] = useState("voice");

  const [keyboardVisible, setKeyboardVisible] = React.useState(false);
  const [chatUnread, setChatUnread] = React.useState(0);

  // Listen for native keyboard visibility event (API 36 edge-to-edge)
  React.useEffect(() => {
    const sub = DeviceEventEmitter.addListener("baymaxKeyboardVisible", (visible: boolean) => {
      setKeyboardVisible(visible);
    });
    return () => sub.remove();
  }, []);

  React.useEffect(() => {
    startWorldWideSwarmChatBridge();
    const refreshUnread = () => { getTotalUnreadCount().then(setChatUnread).catch(() => {}); };
    refreshUnread();
    const sub = DeviceEventEmitter.addListener(CHAT_STORAGE_UPDATED_EVENT, refreshUnread);
    const interval = setInterval(refreshUnread, 5000);
    return () => {
      sub.remove();
      clearInterval(interval);
    };
  }, []);

  // Listen for programmatic navigation requests
  React.useEffect(() => {
    const sub = DeviceEventEmitter.addListener("baymaxNavigate", (tab: string) => {
      if (SCREENS[tab]) setActiveTab(tab);
    });
    return () => sub.remove();
  }, []);

  const tabs = useMemo(
    () => BASE_TABS.map((tab) => tab.key === "chat" ? { ...tab, badgeCount: chatUnread } : tab),
    [chatUnread],
  );

  const swarmOpacity = SWARM_OPACITY[activeTab] ?? 0.1;

  return (
    <View style={styles.container}>
      <StatusBar
        barStyle="light-content"
        translucent
        backgroundColor="transparent"
      />

      {/* Global neural swarm background — skip rendering when nearly invisible
          to save GPU/CPU and reduce memory pressure (prevents ANR on low-RAM devices)
          Always non-interactive so it never intercepts touches */}
      {swarmOpacity > 0.1 && (
        <View style={[StyleSheet.absoluteFill, { opacity: swarmOpacity }]} testID="neural-swarm" pointerEvents="none">
          <SwarmCanvas />
        </View>
      )}

      {/* Screen content layer */}
      <View
        style={[
          styles.screenLayer,
          useSidebar && { paddingLeft: RAIL_WIDTH },
        ]}
      >
        {Object.entries(SCREENS).map(([key, Screen]) => (
          <View
            key={key}
            style={[
              StyleSheet.absoluteFill,
              { display: activeTab === key ? "flex" : "none" },
            ]}
            pointerEvents={activeTab === key ? "auto" : "none"}
          >
            <Screen isActive={activeTab === key} />
          </View>
        ))}
      </View>

      {/* Global tool-approval modal — mounted once at the root so it
          persists across tab switches, chat remounts and background
          triggers. Uses the module-scoped toolApprovalStore singleton. */}
      <ToolApprovalModal />

      {/* Navigation overlay layer — hidden when keyboard is open */}
      {!keyboardVisible && (
        <View style={styles.navLayer} pointerEvents="box-none">
          {useSidebar ? (
            <SideRail
              tabs={tabs}
              activeTab={activeTab}
              onTabPress={setActiveTab}
            />
          ) : (
            <FloatingDock
              tabs={tabs}
              activeTab={activeTab}
              onTabPress={setActiveTab}
            />
          )}
        </View>
      )}
    </View>
  );
}

export function RootNavigator() {
  const [loading, setLoading] = useState(true);
  const [onboardingComplete, setOnboardingComplete] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const value = await AsyncStorage.getItem(ONBOARDING_COMPLETE_KEY);
        setOnboardingComplete(value === "true");
      } catch {
        setOnboardingComplete(false);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Allow Settings screen to re-open onboarding via event
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener("baymaxShowOnboarding", () => {
      setOnboardingComplete(false);
    });
    return () => sub.remove();
  }, []);

  const handleOnboardingComplete = useCallback(() => {
    setOnboardingComplete(true);
  }, []);

  if (loading) {
    return (
      <LinearGradient
        colors={[OBSIDIAN_VOID, HUD_PANEL]}
        style={styles.loading}
      >
        <StatusBar
          barStyle="light-content"
          translucent
          backgroundColor="transparent"
        />
        <ActivityIndicator size="large" color={JARVIS_GOLD} />
      </LinearGradient>
    );
  }

  if (!onboardingComplete) {
    return <OnboardingScreen onComplete={handleOnboardingComplete} />;
  }

  return (
    <LayoutProvider>
      <NavigatorContent />
    </LayoutProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: OBSIDIAN_VOID,
  },
  screenLayer: {
    flex: 1,
  },
  navLayer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 100,
    elevation: 100,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: OBSIDIAN_VOID,
  },
});
