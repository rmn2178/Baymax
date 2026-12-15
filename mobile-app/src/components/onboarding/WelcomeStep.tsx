import React from "react";
import { View, Text, Image, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { GlassButton } from "../glass";
import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";

const BAYMAX_LOGO = require("../../../assets/baymax-logo.png");

type Props = {
  onNext: () => void;
};

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; text: string; color: string }[] = [
  {
    icon: "airplane-outline",
    text: "100% Offline Sovereign AI — runs privately on-device with zero cloud dependency",
    color: "#FFB300",
  },
  {
    icon: "git-network-outline",
    text: "Self-Evolving Graph Memory — learns, links, and recalls your world locally",
    color: "#FFD166",
  },
  {
    icon: "sparkles-outline",
    text: "Background-Display Digital Twin — proactive voice & HUD companion",
    color: "#00E5FF",
  },
];

export function WelcomeStep({ onNext }: Props) {
  return (
    <View style={styles.container}>
      <View style={styles.hero}>
        <View style={styles.logoOuterRing}>
          <View style={styles.logoInnerRing}>
            <Image
              source={BAYMAX_LOGO}
              style={styles.logoImage}
              resizeMode="cover"
              accessibilityLabel="Baymax holographic orb logo"
            />
          </View>
        </View>
        <Text style={styles.title}>BAYMAX</Text>
        <Text style={styles.subtitle}>
          100% Offline, Self-Evolving Graph-Memory AI Companion &amp; Background-Display Digital Twin
        </Text>
        <View style={styles.badge}>
          <Ionicons name="shield-checkmark-outline" size={14} color="#00E5FF" />
          <Text style={styles.badgeText}>AIRPLANE-MODE OFFLINE VERIFIED</Text>
        </View>
      </View>

      <View style={styles.features}>
        {FEATURES.map((feature) => (
          <View key={feature.text} style={styles.featureRow}>
            <View style={styles.featureIconBadge}>
              <Ionicons
                name={feature.icon}
                size={20}
                color={feature.color}
              />
            </View>
            <Text style={styles.featureText}>{feature.text}</Text>
          </View>
        ))}
      </View>

      <View style={styles.bottom}>
        <GlassButton
          title="Initialize Baymax"
          onPress={onNext}
          icon="arrow-forward"
          testID="onboarding-get-started"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxl,
  },
  hero: {
    alignItems: "center",
    marginTop: spacing.lg,
  },
  logoOuterRing: {
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 2.5,
    borderColor: "#FFB300",
    backgroundColor: "rgba(26, 18, 6, 0.46)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
    shadowColor: "#FFD166",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.75,
    shadowRadius: 18,
    elevation: 12,
  },
  logoInnerRing: {
    width: 118,
    height: 118,
    borderRadius: 59,
    borderWidth: 1.5,
    borderColor: "rgba(255, 209, 102, 0.55)",
    backgroundColor: "#020305",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  logoImage: {
    width: 118,
    height: 118,
    borderRadius: 59,
  },
  title: {
    fontFamily: typography.display.fontFamily,
    fontSize: 44,
    color: "#FFB300",
    letterSpacing: 7,
    marginBottom: spacing.xs,
    textShadowColor: "rgba(255, 179, 0, 0.55)",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 12,
  },
  subtitle: {
    fontFamily: typography.body.fontFamily,
    fontSize: 15,
    color: colors.text.secondary,
    textAlign: "center",
    lineHeight: 22,
    paddingHorizontal: spacing.sm,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.md,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(26, 18, 6, 0.46)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
  },
  badgeText: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 11,
    letterSpacing: 1.1,
    color: "#FFD166",
  },
  features: {
    gap: spacing.md,
  },
  featureRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(26, 18, 6, 0.46)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  featureIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#05070B",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.md,
  },
  featureText: {
    fontFamily: typography.bodyMedium.fontFamily,
    fontSize: 14,
    color: colors.text.primary,
    lineHeight: 20,
    flex: 1,
  },
  bottom: {
    marginTop: spacing.lg,
  },
});
