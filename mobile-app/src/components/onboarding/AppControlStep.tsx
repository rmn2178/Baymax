import React, { useState, useCallback } from "react";
import { View, Text, StyleSheet, NativeModules } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { GlassButton } from "../glass";
import { AdbPairingWizard } from "../gui/AdbPairingWizard";
import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";

type Props = {
  onNext: () => void;
  onSkip: () => void;
};

export function AppControlStep({ onNext, onSkip }: Props) {
  const [wizardVisible, setWizardVisible] = useState(false);
  const [paired, setPaired] = useState(false);

  const handlePaired = useCallback(() => {
    setPaired(true);
    setWizardVisible(false);
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.iconWrap}>
        <Ionicons name="game-controller-outline" size={56} color={colors.accent.cyan} />
      </View>

      <Text style={styles.title}>Control Other Apps</Text>

      <Text style={styles.description}>
        Baymax can operate any app on your phone — post to social media, check
        emails, shop online — by reading the screen and tapping for you.
      </Text>

      {paired ? (
        <View style={styles.statusCard}>
          <Ionicons name="checkmark-circle" size={28} color={colors.semantic.success} />
          <Text style={[styles.statusText, { color: colors.semantic.success }]}>
            ADB paired — GUI Agent ready!
          </Text>
        </View>
      ) : (
        <Text style={styles.description}>
          This needs a one-time Wireless ADB setup — a built-in Android
          developer feature. No PC, no root, no extra apps.
        </Text>
      )}

      <View style={styles.actions}>
        <GlassButton
          title={paired ? "✅ Paired!" : "🔧 Setup Now"}
          variant="primary"
          onPress={() => paired ? onNext() : setWizardVisible(true)}
          testID="onboarding-setup-adb"
        />
      </View>

      <Text style={styles.hint}>
        You can always set this up later in{"\n"}
        Config → How Baymax Controls Other Apps
      </Text>

      <View style={styles.nav}>
        <GlassButton
          title="Skip for Now"
          variant="secondary"
          onPress={onSkip}
          testID="onboarding-skip"
        />
        <GlassButton
          title="Continue"
          variant="primary"
          icon="arrow-forward-outline"
          onPress={onNext}
          testID="onboarding-next"
        />
      </View>

      <AdbPairingWizard
        visible={wizardVisible}
        onClose={() => setWizardVisible(false)}
        onPaired={handlePaired}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.xl,
    gap: spacing.md,
  },
  iconWrap: { marginBottom: spacing.sm },
  title: {
    fontFamily: typography.display.fontFamily,
    fontSize: 26,
    color: colors.text.primary,
    textAlign: "center",
  },
  description: {
    fontFamily: typography.body.fontFamily,
    fontSize: 15,
    color: colors.text.secondary,
    textAlign: "center",
    lineHeight: 22,
  },
  hint: {
    fontFamily: typography.body.fontFamily,
    fontSize: 12,
    color: colors.text.tertiary,
    textAlign: "center",
    lineHeight: 18,
  },
  statusCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: "rgba(26, 18, 6, 0.62)",
    borderRadius: 12,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: "rgba(76,175,80,0.3)",
  },
  statusText: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 14,
    flex: 1,
  },
  actions: { marginTop: spacing.sm },
  nav: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: spacing.lg,
  },
});
