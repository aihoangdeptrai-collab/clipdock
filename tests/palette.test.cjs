const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "../src/lib/palette.js")).href);

test("contrast follows WCAG for black and white", async () => {
  const p = await load();
  assert.ok(Math.abs(p.contrast("#000000", "#ffffff") - 21) < 0.01);
  assert.ok(Math.abs(p.contrast("#777777", "#777777") - 1) < 0.001);
});

test("tuneHot always yields text with at least 4.5:1 contrast", async () => {
  const p = await load();
  for (let r = 0; r < 256; r += 51)
    for (let g = 0; g < 256; g += 51)
      for (let b = 0; b < 256; b += 51) {
        const { hot, text } = p.tuneHot([r, g, b]);
        assert.ok(p.contrast(text, hot) >= 4.5, `${hot} with ${text}`);
        assert.ok([p.PAPER, p.INK].includes(text));
      }
});

test("mid-tone colours are nudged until they pass", async () => {
  const p = await load();
  const before = "#808080";
  const { hot, text } = p.tuneHot(before);
  assert.ok(p.contrast(text, hot) >= 4.5);
});

test("k-means finds the main colour clusters", async () => {
  const p = await load();
  const px = [];
  for (let i = 0; i < 300; i++) px.push([200, 40, 30]);
  for (let i = 0; i < 100; i++) px.push([20, 20, 30]);
  for (let i = 0; i < 80; i++) px.push([240, 220, 180]);
  const picked = p.pickColors(p.kmeans(px, 4));
  assert.ok(picked.dominant[0] > 180 && picked.dominant[1] < 60);
  assert.ok(p.luminance(picked.dark) < 0.02);
  const pal = p.buildPalette(picked);
  assert.ok(p.contrast(pal.hotText, pal.hot) >= 4.5);
  assert.ok(p.contrast(pal.ink, pal.bg) >= 4.5);
});

test("buildPalette keeps text readable for greyscale thumbnails", async () => {
  const p = await load();
  const pal = p.buildPalette({ dominant: [120, 120, 120], vivid: [125, 125, 125], dark: [110, 110, 110] });
  assert.ok(p.contrast(pal.ink, pal.bg) >= 4.5);
  assert.ok(p.contrast(pal.hotText, pal.hot) >= 4.5);
});

test("fallback palettes are deterministic, varied and readable", async () => {
  const p = await load();
  assert.equal(p.FALLBACKS.length, 8);
  assert.deepEqual(p.fallbackPalette("abc"), p.fallbackPalette("abc"));
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const pal = p.fallbackPalette("id-" + i);
    seen.add(pal.bg);
    assert.ok(p.contrast(pal.ink, pal.bg) >= 4.5, pal.bg);
    assert.ok(p.contrast(pal.hotText, pal.hot) >= 4.5, pal.hot);
  }
  assert.equal(seen.size, 8);
});
