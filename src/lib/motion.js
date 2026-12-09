// ClipDock 5.1 motion system: tokens, pure helpers and small hooks. Everything animated here uses
// transform, opacity or clip-path only, and every entry point honours reduced motion.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export const DUR = { fast: 120, base: 200, slow: 320 };
export const SPRING = {
  snappy: { stiffness: 420, damping: 32 },
  gentle: { stiffness: 220, damping: 24 },
  bouncy: { stiffness: 300, damping: 16 },
};
export const EASE = { out: "cubic-bezier(.2,.8,.2,1)", in: "cubic-bezier(.4,0,1,1)" };

/* ---------- pure maths (unit-tested) ---------- */
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const lerp = (a, b, t) => a + (b - a) * t;

export function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t;
  const Y = (t) => ((ay * t + by) * t + cy) * t;
  const dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = X(t) - x, d = dX(t);
      if (Math.abs(e) < 1e-6) return Y(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 24; i++) {
      const e = X(t) - x;
      if (Math.abs(e) < 1e-6) break;
      if (e > 0) hi = t; else lo = t;
      t = (lo + hi) / 2;
    }
    return Y(t);
  };
}
export const easeOut = cubicBezier(0.2, 0.8, 0.2, 1);
export const easeIn = cubicBezier(0.4, 0, 1, 1);

// value of a tween `elapsed` ms into a `dur` ms run
export function tweenValue(from, to, elapsed, dur = DUR.base, ease = easeOut) {
  if (dur <= 0 || elapsed >= dur) return to;
  return lerp(from, to, ease(clamp01(elapsed / dur)));
}

// delay in ms for item i of a staggered list: `step` each, capped at `cap` items
export const staggerDelay = (i, step = 25, cap = 10) => Math.max(0, Math.min(i, cap - 1)) * step;

// characters of `len` visible `elapsed` ms into a typed reveal: 12 ms per character, 400 ms at most
export function typedLength(elapsed, len, perChar = 12, max = 400) {
  if (len <= 0) return 0;
  const total = Math.min(len * perChar, max);
  return Math.min(len, Math.floor((len * Math.max(0, elapsed)) / total));
}

// progress bar: scaleX with base transitions; the final 5% eases in faster
export function barStyle(p) {
  const v = clamp01(p);
  return v >= 0.95
    ? { scale: v, duration: DUR.fast, easing: EASE.in }
    : { scale: v, duration: DUR.base, easing: EASE.out };
}

// the tab order: 1 when moving right, -1 when moving left, 0 when unchanged
export const directionOf = (order, from, to) => Math.sign(order.indexOf(to) - order.indexOf(from));

// Reduced motion switch. `flag` is the in-app setting, `system` the OS media query.
export const reducedMotion = (flag, system) => !!(flag || system);
export const motionDuration = (ms, reduced) => (reduced ? Math.min(ms, DUR.fast) : ms);

// Step response of a mass-1 spring from 0 to 1, written as a CSS linear() easing.
export function springEasing({ stiffness, damping }, maxMs = 1200) {
  const dt = 1 / 240;
  let x = 0, v = 0, t = 0, settled = 0;
  const pts = [0];
  while (t * 1000 < maxMs) {
    const a = -stiffness * (x - 1) - damping * v;
    v += a * dt;
    x += v * dt;
    t += dt;
    pts.push(x);
    if (Math.abs(x - 1) < 0.002 && Math.abs(v) < 0.02) {
      if (++settled > 6) break;
    } else settled = 0;
  }
  const n = Math.min(32, pts.length);
  const out = [];
  for (let i = 0; i < n; i++) out.push(+pts[Math.round((i * (pts.length - 1)) / (n - 1))].toFixed(4));
  out[n - 1] = 1;
  return { duration: Math.round(t * 1000), easing: `linear(${out.join(", ")})` };
}
export const SPRING_EASING = Object.fromEntries(Object.entries(SPRING).map(([k, s]) => [k, springEasing(s)]));

/* ---------- environment ---------- */
export function isReduced() {
  if (typeof document === "undefined") return false;
  if (document.documentElement.classList.contains("reduced")) return true;
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

// Publishes the tokens as CSS custom properties so the stylesheet and the scripts agree.
export function installTokens() {
  const s = document.documentElement.style;
  for (const [k, v] of Object.entries(DUR)) s.setProperty("--dur-" + k, v + "ms");
  s.setProperty("--ease-out", EASE.out);
  s.setProperty("--ease-in", EASE.in);
  for (const [k, v] of Object.entries(SPRING_EASING)) {
    s.setProperty("--spring-" + k, v.easing);
    s.setProperty("--spring-" + k + "-ms", v.duration + "ms");
  }
}

/* ---------- one shared rAF loop for number tweens ---------- */
const running = new Set();
let raf = 0;
function tick(now) {
  for (const t of [...running]) {
    const el = now - t.start;
    t.onUpdate(tweenValue(t.from, t.to, el, t.dur, t.ease));
    if (el >= t.dur) {
      running.delete(t);
      t.onDone?.();
    }
  }
  raf = running.size ? requestAnimationFrame(tick) : 0;
}
export function animateNumber(from, to, onUpdate, { dur = DUR.base, reduced = isReduced(), onDone, ease = easeOut } = {}) {
  if (reduced || from === to || dur <= 0) {
    onUpdate(to);
    onDone?.();
    return () => {};
  }
  const t = { from, to, dur, ease, onUpdate, onDone, start: performance.now() };
  running.add(t);
  if (!raf) raf = requestAnimationFrame(tick);
  return () => running.delete(t);
}
export const runningTweens = () => running.size;

// A number that tweens between values (tabular numerals keep the layout still).
export function useTween(value, { dur = DUR.base, reduced } = {}) {
  const [v, setV] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    if (cur.current === value) return;
    const stop = animateNumber(cur.current, value, (x) => ((cur.current = x), setV(x)), {
      dur,
      reduced: reduced ?? isReduced(),
      onDone: () => ((cur.current = value), setV(value)),
    });
    return stop;
  }, [value]);
  return v;
}

/* ---------- WAAPI helpers (all transform / opacity / clip-path) ---------- */
export function waapi(el, frames, opts) {
  if (!el?.animate) return null;
  try {
    return el.animate(frames, { fill: "both", ...opts });
  } catch {
    return null;
  }
}

// rows fade in and rise 6px, staggered and capped
export function riseIn(el, i, reduced = isReduced()) {
  if (!el) return;
  if (reduced) return void waapi(el, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.fast, easing: "linear" });
  waapi(el, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], {
    duration: DUR.base,
    delay: staggerDelay(i),
    easing: EASE.out,
    fill: "backwards",
  });
}

// a group of new rows fades in (opacity only): 150 ms, the first 6 staggered 15 ms, 240 ms at most overall
export function fadeInRow(el, i, reduced = isReduced()) {
  if (!el) return;
  const delay = reduced ? 0 : Math.min(Math.max(0, i), 5) * 15;
  waapi(el, [{ opacity: 0 }, { opacity: 1 }], { duration: reduced ? DUR.fast : 150, delay: Math.min(delay, 90), easing: "linear", fill: "backwards" });
}

// FLIP: animate an element from where it was to where it is now
export function flipFrom(el, dx, dy, { dur = DUR.slow, opacity = false } = {}) {
  if (isReduced() || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return;
  waapi(
    el,
    [
      { transform: `translate(${dx}px, ${dy}px)`, opacity: opacity ? 0 : 1 },
      { transform: "none", opacity: 1 },
    ],
    { duration: dur, easing: EASE.out, fill: "backwards" },
  );
}

// Keeps track of `[data-flip]` elements inside a scroll root and FLIPs the ones that moved.
export function useFlip(rootRef, signature, { dur = DUR.slow, enabled = true } = {}) {
  const prev = useRef(new Map());
  const lastSig = useRef(signature);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const base = root.getBoundingClientRect();
    const next = new Map();
    const changed = lastSig.current !== signature;
    lastSig.current = signature;
    for (const el of root.querySelectorAll("[data-flip]")) {
      const r = el.getBoundingClientRect();
      const box = { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
      next.set(el.dataset.flip, box);
      const was = prev.current.get(el.dataset.flip);
      if (changed && enabled && was && !el.getAnimations().length) flipFrom(el, was.x - box.x, was.y - box.y, { dur, opacity: false });
      else if (changed && enabled && !was && prev.current.size && el.dataset.flipNew !== undefined) riseIn(el, 0);
    }
    prev.current = next;
  });
}

// Plays `fn` once when `key` changes (not on first mount, never on a repeat of the same key).
export function useOnChange(key, fn) {
  const last = useRef(key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    return fn();
  }, [key]);
}

// Text that types itself in (12 ms per character, 400 ms at most) when `active`.
export function useTyped(text, active) {
  const [n, setN] = useState(active ? 0 : text.length);
  useEffect(() => {
    if (!active || isReduced()) return void setN(text.length);
    setN(0);
    const total = Math.min(text.length * 12, 400);
    const stop = animateNumber(0, total, (ms) => setN(typedLength(ms, text.length)), {
      dur: total,
      ease: (x) => x,
      reduced: false,
      onDone: () => setN(text.length),
    });
    return stop;
  }, [text, active]);
  return text.slice(0, n);
}

/* ---------- clone flights (6.0): a copy of an element travels on a slight arc ---------- */
// `make` returns the DOM node to fly (already styled); it is placed fixed at `from` and animated to
// `to` (both viewport rects). Resolves when it lands. Only one flight at a time: a second request
// while one is airborne returns false so the caller shows the result without flying.
let airborne = 0;
export function flyClone(make, from, to, { dur = 360, arc = -36, scaleTo, easing = SPRING_EASING.bouncy.easing, fade = false } = {}) {
  if (isReduced() || airborne || !from || !to || typeof document === "undefined") return Promise.resolve(false);
  const node = make();
  if (!node?.animate) return Promise.resolve(false);
  airborne++;
  Object.assign(node.style, { position: "fixed", left: from.left + "px", top: from.top + "px", width: from.width + "px", height: from.height + "px", margin: 0, zIndex: 400, pointerEvents: "none", transformOrigin: "0 0" });
  document.body.appendChild(node);
  const dx = to.left - from.left, dy = to.top - from.top;
  const s = scaleTo ?? (to.width && from.width ? to.width / from.width : 1);
  const a = node.animate(
    [
      { transform: "translate(0,0) scale(1)", opacity: 1, offset: 0 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + arc}px) scale(${(1 + s) / 2})`, opacity: 1, offset: 0.5, easing: "ease-out" },
      { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: fade ? 0 : 1, offset: 1 },
    ],
    { duration: dur, easing, fill: "forwards" },
  );
  return new Promise((res) => {
    const end = () => (airborne--, node.remove(), res(true));
    a.onfinish = end;
    a.oncancel = end;
  });
}
export const flightBusy = () => airborne > 0;
