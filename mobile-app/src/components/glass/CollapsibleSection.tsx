import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  Pressable,
  Platform,
  UIManager,
  StyleSheet,
  type ViewStyle,
  type StyleProp,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { LiquidGlassPanel } from "./LiquidGlass";
import { colors } from "../../theme/colors";
import { spacing } from "../../theme/spacing";

// Note: LayoutAnimation removed — kills Android taps

type Props = {
  title: string;
  icon?: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
  defaultExpanded?: boolean;
  /** Controlled expanded state (overrides internal state) */
  externalExpanded?: boolean;
  /** Callback when toggle is pressed (for controlled mode) */
  onToggle?: (expanded: boolean) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function CollapsibleSection({
  title,
  icon,
  children,
  defaultExpanded = false,
  externalExpanded,
  onToggle,
  style,
  testID,
}: Props) {
  // Use controlled state if provided, otherwise internal state
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const expanded = externalExpanded !== undefined ? externalExpanded : internalExpanded;

  const handleToggle = useCallback(() => {
    if (onToggle) {
      onToggle(!expanded);
    } else {
      setInternalExpanded((prev) => !prev);
    }
  }, [expanded, onToggle]);

  return (
    <View
      style={[{
        borderRadius: 16,
        backgroundColor: expanded ? "rgba(10, 14, 20, 0.82)" : "rgba(26, 18, 6, 0.46)",
        borderWidth: 1,
        borderColor: "rgba(255, 179, 0, 0.18)",
        marginBottom: 12,
      }, style]}
    >
      <Pressable
        onPress={handleToggle}
        testID={testID}
        style={({ pressed }) => [styles.header, pressed && { opacity: 0.7 }]}
        android_ripple={{ color: "rgba(255, 179, 0, 0.18)" }}
      >
        <View style={styles.headerLeft}>
          {icon && (
            <View style={[styles.iconWrap, expanded && styles.iconWrapActive]}>
              <Ionicons
                name={icon}
                size={20}
                color={expanded ? '#FFD166' : '#FFD166'}
              />
            </View>
          )}
          <Text style={[styles.title, expanded && styles.titleExpanded]}>{title}</Text>
        </View>
        <View style={[styles.chevronWrap, expanded && styles.chevronWrapExpanded]}>
          <Ionicons
            name={expanded ? "chevron-up" : "chevron-down"}
            size={16}
            color={expanded ? colors.text.primary : colors.text.secondary}
          />
        </View>
      </Pressable>
      {expanded && (
        <>
          <View style={styles.divider} />
          <View style={styles.content}>{children}</View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: spacing.md,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "rgba(26, 18, 6, 0.68)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.sm,
  },
  iconWrapActive: {
    backgroundColor: "rgba(40, 26, 8, 0.78)",
    borderColor: "rgba(255, 179, 0, 0.48)",
  },
  title: {
    color: colors.text.primary,
    fontSize: 15,
    fontFamily: "Exo2_500Medium",
    flex: 1,
    letterSpacing: 0.3,
  },
  titleExpanded: {
    color: colors.text.primary,
  },
  chevronWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255, 179, 0, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  chevronWrapExpanded: {
    backgroundColor: "rgba(255, 179, 0, 0.42)",
  },
  divider: {
    height: 0.5,
    marginHorizontal: spacing.md,
    backgroundColor: colors.glass.borderSubtle,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
});
