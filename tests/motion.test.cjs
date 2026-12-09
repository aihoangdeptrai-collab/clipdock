const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = (f) => import(pathToFileURL(path.join(__dirname, "../src/lib/" + f)).href);

test("tokens match the 5.1 brief", async () => {
  const m = await load("motion.js");
  assert.deepEqual(m.DUR, { fast: 120, base: 200, slow: 320 });
  assert.deepEqual(m.SPRING.snappy, { stiffness: 420, damping: 32 });
  assert.deepEqual(m.SPRING.gentle, { stiffness: 220, damping: 24 });
  assert.deepEqual(m.SPRING.bouncy, { stiffness: 300, damping: 16 });
  assert.equal(m.EASE.out, "cubic-bezier(.2,.8,.2,1)");
  assert.equal(m.EASE.in, "cubic-bezier(.4,0,1,1)");
});

test("tween maths: endpoints, monotonic ease-out, clamps", async () => {
  const m = await load("motion.js");
  assert.equal(m.tweenValue(0, 100, 0, 200), 0);
  assert.equal(m.tweenValue(0, 100, 200, 200), 100);
  assert.equal(m.tweenValue(0, 100, 999, 200), 100);
  let last = -1;
  for (let t = 0; t <= 200; t += 10) {
    const v = m.tweenValue(0, 100, t, 200);
    assert.ok(v >= last, "monotonic");
    last = v;
  }
  assert.ok(m.tweenValue(0, 100, 50, 200) > 25, "ease-out is ahead of linear early on");
  assert.equal(m.tweenValue(10, 10, 50, 200), 10);
  assert.equal(m.tweenValue(0, 5, 10, 0), 5);
  assert.ok(Math.abs(m.easeOut(0.5) - m.cubicBezier(0.2, 0.8, 0.2, 1)(0.5)) < 1e-9);
  assert.equal(m.easeIn(0), 0);
  assert.equal(m.easeIn(1), 1);
  assert.ok(m.easeIn(0.5) < 0.5, "ease-in is behind linear");
});

test("stagger is 25 ms per row and capped at 10 rows", async () => {
  const m = await load("motion.js");
  assert.equal(m.staggerDelay(0), 0);
  assert.equal(m.staggerDelay(1), 25);
  assert.equal(m.staggerDelay(9), 225);
  assert.equal(m.staggerDelay(10), 225);
  assert.equal(m.staggerDelay(99), 225);
  assert.equal(m.staggerDelay(3, 40, 5), 120);
});

test("reduced motion switch: setting or system, and durations collapse to 120 ms", async () => {
  const m = await load("motion.js");
  assert.equal(m.reducedMotion(false, false), false);
  assert.equal(m.reducedMotion(true, false), true);
  assert.equal(m.reducedMotion(false, true), true);
  assert.equal(m.reducedMotion(undefined, undefined), false);
  assert.equal(m.motionDuration(320, true), 120);
  assert.equal(m.motionDuration(80, true), 80);
  assert.equal(m.motionDuration(320, false), 320);
  assert.equal(m.isReduced(), false, "no DOM in node means not reduced");
});

test("typed text: 12 ms per character, 400 ms at most", async () => {
  const m = await load("motion.js");
  assert.equal(m.typedLength(0, 10), 0);
  assert.equal(m.typedLength(60, 10), 5);
  assert.equal(m.typedLength(120, 10), 10);
  assert.equal(m.typedLength(1000, 10), 10);
  assert.equal(m.typedLength(200, 100), 50, "100 chars finish in 400 ms, not 1200");
  assert.equal(m.typedLength(400, 100), 100);
  assert.equal(m.typedLength(5, 0), 0);
});

test("progress bar eases faster over the final 5%", async () => {
  const m = await load("motion.js");
  assert.equal(m.barStyle(0.5).duration, 200);
  assert.equal(m.barStyle(0.949).duration, 200);
  assert.equal(m.barStyle(0.95).duration, 120);
  assert.equal(m.barStyle(1).easing, m.EASE.in);
  assert.equal(m.barStyle(2).scale, 1);
  assert.equal(m.barStyle(-1).scale, 0);
});

test("tab order gives the slide direction", async () => {
  const m = await load("motion.js");
  const order = ["search", "queue", "library", "spotify", "settings"];
  assert.equal(m.directionOf(order, "search", "library"), 1);
  assert.equal(m.directionOf(order, "settings", "queue"), -1);
  assert.equal(m.directionOf(order, "queue", "queue"), 0);
});

test("spring easing starts at 0, ends at 1, and the bouncy one overshoots", async () => {
  const m = await load("motion.js");
  for (const [name, s] of Object.entries(m.SPRING)) {
    const e = m.springEasing(s);
    assert.match(e.easing, /^linear\(0, /);
    assert.match(e.easing, /, 1\)$/);
    assert.ok(e.duration > 100 && e.duration <= 1200, name);
  }
  const peak = (s) => Math.max(...m.springEasing(s).easing.slice(7, -1).split(",").map(Number));
  assert.ok(peak(m.SPRING.bouncy) > 1.05, "bouncy overshoots");
  assert.ok(peak(m.SPRING.snappy) < 1.02, "snappy barely overshoots");
});

test("justified rows share one height and fill the width", async () => {
  const { justify } = await load("layout.js");
  const ratios = [0.8, 1.25, 1, 0.9, 1, 1.25, 0.8, 1, 1, 0.9];
  const rows = justify(ratios, 1200, { target: 210, gap: 28 });
  assert.equal(rows.flatMap((r) => r.items).length, ratios.length);
  rows.slice(0, -1).forEach((r) => {
    const w = r.items.reduce((t, i) => t + i.w, 0) + 28 * (r.items.length - 1);
    assert.ok(Math.abs(w - 1200) < 0.5, "full rows fill the width");
    assert.ok(r.items.every((i) => i.h === r.h), "uniform height");
  });
  const last = rows.at(-1);
  assert.ok(last.h <= 210 + 1e-9, "the last row is never stretched");
  assert.deepEqual(justify([], 800), []);
});
