/**
 * useCollapsibleHeight — smooth slide-up/slide-down collapse animation.
 *
 * Uses a ghost measurement layer (position:absolute, no height constraint) placed
 * INSIDE the Animated.View so it is always laid out at its natural content height
 * even when the outer wrapper is height:0. This gives accurate height for the animation.
 *
 * Usage:
 *   const { open, close, onMeasure, animatedStyle } = useCollapsibleHeight();
 *
 *   <Animated.View style={animatedStyle}>
 *     // Ghost layer (position:absolute, opacity:0, pointerEvents:none)
 *     <View style={styles.ghost} pointerEvents="none" onLayout={onMeasure}>
 *       {children}
 *     </View>
 *     // Visible content
 *     <View>{children}</View>
 *   </Animated.View>
 *
 * - Call open() to expand, close() to collapse (both animate smoothly).
 * - animatedStyle returns {} when fully expanded so streaming content grows freely.
 */
import { useCallback } from "react";
import { LayoutChangeEvent } from "react-native";
import {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from "react-native-reanimated";

const DURATION = 250;
const EASING = Easing.inOut(Easing.ease);

export function useCollapsibleHeight() {
  const openProgress = useSharedValue(1); // 1 = fully open, 0 = fully closed
  const contentHeight = useSharedValue(0);
  const hasMeasured = useSharedValue(0);

  /** Animate to fully open. */
  const open = useCallback(() => {
    openProgress.value = withTiming(1, { duration: DURATION, easing: EASING });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Animate to fully closed. */
  const close = useCallback(() => {
    openProgress.value = withTiming(0, { duration: DURATION, easing: EASING });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Attach to the ghost View's onLayout.
   * The ghost is position:absolute with no height constraint so it always
   * reports the true content height regardless of the parent's animated height.
   */
  const onMeasure = useCallback((e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0) {
      contentHeight.value = h;
      hasMeasured.value = 1;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Returns {} (natural layout) when fully expanded — streaming content grows freely.
   * Returns height+opacity animation otherwise.
   */
  const animatedStyle = useAnimatedStyle(() => {
    // Fully open or not yet measured: use natural layout (no height constraint)
    if (hasMeasured.value === 0 || openProgress.value >= 0.999) return {};
    return {
      height: openProgress.value * contentHeight.value,
      opacity: openProgress.value,
      overflow: "hidden" as const,
    };
  });

  return { open, close, onMeasure, animatedStyle };
}
