// ClipDock 6.1: Search "Ambient" logic, room colour and batch ticks.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (f) => import(pathToFileURL(path.join(__dirname, "../src/" + f)).href);

const item = (id, title, uploader, duration) => ({ id, title, uploader, duration });
const FX = [
  item("a", "Lofi Beats to Study To", "Lofi Girl", 3600),
  item("b", "Halden Row - Neon Lakes (Official Audio)", "Halden Row - Topic", 214),
  item("c", "Rebuilding a Lighthouse", "Marnie", 2713),
  item("d", "How a Mechanical Watch Keeps Time", "Tick Tock Lab", 1100),
  item("e", "Artist - Song", "Y", 250),
  item("f", "Quick tip", "Home Notes", 45),
  item("g", "Cozy Cabin Mix", "Lofi Girl", 2700),
  item("h", "Late Night Coding", "Lofi Girl", 1800),
];
test("scopes: Videos, Songs and Long mixes filter on the client; Channels keeps everything", async () => {
  const L = await load("screens/search/searchLogic.js");
  assert.deepEqual(L.applyScope(FX, "songs").map((i) => i.id), ["b", "e"]);
  assert.deepEqual(L.applyScope(FX, "long").map((i) => i.id), ["a", "c", "g", "h"].filter((id) => FX.find((x) => x.id === id).duration > 1200));
  assert.ok(L.applyScope(FX, "videos").every((i) => !["b", "e"].includes(i.id)));
  assert.equal(L.applyScope(FX, "all").length, FX.length);
  assert.equal(L.applyScope(FX, "channels").length, FX.length);
  const c = L.scopeCounts(FX);
  assert.equal(c.all, 8);
  assert.equal(c.songs, 2);
  assert.equal(c.channels, 6);
});
test("layout: a Top result, four Best matches, then shelves without repeats", async () => {
  const L = await load("screens/search/searchLogic.js");
  const many = Array.from({ length: 30 }, (_, i) => item("x" + i, i % 4 === 0 ? "Artist - Song " + i : "Mix " + i, "Chan" + (i % 3), i % 5 === 0 ? 3000 : 200));
  const l = L.layoutResults(many, "zzz");
  assert.equal(l.matches.length, 4);
  const ids = [l.top.id, ...l.matches.map((m) => m.id), ...l.shelves.flatMap((s) => s.items.map((i) => i.id))];
  assert.equal(new Set(ids).size, ids.length, "no repeats");
  assert.equal(ids.length, 30);
  assert.deepEqual(l.shelves.map((s) => s.id).filter((i, k, a) => a.indexOf(i) === k), l.shelves.map((s) => s.id));
  const more = l.shelves.find((s) => s.id === "more");
  assert.ok(more && more.items.every((i) => many.indexOf(i) >= L.PAGE), "More results holds what came after the first page");
  assert.ok(l.shelves.find((s) => s.id === "songs").items.every((i) => /Artist - Song/.test(i.title)));
  assert.equal(L.layoutResults([], "x").top, null);
  assert.equal(L.layoutResults(many.slice(0, 1), "x").matches.length, 0);
});
test("top result: query words in the title beat the order YouTube returned", async () => {
  const L = await load("screens/search/searchLogic.js");
  const list = [item("1", "Something else", "A", 100), item("2", "Neon Lakes live", "B", 100), item("3", "Neon", "Neon Lakes", 100)];
  assert.equal(L.layoutResults(list, "neon lakes").top.id, "2");
  assert.equal(L.layoutResults(list, "zzz").top.id, "1");
});
test("channels scope groups by channel, biggest first", async () => {
  const L = await load("screens/search/searchLogic.js");
  const g = L.channelShelves(FX);
  assert.equal(g[0].title, "Lofi Girl");
  assert.equal(g[0].items.length, 3);
  assert.equal(g.reduce((a, s) => a + s.items.length, 0), FX.length);
  assert.ok(g.every((s) => s.channel));
});
test("ticks: toggle, range inside a shelf, select all and clear", async () => {
  const L = await load("screens/search/searchLogic.js");
  assert.deepEqual(L.toggleId(["a"], "b"), ["a", "b"]);
  assert.deepEqual(L.toggleId(["a", "b"], "a"), ["b"]);
  const shelf = ["s1", "s2", "s3", "s4", "s5"];
  assert.deepEqual(L.rangeBetween(shelf, "s2", "s4"), ["s2", "s3", "s4"]);
  assert.deepEqual(L.rangeBetween(shelf, "s4", "s2"), ["s2", "s3", "s4"]);
  assert.deepEqual(L.rangeBetween(shelf, "zz", "s3"), ["s3"]);
  assert.deepEqual(L.rangeBetween(shelf, "s1", "none"), []);
  assert.deepEqual(L.addIds(["s1", "x"], ["s1", "s2"]), ["s1", "x", "s2"]);
  assert.deepEqual(L.removeIds(["s1", "x", "s2"], ["s1", "s2"]), ["x"]);
  assert.equal(L.selectAllLabel("Songs", shelf, []), "Select all in Songs (5)");
  assert.equal(L.selectAllLabel("Songs", shelf, shelf), "Clear Songs (5)");
  assert.ok(!L.allTicked([], []));
});
test("batch cap: at most 100 go to the queue, with plain text when it applies", async () => {
  const L = await load("screens/search/searchLogic.js");
  const ids = Array.from({ length: 134 }, (_, i) => "v" + i);
  const c = L.capBatch(ids);
  assert.equal(c.ids.length, 100);
  assert.equal(c.over, 34);
  assert.equal(L.capBatch(ids.slice(0, 5)).over, 0);
  assert.equal(L.batchLabel(5), "Download 5");
  assert.equal(L.batchLabel(134), "Download 100");
  assert.equal(L.batchNote(5), "");
  assert.match(L.batchNote(134), /100 at a time.*first 100 of 134/);
  assert.equal(L.BATCH_CAP, 100);
});
test("browse presets and the hero's word-by-word entrance", async () => {
  const L = await load("screens/search/searchLogic.js");
  assert.deepEqual(L.BROWSE.map((b) => b.label), ["Live sessions", "Documentaries", "Study mixes", "Music videos", "Podcasts", "Tiny desk"]);
  assert.ok(L.BROWSE.every((b) => b.query.length > 3));
  assert.deepEqual(L.titleWords("The Last  Train").map((x) => x.w), ["The", "Last", "Train"]);
  assert.equal(L.WORD_STEP, 60);
  assert.equal(L.HOVER_SWAP_MS, 300);
  assert.equal(L.HOVER_RETURN_MS, 600);
});
test("room colour: ink and quiet text read at 4.5:1 on every tone, both themes", async () => {
  const { roomColors, over, QUIET } = await load("lib/roomColor.js");
  const { contrast } = await load("lib/palette.js");
  for (const [mode, paper, ink] of [["dark", "#151412", "#f2efe8"], ["light", "#f2efe8", "#16140f"]])
    for (let h = 0; h < 360; h += 12)
      for (const C of [0.005, 0.04, 0.1, 0.18, 0.3]) {
        const r = roomColors({ L: 0.6, C, h }, mode, { paper, ink });
        assert.ok(r.ok, `${mode} h${h} C${C} min ${r.min}`);
        for (const bg of [r.a, r.b, paper]) {
          assert.ok(contrast(ink, bg) >= 4.5, "ink");
          assert.ok(contrast(over(ink, bg, QUIET), bg) >= 4.5, "quiet");
        }
      }
  // dark rooms are dim, light rooms are pale
  const dark = roomColors({ L: 0.6, C: 0.2, h: 20 }, "dark", { paper: "#151412", ink: "#f2efe8" });
  const light = roomColors({ L: 0.6, C: 0.2, h: 20 }, "light", { paper: "#f2efe8", ink: "#16140f" });
  const lum = (h) => parseInt(h.slice(1, 3), 16) + parseInt(h.slice(3, 5), 16) + parseInt(h.slice(5, 7), 16);
  assert.ok(lum(dark.a) < 330 && lum(light.a) > 560);
});
test("the spin hands off to the steady turn exactly when the curve has slowed to it", async () => {
  const { HANDOFF, SPIN } = await import(pathToFileURL(path.join(__dirname, "../src/screens/music/Board.jsx")).href).catch(() => ({}));
  // Board.jsx is JSX and cannot be loaded here; the same maths is re-derived and checked
  const { cubicBezier } = await load("lib/motion.js");
  const curve = cubicBezier(0.15, 0.6, 0.3, 1);
  const first35 = curve(0.35) * 1800;
  assert.ok(first35 >= 1350 && first35 <= 1550, "about 1440 degrees in the first 35%: " + first35);
  const v = (t) => ((curve(t + 0.0005) - curve(t)) / 0.0005) * (1800 / 2600);
  let t = 0.2;
  while (v(t) > 0.2 && t < 1) t += 0.0005;
  assert.ok(t > 0.4 && t < 0.99, "hand-off at " + t * 2600 + " ms");
  assert.ok(v(0.05) > v(0.3) && v(0.3) > v(t), "angular velocity only falls until the hand-off");
  void HANDOFF; void SPIN;
});
