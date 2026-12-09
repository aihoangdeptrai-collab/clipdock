// Connected animation helpers: the real element travels between two rectangles (no clones).
import { DUR, EASE, isReduced } from "./motion";

// transform that places an element laid out at `to` exactly over `from` (transform-origin: 0 0)
export function rectDelta(from, to) {
  const sx = to.width ? from.width / to.width : 1;
  const sy = to.height ? from.height / to.height : 1;
  return { x: from.left - to.left, y: from.top - to.top, sx, sy };
}
export const flightFrames = (d) => [{ transform: `translate(${d.x}px, ${d.y}px) scale(${d.sx}, ${d.sy})` }, { transform: "none" }];

// Plays `el` from `from` to where it is laid out now. Returns the Animation (reverse() to return),
// or null when motion is reduced or the element cannot animate.
export function flyIn(el, from, dur = 260) {
  if (!el?.animate || !from || isReduced()) return null;
  const to = el.getBoundingClientRect();
  if (!to.width || !to.height) return null;
  try {
    return el.animate(flightFrames(rectDelta(from, to)), { duration: dur, easing: EASE.out, fill: "both" });
  } catch {
    return null;
  }
}
export { DUR };
