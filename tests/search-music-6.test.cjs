const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (f) => import(pathToFileURL(path.join(__dirname, "../src/" + f)).href);

test("cover theme: every sampled colour gives 4.5:1 text, both themes", async () => {
  const { coverTheme } = await load("lib/coverTheme.js");
  let min = 99;
  for (const mode of ["dark", "light"])
    for (let h = 0; h < 360; h += 15)
      for (let L = 0.15; L < 0.96; L += 0.2)
        for (const C of [0.02, 0.05, 0.1, 0.18, 0.3]) {
          const { oklchToRgb } = await load("lib/coverTheme.js");
          const rgb = oklchToRgb(L, C, h);
          const t = coverTheme([{ rgb, n: 10 }], mode);
          min = Math.min(min, t.minContrast);
          assert.ok(t.minContrast >= 4.5, `${mode} h${h} L${L} C${C}: ${t.minContrast}`);
        }
  assert.ok(min >= 4.5);
});
test("cover theme: near-grey falls back to neutral tokens, passes contrast", async () => {
  const { coverTheme } = await load("lib/coverTheme.js");
  for (const rgb of [[128, 128, 128], [250, 250, 250], [8, 8, 8]])
    for (const mode of ["dark", "light"]) {
      const t = coverTheme([{ rgb, n: 5 }], mode);
      assert.equal(t.neutral, true);
      assert.ok(t.minContrast >= 4.5, mode + " " + t.minContrast);
    }
});
test("pickCharacter prefers the highest chroma among dominant clusters", async () => {
  const { pickCharacter } = await load("lib/coverTheme.js");
  const p = pickCharacter([{ rgb: [120, 120, 120], n: 60 }, { rgb: [220, 30, 30], n: 30 }, { rgb: [10, 200, 10], n: 2 }]);
  assert.ok(p.h < 40 || p.h > 340);
});

const mkItems = (n) => Array.from({ length: n }, (_, i) => ({ id: "v" + i, title: "T" + i, uploader: ["A", "A", "A", "B", "B", "C", "D", "E", "F", "G"][i % 10] + (i % 7 === 0 ? "" : ""), duration: [120, 300, 900, 1500, 3000, 200][i % 6] }));
test("clusters: top 4 channels plus Others", async () => {
  const { groupClusters } = await load("screens/search/clusterLayout.js");
  const g = groupClusters(mkItems(32));
  assert.equal(g.length, 5);
  assert.equal(g[4].other, true);
  assert.equal(g.reduce((a, c) => a + c.items.length, 0), 32);
  assert.ok(g[0].items.length >= g[1].items.length);
  assert.equal(groupClusters(mkItems(3)).length, 1);
});
test("layout: deterministic, inside the table, overlap at most 15%", async () => {
  const L = await load("screens/search/clusterLayout.js");
  for (const [n, w, h] of [[32, 1224, 480], [32, 880, 480], [11, 1224, 480], [20, 1000, 420], [1, 800, 400]]) {
    const cl = L.groupClusters(mkItems(n));
    const a = L.layoutTable(cl, { w, h, seed: "q" }), b = L.layoutTable(cl, { w, h, seed: "q" }), c = L.layoutTable(cl, { w, h, seed: "other" });
    assert.deepEqual(a, b);
    if (n > 3) assert.notDeepEqual(a.photos, c.photos);
    assert.equal(Object.keys(a.photos).length, n);
    for (const p of Object.values(a.photos)) { assert.ok(p.x >= -1 && p.y >= -1 && p.x + p.w <= w + 1 && p.y + p.h <= h + 1, JSON.stringify([n, w, h, p])); assert.ok(Math.abs(p.rot) <= 5); }
    assert.ok(L.maxOverlap(a.photos) <= 0.15, "overlap " + L.maxOverlap(a.photos));
  }
});
test("size steps by duration", async () => {
  const { sizeStep } = await load("screens/search/clusterLayout.js");
  assert.deepEqual([100, 239, 240, 1200, 1201, 5000].map(sizeStep), [0, 0, 1, 1, 2, 2]);
});
test("URL detection", async () => {
  const { isUrl } = await load("screens/search/clusterLayout.js");
  assert.ok(isUrl("https://www.youtube.com/watch?v=abc") && isUrl(" youtu.be/abc ") && isUrl("https://example.com/x"));
  assert.ok(!isUrl("lofi hip hop") && !isUrl("how to https fix"));
});
test("chip filters", async () => {
  const { applyFilter, isSong } = await load("screens/search/clusterLayout.js");
  const items = [
    { id: "1", title: "Halden Row - Neon Lakes (Official Audio)", uploader: "Halden Row - Topic", duration: 214 },
    { id: "2", title: "Full Documentary", uploader: "Rail", duration: 3304 },
    { id: "3", title: "Quick tip", uploader: "X", duration: 90 },
    { id: "4", title: "Artist - Song", uploader: "Y", duration: 250 },
    { id: "5", title: "Exactly twenty", uploader: "Y", duration: 1200 },
  ];
  assert.deepEqual(applyFilter(items, "songs").map((i) => i.id), ["1", "4"]);
  assert.deepEqual(applyFilter(items, "videos").map((i) => i.id), ["2", "3", "5"]);
  assert.deepEqual(applyFilter(items, "long").map((i) => i.id), ["2"]);
  assert.deepEqual(applyFilter(items, "short").map((i) => i.id), ["1", "3"]);
  assert.equal(applyFilter(items, "all").length, 5);
  assert.ok(isSong(items[0]));
});
test("recent searches: dedupe, max 20, removal", async () => {
  const { addRecent, removeRecent } = await load("screens/search/clusterLayout.js");
  let l = [];
  for (let i = 0; i < 25; i++) l = addRecent(l, "q" + i);
  assert.equal(l.length, 20);
  assert.equal(l[0], "q24");
  l = addRecent(l, "Q10");
  assert.equal(l[0], "Q10");
  assert.equal(l.filter((x) => x.toLowerCase() === "q10").length, 1);
  assert.ok(!removeRecent(l, "Q10").includes("Q10"));
  assert.equal(addRecent(l, "   ").length, 20);
});
test("hover preview has a single owner", async () => {
  const { createPreviewOwner } = await load("screens/search/clusterLayout.js");
  const o = createPreviewOwner();
  assert.equal(o.claim("a"), null);
  assert.equal(o.claim("b"), "a");
  assert.ok(o.isOwner("b") && !o.isOwner("a"));
  o.release("a");
  assert.equal(o.owner, "b");
  o.release("b");
  assert.equal(o.owner, null);
});
test("crate stacking: at most 12 plus +N", async () => {
  const { crateStack } = await load("screens/music/musicLogic.js");
  assert.deepEqual(crateStack([1, 2, 3]), { shown: [1, 2, 3], more: 0 });
  const s = crateStack(Array.from({ length: 30 }, (_, i) => i));
  assert.equal(s.shown.length, 12);
  assert.equal(s.more, 18);
});

test("suggestions: local only, prefix first, at most 7, no repeat of the query", async () => {
  const { suggest } = await load("screens/search/clusterLayout.js");
  const src = { recents: ["lofi hip hop", "halden row"], titles: ["Lofi Beats to Study To", "Slow lofi mix", "Unrelated"], channels: ["Lofi Girl"], library: ["Lofi Sunday.mkv"] };
  const s = suggest("lofi", src);
  assert.deepEqual(s.map((x) => x.text), ["lofi hip hop", "Lofi Girl", "Lofi Beats to Study To", "Lofi Sunday.mkv", "Slow lofi mix"]);
  assert.ok(s[0].prefix && !s[4].prefix);
  assert.deepEqual(suggest("lofi hip hop", src).map((x) => x.text), []);
  assert.deepEqual(suggest("", src), []);
  assert.deepEqual(suggest("https://youtube.com/watch?v=x", { recents: ["https://youtube.com/watch?v=xyz"] }), []);
  assert.equal(suggest("a", { recents: Array.from({ length: 20 }, (_, i) => "a" + i) }).length, 7);
});
