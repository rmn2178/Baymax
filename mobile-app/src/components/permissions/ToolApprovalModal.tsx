/**
 * Global tool-approval modal.
 *
 * Mounted once at the app root (see RootNavigator). Subscribes to the
 * module-scoped `toolApprovalStore` singleton and renders the current HEAD
 * request \u2014 any further requests queue up FIFO behind it. Works across
 * tab switches, chat remounts and background-triggered approvals because
 * its state lives outside any single screen's mount lifecycle (M8).
 */
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { View, Text, Pressable, ScrollView, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { GlassModal } from "../glass/GlassModal";
import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { sanitizeArgsForDisplay } from "../../utils/argsSanitizer";
import {
  getHead,
  resolveHead,
  subscribe,
  type ToolApprovalRequest,
} from "../../runtime/toolApprovalStore";
import { startGlobalApprovalListener } from "../../runtime/session";
import { setToolSafetyModeForTool } from "../../native/baymaxConfig";

type Risk = NonNullable<ToolApprovalRequest["riskLevel"]>;

const RISK_BADGE: Record<Risk, { bg: string; fg: string; label: string }> = {
  LOW: { bg: "rgba(80, 208, 160, 0.18)", fg: colors.semantic.success, label: "LOW" },
  MEDIUM: { bg: "rgba(224, 176, 64, 0.18)", fg: colors.semantic.warning, label: "MEDIUM" },
  HIGH: { bg: "rgba(212, 168, 64, 0.20)", fg: colors.accent.amber, label: "HIGH" },
  CRITICAL: { bg: "rgba(255, 59, 48, 0.22)", fg: colors.semantic.error, label: "CRITICAL" },
};

function useApprovalHead(): ToolApprovalRequest | null {
  return useSyncExternalStore(
    (onChange) => subscribe(() => onChange()),
    getHead,
    getHead,
  );
}

const PREVIEW_KEY_LIMIT = 3;
const VALUE_PREVIEW_LIMIT = 80;

function previewValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") {
    return value.length > VALUE_PREVIEW_LIMIT
      ? `${value.slice(0, VALUE_PREVIEW_LIMIT)}\u2026`
      : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  // Object / array — show compact JSON, truncated.
  let json = "";
  try {
    json = JSON.stringify(value);
  } catch {
    json = String(value);
  }
  return json.length > VALUE_PREVIEW_LIMIT
    ? `${json.slice(0, VALUE_PREVIEW_LIMIT)}\u2026`
    : json;
}

function buildSummaryRows(sanitizedPretty: string): Array<{ key: string; value: string }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(sanitizedPretty);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
  const entries = Object.entries(parsed as Record<string, unknown>);
  return entries.slice(0, PREVIEW_KEY_LIMIT).map(([k, v]) => ({
    key: k,
    value: previewValue(v),
  }));
}

export function ToolApprovalModal() {
  const head = useApprovalHead();

  // Ensure the global agent-event listener is running even if the user never
  // sends a chat message (background triggers may produce approvals first).
  useEffect(() => {
    try {
      startGlobalApprovalListener();
    } catch {
      /* ignore \u2014 no native module in tests / non-Android */
    }
  }, []);

  // Per-request UI state — reset whenever the head changes.
  const [showFullParams, setShowFullParams] = useState(false);
  // Tracks which action button is currently in its "Are you sure?" state.
  // Only one button can be in confirming-state at a time.
  const [confirmingKind, setConfirmingKind] = useState<"run" | "always" | null>(null);
  const headKey = head ? `${head.sessionId}:${head.toolCallId}` : "";
  useEffect(() => {
    setShowFullParams(false);
    setConfirmingKind(null);
  }, [headKey]);

  const sanitizedPretty = useMemo(
    () => (head ? sanitizeArgsForDisplay(head.paramsPretty) : ""),
    [head?.paramsPretty],
  );
  const summaryRows = useMemo(() => buildSummaryRows(sanitizedPretty), [sanitizedPretty]);

  const risk: Risk | undefined = head?.riskLevel;
  const requiresTwoStep = risk === "HIGH" || risk === "CRITICAL";

  const onDeny = useCallback(() => {
    setConfirmingKind(null);
    resolveHead(false);
  }, []);

  const onApprove = useCallback(() => {
    if (requiresTwoStep && confirmingKind !== "run") {
      setConfirmingKind("run");
      return;
    }
    resolveHead(true);
  }, [requiresTwoStep, confirmingKind]);

  const onAlwaysAllow = useCallback(async () => {
    if (requiresTwoStep && confirmingKind !== "always") {
      setConfirmingKind("always");
      return;
    }
    if (head?.tool) {
      try {
        await setToolSafetyModeForTool(head.tool, "ALWAYS_ALLOW");
      } catch (e) {
        // Best-effort — never block approval if the override write fails.
        // eslint-disable-next-line no-console
        console.warn("setToolSafetyModeForTool failed", e);
      }
    }
    resolveHead(true);
  }, [requiresTwoStep, confirmingKind, head?.tool]);

  const badge = risk ? RISK_BADGE[risk] : undefined;
  const runLabel = requiresTwoStep && confirmingKind === "run" ? "Are you sure?" : "Run";
  const alwaysLabel =
    requiresTwoStep && confirmingKind === "always" ? "Are you sure?" : "Always allow";

  return (
    <GlassModal
      visible={!!head}
      onClose={onDeny}
      title="Tool Permission Required"
    >
      {head && (
        <View>
          {badge && (
            <View style={styles.badgeRow}>
              <View style={[styles.badge, { backgroundColor: badge.bg, borderColor: badge.fg }]}>
                <Text style={[styles.badgeText, { color: badge.fg }]}>{`RISK: ${badge.label}`}</Text>
              </View>
            </View>
          )}

          <Text style={styles.toolName}>{head.tool}</Text>
          <Text style={styles.description}>{head.description}</Text>

          <Text style={styles.sectionLabel}>What this will do</Text>
          {summaryRows.length > 0 ? (
            <View style={styles.summaryBox}>
              {summaryRows.map((row) => (
                <View key={row.key} style={styles.summaryRow}>
                  <Text style={styles.summaryKey}>{row.key}</Text>
                  <Text style={styles.summaryValue} numberOfLines={2}>{row.value}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.summaryEmpty}>No structured parameters.</Text>
          )}

          <Pressable
            onPress={() => setShowFullParams((v) => !v)}
            style={styles.disclosure}
            accessibilityRole="button"
          >
            <Ionicons
              name={showFullParams ? "chevron-up" : "chevron-down"}
              size={14}
              color={colors.accent.cyan}
            />
            <Text style={styles.disclosureText}>
              {showFullParams ? "Hide full parameters" : "View full parameters"}
            </Text>
          </Pressable>
          {showFullParams && (
            <ScrollView style={styles.paramsBox} nestedScrollEnabled>
              <Text style={styles.paramsText}>{sanitizedPretty}</Text>
            </ScrollView>
          )}

          <View style={styles.actions}>
            <Pressable onPress={onDeny} style={styles.denyButton}>
              <Text style={styles.denyText}>Deny</Text>
            </Pressable>
            <Pressable
              onPress={onAlwaysAllow}
              style={[
                styles.alwaysButton,
                requiresTwoStep && confirmingKind === "always" && styles.alwaysButtonConfirm,
              ]}
              accessibilityRole="button"
            >
              <Ionicons name="infinite" size={14} color={colors.accent.cyan} />
              <Text style={styles.alwaysText}>{alwaysLabel}</Text>
            </Pressable>
            <Pressable
              onPress={onApprove}
              style={[
                styles.runButton,
                requiresTwoStep && confirmingKind === "run" && styles.runButtonConfirm,
              ]}
            >
              <Ionicons name="play" size={16} color={colors.text.onAccent} />
              <Text style={styles.runText}>{runLabel}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </GlassModal>
  );
}

const styles = StyleSheet.create({
  badgeRow: {
    flexDirection: "row",
    marginBottom: 10,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeText: {
    fontFamily: "JetBrainsMono_500Medium",
    fontSize: 11,
    letterSpacing: 1,
  },
  toolName: {
    color: colors.text.primary,
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 18,
    marginBottom: 6,
  },
  description: {
    color: colors.text.secondary,
    fontFamily: typography.body.fontFamily,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
  },
  sectionLabel: {
    color: colors.accent.cyan,
    fontFamily: "JetBrainsMono_500Medium",
    fontSize: 12,
    letterSpacing: 0.8,
    marginBottom: 8,
    textTransform: "uppercase",
  },
  summaryBox: {
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 6,
  },
  summaryRow: {
    flexDirection: "column",
  },
  summaryKey: {
    color: colors.text.tertiary,
    fontFamily: "JetBrainsMono_400Regular",
    fontSize: 11,
    letterSpacing: 0.4,
  },
  summaryValue: {
    color: colors.text.primary,
    fontFamily: typography.body.fontFamily,
    fontSize: 13,
    lineHeight: 18,
  },
  summaryEmpty: {
    color: colors.text.tertiary,
    fontFamily: typography.body.fontFamily,
    fontSize: 13,
    marginBottom: 12,
  },
  disclosure: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    marginBottom: 6,
  },
  disclosureText: {
    color: colors.accent.cyan,
    fontFamily: typography.body.fontFamily,
    fontSize: 12,
  },
  paramsBox: {
    maxHeight: 220,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  paramsText: {
    color: colors.text.primary,
    fontFamily: "JetBrainsMono_400Regular",
    fontSize: 12,
    lineHeight: 18,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 6,
  },
  denyButton: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
  },
  denyText: {
    color: colors.text.secondary,
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 14,
  },
  runButton: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.accent.cyan,
  },
  runButtonConfirm: {
    backgroundColor: colors.semantic.warning,
  },
  runText: {
    color: colors.text.onAccent,
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 14,
  },
  // Outlined / muted variant of the Run button — same shape, secondary visual
  // weight so users always lean to plain Run as the default action.
  alwaysButton: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.accent.cyan,
  },
  alwaysButtonConfirm: {
    borderColor: colors.semantic.warning,
  },
  alwaysText: {
    color: colors.accent.cyan,
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 13,
  },
});
