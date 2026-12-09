const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = () => import(pathToFileURL(path.join(__dirname, "../src/screens/music/musicLogic.js")).href);

test("bulk-select label respects the backend cap", async () => {
  const m = await load();
  assert.equal(m.bulkLabel(73), "Select all 73");
  assert.equal(m.bulkLabel(100), "Select all 100");
  assert.equal(m.bulkLabel(140), "Select all 140");
  assert.equal(m.bulkLabel(10001), "Select first 10000");
});

test("action bar state machine", async () => {
  const { actionBarState: a } = await load();
  assert.equal(a({ selected: [], approved: {}, queued: null }).kind, "none");
  assert.deepEqual(a({ selected: [1, 2, 3], approved: { 1: "x" }, queued: null }), { kind: "needs-review", missing: 2 });
  assert.deepEqual(a({ selected: [1, 2], approved: { 1: "x", 2: "y" }, queued: null }), { kind: "ready", count: 2 });
  assert.equal(a({ selected: [1], approved: { 1: "x" }, queued: { added: 3, duplicates: 0 } }).kind, "queued");
  assert.equal(a({ selected: [1], approved: { 1: "x" }, queued: { added: 1, duplicates: 2 } }).kind, "duplicate");
});

test("stale-token guard ignores old or mismatched answers", async () => {
  const { createTokenGuard } = await load();
  const g = createTokenGuard();
  const a = g.issue("A");
  assert.equal(g.isCurrent(a, "A"), true);
  const b = g.issue("B");
  assert.equal(g.isCurrent(a, "A"), false);
  assert.equal(g.isCurrent(b, "A"), false);
  assert.equal(g.isCurrent(b, "B"), true);
  g.invalidate();
  assert.equal(g.isCurrent(b, "B"), false);
});

test("duplicate playlist names stay separate by ID", async () => {
  const m = await load();
  const lists = [{ id: "p1", title: "Drives" }, { id: "p2", title: "Drives" }];
  assert.deepEqual(m.groupCollections(lists).map((r) => r.key), ["p1", "p2"]);
  assert.equal(m.resolveActiveID(lists, "Drives", "p2"), "p2");
});

test("next song to review follows list order", async () => {
  const m = await load();
  const tracks = [1, 2, 3, 4].map((index) => ({ index }));
  assert.equal(m.nextToReview(tracks, [2, 3, 4], { 2: "x" }), 3);
  assert.equal(m.nextToReview(tracks, [2, 3, 4], { 2: "x", 3: "y", 4: "z" }), null);
});
