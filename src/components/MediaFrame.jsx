import React, { useEffect, useState } from "react";
import { thumb } from "../util";

// Authored still for missing artwork: a film frame for video, a disc for audio, then the title.
export function Still({ kind = "video", title = "" }) {
  return (
    <span className="still" role="img" aria-label={title ? "No artwork for " + title : "No artwork"}>
      <svg viewBox="0 0 64 36" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        {kind === "audio" ? (
          <g fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke">
            <circle cx="32" cy="18" r="12" />
            <circle cx="32" cy="18" r="4" />
            <path d="M32 6a12 12 0 0 1 12 12" strokeOpacity=".5" />
          </g>
        ) : (
          <g fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke">
            <rect x="18" y="7" width="28" height="22" />
            <path d="M18 12h28M18 24h28" />
            <path d="M22 9.5h.01M27 9.5h.01M32 9.5h.01M37 9.5h.01M42 9.5h.01M22 26.5h.01M27 26.5h.01M32 26.5h.01M37 26.5h.01M42 26.5h.01" strokeLinecap="round" />
          </g>
        )}
      </svg>
      {title ? <span className="still-title">{title}</span> : null}
    </span>
  );
}

// A fixed-aspect image. A bad or missing source falls back to the still. With `crossfade`, a new
// source fades in over the old one (160 ms) inside the same frame, so the box never changes size.
export function MediaFrame({ src, alt = "", ratio = "16 / 9", kind = "video", title = "", fit = "cover", crossfade = false, lazy = false, className = "", style, frameRef }) {
  const url = thumb(src);
  const [bad, setBad] = useState(() => new Set());
  const ok = url && !bad.has(url);
  const [shown, setShown] = useState({ cur: ok ? url : null, prev: null });
  if (shown.cur !== (ok ? url : null)) setShown({ cur: ok ? url : null, prev: crossfade ? shown.cur : null });
  useEffect(() => {
    if (!shown.prev) return;
    const t = setTimeout(() => setShown((s) => ({ ...s, prev: null })), 170);
    return () => clearTimeout(t);
  }, [shown.prev]);
  const img = (u, extra = "") => (
    <img key={u + extra} className={"mf-img" + extra} src={u} alt={extra ? "" : alt} loading={lazy ? "lazy" : undefined} decoding="async" style={{ objectFit: fit }} onError={() => setBad((b) => new Set(b).add(u))} />
  );
  return (
    <span ref={frameRef} className={"mediaframe " + className} style={{ aspectRatio: ratio, ...style }}>
      {shown.prev ? img(shown.prev, " out") : null}
      {shown.cur ? img(shown.cur, shown.prev ? " in" : "") : <Still kind={kind} title={title} />}
    </span>
  );
}
