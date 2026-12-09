// Poster palettes: sample a thumbnail, pick three colours, and keep text readable.
export const PAPER = "#f2efe8";
export const INK = "#16140f";

// ---- colour maths -------------------------------------------------------
export function hexToRgb(h) {
  const s = String(h).replace("#", "");
  const n = parseInt(
    s.length === 3 ? [...s].map((c) => c + c).join("") : s.slice(0, 6),
    16,
  );
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex([r, g, b]) {
  const c = (v) =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return "#" + c(r) + c(g) + c(b);
}
export function luminance(c) {
  const rgb = typeof c === "string" ? hexToRgb(c) : c;
  const [r, g, b] = rgb.map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const la = luminance(a),
    lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
export function rgbToHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    l = (mx + mn) / 2,
    d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h =
    mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return [h, s, l];
}
export function hslToRgb([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

// Paper or ink, whichever reads better on `bg`.
export function readableText(bg) {
  return contrast(PAPER, bg) >= contrast(INK, bg) ? PAPER : INK;
}
// Shift lightness of `hot` until paper or ink text reaches 4.5:1 on it.
export function tuneHot(hot, min = 4.5) {
  let rgb = typeof hot === "string" ? hexToRgb(hot) : hot;
  let [h, s, l] = rgbToHsl(rgb);
  for (let i = 0; i < 80; i++) {
    const hex = rgbToHex(hslToRgb([h, s, l]));
    const text = readableText(hex);
    if (contrast(text, hex) >= min) return { hot: hex, text };
    // darken toward paper text, lighten toward ink text, whichever is closer
    l += text === INK ? 0.02 : -0.02;
    l = Math.max(0, Math.min(1, l));
  }
  return { hot: PAPER, text: INK };
}

// ---- k-means ------------------------------------------------------------
// pixels: [[r,g,b], ...]. Deterministic start: k points spread over luminance order.
export function kmeans(pixels, k = 4, iterations = 12) {
  if (!pixels.length) return [];
  const sorted = pixels.slice().sort((a, b) => luminance(a) - luminance(b));
  let centers = Array.from(
    { length: Math.min(k, sorted.length) },
    (_, i) => sorted[Math.floor(((i + 0.5) * sorted.length) / Math.min(k, sorted.length))].slice(),
  );
  let counts = [];
  for (let it = 0; it < iterations; it++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const p of pixels) {
      let best = 0,
        bd = Infinity;
      for (let i = 0; i < centers.length; i++) {
        const c = centers[i],
          d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      const s = sums[best];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    }
    counts = sums.map((s) => s[3]);
    centers = sums.map((s, i) =>
      s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : centers[i],
    );
  }
  return centers.map((c, i) => ({ rgb: c, n: counts[i] }));
}

// Dominant = biggest cluster, vivid = most saturated meaningful cluster, dark = darkest.
export function pickColors(clusters) {
  if (!clusters.length) return null;
  const total = clusters.reduce((a, c) => a + c.n, 0) || 1;
  const dominant = clusters.reduce((a, c) => (c.n > a.n ? c : a));
  const score = (c) => {
    const [, s, l] = rgbToHsl(c.rgb);
    return s * (1 - Math.abs(l - 0.5) * 1.4) * (0.4 + c.n / total);
  };
  const vivid = clusters.reduce((a, c) => (score(c) > score(a) ? c : a));
  const dark = clusters.reduce((a, c) => (luminance(c.rgb) < luminance(a.rgb) ? c : a));
  return { dominant: dominant.rgb, vivid: vivid.rgb, dark: dark.rgb };
}

// Final CSS-ready palette. Every pair that carries text is >= 4.5:1.
// Mid-tones can't carry 4.5:1 text in either direction; move the background until one can.
export function tuneBg(rgb) {
  let [h, s, l] = rgbToHsl(rgb);
  for (let i = 0; i < 60; i++) {
    const hex = rgbToHex(hslToRgb([h, s, l]));
    if (contrast(readableText(hex), hex) >= 4.5) return hex;
    l += luminance(hex) > 0.18 ? 0.02 : -0.02;
  }
  return PAPER;
}
export function buildPalette({ dominant, vivid, dark }) {
  const bg = tuneBg(dominant);
  let ink = rgbToHex(dark);
  if (contrast(ink, bg) < 4.5) ink = readableText(bg);
  let candidate = vivid;
  // if the vivid colour is no different from the background, rotate its hue
  if (contrast(rgbToHex(vivid), bg) < 1.4) {
    const [h, s, l] = rgbToHsl(vivid);
    candidate = hslToRgb([(h + 150) % 360, Math.max(s, 0.65), l < 0.45 ? 0.5 : 0.45]);
  }
  const { hot, text } = tuneHot(rgbToHex(candidate));
  return { bg, ink, hot, hotText: text };
}

// ---- hand-picked fallback palettes (print-like) -------------------------
export const FALLBACKS = [
  { bg: "#e9dcc3", ink: "#1d2a3a", hot: "#d9432b" },
  { bg: "#e6b83e", ink: "#14213d", hot: "#b7311d" },
  { bg: "#b9c4a7", ink: "#2b1d2e", hot: "#7a2e4d" },
  { bg: "#f0a58f", ink: "#0f3a3c", hot: "#1f6f6b" },
  { bg: "#a9c7d8", ink: "#10202e", hot: "#e0572b" },
  { bg: "#e8e1cf", ink: "#12251a", hot: "#2f7d4a" },
  { bg: "#cdb8d9", ink: "#251a33", hot: "#e8641e" },
  { bg: "#2a2a28", ink: "#f2efe8", hot: "#f2c230" },
];
export function hashString(s) {
  let h = 2166136261;
  for (const ch of String(s)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
export function fallbackPalette(id) {
  const f = FALLBACKS[hashString(id) % FALLBACKS.length];
  const bg = f.bg;
  const ink = contrast(f.ink, bg) >= 4.5 ? f.ink : readableText(bg);
  const { hot, text } = tuneHot(f.hot);
  return { bg, ink, hot, hotText: text, fallback: true };
}

// ---- sampling -----------------------------------------------------------
// Draws the image on a 32x18 canvas. Throws if the canvas is tainted (no CORS).
export function paletteFromImage(img) {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 18;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, 32, 18);
  const d = g.getImageData(0, 0, 32, 18).data;
  const px = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push([d[i], d[i + 1], d[i + 2]]);
  const picked = pickColors(kmeans(px, 4));
  return picked ? buildPalette(picked) : null;
}
const cache = new Map();
export function samplePalette(url) {
  if (cache.has(url)) return Promise.resolve(cache.get(url));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous"; // the CSP allows https: images; the server must answer with CORS headers
    img.onload = () => {
      let p = null;
      try {
        p = paletteFromImage(img);
      } catch {
        p = null; // tainted canvas
      }
      cache.set(url, p);
      resolve(p);
    };
    img.onerror = () => {
      cache.set(url, null);
      resolve(null);
    };
    img.src = url;
  });
}
export const cachedPalette = (url) => cache.get(url) || null;

// CSS custom properties for a poster or the Download button.
export function paletteVars(p) {
  // blank print stock: whichever of paper or ink the poster's ink colour can be read on
  const stock = contrast(p.ink, PAPER) >= contrast(p.ink, INK) ? PAPER : INK;
  return {
    "--p-stock": stock,
    "--p-bg": p.bg,
    "--p-ink": p.ink,
    "--p-hot": p.hot,
    "--p-hot-text": p.hotText,
  };
}
