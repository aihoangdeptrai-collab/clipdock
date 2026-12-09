// Colour from a cover (ClipDock 6.0 section 3.1). Pure functions, no DOM.
// The cover is sampled elsewhere (k-means clusters). Here the most characterful cluster becomes one
// OKLCH hue and chroma, and a tonal palette of that hue is built for the current theme, the way
// Material's dynamic colour builds its palettes: one hue and chroma, many lightness steps.
// Every text/background pair is stepped toward the extreme until it reaches WCAG 4.5:1.
import { contrast, hexToRgb, rgbToHex } from "./palette.js";

/* ---------- OKLab / OKLCH ---------- */
const toLin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLin = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);

export function rgbToOklch([r, g, b]) {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(a, bb);
  const h = C < 1e-4 ? 0 : ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
  return { L, C, h };
}
function oklchToLinear(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = (v) => v.every((x) => x >= -0.0005 && x <= 1.0005);
// sRGB triple for an OKLCH colour. Out-of-gamut colours lose chroma, never hue or lightness.
export function oklchToRgb(L, C, h) {
  let lin = oklchToLinear(L, C, h);
  if (!inGamut(lin)) {
    let lo = 0, hi = C;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(L, mid, h))) lo = mid;
      else hi = mid;
    }
    lin = oklchToLinear(L, lo, h);
  }
  return lin.map((x) => Math.max(0, Math.min(255, fromLin(Math.max(0, Math.min(1, x))))));
}
export const oklchHex = (L, C, h) => rgbToHex(oklchToRgb(L, C, h));

/* ---------- choosing the cover's colour ---------- */
export const GREY_CHROMA = 0.03;
// clusters: [{ rgb, n }]. The most characterful colour is the highest-chroma cluster among those that
// cover a reasonable share of the cover; if none does, the biggest cluster stands in.
export function pickCharacter(clusters, share = 0.1) {
  if (!clusters?.length) return null;
  const total = clusters.reduce((a, c) => a + c.n, 0) || 1;
  const all = clusters.map((c) => ({ ...rgbToOklch(c.rgb), n: c.n, rgb: c.rgb }));
  const dominant = all.filter((c) => c.n / total >= share);
  const pool = dominant.length ? dominant : [all.reduce((a, c) => (c.n > a.n ? c : a))];
  return pool.reduce((a, c) => (c.C > a.C ? c : a));
}

/* ---------- ClipDock's neutral tokens, for near-grey covers ---------- */
export const NEUTRAL = {
  dark: { washA: "#2c2a26", washB: "#151412", title: "#f2efe8", text: "#cfcabf", muted: "#9a958a", rule: "#6b665b", accent: "#ff8c69", accentText: "#ff8c69", accentInk: "#16140f", warn: "#f0b45a", cool: "#8fb8ff" },
  light: { washA: "#e9e5da", washB: "#f2efe8", title: "#16140f", text: "#4a463d", muted: "#6f6a5f", rule: "#cfcabd", accent: "#b4361c", accentText: "#b4361c", accentInk: "#f2efe8", warn: "#8a5200", cool: "#1f55a8" },
};

const MIN = 4.5;
const UI = 3; // large text and UI parts
// a semantic hue (warm 62, cool 250) moved a quarter of the way toward the cover's hue
const shiftHue = (base, h) => { const d = ((h - base + 540) % 360) - 180; return (base + d * 0.25 + 360) % 360; };
// Step lightness toward the extreme (up on dark, down on light) until `fg` reads on every background.
function fit(L, C, h, backgrounds, dark, min = MIN) {
  let l = L;
  for (let i = 0; i < 100; i++) {
    const hex = oklchHex(l, C, h);
    if (backgrounds.every((bg) => contrast(hex, bg) >= min)) return hex;
    l = dark ? Math.min(1, l + 0.01) : Math.max(0, l - 0.01);
  }
  return dark ? "#ffffff" : "#000000";
}

// A saturated preview card can use a stronger palette than the full-page wash.
export function playlistCardTheme(theme) {
  if (theme.neutral) return theme;
  const { hue, chroma } = theme;
  const vivid = Math.min(0.32, chroma * 1.65 + 0.045);
  const washA = oklchHex(0.55, vivid, hue);
  const washB = oklchHex(0.43, vivid * 0.92, hue);
  const backgrounds = [washA, washB];
  return {
    washA,
    washB,
    title: fit(0.98, 0.012, hue, backgrounds, true),
    text: fit(0.86, 0.035, hue, backgrounds, true),
  };
}

// source: clusters, or a ready { L, C, h }. mode: "dark" | "light".
export function coverTheme(source, mode = "dark") {
  const dark = mode === "dark";
  const pick = Array.isArray(source) ? pickCharacter(source) : source;
  let out;
  if (!pick || pick.C < GREY_CHROMA) {
    out = { ...NEUTRAL[dark ? "dark" : "light"], neutral: true, hue: pick?.h ?? 0, chroma: 0 };
  } else {
    const h = pick.h;
    const C = pick.C;
    const washA = dark ? oklchHex(0.34, Math.min(C, 0.1), h) : oklchHex(0.92, Math.min(C, 0.05), h);
    const washB = dark ? oklchHex(0.18, Math.min(C, 0.1), h) : oklchHex(0.97, Math.min(C, 0.05), h);
    const bgs = [washA, washB];
    const title = fit(dark ? 0.95 : 0.22, Math.min(C, dark ? 0.03 : 0.06), h, bgs, dark);
    const text = fit(dark ? 0.8 : 0.4, Math.min(C, 0.05), h, bgs, dark);
    const muted = fit(dark ? 0.65 : 0.55, Math.min(C, 0.04), h, bgs, dark, UI);
    const rule = oklchHex(dark ? 0.45 : 0.8, Math.min(C, 0.05), h);
    const accent = oklchHex(dark ? 0.7 : 0.45, Math.min(0.12, Math.max(C, 0.06)), h);
    const accentInk = fit(dark ? 0.15 : 0.98, 0.02, h, [accent], !dark);
    const halo = oklchHex(dark ? 0.68 : 0.74, Math.min(0.2, Math.max(C * 1.15, 0.13)), h);
    const accentText = fit(dark ? 0.72 : 0.45, Math.min(0.14, Math.max(C, 0.07)), h, bgs, dark);
    const warn = fit(dark ? 0.8 : 0.45, 0.12, shiftHue(62, h), bgs, dark);
    const cool = fit(dark ? 0.78 : 0.45, 0.1, shiftHue(250, h), bgs, dark);
    out = { washA, washB, title, text, muted, accentText, warn, cool, rule, accent, accentInk, halo, neutral: false, hue: h, chroma: C };
  }
  const t = { ...out, mode: dark ? "dark" : "light", ruleAlpha: dark ? 0.4 : 1 };
  t.vars = {
    "--wash": t.washA,
    "--wash-a": t.washA,
    "--wash-b": t.washB,
    "--wash-ink": t.title,
    "--wash-title": t.title,
    "--wash-text": t.text,
    "--wash-rule": t.ruleAlpha < 1 ? `color-mix(in srgb, ${t.rule} ${t.ruleAlpha * 100}%, transparent)` : t.rule,
    "--wash-accent": t.accent,
    "--wash-accent-ink": t.accentInk,
    "--wash-accent-text": t.accentText,
    "--wash-muted": t.muted,
    "--wash-warn": t.warn,
    "--wash-cool": t.cool,
    "--wash-tint": t.neutral ? `color-mix(in srgb, ${t.title} 8%, transparent)` : `color-mix(in srgb, ${t.accent} 14%, transparent)`,
    "--wash-tint-sel": t.neutral ? `color-mix(in srgb, ${t.title} 13%, transparent)` : `color-mix(in srgb, ${t.accent} 24%, transparent)`,
  };
  t.pairs = [
    ["title/washA", t.title, t.washA], ["title/washB", t.title, t.washB],
    ["text/washA", t.text, t.washA], ["text/washB", t.text, t.washB],
    ["accentInk/accent", t.accentInk, t.accent],
    ["accentText/washA", t.accentText, t.washA], ["accentText/washB", t.accentText, t.washB],
    ["warn/washA", t.warn, t.washA], ["warn/washB", t.warn, t.washB],
    ["cool/washA", t.cool, t.washA], ["cool/washB", t.cool, t.washB],
  ].map(([name, fg, bg]) => ({ name, fg, bg, ratio: contrast(fg, bg), min: MIN }));
  // muted text and the checkbox / outline are UI and large text: 3:1
  t.pairs.push(
    ...[["muted/washA", t.muted, t.washA], ["muted/washB", t.muted, t.washB], ["accent/washA", t.accent, t.washA], ["accent/washB", t.accent, t.washB]].map(([name, fg, bg]) => ({ name, fg, bg, ratio: contrast(fg, bg), min: UI })),
  );
  t.minContrast = Math.min(...t.pairs.filter((p) => p.min === MIN).map((p) => p.ratio));
  return t;
}

// Stable stand-in when a cover can't be read (no artwork, or the image host doesn't allow sampling).
export function fallbackCharacter(key, hashString) {
  const n = hashString(String(key));
  return { L: 0.6, C: 0.09, h: n % 360 };
}
export { hexToRgb };
