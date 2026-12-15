import React, { useCallback } from "react";
import { View, Text, StyleSheet, Switch, Pressable, Linking } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import {
  ALL_PERMISSION_DEFS,
  GROUP_META,
  GROUP_ORDER,
  usePermissions,
} from "./permissionDefs";

/**
 * Compact permissions panel for the Settings / Config screen.
 * Renders Switch-style rows grouped by category.
 * Uses ALL_PERMISSION_DEFS — edit permissionDefs.ts to add/remove permissions.
 */
export function PermissionsPanel() {
  const { granted, request, requestAll } = usePermissions(ALL_PERMISSION_DEFS);

  const allGranted = ALL_PERMISSION_DEFS.every((d) => granted[d.key] === true);
  const grantedCount = ALL_PERMISSION_DEFS.filter((d) => granted[d.key] === true).length;

  const handleGrantAll = useCallback(() => {
    requestAll(granted);
  }, [requestAll, granted]);

  return (
    <View>
      {/* Summary + Allow All row */}
      <Pressable
        onPress={allGranted ? () => Linking.openSettings() : handleGrantAll}
        style={styles.allowAllRow}
      >
        <View style={styles.allowAllLeft}>
          <Ionicons
            name="shield-checkmark"
            size={20}
            color={allGranted ? colors.semantic.success : colors.accent.cyan}
          />
          <View>
            <Text style={styles.allowAllLabel}>
              {allGranted ? "All Permissions Granted" : "Allow All Permissions"}
            </Text>
            <Text style={styles.allowAllSub}>
              {allGranted
                ? "Tap to open system settings"
                : `${grantedCount}/${ALL_PERMISSION_DEFS.length} granted — tap to allow all`}
            </Text>
          </View>
        </View>
        {allGranted ? (
          <Ionicons name="checkmark-circle" size={28} color={colors.semantic.success} />
        ) : (
          <Pressable onPress={handleGrantAll} style={styles.grantAllBtn}>
            <Text style={styles.grantAllBtnText}>Grant</Text>
          </Pressable>
        )}
      </Pressable>

      <View style={styles.divider} />

      {/* Grouped permission rows */}
      {GROUP_ORDER.map((groupName) => {
        const groupDefs = ALL_PERMISSION_DEFS.filter((d) => d.group === groupName);
        if (groupDefs.length === 0) return null;
        const meta = GROUP_META[groupName];
        return (
          <View key={groupName}>
            <View style={styles.groupHeader}>
              <View style={[styles.dot, { backgroundColor: meta.dotColor }]} />
              <Text style={styles.groupLabel}>{groupName}</Text>
            </View>
            {groupDefs.map((def) => {
              const isGranted = !!granted[def.key];
              return (
                <Pressable
                  key={def.key}
                  onPress={() => !isGranted && request(def)}
                  style={styles.row}
                >
                  <View style={styles.rowLeft}>
                    <Ionicons
                      name={def.icon}
                      size={18}
                      color={isGranted ? colors.semantic.success : colors.text.secondary}
                    />
                    <Text style={styles.rowLabel}>{def.name}</Text>
                  </View>
                  <Switch
                    value={isGranted}
                    onValueChange={() => (isGranted ? Linking.openSettings() : request(def))}
                    trackColor={{ false: "rgba(255,255,255,0.12)", true: "rgba(0, 229, 255, 0.35)" }}
                    thumbColor={isGranted ? colors.semantic.success : "#ccc"}
                  />
                </Pressable>
              );
            })}
          </View>
        );
      })}

      <Text style={styles.hint}>
        Tap a denied permission to request it. Permanently denied permissions require Settings.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  allowAllRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  allowAllLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  allowAllLabel: {
    color: colors.text.primary,
    fontSize: 15,
    fontFamily: typography.bodySemiBold.fontFamily,
  },
  allowAllSub: {
    color: colors.text.tertiary,
    fontSize: 11,
  },
  grantAllBtn: {
    backgroundColor: "rgba(0, 229, 255, 0.20)",
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  grantAllBtnText: {
    color: colors.accent.cyan,
    fontSize: 13,
    fontWeight: "600",
  },
  divider: {
    height: 1,
    backgroundColor: "rgba(255, 179, 0, 0.22)",
    marginVertical: 4,
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    marginBottom: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  groupLabel: {
    color: colors.text.secondary,
    fontSize: 11,
    fontFamily: typography.bodySemiBold.fontFamily,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.06)",
  },
  rowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  rowLabel: {
    color: colors.text.primary,
    fontSize: 14,
    fontFamily: typography.body.fontFamily,
  },
  hint: {
    color: colors.text.tertiary,
    fontSize: 11,
    fontFamily: typography.body.fontFamily,
    marginTop: 8,
    lineHeight: 16,
  },
});
