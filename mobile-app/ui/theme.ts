import { config } from "../src/config";

const normalizeHex = (hex: string) => {
  const h = hex.trim();
  if (!h.startsWith("#")) return h;
  if (h.length === 4) {
    const r = h[1];
    const g = h[2];
    const b = h[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return h;
};

const hexToRgba = (hex: string, alpha: number) => {
  const h = normalizeHex(hex);
  if (!h.startsWith("#") || h.length !== 7) return h;
  const r = parseInt(h.slice(1, 3), 16);
  const g = parseInt(h.slice(3, 5), 16);
  const b = parseInt(h.slice(5, 7), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

export const theme = {
  radii: {
    xs: 10,
    sm: 14,
    md: 18,
    lg: 26,
    xl: 34
  },
  spacing: {
    xs: 8,
    sm: 12,
    md: 16,
    lg: 24,
    xl: 32
  },
  typography: {
    display: "SpaceGrotesk_600SemiBold",
    body: "Inter_400Regular",
    bodyMedium: "Inter_500Medium",
    mono: "JetBrainsMono_500Medium"
  },
  colors: {
    base: {
      background: config.theme.background,
      text: config.theme.text,
      textMuted: config.theme.textMuted,
      border: config.theme.border,
      primary: config.theme.primary,
      secondary: config.theme.secondary,
      accent: config.theme.accent
    },
    surface: {
      // Warm golden holographic HUD glass surfaces over obsidian void.
      dock: "rgba(26, 18, 6, 0.46)",
      raised: "rgba(46, 30, 8, 0.62)",
      panel: "rgba(18, 23, 32, 0.78)",
      glass: "rgba(26, 18, 6, 0.46)"
    },
    stroke: {
      subtle: hexToRgba(config.theme.border, 0.16),
      stronger: hexToRgba(config.theme.border, 0.34)
    },
    shadow: {
      soft: hexToRgba(config.theme.background, 0.8),
      glowViolet: hexToRgba(config.theme.secondary, 0.48),
      glowLime: hexToRgba(config.theme.primary, 0.46),
      glowPink: hexToRgba(config.theme.accent, 0.42),
      glowGold: hexToRgba(config.theme.primary, 0.48),
      glowAmber: hexToRgba(config.theme.accent, 0.42),
      glowArcCyan: hexToRgba(config.theme.secondary, 0.48)
    },
    alpha: {
      transparent: hexToRgba(config.theme.background, 0),
      textSubtle: hexToRgba(config.theme.text, 0.82),
      textPlaceholder: hexToRgba(config.theme.textMuted, 0.68),
      textFaint: hexToRgba(config.theme.text, 0.16),
      borderFaint: hexToRgba(config.theme.border, 0.16),
      surfaceFaint: hexToRgba(config.theme.primary, 0.08),
      scrim: hexToRgba(config.theme.background, 0.65),
      userBubbleBg: hexToRgba(config.theme.primary, 0.16),
      userBubbleBorder: hexToRgba(config.theme.primary, 0.34),
      buttonSecondaryTop: hexToRgba(config.theme.primary, 0.1),
      buttonSecondaryBottom: hexToRgba(config.theme.primary, 0.03)
    },
    overlay: {
      cardGradient: [
        hexToRgba(config.theme.primary, 0.24),
        hexToRgba(config.theme.accent, 0.16),
        hexToRgba(config.theme.secondary, 0.1)
      ] as const,
      dockStroke: [
        hexToRgba(config.theme.primary, 0.34),
        hexToRgba(config.theme.secondary, 0.14)
      ] as const,
      dockIconIdle: hexToRgba(config.theme.text, 0.68),
      iconOnGradient: hexToRgba(config.theme.text, 0.96)
    },
    gradient: {
      holographic: [config.theme.primary, config.theme.accent, config.theme.secondary] as const,
      jarvisCore: ["#FFE699", "#FFB300", "#FF8C00"] as const,
      arcReactor: ["#4DF3FF", "#00E5FF", "#0088CC"] as const
    }
  }
};
