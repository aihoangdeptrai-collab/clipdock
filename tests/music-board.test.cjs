// ClipDock 6.1: the scattered Music board and its helpers.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (f) => import(pathToFileURL(path.join(__dirname, "../src/" + f)).href);

test("tile side follows song count, clamped to 112..220 px", async () => {
  const { tileSide } = await load("screens/music/musicLogic.js");
  assert.equal(tileSide(0), 112);
  assert.equal(tileSide(12), 119);
  assert.equal(tileSide(73), Math.round(96 + 6.5 * Math.sqrt(73)));
  assert.equal(tileSide(100000), 220);
  assert.ok(tileSide(30) < tileSide(200));
  assert.ok(tileSide(undefined) >= 112 && tileSide(undefined) <= 220);
});
test("scatter: deterministic, inside the board, rotation 1.2..5 degrees, gaps of 48 px or more", async () => {
  const { scatterLayout, tileSide, minTileGap } = await load("screens/music/musicLogic.js");
  for (const [n, width, height] of [[45, 1224, 700], [45, 860, 500], [26, 1000, 620], [8, 1224, 700], [3, 1224, 700], [1, 900, 600], [2, 420, 600]]) {
    const sides = Array.from({ length: n }, (_, i) => tileSide(8 + ((i * 37) % 160)));
    const a = scatterLayout({ width, height, sides, seed: "k" + n }), b = scatterLayout({ width, height, sides, seed: "k" + n });
    assert.deepEqual(a, b, "same input, same board");
    if (n > 3) assert.notDeepEqual(a.tiles, scatterLayout({ width, height, sides, seed: "other" }).tiles);
    assert.equal(a.tiles.length, n);
    for (const t of a.tiles) {
      assert.ok(t.x >= 0 && t.x + t.side <= width + 0.5, `x ${JSON.stringify([n, width, t])}`);
      assert.ok(t.y >= 0 && t.y + t.side <= a.height, "y");
      assert.ok(Math.abs(t.rot) >= 1.2 && Math.abs(t.rot) <= 5, "rot " + t.rot);
      assert.ok([1, -1].includes(t.dir));
    }
    if (n > 1) assert.ok(minTileGap(a.tiles) >= 48, `gap ${minTileGap(a.tiles)} for ${n} at ${width}`);
  }
});
test("scatter: a short board spreads out, a long one scrolls, reduced motion removes the tilt", async () => {
  const { scatterLayout, tileSide } = await load("screens/music/musicLogic.js");
  const sides = (n) => Array.from({ length: n }, (_, i) => tileSide(30 + i));
  const few = scatterLayout({ width: 1200, height: 800, sides: sides(3), seed: "s" });
  const many = scatterLayout({ width: 1200, height: 800, sides: sides(45), seed: "s" });
  assert.equal(few.height, 800, "fits: no scrolling");
  assert.ok(many.height > 800, "does not fit: it scrolls instead of cramming");
  assert.ok(Math.max(...few.tiles.map((t) => t.y)) > 100, "a few tiles are not pushed into one corner");
  assert.ok(scatterLayout({ width: 1200, height: 800, sides: sides(10), seed: "s", reduced: true }).tiles.every((t) => t.rot === 0));
});
test("the disc and its caption flip to the left when the right has no room, growth included", async () => {
  const { reveal, TEXT_MIN, TEXT_MAX, HOT_SCALE, EDGE } = await load("screens/music/musicLogic.js");
  assert.equal(reveal(60, 160, 1200).dir, 1);
  const flipped = reveal(1000, 160, 1200);
  assert.equal(flipped.dir, -1);
  assert.ok(flipped.room >= TEXT_MIN);
  // whatever the position, the grown caption and disc stay inside the board
  for (const width of [420, 640, 900, 1280])
    for (const side of [112, 150, 220])
      for (let x = 52; x + side <= width - 52; x += 37) {
        const r = reveal(x, side, width), c = side / 2;
        const g = (rel) => x + c + (rel - c) * HOT_SCALE;
        assert.ok(r.tw <= TEXT_MAX + 0.5);
        const lo = g(r.left), hi = g(r.left + r.tw);
        if (r.room >= 88) assert.ok(lo >= EDGE - 1 && hi <= width - EDGE + 1, `caption ${JSON.stringify([width, side, x, r.dir, lo, hi])}`);
      }
});
test("caption tones: the cover's tones if they read on the board, else the board's ink", async () => {
  const { boardTone } = await load("screens/music/musicLogic.js");
  const { coverTheme, oklchToRgb } = await load("lib/coverTheme.js");
  const { contrast } = await load("lib/palette.js");
  for (const [paper, ink, mode] of [["#151412", "#f2efe8", "dark"], ["#f2efe8", "#16140f", "light"]])
    for (let h = 0; h < 360; h += 20) {
      const theme = coverTheme([{ rgb: oklchToRgb(0.6, 0.15, h), n: 10 }], mode);
      const t = boardTone(theme, paper, ink);
      assert.ok(contrast(t.title, paper) >= 4.5 && contrast(t.text, paper) >= 4.5, `${mode} h${h}`);
    }
  assert.equal(boardTone({ title: "#222222", text: "#333333" }, "#151412", "#f2efe8").title, "#f2efe8");
});
test("duration text and source states for Auto-find", async () => {
  const m = await load("screens/music/musicLogic.js");
  assert.equal(m.timeText(4 * 3600 + 12 * 60), "4 h 12 m");
  assert.equal(m.timeText(5 * 3600 + 5 * 60), "5 h 05 m");
  assert.equal(m.timeText(42 * 60), "42 m");
  assert.equal(m.totalTime([{ duration: 3600 }, { duration: 1800 }]), "1 h 30 m");
  const base = { approved: {}, matches: {}, failed: new Map() };
  assert.equal(m.sourceState({ ...base, id: 1, active: new Set([1]) }), "Finding…");
  assert.equal(m.sourceState({ ...base, id: 1, approved: { 1: "a" }, auto: { 1: true } }), "Auto ✓");
  assert.equal(m.sourceState({ ...base, id: 1, approved: { 1: "a" } }), "Approved ✓");
  assert.equal(m.sourceState({ ...base, id: 1, matches: { 1: [{}] } }), "Needs review");
  assert.equal(m.sourceState({ ...base, id: 1, matches: { 1: [] } }), "No match");
  assert.equal(m.sourceState({ ...base, id: 1 }), "—");
  assert.equal(m.approvedSource(1, { 1: "a" }, { 1: [{ item: { id: "a" }, source: "YouTube Music" }] }), "YouTube Music");
  const tracks = [1, 2, 3, 4].map((index) => ({ index, unavailable: index === 4 || undefined }));
  assert.deepEqual(m.autoPending(tracks, [1, 2, 3, 4], { 1: "a" }, { 2: [] }), [2, 3]);
});
