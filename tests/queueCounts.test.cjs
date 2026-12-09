const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = () => import(pathToFileURL(path.join(__dirname, "../src/lib/queueCounts.js")).href);
const now = Date.now();
const J = (id, status, extra = {}) => ({ id, status, createdAt: now, progress: 0, ...extra });

test("one selector: tab = downloading + waiting + attention, headings = rendered rows", async () => {
  const { queueGroups, queueLine } = await load();
  const jobs = [
    J("a", "running", { progress: 0.5 }), J("b", "running", { progress: 0.3 }), J("c", "paused"),
    J("d", "queued"), J("e", "queued"), J("f", "failed"), J("g", "completed"), J("h", "cancelled"),
  ];
  const g = queueGroups(jobs);
  assert.deepEqual(
    { ...g.counts },
    { attention: 1, downloading: 3, waiting: 2, done: 1, running: 2, tab: 6 },
  );
  assert.equal(g.counts.tab, g.downloading.length + g.waiting.length + g.attention.length);
  assert.ok(Math.abs(g.percent - 0.4) < 1e-9);
  assert.equal(queueLine(g.counts), "3 downloading, 2 waiting, 1 needs attention");
});

test("lingering finished cards count in Downloading and not in Done", async () => {
  const { queueGroups } = await load();
  const jobs = [J("a", "completed"), J("b", "completed")];
  const g = queueGroups(jobs, { linger: new Set(["a"]) });
  assert.equal(g.counts.downloading, 1);
  assert.equal(g.counts.done, 1);
});

test("Done counts only the rows rendered and only today's", async () => {
  const { queueGroups } = await load();
  const jobs = Array.from({ length: 9 }, (_, i) => J("c" + i, "completed", { createdAt: now - i }));
  jobs.push(J("old", "completed", { createdAt: now - 3 * 864e5 }));
  const g = queueGroups(jobs);
  assert.equal(g.done.length, 9);
  assert.equal(g.counts.done, 6);
});

test("empty queue", async () => {
  const { queueGroups, queueLine } = await load();
  const g = queueGroups([]);
  assert.equal(g.counts.tab, 0);
  assert.equal(g.percent, 0);
  assert.equal(queueLine(g.counts), "");
});
