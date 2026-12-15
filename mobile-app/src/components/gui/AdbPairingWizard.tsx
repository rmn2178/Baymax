import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Modal,
  Pressable,
  NativeModules,
  Alert,
  Linking,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassButton, GlassInput } from "../glass";
import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";

type Props = {
  visible: boolean;
  onClose: () => void;
  onPaired?: () => void;
};

type WizardStep = 0 | 1 | 2 | 3 | 4; // 0=intro, 1=devOptions, 2=wirelessDebug, 3=pairCode, 4=enterCode

export function AdbPairingWizard({ visible, onClose, onPaired }: Props) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<WizardStep>(0);
  const [code, setCode] = useState("");
  const [port, setPort] = useState("");
  const [pairing, setPairing] = useState(false);
  const [pairResult, setPairResult] = useState<null | { success: boolean; message: string }>(null);

  const reset = useCallback(() => {
    setStep(0);
    setCode("");
    setPort("");
    setPairing(false);
    setPairResult(null);
  }, []);

  const handleClose = useCallback(() => {
    reset();
    onClose();
  }, [onClose, reset]);

  const handlePair = useCallback(async () => {
    if (code.length !== 6) {
      Alert.alert("Invalid Code", "The pairing code must be exactly 6 digits.");
      return;
    }
    if (!port || parseInt(port, 10) <= 0) {
      Alert.alert("Invalid Port", "Enter the port number shown in the pairing dialog.");
      return;
    }

    setPairing(true);
    setPairResult(null);

    try {
      const result = await NativeModules.BaymaxAgent?.pairAdb?.(code, parseInt(port, 10));
      setPairResult(result || { success: false, message: "No response from native module" });
      if (result?.success) {
        onPaired?.();
      }
    } catch (e: any) {
      setPairResult({ success: false, message: e.message || "Pairing failed" });
    } finally {
      setPairing(false);
    }
  }, [code, port, onPaired]);

  const handleTestConnection = useCallback(async () => {
    try {
      const result = await NativeModules.BaymaxAgent?.testAdbCommand?.("echo ADB_WIZARD_TEST_OK");
      if (result?.exitCode === 0 && result?.stdout?.includes("ADB_WIZARD_TEST_OK")) {
        Alert.alert("✅ Connection Works!", "ADB bridge is active. GUI tools are ready.");
      } else {
        Alert.alert("⚠️ Limited", "ADB bridge not detected. Some tools will be limited.\n\nComplete the pairing steps or run the development bridge server.");
      }
    } catch (e: any) {
      Alert.alert("Error", e.message || "Test failed");
    }
  }, []);

  const openAboutPhone = useCallback(async () => {
    try {
      await NativeModules.BaymaxAgent?.testAdbCommand?.(
        "am start -a android.settings.DEVICE_INFO_SETTINGS"
      );
    } catch {
      Linking.openSettings().catch(() => {});
    }
  }, []);

  const openDeveloperOptions = useCallback(async () => {
    try {
      await NativeModules.BaymaxAgent?.testAdbCommand?.(
        "am start -a com.android.settings.APPLICATION_DEVELOPMENT_SETTINGS"
      );
    } catch {
      Linking.openSettings().catch(() => {});
    }
  }, []);

  const steps: {
    title: string;
    icon: keyof typeof Ionicons.glyphMap;
    content: React.ReactNode;
    canGoNext: boolean;
    nextLabel?: string;
  }[] = [
    // Step 0: Intro
    {
      title: "Setup App Control",
      icon: "game-controller-outline",
      canGoNext: true,
      nextLabel: "Let's Start",
      content: (
        <View style={s.stepContent}>
          <Text style={s.heading}>Control Any App</Text>
          <Text style={s.body}>
            Baymax can interact with any app on your phone — tap buttons, fill
            forms, read screens, navigate menus.
          </Text>
          <Text style={s.body}>
            This requires <Text style={s.bold}>Wireless ADB</Text>, a built-in
            Android feature. No PC needed, no root, no extra apps.
          </Text>
          <View style={s.infoBox}>
            <Ionicons name="time-outline" size={18} color={colors.accent.cyan} />
            <Text style={s.infoText}>Takes about 2 minutes to set up</Text>
          </View>
          <GlassButton
            title="Test Current Connection"
            icon="pulse-outline"
            variant="secondary"
            onPress={handleTestConnection}
          />
        </View>
      ),
    },
    // Step 1: Enable Developer Options
    {
      title: "Enable Developer Mode",
      icon: "construct-outline",
      canGoNext: true,
      nextLabel: "I Enabled It →",
      content: (
        <View style={s.stepContent}>
          <View style={s.instructionCard}>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>1</Text></View>
              <Text style={s.instructionText}>Open <Text style={s.bold}>Settings → About Phone</Text></Text>
            </View>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>2</Text></View>
              <Text style={s.instructionText}>Scroll down to <Text style={s.bold}>Build Number</Text></Text>
            </View>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>3</Text></View>
              <Text style={s.instructionText}>Tap it <Text style={s.bold}>7 times</Text> rapidly</Text>
            </View>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>4</Text></View>
              <Text style={s.instructionText}>You'll see <Text style={s.bold}>"You are now a developer!"</Text></Text>
            </View>
          </View>
          <GlassButton
            title="Open About Phone"
            icon="open-outline"
            variant="primary"
            onPress={openAboutPhone}
          />
          <Text style={s.hint}>Already a developer? Skip to next step.</Text>
        </View>
      ),
    },
    // Step 2: Enable Wireless Debugging
    {
      title: "Enable Wireless Debugging",
      icon: "wifi-outline",
      canGoNext: true,
      nextLabel: "I Turned It On →",
      content: (
        <View style={s.stepContent}>
          <View style={s.instructionCard}>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>1</Text></View>
              <Text style={s.instructionText}>Go to <Text style={s.bold}>Settings → Developer Options</Text></Text>
            </View>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>2</Text></View>
              <Text style={s.instructionText}>Scroll down to <Text style={s.bold}>Wireless debugging</Text></Text>
            </View>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>3</Text></View>
              <Text style={s.instructionText}>Toggle it <Text style={s.bold}>ON</Text></Text>
            </View>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>4</Text></View>
              <Text style={s.instructionText}>Allow when prompted</Text>
            </View>
          </View>
          <GlassButton
            title="Open Developer Options"
            icon="open-outline"
            variant="primary"
            onPress={openDeveloperOptions}
          />
        </View>
      ),
    },
    // Step 3: Get Pairing Code
    {
      title: "Get Pairing Code",
      icon: "key-outline",
      canGoNext: true,
      nextLabel: "I See The Code →",
      content: (
        <View style={s.stepContent}>
          <View style={s.instructionCard}>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>1</Text></View>
              <Text style={s.instructionText}>Inside <Text style={s.bold}>Wireless debugging</Text> settings</Text>
            </View>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>2</Text></View>
              <Text style={s.instructionText}>
                Tap <Text style={s.bold}>"Pair device with pairing code"</Text>
              </Text>
            </View>
            <View style={s.instructionRow}>
              <View style={s.stepBadge}><Text style={s.stepBadgeText}>3</Text></View>
              <Text style={s.instructionText}>
                A dialog shows a <Text style={s.bold}>6-digit code</Text> and{" "}
                <Text style={s.bold}>port number</Text>
              </Text>
            </View>
          </View>
          <View style={s.warningBox}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.semantic.warning} />
            <Text style={s.warningText}>
              Keep the pairing dialog open! It expires after ~60 seconds.
            </Text>
          </View>
          <GlassButton
            title="Open Developer Options"
            icon="open-outline"
            variant="secondary"
            onPress={openDeveloperOptions}
          />
        </View>
      ),
    },
    // Step 4: Enter Code + Pair
    {
      title: "Enter Code & Pair",
      icon: "link-outline",
      canGoNext: false, // handled by pair button
      content: (
        <View style={s.stepContent}>
          {pairResult?.success ? (
            <View style={s.successCard}>
              <Ionicons name="checkmark-circle" size={56} color={colors.semantic.success} />
              <Text style={s.successTitle}>Paired Successfully!</Text>
              <Text style={s.successBody}>
                Baymax can now control other apps on your device.
              </Text>
              <GlassButton title="Done" icon="checkmark-outline" variant="primary" onPress={handleClose} />
            </View>
          ) : (
            <>
              <Text style={s.body}>
                Enter the 6-digit code and port from the pairing dialog:
              </Text>
              <GlassInput
                label="Pairing Code (6 digits)"
                value={code}
                onChangeText={(v: string) => setCode(v.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456"
                keyboardType="number-pad"
                testID="adb-pairing-code"
              />
              <GlassInput
                label="Port Number"
                value={port}
                onChangeText={(v: string) => setPort(v.replace(/\D/g, ""))}
                placeholder="37000"
                keyboardType="number-pad"
                testID="adb-pairing-port"
              />
              {pairResult && !pairResult.success && (
                <View style={s.errorBox}>
                  <Ionicons name="close-circle-outline" size={18} color={colors.semantic.error} />
                  <Text style={s.errorText}>{pairResult.message}</Text>
                </View>
              )}
              <GlassButton
                title={pairing ? "Pairing..." : "🔗 Pair Now"}
                variant="primary"
                onPress={handlePair}
                disabled={pairing || code.length !== 6 || !port}
                testID="adb-pair-button"
              />
              {pairing && (
                <View style={s.loadingRow}>
                  <ActivityIndicator color={colors.accent.cyan} />
                  <Text style={s.loadingText}>Connecting...</Text>
                </View>
              )}
            </>
          )}
        </View>
      ),
    },
  ];

  const currentStep = steps[step];
  const totalSteps = steps.length;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleClose}>
      <View style={[s.container, { paddingTop: insets.top }]}>
        {/* Header */}
        <View style={s.header}>
          <Pressable onPress={handleClose} hitSlop={16}>
            <Ionicons name="close" size={24} color={colors.text.secondary} />
          </Pressable>
          <Text style={s.headerTitle}>{currentStep.title}</Text>
          <Text style={s.headerStep}>{step + 1}/{totalSteps}</Text>
        </View>

        {/* Step dots */}
        <View style={s.dots}>
          {steps.map((_, i) => (
            <View
              key={i}
              style={[
                s.dot,
                i === step ? s.dotActive : i < step ? s.dotDone : s.dotInactive,
              ]}
            />
          ))}
        </View>

        {/* Content */}
        <ScrollView
          style={s.scrollView}
          contentContainerStyle={s.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={s.iconCircle}>
            <Ionicons name={currentStep.icon} size={32} color={colors.accent.cyan} />
          </View>
          {currentStep.content}
        </ScrollView>

        {/* Navigation */}
        <View style={[s.nav, { paddingBottom: insets.bottom + 16 }]}>
          {step > 0 && (
            <GlassButton
              title="← Back"
              variant="secondary"
              onPress={() => { setPairResult(null); setStep((step - 1) as WizardStep); }}
            />
          )}
          <View style={{ flex: 1 }} />
          {currentStep.canGoNext && (
            <GlassButton
              title={currentStep.nextLabel || "Next →"}
              variant="primary"
              onPress={() => setStep((step + 1) as WizardStep)}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.base.spaceBlack },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  headerTitle: {
    flex: 1,
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 17,
    color: colors.text.primary,
  },
  headerStep: {
    fontFamily: typography.mono.fontFamily,
    fontSize: 13,
    color: colors.text.tertiary,
  },
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    paddingBottom: spacing.md,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotActive: { backgroundColor: colors.accent.cyan, width: 24, borderRadius: 5 },
  dotDone: { backgroundColor: colors.semantic.success },
  dotInactive: { backgroundColor: "rgba(255,255,255,0.15)" },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.lg, gap: spacing.lg },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(255, 179, 0, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
  },
  stepContent: { gap: spacing.md },
  heading: {
    fontFamily: typography.display.fontFamily,
    fontSize: 22,
    color: colors.text.primary,
    textAlign: "center",
  },
  body: {
    fontFamily: typography.body.fontFamily,
    fontSize: 15,
    color: colors.text.secondary,
    lineHeight: 22,
  },
  bold: { fontFamily: typography.bodySemiBold.fontFamily, color: colors.text.primary },
  hint: {
    fontFamily: typography.body.fontFamily,
    fontSize: 13,
    color: colors.text.tertiary,
    textAlign: "center",
  },
  instructionCard: {
    backgroundColor: "rgba(10, 14, 20, 0.85)",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.18)",
    padding: spacing.lg,
    gap: spacing.md,
  },
  instructionRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  stepBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.accent.cyan,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  stepBadgeText: { color: colors.base.spaceBlack, fontSize: 14, fontWeight: "800" },
  instructionText: {
    fontFamily: typography.body.fontFamily,
    fontSize: 15,
    color: colors.text.secondary,
    lineHeight: 22,
    flex: 1,
  },
  infoBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(255, 179, 0, 0.10)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.18)",
  },
  infoText: { fontFamily: typography.body.fontFamily, fontSize: 14, color: colors.accent.cyan, flex: 1 },
  warningBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(255,183,77,0.08)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(255,183,77,0.2)",
  },
  warningText: { fontFamily: typography.body.fontFamily, fontSize: 13, color: colors.semantic.warning, flex: 1 },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(255, 59, 48, 0.10)",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(255, 59, 48, 0.24)",
  },
  errorText: { fontFamily: typography.body.fontFamily, fontSize: 13, color: colors.semantic.error, flex: 1 },
  successCard: { alignItems: "center", gap: spacing.md, paddingVertical: spacing.lg },
  successTitle: {
    fontFamily: typography.display.fontFamily,
    fontSize: 22,
    color: colors.semantic.success,
  },
  successBody: {
    fontFamily: typography.body.fontFamily,
    fontSize: 15,
    color: colors.text.secondary,
    textAlign: "center",
  },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "center" },
  loadingText: { fontFamily: typography.body.fontFamily, fontSize: 14, color: colors.accent.cyan },
  nav: {
    flexDirection: "row",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.05)",
    gap: spacing.md,
  },
});
