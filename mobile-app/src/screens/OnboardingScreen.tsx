import React, { useState, useCallback } from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { WelcomeStep } from "../components/onboarding/WelcomeStep";
import { ProviderSetupStep } from "../components/onboarding/ProviderSetupStep";
import { VoiceSetupStep } from "../components/onboarding/VoiceSetupStep";
import { AppControlStep } from "../components/onboarding/AppControlStep";
import { PermissionsStep } from "../components/onboarding/PermissionsStep";
import { spacing } from "../theme/spacing";

export const ONBOARDING_COMPLETE_KEY = "baymax:onboarding:completed:v1";

const STEP_COUNT = 5;

const JARVIS_GOLD = "#FFB300";
const OBSIDIAN_VOID = "#020305";
const HUD_PANEL = "#0A0E14";

type Props = {
  onComplete: () => void;
};

export function OnboardingScreen({ onComplete }: Props) {
  const [step, setStep] = useState(0);

  const goNext = useCallback(() => {
    setStep((prev) => Math.min(prev + 1, STEP_COUNT - 1));
  }, []);

  const handleComplete = useCallback(async () => {
    try {
      await AsyncStorage.setItem(ONBOARDING_COMPLETE_KEY, "true");
    } catch (e) {
      console.warn("[Baymax Onboarding] Failed to persist completion:", e);
    }
    onComplete();
  }, [onComplete]);

  return (
    <LinearGradient
      colors={[OBSIDIAN_VOID, HUD_PANEL]}
      style={styles.container}
    >
      {/* Step indicator dots */}
      <View style={styles.indicator}>
        {Array.from({ length: STEP_COUNT }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              i === step ? styles.dotActive : styles.dotInactive,
            ]}
          />
        ))}
      </View>

      {/* Step content */}
      <View style={styles.content}>
        {step === 0 && <WelcomeStep onNext={goNext} />}
        {step === 1 && <ProviderSetupStep onNext={goNext} onSkip={goNext} />}
        {step === 2 && <VoiceSetupStep onNext={goNext} onSkip={goNext} />}
        {step === 3 && <AppControlStep onNext={goNext} onSkip={goNext} />}
        {step === 4 && <PermissionsStep onComplete={handleComplete} />}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: OBSIDIAN_VOID,
  },
  indicator: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    paddingTop: spacing.xxl + spacing.md,
    gap: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotActive: {
    backgroundColor: JARVIS_GOLD,
    width: 24,
  },
  dotInactive: {
    backgroundColor: "rgba(255, 179, 0, 0.22)",
  },
  content: {
    flex: 1,
  },
});
