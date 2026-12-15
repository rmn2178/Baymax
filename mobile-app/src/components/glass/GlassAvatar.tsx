import React from "react";
import { View, Text, Image, StyleSheet } from "react-native";
import { colors } from "../../theme/colors";

const BAYMAX_LOGO = require("../../../assets/baymax-logo.png");

interface Props {
  name: string;
  imageUri?: string;
  size?: number;
  online?: boolean;
  /** When true, render initials instead of the default Baymax holographic orb logo. */
  showInitials?: boolean;
}

const GRADIENT_COLORS = ["#FFB300", "#FFD166", "#FF8C00", "#00E5FF", "#FF3B30"];

export function GlassAvatar({ name, imageUri, size = 44, online, showInitials = false }: Props) {
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
  const colorIndex = name.split("").reduce((a, c) => a + c.charCodeAt(0), 0) % GRADIENT_COLORS.length;
  const innerSize = Math.max(16, size - 4);

  return (
    <View style={[styles.container, { width: size, height: size, borderRadius: size / 2 }]}>
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={[styles.image, { width: innerSize, height: innerSize, borderRadius: innerSize / 2 }]}
        />
      ) : !showInitials ? (
        <Image
          source={BAYMAX_LOGO}
          style={[styles.image, { width: innerSize, height: innerSize, borderRadius: innerSize / 2 }]}
          resizeMode="cover"
          accessibilityLabel={`${name || "Baymax"} avatar`}
        />
      ) : (
        <View
          style={[
            styles.placeholder,
            {
              width: innerSize,
              height: innerSize,
              borderRadius: innerSize / 2,
              backgroundColor: `${GRADIENT_COLORS[colorIndex]}26`,
            },
          ]}
        >
          <Text style={[styles.initials, { fontSize: size * 0.36, color: GRADIENT_COLORS[colorIndex] }]}>
            {initials}
          </Text>
        </View>
      )}
      {online !== undefined && (
        <View style={[styles.indicator, { backgroundColor: online ? "#00E5FF" : colors.text.tertiary }]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#FFB300",
    backgroundColor: "#020305",
    shadowColor: "#FFD166",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
    elevation: 6,
  },
  image: {},
  placeholder: { alignItems: "center", justifyContent: "center" },
  initials: { fontWeight: "700" },
  indicator: {
    position: "absolute",
    bottom: -1,
    right: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#05070B",
  },
});
