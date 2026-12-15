import React, { useCallback } from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { GlassCard, GlassButton } from "../glass";
import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";
import {
  ALL_PERMISSION_DEFS,
  GROUP_META,
  GROUP_ORDER,
  usePermissions,
} from "../permissions/permissionDefs";

type Props = {
  onComplete: () => void;
};

export function PermissionsStep({ onComplete }: Props) {
  // Show the exact same permission list as Settings — no exceptions.
  // Special-flow permissions (All Files Access, Background Location)
  // are handled inside usePermissions.request (opens system Settings).
  const defs = ALL_PERMISSION_DEFS;
  const { granted, request, requestAll } = usePermissions(defs);

  const allGranted = defs.every((d) => granted[d.key] === true);
  const grantedCount = defs.filter((d) => granted[d.key] === true).length;

  const handleGrantAll = useCallback(() => {
    requestAll(granted);
  }, [requestAll, granted]);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Permissions Baymax needs</Text>
      <Text style={styles.subheading}>
        {grantedCount}/{defs.length} granted — you can change these anytime in Settings
      </Text>

      {/* Grant All */}
      <GlassCard style={styles.grantAllCard}>
        <View style={styles.grantAllRow}>
          <View style={styles.grantAllTextWrap}>
            <Text style={styles.grantAllTitle}>Grant All Permissions</Text>
            <Text style={styles.grantAllSubtext}>Allow everything at once</Text>
          </View>
          {allGranted ? (
            <Ionicons name="checkmark-circle" size={28} color={colors.semantic.success} />
          ) : (
            <GlassButton
              title="Grant All"
              onPress={handleGrantAll}
              icon="shield-checkmark-outline"
              style={styles.grantAllBtn}
            />
          )}
        </View>
      </GlassCard>

      {/* Permission groups */}
      {GROUP_ORDER.map((groupName) => {
        const groupDefs = defs.filter((d) => d.group === groupName);
        if (groupDefs.length === 0) return null;
        const meta = GROUP_META[groupName];
        return (
          <View key={groupName} style={styles.group}>
            <View style={styles.groupHeader}>
              <View style={[styles.dot, { backgroundColor: meta.dotColor }]} />
              <View>
                <Text style={styles.groupLabel}>{groupName}</Text>
                <Text style={styles.groupDesc}>{meta.description}</Text>
              </View>
            </View>

            {groupDefs.map((def) => {
              const isGranted = granted[def.key] === true;
              return (
                <GlassCard key={def.key} style={styles.permCard}>
                  <View style={styles.permRow}>
                    <Ionicons
                      name={def.icon}
                      size={22}
                      color={isGranted ? colors.semantic.success : colors.text.secondary}
                      style={styles.permIcon}
                    />
                    <View style={styles.permTextWrap}>
                      <Text style={styles.permName}>{def.name}</Text>
                      <Text style={styles.permReason}>{def.reason}</Text>
                    </View>
                    {isGranted ? (
                      <Ionicons name="checkmark-circle" size={24} color={colors.semantic.success} />
                    ) : (
                      <GlassButton
                        title="Grant"
                        onPress={() => request(def)}
                        variant="secondary"
                        style={styles.grantBtn}
                      />
                    )}
                  </View>
                </GlassCard>
              );
            })}
          </View>
        );
      })}

      <GlassButton
        title="Continue"
        onPress={onComplete}
        icon="arrow-forward"
        style={styles.continueButton}
        testID="onboarding-continue"
      />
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
    paddingBottom: spacing.xxl + spacing.xl,
  },
  heading: {
    fontFamily: typography.display.fontFamily,
    fontSize: 22,
    color: colors.text.primary,
    textAlign: "center",
    marginBottom: spacing.xs,
  },
  subheading: {
    fontFamily: typography.body.fontFamily,
    fontSize: 13,
    color: colors.text.tertiary,
    textAlign: "center",
    marginBottom: spacing.lg,
  },
  grantAllCard: {
    marginBottom: spacing.lg,
  },
  grantAllRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  grantAllTextWrap: {
    flex: 1,
    marginRight: spacing.sm,
  },
  grantAllTitle: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 16,
    color: colors.text.primary,
  },
  grantAllSubtext: {
    fontFamily: typography.body.fontFamily,
    fontSize: 12,
    color: colors.text.tertiary,
    marginTop: 2,
  },
  grantAllBtn: {
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    minHeight: 36,
  },
  group: {
    marginBottom: spacing.lg,
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 4,
  },
  groupLabel: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 13,
    color: colors.text.secondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  groupDesc: {
    fontFamily: typography.body.fontFamily,
    fontSize: 11,
    color: colors.text.tertiary,
    marginTop: 1,
  },
  permCard: {
    marginBottom: spacing.sm,
  },
  permRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  permIcon: {
    marginRight: spacing.md,
    width: 28,
    textAlign: "center",
  },
  permTextWrap: {
    flex: 1,
    marginRight: spacing.sm,
  },
  permName: {
    fontFamily: typography.bodySemiBold.fontFamily,
    fontSize: 15,
    color: colors.text.primary,
  },
  permReason: {
    fontFamily: typography.body.fontFamily,
    fontSize: 12,
    color: colors.text.tertiary,
    marginTop: 2,
  },
  grantBtn: {
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    minHeight: 36,
  },
  continueButton: {
    marginTop: spacing.md,
  },
});
