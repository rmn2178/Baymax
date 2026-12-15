import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { GlassModal } from "../glass/GlassModal";
import { colors } from "../../theme/colors";
import { spacing } from "../../theme/spacing";
import { typography } from "../../theme/typography";
import type { ToolInfo, ToolRiskLevel } from "../../native/baymaxConfig";

const RISK_COLORS: Record<ToolRiskLevel, string> = {
  LOW: colors.semantic.success,
  MEDIUM: colors.semantic.warning,
  HIGH: colors.accent.amber,
  CRITICAL: colors.semantic.error,
};

const RISK_LABELS: Record<ToolRiskLevel, string> = {
  LOW: "Everyday helpers",
  MEDIUM: "Looking at your stuff",
  HIGH: "Doing things on your behalf",
  CRITICAL: "Powerful stuff",
};

export interface ToolCategoryPopupProps {
  visible: boolean;
  onClose: () => void;
  /**
   * Risk bucket the popup is showing. May be `null` briefly while the modal
   * fades out — the body renders empty in that case so we don't flash a
   * stale "Low Risk Tools (0)" title.
   */
  riskLevel: ToolRiskLevel | null;
  tools: ToolInfo[];
}

export function ToolCategoryPopup({
  visible,
  onClose,
  riskLevel,
  tools,
}: ToolCategoryPopupProps) {
  if (riskLevel === null) {
    // Keep the modal in the tree so GlassModal can animate its dismiss, but
    // render no content — avoids the stale-risk flash on close.
    return (
      <GlassModal visible={visible} onClose={onClose} title="">
        <View />
      </GlassModal>
    );
  }
  const color = RISK_COLORS[riskLevel];
  const title = `${RISK_LABELS[riskLevel]} (${tools.length})`;

  return (
    <GlassModal visible={visible} onClose={onClose} title={title}>
      <View style={styles.dotRow}>
        <View style={[styles.dot, { backgroundColor: color }]} />
        <Text style={styles.hint}>
          {tools.length === 0
            ? "Nothing in this group."
            : `These ${tools.length === 1 ? "is the tool" : `are the ${tools.length} tools`} that follow your setting above.`}
        </Text>
      </View>
      <ScrollView
        style={{ maxHeight: 420 }}
        contentContainerStyle={{ paddingVertical: spacing.xs }}
        testID="tool-category-popup-scroll"
      >
        {tools.map((t) => (
          <View key={t.name} style={styles.row} testID={`tool-row-${t.name}`}>
            <Text style={styles.name}>{t.name}</Text>
            <Text style={styles.sep}>—</Text>
            <Text style={styles.desc}>{t.displayName}</Text>
          </View>
        ))}
      </ScrollView>
    </GlassModal>
  );
}

export default ToolCategoryPopup;

const styles = StyleSheet.create({
  dotRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  hint: {
    color: colors.text.tertiary,
    fontSize: 12,
    ...typography.body,
    flex: 1,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: spacing.sm,
    borderBottomWidth: 0.5,
    borderBottomColor: "rgba(255,255,255,0.06)",
  },
  name: {
    color: colors.accent.cyan,
    fontSize: 13,
    ...typography.mono,
    minWidth: 140,
  },
  sep: {
    color: colors.text.tertiary,
    fontSize: 13,
    marginHorizontal: spacing.sm,
  },
  desc: {
    color: colors.text.primary,
    fontSize: 13,
    ...typography.body,
    flex: 1,
    lineHeight: 18,
  },
});
