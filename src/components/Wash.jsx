import React, { useEffect, useRef, useState } from "react";

// The cover-colour wash: a radial gradient from the cover's tone (near the sleeve) to a deeper or
// paler tone at the edges. A change of colour crossfades between two layers (400 ms); the list above
// is never re-rendered by it.
const grad = (t, at) => `radial-gradient(ellipse 120% 110% at ${at}, ${t.washA}, ${t.washB} 78%)`;

export function Wash({ theme, at = "72% 34%", fade = 400, className = "" }) {
  const [front, setFront] = useState(theme);
  const [back, setBack] = useState(null);
  const backRef = useRef(null);
  const key = theme.washA + theme.washB;
  useEffect(() => {
    if (key === front.washA + front.washB) return;
    setBack(theme);
    const t = setTimeout(() => (setFront(theme), setBack(null)), fade + 40);
    return () => clearTimeout(t);
  }, [key]);
  useEffect(() => {
    if (!back || !backRef.current?.animate) return;
    backRef.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade, easing: "linear", fill: "both" });
  }, [back]);
  return (
    <div className={"wash " + className} aria-hidden="true">
      <i className="wash-layer" style={{ background: grad(front, at) }} />
      {back ? <i className="wash-layer" ref={backRef} style={{ background: grad(back, at) }} /> : null}
    </div>
  );
}
