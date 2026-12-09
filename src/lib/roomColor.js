// The "room light" behind Search (ClipDock 6.1). One cover colour becomes two tones of the same hue:
// a dim, coloured room in dark mode and a pale tint in light mode. The room never has to be tuned by
// eye: every tone is checked so the page's own text (ink, and ink at 70% for quiet text) reads at
// 4.5:1 or better on it, and stepped toward the page colour until it does.
import { contrast, hexToRgb, hashString, rgbToHex } from "./palette.js";
import { fallbackCharacter, oklchHex, pickCharacter, rgbToOklch } from "./coverTheme.js";

export const MIN = 4.5;
// `fg` painted at `alpha` over `bg`, as a hex colour.
export const over = (fg, bg, alpha) => {
  const a = hexToRgb(fg), b = hexToRgb(bg);
  return rgbToHex(a.map((v, i) => v * alpha + b[i] * (1 - alpha)));
};
export const QUIET = 0.7; // --muted is the ink at 70%

// source: k-means clusters, or a ready { L, C, h }. mode: "dark" | "light". tones: { paper, ink }.
export function roomColors(source, mode, tones) {
  const dark = mode === "dark";
  const pick = Array.isArray(source) ? pickCharacter(source) : source;
  const h = pick?.h ?? 40;
  const C = pick ? Math.min(pick.C, 0.2) : 0.04;
  let lA = dark ? 0.31 : 0.925, lB = dark ? 0.215 : 0.962;
  const cA = Math.min(0.1, C * 0.8), cB = Math.min(0.06, C * 0.55);
  const read = (bg) => Math.min(contrast(tones.ink, bg), contrast(over(tones.ink, bg, QUIET), bg));
  let a = oklchHex(lA, cA, h), b = oklchHex(lB, cB, h);
  for (let i = 0; i < 60 && Math.min(read(a), read(b)) < MIN; i++) {
    lA += dark ? -0.01 : 0.005;
    lB += dark ? -0.008 : 0.004;
    a = oklchHex(lA, cA, h);
    b = oklchHex(lB, cB, h);
  }
  // the lightest point of the room is where the colour is strongest, so that is the one to check
  const min = Math.min(read(a), read(b), read(tones.paper));
  return { a, b, hue: h, chroma: C, min, ok: min >= MIN, mode };
}
export const DEFAULT_SOURCE = { L: 0.6, C: 0.07, h: 40 };
// A readable stand-in for a thumbnail that cannot be sampled.
export const roomSourceFor = (clusters, key) => (clusters?.length ? clusters : fallbackCharacter(key, hashString));
export { rgbToOklch };
