// ClipDock 6.1: the playlist view's whole palette comes from the cover and every pair passes.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (f) => import(pathToFileURL(path.join(__dirname, "../src/lib/" + f)).href);

test("12 hues x light/dark x low/high chroma: text 4.5:1, muted and UI 3:1, on both washes", async () => {
  const { coverTheme, oklchToRgb } = await load("coverTheme.js");
  const { contrast } = await load("palette.js");
  let n = 0;
  for (const mode of ["dark", "light"])
    for (let h = 0; h < 360; h += 30)
      for (const C of [0.04, 0.3])
        for (const L of [0.35, 0.8]) {
          const t = coverTheme([{ rgb: oklchToRgb(L, C, h), n: 10 }], mode);
          assert.equal(t.neutral, false);
          for (const k of ["title", "text", "accentText", "warn", "cool"]) for (const w of ["washA", "washB"]) assert.ok(contrast(t[k], t[w]) >= 4.5, `${mode} h${h} C${C} ${k}/${w} ${contrast(t[k], t[w])}`);
          for (const k of ["muted", "accent"]) for (const w of ["washA", "washB"]) assert.ok(contrast(t[k], t[w]) >= 3, `${mode} h${h} ${k}/${w}`);
          assert.ok(contrast(t.accentInk, t.accent) >= 4.5, "on-accent text");
          for (const p of t.pairs) assert.ok(p.ratio >= p.min, `${mode} h${h} ${p.name} ${p.ratio}`);
          n++;
        }
  assert.equal(n, 96);
});
test("every tone has the cover's hue, and the semantic hues lean toward it", async () => {
  const { coverTheme, oklchToRgb, rgbToOklch } = await load("coverTheme.js");
  const hue = (hex) => rgbToOklch([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))).h;
  const near = (a, b, tol) => Math.abs(((a - b + 540) % 360) - 180) <= tol;
  const t = coverTheme([{ rgb: oklchToRgb(0.5, 0.15, 150), n: 10 }], "dark");
  for (const k of ["title", "text", "accent"]) assert.ok(near(hue(t[k]), 150, 20), `${k} ${hue(t[k])}`);
  assert.ok(near(hue(t.warn), 62 + (150 - 62) * 0.25, 20));
  assert.ok(near(hue(t.cool), 250 - (250 - 150) * 0.25, 20));
  assert.ok(t.vars["--wash-tint"].includes(t.accent) && t.vars["--wash-muted"] === t.muted);
});
test("near-grey covers fall back to neutral tokens that also pass", async () => {
  const { coverTheme, NEUTRAL } = await load("coverTheme.js");
  const { contrast } = await load("palette.js");
  for (const mode of ["dark", "light"]) {
    const t = coverTheme([{ rgb: [120, 120, 120], n: 5 }], mode);
    assert.equal(t.neutral, true);
    assert.equal(t.title, NEUTRAL[mode].title);
    for (const p of t.pairs) assert.ok(p.ratio >= p.min, `${mode} ${p.name} ${p.ratio}`);
  }
});
