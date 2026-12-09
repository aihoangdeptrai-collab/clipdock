import React from "react";

// Four small L-shaped corner marks that frame "the thing you're working on". Authored SVG, 1.5 px stroke.
// Place it inside a position:relative parent; it never takes space or pointer events.
const L = "M0 7V0H7"; // one corner, drawn top-left and rotated for the others
export function CropMarks({ size = 10, gap = 4, className = "", style }) {
  const corner = (cls, rot) => (
    <svg key={cls} className={"cm " + cls} width={size} height={size} viewBox="-0.75 -0.75 8.5 8.5" aria-hidden="true" style={{ transform: `rotate(${rot}deg)` }}>
      <path d={L} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
    </svg>
  );
  return (
    <span className={"cropmarks " + className} style={{ "--cm-gap": gap + "px", ...style }} aria-hidden="true">
      {corner("tl", 0)}
      {corner("tr", 90)}
      {corner("br", 180)}
      {corner("bl", 270)}
    </span>
  );
}
