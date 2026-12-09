import React from "react";

// Cover for Liked Songs: a sleeve with a heart drawn in the same hand as the record.
export function LikedArt() {
  return (
    <svg className="liked-art" viewBox="0 0 200 200" fill="none" aria-label="Liked Songs" role="img">
      <rect width="200" height="200" style={{ fill: "color-mix(in srgb, var(--primary) 78%, var(--paper))" }} />
      <g stroke="var(--paper)" strokeOpacity=".28" strokeWidth="1">
        {[88, 78, 68, 58].map((r) => <circle key={r} cx="100" cy="100" r={r} />)}
      </g>
      <path d="M100 148C58 120 46 98 46 80c0-16 12-28 28-28 11 0 21 6 26 16 5-10 15-16 26-16 16 0 28 12 28 28 0 18-12 40-54 68Z" fill="var(--paper)" />
    </svg>
  );
}
