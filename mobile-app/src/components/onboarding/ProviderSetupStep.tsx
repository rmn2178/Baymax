import React, { useState, useCallback, useEffect } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { GlassButton } from "../glass";
import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";
import {
  saveAgentConfig,
  loadAgentConfig,
  DEFAULT_AGENT_CONFIG,
  type AgentRuntimeConfig,
} from "../../state/baymax";
import { DEFAULT_LOCAL_MODEL_ID } from "../../native/localModelCatalog";
import { ProviderConfigSection } from "../providers/ProviderConfigSection";

type Props = {
  onNext: () => void;
  onSkip: () => void;
};

const SOVEREIGN_DEFAULT_CONFIG: AgentRuntimeConfig = {
  ...DEFAULT_AGENT_CONFIG,
  provider: "local",
  model: DEFAULT_AGENT_CONFIG.model || DEFAULT_LOCAL_MODEL_ID,
  apiUrl: "",
};

export function ProviderSetupStep({ onNext, onSkip }: Props) {
  const [config, setConfig] = useState<AgentRuntimeConfig>(SOVEREIGN_DEFAULT_CONFIG);
  const [saving, setSaving] = useState(false);

  // Load saved config on mount; default to 100% Offline On-Device Sovereign Mode (local: llama_cpp / litert)
  useEffect(() => {
    (async () => {
      const saved = await loadAgentConfig();
      if (saved && saved.provider) {
        setConfig(saved);
      } else {
        setConfig(SOVEREIGN_DEFAULT_CONFIG);
      }
    })();
  }, []);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await saveAgentConfig({ ...config });
      onNext();
    } finally {
      setSaving(false);
    }
  }, [config, onNext]);

  const handleSelectSovereignMode = useCallback(() => {
    setConfig((prev) => ({
      ...prev,
      provider: "local",
      apiUrl: "",
      model: prev.provider === "local" && prev.model ? prev.model : DEFAULT_LOCAL_MODEL_ID,
    }));
  }, []);

  // Providers that can run without an API key — mirrors ProviderConfigSection.NO_KEY_PROVIDERS.
  const NO_KEY_PROVIDERS = new Set(["local", "ollama", "lm-studio"]);
  const isSovereignOffline = config.provider === "local";
  const isCloud = !isSovereignOffline;
  const needsApiKey = !NO_KEY_PROVIDERS.has(config.provider);
  const canContinue = isSovereignOffline
    ? !!config.localModelPath
    : !needsApiKey
      ? true
      : (
          (config.authMode === "oauth_token" && !!config.oauthAccessToken?.trim()) ||
          (config.authMode !== "oauth_token" && !!config.apiKey?.trim())
        );

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="always"
    >
      <Text style={styles.heading}>How Baymax Thinks</Text>
      <Text style={styles.subheading}>
        Defaulting to 100% Offline On-Device Sovereign Mode (llama_cpp / litert). You can switch providers anytime in Settings.
      </Text>

      {/* ── Primary Recommended Sovereign Offline Banner ── */}
      <Pressable
        onPress={handleSelectSovereignMode}
        style={[
          styles.sovereignCard,
          isSovereignOffline && styles.sovereignCardActive,
        ]}
        testID="sovereign-offline-mode-banner"
      >
        <View style={styles.sovereignHeader}>
          <View style={styles.sovereignTitleRow}>
            <Ionicons name="hardware-chip-outline" size={20} color="#FFB300" />
            <Text style={styles.sovereignTitle}>100% Offline On-Device Sovereign Mode</Text>
          </View>
          <View style={styles.recommendedPill}>
            <Text style={styles.recommendedPillText}>RECOMMENDED</Text>
          </View>
        </View>

        <Text style={styles.sovereignDesc}>
          Private local inference powered by llama_cpp &amp; litert. Zero API keys, zero cloud telemetry, full control even in Airplane Mode.
        </Text>

        <View style={styles.verifiedBadge} testID="airplane-mode-verified-badge">
          <Ionicons name="airplane-outline" size={14} color="#00E5FF" />
          <Ionicons name="shield-checkmark" size={14} color="#FFB300" />
          <Text style={styles.verifiedBadgeText}>Airplane-Mode Offline Verified</Text>
        </View>
      </Pressable>

      <ProviderConfigSection
        config={config}
        onChange={(updates) => setConfig((prev) => ({ ...prev, ...updates }))}
      />

      {/* ── Actions ── */}
      <View style={styles.actions}>
        <GlassButton
          title={saving ? "Saving..." : "Continue"}
          onPress={handleSave}
          loading={saving}
          disabled={!canContinue || saving}
          icon="checkmark-circle-outline"
          testID="wizard-continue-button"
        />
        {!canContinue && isCloud && needsApiKey && !config.apiKey?.trim() && config.authMode !== "oauth_token" && (
          <Text style={styles.hintText}>Enter an API key or sign in to continue</Text>
        )}
        {!canContinue && isCloud && needsApiKey && config.apiKey?.trim() && (
          <Text style={styles.hintText}>Select a model to continue</Text>
        )}
        {!canContinue && isSovereignOffline && (
          <Text style={styles.hintText}>Download an on-device llama_cpp or litert model to continue</Text>
        )}
      </View>

      <Pressable onPress={onSkip} style={styles.skipButton} testID="onboarding-skip">
        <Text style={styles.skipText}>Skip for now</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  container: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxl,
    gap: spacing.md,
  },
  heading: {
    fontFamily: typography.display.fontFamily,
    fontSize: 24,
    color: "#FFB300",
    textAlign: "center",
    letterSpacing: 1,
  },
  subheading: {
    fontFamily: typography.body.fontFamily,
    fontSize: 14,
    color: colors.text.secondary,
    textAlign: "center",
    marginBottom: spacing.xs,
    lineHeight: 20,
  },
  sovereignCard: {
    backgroundColor: "rgba(26, 18, 6, 0.46)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    borderRadius: 16,
    padding: spacing.md,
    gap: spacing.xs,
  },
  sovereignCardActive: {
    borderWidth: 1.5,
    borderColor: "#FFB300",
    shadowColor: "#FFD166",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 4,
  },
  sovereignHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  sovereignTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  sovereignTitle: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 15,
    color: "#FFD166",
    flexShrink: 1,
  },
  recommendedPill: {
    backgroundColor: "rgba(255, 179, 0, 0.18)",
    borderWidth: 1,
    borderColor: "#FFB300",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  recommendedPillText: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 10,
    letterSpacing: 0.8,
    color: "#FFB300",
  },
  sovereignDesc: {
    fontFamily: typography.body.fontFamily,
    fontSize: 13,
    color: colors.text.secondary,
    lineHeight: 19,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#05070B",
    borderWidth: 1,
    borderColor: "rgba(0, 229, 255, 0.45)",
  },
  verifiedBadgeText: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 11,
    color: "#00E5FF",
    letterSpacing: 0.4,
  },
  actions: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  hintText: {
    fontFamily: typography.body.fontFamily,
    fontSize: 12,
    color: colors.text.tertiary,
    textAlign: "center",
  },
  skipButton: {
    alignSelf: "center",
    paddingVertical: spacing.md,
  },
  skipText: {
    fontFamily: typography.bodyMedium.fontFamily,
    fontSize: 15,
    color: colors.text.tertiary,
  },
});
