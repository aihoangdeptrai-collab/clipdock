import React, { useEffect, useId, useRef } from "react";

// The ClipDock record: the one authored mark of 6.0. A near-black disc with fine grooves, two bands
// of smooth vinyl between "tracks", a label in the cover's tone, and a spindle hole you can see through.
// variant "ink" draws the same disc as hand-inked line art (used on the Search table).
const GROOVES = [92, 89, 86, 83, 80, 77, 69, 66, 63, 60, 51, 48, 45, 42, 39, 36];

export function Record({ size = 200, label = "#d9d3c4", labelInk = "#16140f", variant = "solid", className = "", draw = false, style }) {
  const id = useId().replace(/:/g, "");
  const ink = variant === "ink";
  const p = draw ? { pathLength: 1, className: "ink" } : {};
  return (
    <svg className={"record " + className} width={size} height={size} viewBox="0 0 200 200" fill="none" aria-hidden="true" style={style}>
      <defs>
        <mask id={"hole" + id}>
          <rect width="200" height="200" fill="#fff" />
          <circle cx="100" cy="100" r="3.6" fill="#000" />
        </mask>
      </defs>
      <g mask={`url(#hole${id})`}>
        {ink ? (
          <>
            <circle cx="100" cy="100" r="98" stroke="currentColor" strokeWidth="1.8" style={{ fill: "var(--rec-bg, none)" }} {...p} />
            <circle cx="100" cy="100" r="95" stroke="currentColor" strokeWidth="1" opacity=".5" {...p} />
            {GROOVES.map((r, i) => (
              <circle key={r} cx="100" cy="100" r={r} stroke="currentColor" strokeWidth="1" opacity={i % 2 ? 0.35 : 0.6} {...p} />
            ))}
            <circle cx="100" cy="100" r="32" style={{ fill: label }} fillOpacity=".92" stroke="currentColor" strokeWidth="1.8" {...p} />
            <circle cx="100" cy="100" r="24" style={{ stroke: labelInk }} strokeWidth="1" opacity=".5" {...p} />
            <path d="M28 62a76 76 0 0 1 40-38" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".7" {...p} />
            <path d="M172 138a76 76 0 0 1-40 38" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".7" {...p} />
          </>
        ) : (
          <>
            <circle cx="100" cy="100" r="99" fill="#131211" />
            <circle cx="100" cy="100" r="98" stroke="#5a5750" strokeWidth="1" />
            {GROOVES.map((r, i) => (
              <circle key={r} cx="100" cy="100" r={r} stroke="#cfc9bb" strokeWidth=".7" opacity={i % 2 ? 0.1 : 0.2} />
            ))}
            <path d="M100 100 L181 53 A94 94 0 0 0 100 6Z" fill="#fff" opacity=".05" />
            <path d="M100 100 L19 147 A94 94 0 0 0 100 194Z" fill="#fff" opacity=".05" />
            <circle cx="100" cy="100" r="33" fill="#131211" />
            <circle cx="100" cy="100" r="31" style={{ fill: label }} />
            <circle cx="100" cy="100" r="24" style={{ stroke: labelInk }} strokeWidth=".8" opacity=".35" />
            <circle cx="100" cy="100" r="13" style={{ stroke: labelInk }} strokeWidth=".6" opacity=".25" />
          </>
        )}
      </g>
    </svg>
  );
}

// 33 1/3 rpm: one turn per 1.8 s. Starting continues from the current angle, stopping decelerates
// over 600 ms, and the angle is kept so a restart never jumps. `spinning` false with reduced motion
// just leaves the disc still.
export const RPM_MS = 1800;
export function useSpin(ref, spinning, reduced) {
  const st = useRef({ angle: 0, anim: null });
  const angleNow = (el) => {
    const m = getComputedStyle(el).transform;
    if (!m || m === "none") return st.current.angle;
    const [a, b] = m.slice(m.indexOf("(") + 1, -1).split(",").map(Number);
    let deg = (Math.atan2(b, a) * 180) / Math.PI;
    return deg < 0 ? deg + 360 : deg;
  };
  useEffect(() => {
    const el = ref.current;
    if (!el || !el.animate) return;
    const s = st.current;
    if (spinning && !reduced) {
      const from = angleNow(el);
      s.anim?.cancel();
      s.anim = el.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${from + 360}deg)` }], { duration: RPM_MS, iterations: Infinity, easing: "linear" });
    } else if (s.anim) {
      const from = angleNow(el);
      s.anim.cancel();
      s.anim = null;
      if (reduced) return void (s.angle = from, (el.style.transform = `rotate(${from}deg)`));
      const to = from + 60; // a 600 ms slowdown from full speed turns the disc about 60 degrees
      const a = el.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }], { duration: 600, easing: "cubic-bezier(.2,.6,.4,1)", fill: "forwards" });
      a.onfinish = () => {
        s.angle = to % 360;
        el.style.transform = `rotate(${s.angle}deg)`;
        a.cancel();
      };
    }
    return undefined;
  }, [spinning, reduced]);
  useEffect(() => () => st.current.anim?.cancel(), []);
}

// A record that turns.
export function SpinningRecord({ spinning, reduced, ...rest }) {
  const ref = useRef(null);
  useSpin(ref, spinning, reduced);
  return (
    <span className="rec-spin" ref={ref} data-spinning={spinning && !reduced ? "true" : "false"}>
      <Record {...rest} />
    </span>
  );
}
