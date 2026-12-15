/**
 * CollapsibleCard — self-contained inner card for tool calls / thinking blocks.
 *
 * - Owns its own collapsed state; no external state needed.
 * - Auto-collapses once when isDone=true AND canCollapse=true.
 * - Uses LayoutAnimation for smooth height slide — no ghost layers, no measurement.
 * - When canCollapse=false (single block) the card stays always expanded.
 */
import React, { useEffect, useRef } from "react";
import {
  View,
  Pressable,
  Text,
  StyleSheet,
  LayoutAnimation,
  Platform,
  UIManager,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";

// Required to enable LayoutAnimation on Android
if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const ANIM = LayoutAnimation.create(
  220,
  LayoutAnimation.Types.easeInEaseOut,
  LayoutAnimation.Properties.opacity,
);

type Props = {
  title: string;
  titleIcon?: React.ReactNode;
  titleColor?: string;
  /**
   * If false (single inner block): card stays always expanded, no chevron shown.
   * If true: card can be manually collapsed and auto-collapses when isDone.
   */
  canCollapse?: boolean;
  /**
   * When true and canCollapse=true, auto-collapse this card once
   * (fires when the block finishes streaming).
   */
  isDone?: boolean;
  children: React.ReactNode;
  cardStyle?: "tool" | "thinking";
  headerTestID?: string;
  contentTestID?: string;
};

export function CollapsibleCard({
  title,
  titleIcon,
  titleColor,
  canCollapse = false,
  isDone = false,
  children,
  cardStyle = "tool",
  headerTestID,
  contentTestID,
}: Props) {
  // Initialise directly from the completion state so that remounts (e.g. after
  // switching tabs) start in the correct collapsed position and do not flash
  // open before the auto-collapse effect fires.
  const [collapsed, setCollapsed] = React.useState(() => canCollapse && isDone);
  // If we start already collapsed, mark as auto-collapsed so the effect below
  // does not attempt to animate it again.
  const hasAutoCollapsedRef = useRef(canCollapse && isDone);

  // Auto-collapse once when the block finishes streaming (isDone) and collapsing is allowed
  useEffect(() => {
    if (canCollapse && isDone && !hasAutoCollapsedRef.current) {
      hasAutoCollapsedRef.current = true;
      LayoutAnimation.configureNext(ANIM);
      setCollapsed(true);
    }
  }, [canCollapse, isDone]);

  // If canCollapse becomes false (block went back to single), force-expand without animation
  useEffect(() => {
    if (!canCollapse && collapsed) {
      setCollapsed(false);
    }
  }, [canCollapse, collapsed]);

  const toggle = () => {
    if (!canCollapse) return;
    LayoutAnimation.configureNext(ANIM);
    setCollapsed((c) => !c);
  };

  const isTool = cardStyle === "tool";
  const tint = titleColor || (isTool ? colors.accent.cyan : "#B88AE8");

  return (
    <View style={[styles.card, isTool ? styles.cardTool : styles.cardThinking]}>
      {/* Title row — always visible */}
      <Pressable
        testID={headerTestID}
        onPress={canCollapse ? toggle : undefined}
        style={styles.titleRow}
        disabled={!canCollapse}
      >
        {titleIcon && <View style={styles.iconWrap}>{titleIcon}</View>}
        <Text style={[styles.titleText, { color: tint }]} numberOfLines={1}>
          {title}
        </Text>
        {canCollapse && (
          <Ionicons
            name={collapsed ? "chevron-down" : "chevron-up"}
            size={14}
            color="rgba(255,255,255,0.4)"
            style={styles.chevron}
          />
        )}
      </Pressable>

      {/* Content — conditionally rendered; LayoutAnimation handles the height slide */}
      {!collapsed && (
        <View testID={contentTestID} style={styles.content}>
          {children}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
    marginVertical: 2,
  },
  cardTool: {
    backgroundColor: "rgba(255, 179, 0, 0.16)",
    borderColor: "rgba(255, 179, 0, 0.34)",
  },
  cardThinking: {
    backgroundColor: "rgba(90, 58, 138, 0.20)",
    borderColor: "rgba(120, 80, 180, 0.35)",
  },
  titleRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  iconWrap: {
    width: 18,
    alignItems: "center",
  },
  titleText: {
    flex: 1,
    fontFamily: typography.mono.fontFamily,
    fontSize: 12,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  chevron: {
    marginLeft: "auto",
  },
  content: {
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
});
