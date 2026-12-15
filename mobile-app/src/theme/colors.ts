/**
 * Baymax J.A.R.V.I.S. Holographic HUD Palette
 *
 * Obsidian-carbon void paired with glowing golden-amber neural core accents
 * and Arc-Reactor Cyan secondary telemetry.
 */
export const colors = {
  base: {
    // ─── Backward-compat aliases ───
    spaceBlack: '#020305',
    midnightBlue: '#05070B',
    // ─── J.A.R.V.I.S. obsidian-carbon void surfaces ───
    abyss: '#020305',
    stormBlack: '#05070B',
    deepNight: '#0A0E14',
    midnightStorm: '#121720',
    darkCyanStorm: '#1B2230',
  },
  glass: {
    fill: 'rgba(26, 18, 6, 0.46)',           // warm golden holographic HUD glass
    fillActive: 'rgba(46, 30, 8, 0.62)',     // energized active HUD glass
    border: 'rgba(255, 179, 0, 0.34)',       // J.A.R.V.I.S. gold glass edge
    borderSubtle: 'rgba(255, 179, 0, 0.16)', // subtle gold HUD hairline
  },
  accent: {
    cyan: '#FFB300',          // J.A.R.V.I.S. Gold — primary accent across codebase
    cyanMuted: '#CC8A00',     // muted amber-gold for secondary elements
    cyanGlow: '#FFD166',      // luminous golden glow
    cyanBright: '#FFE699',    // solar white-gold highlight, sparingly
    jarvisGold: '#FFB300',    // explicit J.A.R.V.I.S. primary gold
    jarvisAmber: '#FF8C00',   // explicit J.A.R.V.I.S. deep amber
    arcCyan: '#00E5FF',       // Arc-Reactor electric cyan secondary
    arcCyanGlow: '#4DF3FF',   // Arc-Reactor bright cyan glow
    starkCrimson: '#FF3B30',  // Stark Crimson alert / guardrail stop
    violet: '#00E5FF',        // Arc-Reactor Cyan secondary mapping
    rose: '#FF3B30',          // Stark Crimson
    amber: '#FF8C00',         // J.A.R.V.I.S. deep amber
    gold: '#FFB300',          // J.A.R.V.I.S. gold
    lime: '#00E676',          // HUD telemetry green
  },
  semantic: {
    success: '#00E676',       // J.A.R.V.I.S. telemetry green
    error: '#FF3B30',         // Stark Crimson alert
    warning: '#FFB300',       // J.A.R.V.I.S. caution gold
    info: '#00E5FF',          // Arc-Reactor cyan telemetry
  },
  text: {
    primary: 'rgba(255, 246, 224, 0.96)',    // warm holographic ivory-gold
    secondary: 'rgba(235, 212, 168, 0.86)',  // warm muted champagne-gold
    tertiary: 'rgba(196, 166, 118, 0.72)',   // subtle HUD bronze-gold
    onAccent: '#05070B',                     // obsidian ink on bright gold accents
  },
} as const;
