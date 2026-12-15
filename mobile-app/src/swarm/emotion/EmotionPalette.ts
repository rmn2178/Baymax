/**
 * EmotionPalette — 20 emotion HSL definitions for the Baymax J.A.R.V.I.S. Neural Core.
 *
 * - Inward Companion states (neutral, calm, happy, inspired, grateful, proud, etc.):
 *   Glowing golden-amber J.A.R.V.I.S. holographic core (h: 38-45, s: 85-95, l: 52-60).
 * - Outward Twin / ShadowScreen states (focused, curious, mysterious):
 *   Electric Arc-Reactor Cyan (h: 188, s: 95, l: 55).
 * - Alerts / Guardrail Stops (alert, angry):
 *   Stark Crimson (h: 4, s: 90, l: 52).
 */

export interface HSL {
  h: number;
  s: number;
  l: number;
}

export const EMOTION_PALETTE = {
  neutral:    { h: 42,  s: 92, l: 55 },  // J.A.R.V.I.S. Golden-Amber Core (Inward Companion default)
  curious:    { h: 188, s: 95, l: 55 },  // Electric Arc-Reactor Cyan (Outward Twin / scanning)
  happy:      { h: 44,  s: 95, l: 58 },  // Radiant Solar Gold
  love:       { h: 28,  s: 92, l: 56 },  // Warm Molten Rose-Amber
  focused:    { h: 188, s: 95, l: 55 },  // Electric Arc-Reactor Cyan (ShadowScreen / deep focus)
  alert:      { h: 4,   s: 90, l: 52 },  // Stark Crimson (alert / guardrail stop)
  calm:       { h: 40,  s: 86, l: 52 },  // Steady J.A.R.V.I.S. Gold
  sad:        { h: 204, s: 68, l: 42 },  // Low-Power Cool Slate-Cyan
  excited:    { h: 38,  s: 95, l: 57 },  // High-Energy Molten Amber
  mysterious: { h: 194, s: 90, l: 50 },  // Deep Holographic Arc-Cyan
  grateful:   { h: 43,  s: 90, l: 56 },  // Warm Holographic Gold
  proud:      { h: 39,  s: 92, l: 54 },  // Deep Stark Gold
  playful:    { h: 45,  s: 94, l: 59 },  // Luminous Champagne Gold
  anxious:    { h: 20,  s: 90, l: 52 },  // Elevated Caution Amber-Red
  inspired:   { h: 45,  s: 95, l: 60 },  // Brilliant Solar Gold-White
  nostalgic:  { h: 34,  s: 84, l: 50 },  // Burnished Copper-Amber
  angry:      { h: 4,   s: 92, l: 50 },  // Deep Stark Crimson
  surprised:  { h: 45,  s: 95, l: 60 },  // Flash Gold
  confused:   { h: 192, s: 78, l: 48 },  // Muted Telemetry Cyan
  sleepy:     { h: 38,  s: 62, l: 38 },  // Low-Power Standby Amber
} as const;

export type EmotionKey = keyof typeof EMOTION_PALETTE;

export const EMOTION_KEYS = Object.keys(EMOTION_PALETTE) as EmotionKey[];

/** Convert HSL to rgba string for Skia Paint. */
export function hslToRgba(h: number, s: number, l: number, a: number = 1): string {
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const an = sn * Math.min(ln, 1 - ln);
  const f = (n: number) =>
    ln - an * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const r = Math.round(f(0) * 255);
  const g = Math.round(f(8) * 255);
  const b = Math.round(f(4) * 255);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** Convert HSL to [r, g, b] array (0-255). */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const an = sn * Math.min(ln, 1 - ln);
  const f = (n: number) =>
    ln - an * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}
