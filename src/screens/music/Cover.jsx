import React, { useEffect, useRef, useState } from "react";
import { thumb } from "../../util";

// The one authored placeholder: a rule frame with a small note glyph.
export function NoArt() {
  return (
    <span className="noart" role="img" aria-label="No artwork">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <rect x="0.5" y="0.5" width="39" height="39" fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
          <path d="M17 26V12.5l9.5-2.2V23.5" />
          <circle cx="14" cy="26.5" r="3" />
          <circle cx="23.5" cy="24" r="3" />
        </g>
      </svg>
    </span>
  );
}

// Heart tile for Liked Songs, same size as the covers.
export function HeartTile() {
  return (
    <span className="heart-tile" role="img" aria-label="Liked Songs">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M20 29.5c-7-4.7-9.5-8-9.5-11.2 0-2.6 2-4.6 4.5-4.6 2 0 3.9 1.1 5 3 1.1-1.9 3-3 5-3 2.5 0 4.5 2 4.5 4.6 0 3.2-2.5 6.5-9.5 11.2Z" fill="currentColor" />
      </svg>
    </span>
  );
}

// A looping, muted Canvas clip. Fades in only after `canplay`, and is released when it unmounts.
function Clip({ src }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(
    () => () => {
      const v = ref.current;
      if (!v) return;
      v.pause();
      v.removeAttribute("src");
      v.load();
    },
    [],
  );
  return (
    <video
      ref={ref}
      src={src}
      muted
      loop
      autoPlay
      playsInline
      preload="auto"
      aria-hidden="true"
      className={"clip" + (ready ? " ready" : "")}
      onCanPlay={() => setReady(true)}
    />
  );
}

export function Cover({ src, label = "", video, className = "", lazy = false }) {
  const url = thumb(src);
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [url]);
  return (
    <span className={"cover " + className}>
      {url && !bad ? <img src={url} alt={label} loading={lazy ? "lazy" : undefined} decoding="async" onError={() => setBad(true)} /> : <NoArt />}
      {video ? <Clip key={video} src={video} /> : null}
    </span>
  );
}
export const MovingCover = ({ image, video, label, className }) => <Cover src={image} video={video} label={label} className={className} />;

// The vinyl illustration: empty and disconnected states, and behind the expanded artwork.
export function Vinyl({ size = 160 }) {
  return (
    <svg className="vinyl" width={size} height={size} viewBox="0 0 160 160" aria-hidden="true">
      <circle cx="80" cy="80" r="78" fill="var(--ink)" />
      {[66, 58, 50, 42].map((r) => (
        <circle key={r} cx="80" cy="80" r={r} fill="none" stroke="var(--paper)" strokeOpacity="0.14" />
      ))}
      <circle cx="80" cy="80" r="26" fill="var(--paper)" />
      <circle cx="80" cy="80" r="22" fill="none" stroke="var(--ink)" strokeOpacity="0.25" />
      <circle cx="80" cy="80" r="3" fill="var(--ink)" />
    </svg>
  );
}
