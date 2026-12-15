/**
 * ThoughtGroup — outer collapsible wrapper for thinking + tool call blocks.
 *
 * - Owns its own outerCollapsed state; ChatScreen passes no collapse props.
 * - Auto-collapses 400ms after group.shouldAutoCollapse becomes true.
 * - Uses LayoutAnimation for smooth height slide — same approach as CollapsibleCard.
 * - Each inner CollapsibleCard is fully independent (its own state, not shared here).
 * - No ghost layers, no Reanimated, no height measurement.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  UIManager,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CollapsibleCard } from "./CollapsibleCard";
import type {
  InnerBlock,
  ThinkingCardData,
  ThoughtGroupData,
  ToolCardData,
} from "../../utils/messageGrouping";
import { formatElapsedTime } from "../../utils/messageGrouping";
import { resolveThoughtGroupElapsedMs } from "../../utils/thoughtGroupTiming";
import { typography } from "../../theme/typography";

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const ANIM = LayoutAnimation.create(
  220,
  LayoutAnimation.Types.easeInEaseOut,
  LayoutAnimation.Properties.opacity,
);

type Props = {
  group: ThoughtGroupData;
};

// ─── Tool icon helper ────────────────────────────────────────────────────────

function getToolIcon(
  toolName: string,
  isDone: boolean,
  isFailed: boolean,
): { icon: string; color: string } {
  const name = toolName.toLowerCase().replace(/[^a-z_]/g, "");
  let icon = "flash";
  let baseColor = "#FFB300";
  if (name.includes("search") || name.includes("brave")) { icon = "search"; baseColor = "#FFB300"; }
  else if (name.includes("browser") || name.includes("web") || name.includes("url") || name.includes("scrape")) { icon = "globe"; baseColor = "#FFB300"; }
  else if (name.includes("camera") || name.includes("photo") || name.includes("image") || name.includes("screenshot")) { icon = "camera"; baseColor = "#E8A85D"; }
  else if (name.includes("file") || name.includes("document")) { icon = "document"; baseColor = "#D6BC8A"; }
  else if (name.includes("shell") || name.includes("code") || name.includes("exec")) { icon = "terminal"; baseColor = "#7BEA6B"; }
  else if (name.includes("calendar") || name.includes("event")) { icon = "calendar"; baseColor = "#B85DE8"; }
  else if (name.includes("location") || name.includes("gps") || name.includes("map")) { icon = "location"; baseColor = "#E85D7B"; }
  else if (name.includes("sms") || name.includes("message")) { icon = "chatbubble"; baseColor = "#5DE88B"; }
  else if (name.includes("call") || name.includes("phone")) { icon = "call"; baseColor = "#5DE88B"; }
  else if (name.includes("contact")) { icon = "people"; baseColor = "#00E5FF"; }
  else if (name.includes("email") || name.includes("mail")) { icon = "mail"; baseColor = "#E8D45D"; }
  else if (name.includes("notif")) { icon = "notifications"; baseColor = "#E8A85D"; }
  else if (name.includes("setting") || name.includes("config")) { icon = "settings"; baseColor = "#A0A0A0"; }
  const iconName = isDone ? icon : `${icon}-outline`;
  const color = isFailed ? "#FF3B30" : isDone ? "#50D0A0" : baseColor;
  return { icon: iconName, color };
}

// ─── Inner card content renderers ────────────────────────────────────────────

function ToolCardContent({ block }: { block: ToolCardData }) {
  const callText = (block.callContent || "").split("\n").slice(1).join("\n").trim();
  const resultText = block.resultContent
    ? block.resultContent.split("\n").slice(1).join("\n").trim()
    : "";
  return (
    <View>
      {callText ? <Text style={innerStyles.toolText}>{callText}</Text> : null}
      {resultText ? (
        <>
          <View style={innerStyles.divider} />
          <Text style={innerStyles.toolText}>{resultText}</Text>
        </>
      ) : null}
    </View>
  );
}

function ThinkingCardContent({ block }: { block: ThinkingCardData }) {
  const text = (block.content || "").replace(/<\/?think>/g, "").trim();
  return text ? <Text style={innerStyles.thinkingText}>{text}</Text> : null;
}

// ─── Main component ───────────────────────────────────────────────────────────

export function ThoughtGroup({ group }: Props) {
  const { innerBlocks, isStreaming, elapsedMs, startTimestamp, canCollapseInner } = group;

  // ── Outer collapsed state: fully local, not owned by ChatScreen ──
  // Initialise directly from shouldAutoCollapse so that remounts (e.g. after
  // switching tabs) render in the correct collapsed state without a visible
  // expand→collapse flash caused by the 400 ms auto-collapse timer.
  const [outerCollapsed, setOuterCollapsed] = useState(() => group.shouldAutoCollapse);
  // If we start already collapsed, mark it as having auto-collapsed so the
  // timer useEffect below does not fire again.
  const hasAutoCollapsedRef = useRef(group.shouldAutoCollapse);

  // Auto-collapse outer 400ms after shouldAutoCollapse becomes true.
  // The timer is cancelled and restarted if the prop flips back (edge case guard).
  useEffect(() => {
    if (group.shouldAutoCollapse && !hasAutoCollapsedRef.current) {
      const t = setTimeout(() => {
        hasAutoCollapsedRef.current = true;
        LayoutAnimation.configureNext(ANIM);
        setOuterCollapsed(true);
      }, 400);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [group.shouldAutoCollapse]);

  const toggleOuter = useCallback(() => {
    LayoutAnimation.configureNext(ANIM);
    setOuterCollapsed((c) => !c);
  }, []);

  // ── Live elapsed time ──
  const maxElapsedRef = useRef(0);
  const [liveElapsed, setLiveElapsed] = useState(() => {
    const initial = resolveThoughtGroupElapsedMs(
      { elapsedMs, startTimestamp, isStreaming },
      Date.now(),
    );
    maxElapsedRef.current = initial;
    return initial;
  });
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const update = () => {
      const resolved = resolveThoughtGroupElapsedMs(
        { elapsedMs, startTimestamp, isStreaming },
        Date.now(),
      );
      const clamped = Math.max(maxElapsedRef.current, resolved);
      maxElapsedRef.current = clamped;
      setLiveElapsed(clamped);
    };
    if (timerRef.current) clearInterval(timerRef.current);
    update();
    if (isStreaming) {
      timerRef.current = setInterval(update, 1000);
      return () => {
        if (timerRef.current) clearInterval(timerRef.current);
      };
    }
    return undefined;
  }, [elapsedMs, isStreaming, startTimestamp]);

  // ── Inner blocks ──
  const blocks = useMemo(
    () =>
      innerBlocks.map((block: InnerBlock) => {
        if (block.type === "tool") {
          const { icon, color } = getToolIcon(block.toolName, block.isDone, block.isFailed);
          return (
            <CollapsibleCard
              key={block.id}
              title={block.toolName}
              titleIcon={<Ionicons name={icon as any} size={16} color={color} />}
              titleColor={color}
              canCollapse={canCollapseInner}
              isDone={block.isDone}
              cardStyle="tool"
            >
              <ToolCardContent block={block} />
            </CollapsibleCard>
          );
        }
        // thinking block
        const thinkLabel = block.isStreaming
          ? "Thinking…"
          : block.elapsedSeconds
          ? `Thought for ${block.elapsedSeconds}s`
          : "Thinking";
        return (
          <CollapsibleCard
            key={block.id}
            title={thinkLabel}
            titleIcon={<Text style={styles.brainIcon}>🧠</Text>}
            titleColor="#B88AE8"
            canCollapse={canCollapseInner}
            isDone={!block.isStreaming}
            cardStyle="thinking"
          >
            <ThinkingCardContent block={block} />
          </CollapsibleCard>
        );
      }),
    [innerBlocks, canCollapseInner],
  );

  return (
    <View style={styles.container}>
      {/* Outer title row — always visible, click anywhere to toggle */}
      <Pressable onPress={toggleOuter} style={styles.outerTitleRow}>
        <Text style={styles.outerTitleText}>
          {`Thought for ${formatElapsedTime(liveElapsed)}`}
        </Text>
        <Ionicons
          name={outerCollapsed ? "chevron-down" : "chevron-up"}
          size={16}
          color="rgba(255,255,255,0.45)"
        />
      </Pressable>

      {/* Inner blocks — always mounted so each card keeps its own expanded/collapsed
           state across outer toggles. We clip with height:0 + overflow:hidden instead
           of unmounting; LayoutAnimation animates the height change. */}
      <View
        style={outerCollapsed ? styles.outerCollapsed : undefined}
        pointerEvents={outerCollapsed ? "none" : "auto"}
      >
        <View style={styles.innerContainer}>{blocks}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 2,
    alignSelf: "flex-start",
    width: "90%",
    maxWidth: "90%",
  },
  outerTitleRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  outerTitleText: {
    color: "rgba(255,255,255,0.55)",
    fontFamily: typography.mono.fontFamily,
    fontSize: 13,
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  innerContainer: {
    width: "100%",
    gap: 4,
    paddingTop: 2,
    paddingBottom: 2,
  },
  outerCollapsed: {
    height: 0,
    overflow: "hidden",
  },
  brainIcon: {
    fontSize: 13,
  },
});

const innerStyles = StyleSheet.create({
  toolText: {
    color: "rgba(255, 209, 102, 0.75)",
    fontFamily: typography.mono.fontFamily,
    fontSize: 11,
    lineHeight: 16,
  },
  divider: {
    height: 1,
    backgroundColor: "rgba(255,255,255,0.1)",
    marginVertical: 6,
  },
  thinkingText: {
    color: "rgba(200, 180, 255, 0.92)",
    fontFamily: typography.body.fontFamily,
    fontSize: 14,
    lineHeight: 20,
    fontStyle: "italic",
  },
});
