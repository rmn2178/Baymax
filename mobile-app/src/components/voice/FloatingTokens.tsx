/**
 * FloatingTokens — Artistic HDR token-by-token text display.
 *
 * Each word appears as a separate "token" with:
 * - Random font size variation (large/medium/small)
 * - Random vertical offset (not aligned horizontally)
 * - White HDR glow effect with text shadows
 * - Staggered fade-in animation (token by token)
 * - Half the words shown at different visual weights
 *
 * Used to display voice transcription and agent responses
 * around the neuroswarm visualization.
 */

import React, { useMemo, useEffect, useRef } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  Easing,
  FadeIn,
} from "react-native-reanimated";

interface FloatingTokensProps {
  /** The text to display as floating tokens. */
  text: string;
  /** Position: "above" the swarm or "below" */
  position: "above" | "below";
  /** Test ID for Maestro */
  testID?: string;
}

// Deterministic pseudo-random from seed (token index + char code)
function seededRandom(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 49297;
  return x - Math.floor(x);
}

interface TokenStyle {
  fontSize: number;
  opacity: number;
  translateY: number;
  fontWeight: "300" | "400" | "500" | "600" | "700";
  glowRadius: number;
  glowOpacity: number;
  letterSpacing: number;
  marginHorizontal: number;
}

function getTokenStyle(word: string, index: number, total: number): TokenStyle {
  const seed = index * 31 + (word.charCodeAt(0) || 0);
  const r1 = seededRandom(seed);
  const r2 = seededRandom(seed + 7);
  const r3 = seededRandom(seed + 13);
  const r4 = seededRandom(seed + 19);

  // Size distribution: ~30% large (22-30), ~40% medium (15-21), ~30% small (11-14)
  let fontSize: number;
  if (r1 < 0.3) {
    fontSize = 22 + Math.floor(r2 * 9); // 22-30
  } else if (r1 < 0.7) {
    fontSize = 15 + Math.floor(r2 * 7); // 15-21
  } else {
    fontSize = 11 + Math.floor(r2 * 4); // 11-14
  }

  // Visual weight: half bold, half light
  const weights: Array<"300" | "400" | "500" | "600" | "700"> =
    ["300", "400", "500", "600", "700"];
  const fontWeight = weights[Math.floor(r3 * weights.length)];

  // Vertical jitter: -8 to +8 px
  const translateY = (r4 - 0.5) * 16;

  // Opacity: 0.5 to 1.0 (brighter for larger tokens)
  const opacity = 0.5 + (fontSize / 30) * 0.5;

  // Glow: bigger tokens glow more
  const glowRadius = fontSize > 20 ? 8 + r2 * 6 : 3 + r2 * 4;
  const glowOpacity = fontSize > 20 ? 0.7 : 0.4;

  // Letter spacing varies
  const letterSpacing = r3 < 0.3 ? 2 : r3 < 0.6 ? 1 : 0.5;

  // Horizontal margin for organic spacing
  const marginHorizontal = 2 + r4 * 4;

  return { fontSize, opacity, translateY, fontWeight, glowRadius, glowOpacity, letterSpacing, marginHorizontal };
}

function AnimatedToken({
  word,
  index,
  total,
  delayMs,
}: {
  word: string;
  index: number;
  total: number;
  delayMs: number;
}) {
  const tokenOpacity = useSharedValue(0);
  const tokenScale = useSharedValue(0.7);

  const style = useMemo(() => getTokenStyle(word, index, total), [word, index, total]);

  useEffect(() => {
    tokenOpacity.value = withDelay(
      delayMs,
      withTiming(style.opacity, { duration: 350, easing: Easing.out(Easing.cubic) })
    );
    tokenScale.value = withDelay(
      delayMs,
      withTiming(1, { duration: 300, easing: Easing.out(Easing.back(1.5)) })
    );
  }, [delayMs, style.opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: tokenOpacity.value,
    transform: [
      { scale: tokenScale.value },
      { translateY: style.translateY },
    ] as const,
  }));

  return (
    <Animated.Text
      style={[
        animStyle,
        {
          color: `rgba(255, 255, 255, ${style.opacity})`,
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          letterSpacing: style.letterSpacing,
          marginHorizontal: style.marginHorizontal,
          textShadowColor: `rgba(255, 209, 102, ${style.glowOpacity})`,
          textShadowOffset: { width: 0, height: 0 },
          textShadowRadius: style.glowRadius,
          fontFamily: style.fontSize > 20 ? "Exo2_400Regular" : "JetBrainsMono_500Medium",
        },
      ]}
    >
      {word}
    </Animated.Text>
  );
}

export function FloatingTokens({ text, position, testID }: FloatingTokensProps) {
  const words = useMemo(() => {
    if (!text) return [];
    return text.split(/\s+/).filter(Boolean);
  }, [text]);

  const prevWordCountRef = useRef(0);

  // Only animate NEW tokens — already-visible ones stay put
  const baseDelay = useMemo(() => {
    const prev = prevWordCountRef.current;
    prevWordCountRef.current = words.length;
    return prev;
  }, [words.length]);

  if (words.length === 0) return null;

  return (
    <View
      style={[
        styles.container,
        position === "above" ? styles.above : styles.below,
      ]}
      testID={testID}
      pointerEvents="none"
    >
      <View style={styles.tokenRow}>
        {words.map((word, i) => {
          // New tokens animate in; existing tokens have 0 delay
          const isNew = i >= baseDelay;
          const delay = isNew ? (i - baseDelay) * 80 : 0;
          return (
            <AnimatedToken
              key={`${i}-${word}`}
              word={word}
              index={i}
              total={words.length}
              delayMs={delay}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: 20,
    right: 20,
    zIndex: 5,
    overflow: "hidden",
  },
  above: {
    top: "12%",
    maxHeight: "28%",
    justifyContent: "flex-end",
  },
  below: {
    bottom: "22%",
    maxHeight: "22%",
    justifyContent: "flex-start",
  },
  tokenRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 8,
  },
});
