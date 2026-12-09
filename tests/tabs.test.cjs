const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = () => import(pathToFileURL(path.join(__dirname, "../src/lib/tabs.js")).href);
const seg = (p) => Object.fromEntries(p.segments.map((s) => [s.id, s]));

test("phases come from real signals only", async () => {
  const { derivePhases } = await load();
  let p = derivePhases({ status: "running", message: "Checking source quality…", progress: 0 });
  assert.equal(p.current, "check");
  assert.equal(seg(p).check.fill, null); // no percent: indeterminate
  assert.equal(seg(p).transfer.state, "idle");
  p = derivePhases({ status: "running", message: "Downloading selected source…", progress: 0.37, log: "[download] 37%" });
  assert.equal(p.current, "transfer");
  assert.equal(seg(p).check.state, "done");
  assert.equal(seg(p).transfer.fill, 0.37);
  assert.equal(p.percent, 37);
  p = derivePhases({ status: "running", message: "Downloading selected source…", progress: 0 });
  assert.equal(seg(p).transfer.fill, null); // percent not known yet
  p = derivePhases({ status: "running", message: "Downloading selected source…", progress: 1, log: '[Merger] Merging formats into "x.mkv"' });
  assert.equal(p.current, "assembly");
  assert.equal(seg(p).transfer.state, "done");
  p = derivePhases({ status: "running", message: "Checking saved quality…", progress: 1 });
  assert.equal(p.current, "verify");
  assert.equal(seg(p).assembly.state, "skipped"); // no merge signal: not filled
  assert.equal(seg(p).assembly.fill, 0);
  p = derivePhases({ status: "completed", progress: 1, log: "[Merger] Merging formats" });
  assert.equal(p.current, "saved");
  assert.ok(p.segments.every((s) => s.fill === 1));
  assert.equal(seg(derivePhases({ status: "completed", progress: 1 })).assembly.state, "skipped");
});

test("unknown or missing signals show a named Working state, never a guessed phase", async () => {
  const { derivePhases } = await load();
  for (const j of [{ status: "running" }, { status: "running", message: "Recovering locked file…", progress: 0.9 }, { status: "running", message: "" }]) {
    const p = derivePhases(j);
    assert.equal(p.current, "working");
    assert.equal(p.label, "Working…");
    assert.equal(p.indeterminate, true);
    assert.ok(p.segments.every((s) => s.state === "idle" && s.fill === 0));
  }
  assert.equal(derivePhases({ status: "queued" }).label, "Waiting");
});

test("paused and waiting-to-retry freeze at the last real percent", async () => {
  const { derivePhases } = await load();
  let p = derivePhases({ status: "paused", progress: 0.35, message: "Paused · partial files kept" });
  assert.deepEqual([p.frozen, p.label, p.percent], [true, "Paused", 35]);
  p = derivePhases({ status: "running", progress: 0.22, retry: { at: 1 }, message: "Retrying in 23 s" });
  assert.deepEqual([p.frozen, p.label, p.indeterminate], [true, "Waiting to retry", false]);
  p = derivePhases({ status: "paused", progress: 0 });
  assert.equal(p.indeterminate, false);
});

test("attention placement: failures x width", async () => {
  const { attentionPlacement: a } = await load();
  assert.equal(a(0, 1400), "none");
  assert.equal(a(1, 900), "above");
  assert.equal(a(2, 1279), "above");
  assert.equal(a(1, 1280), "side");
  assert.equal(a(2, 1600), "side");
  assert.equal(a(3, 900), "side");
});

test("Change settings only for settings-shaped errors", async () => {
  const { needsSettings: n } = await load();
  for (const c of ["PATH", "FORMAT", "COOKIE_DPAPI", "COOKIE_FILE", "AGE_LOGIN"]) assert.equal(n(c), true, c);
  for (const c of ["HTTP_403", "FILE_LOCK", "NETWORK", "DISK_FULL", undefined, ""]) assert.equal(n(c), false, String(c));
});

test("library: saved files only; cancelled and failed are history", async () => {
  const { partitionLibrary } = await load();
  const J = (id, status, createdAt) => ({ id, status, createdAt });
  const { saved, history } = partitionLibrary([J("a", "completed", 1), J("b", "cancelled", 5), J("c", "failed", 3), J("d", "completed", 9), J("e", "running", 2), J("f", "queued", 2)]);
  assert.deepEqual(saved.map((j) => j.id), ["d", "a"]);
  assert.deepEqual(history.map((j) => j.id), ["b", "c"]);
});

test("sort FLIP threshold is 60 visible items", async () => {
  const { shouldFlipSort: f, SORT_FLIP_MAX } = await load();
  assert.equal(SORT_FLIP_MAX, 60);
  assert.equal(f(1), true);
  assert.equal(f(60), true);
  assert.equal(f(61), false);
  assert.equal(f(0), false);
});

test("specimen filename follows the template, overrides and custom name", async () => {
  const { exampleName, qualityExample } = await load();
  const o = { kind: "video", videoTemplate: "{title} [{id}]", audioTemplate: "{artist} - {title}", customName: "", titleOverride: "", artistOverride: "", albumOverride: "" };
  const item = { id: "a1", title: "Slow Morning Light", uploader: "Halden Row" };
  assert.equal(exampleName(o, item), "Slow Morning Light [a1]");
  assert.equal(exampleName(o, undefined), "Video title [video-id]");
  assert.equal(exampleName({ ...o, kind: "audio" }, { ...item, artist: "Halden" }), "Halden - Slow Morning Light");
  assert.equal(exampleName({ ...o, titleOverride: "T" }, item), "T [a1]");
  assert.equal(exampleName({ ...o, customName: "mine" }, item), "mine");
  assert.equal(exampleName({ ...o, videoTemplate: "{channel}/{index}" }, item), "Halden Row/001");
  assert.equal(qualityExample({ kind: "video", resolution: 1080 }), "1080p · exact · no lower fallback");
  assert.equal(qualityExample({ kind: "video", resolution: 0 }), "Best available · uncapped");
  assert.equal(qualityExample({ kind: "audio", audioFormat: "mp3", bitrate: "320" }), "MP3 · 320 kbps");
});

test("health in one line; a small clock offset is not shown", async () => {
  const { healthSummary: h, queueSummary } = await load();
  assert.equal(h({ tools: {}, network: { skewMs: 41000 }, warnings: [{ code: "CLOCK", message: "Clock off" }], blocking: [] }).text, "All tools ready");
  const s = h({ network: { skewMs: 0 }, warnings: [{ code: "DISK", message: "Disk space low — free 2 GB." }], blocking: [] });
  assert.equal(s.text, "1 problem: Disk space low — free 2 GB");
  assert.equal(h({ network: { skewMs: 9e5 }, warnings: [{ code: "CLOCK", message: "Clock off" }], blocking: [{ code: "B", message: "ffmpeg missing." }] }).count, 2);
  assert.equal(queueSummary({ downloading: 2, waiting: 4, attention: 1 }), "2 downloading · 4 waiting · 1 needs attention");
  assert.equal(queueSummary({ downloading: 0, waiting: 0, attention: 3 }), "3 need attention");
});
