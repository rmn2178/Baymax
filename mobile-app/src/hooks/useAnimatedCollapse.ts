/**
 * useAnimatedCollapse — smooth slide-up / slide-down animation for collapsible content.
 *
 * Used with dual-render pattern: caller renders an invisible measurement layer
 * (position: absolute, opacity: 0) with onMeasure, and a visible Animated.View
 * with animatedStyle.
 *
 * Collapse/expand toggles are animated. Content size changes are instant.
 */
import { useCallback, useEffect, useRef } from "react";
import { LayoutChangeEvent } from "react-native";
import {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from "react-native-reanimated";

const DURATION = 250;
const EASING = Easing.inOut(Easing.ease);

export function useAnimatedCollapse(isCollapsed: boolean) {
  const contentHeight = useSharedValue(0);
  const hasMeasured = useSharedValue(0);
  const isCollapsedSV = useSharedValue(isCollapsed ? 1 : 0);
  const isAnimating = useSharedValue(0);
  const animationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const next = isCollapsed ? 1 : 0;
    if (isCollapsedSV.value !== next) {
      if (animationTimeoutRef.current) clearTimeout(animationTimeoutRef.current);
      isAnimating.value = 1;
      isCollapsedSV.value = next;
      animationTimeoutRef.current = setTimeout(() => {
        isAnimating.value = 0;
        animationTimeoutRef.current = null;
      }, DURATION + 50);
    }
    return () => {
      if (animationTimeoutRef.current) {
        clearTimeout(animationTimeoutRef.current);
        animationTimeoutRef.current = null;
      }
    };
  }, [isCollapsed]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Attach to the invisible measurement layer's inner View */
  const onMeasure = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      if (h > 0) {
        contentHeight.value = h;
        hasMeasured.value = 1;
      }
    },
    [contentHeight, hasMeasured],
  );

  const animatedStyle = useAnimatedStyle(() => {
    const collapsed = isCollapsedSV.value === 1;
    const shouldAnimate = isAnimating.value === 1;

    if (hasMeasured.value === 0) {
      if (collapsed) {
        return { height: 0, opacity: 0, overflow: "hidden" as const };
      }
      // Not yet measured and expanded: use undefined height to allow natural layout
      return { opacity: 1 };
    }

    const targetHeight = collapsed ? 0 : contentHeight.value;
    const targetOpacity = collapsed ? 0 : 1;

    if (shouldAnimate) {
      return {
        height: withTiming(targetHeight, { duration: DURATION, easing: EASING }),
        opacity: withTiming(targetOpacity, { duration: DURATION, easing: EASING }),
        overflow: "hidden" as const,
      };
    }

    // Content resize — snap instantly
    return {
      height: targetHeight,
      opacity: targetOpacity,
      overflow: "hidden" as const,
    };
  });

  return { animatedStyle, onMeasure };
}
