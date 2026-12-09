import React, { forwardRef, useRef } from "react";
import { Cover } from "./Cover";
import { LikedArt } from "./LikedArt";
import { SpinningRecord } from "../../components/Record";

// The hero: a sleeve with a record peeking out behind its right edge (about 45% visible), and the
// playlist's name and length. While a song is hovered the sleeve shows its Canvas or cover and the
// label says what is being previewed. The record keeps turning.
export const Hero = forwardRef(function Hero({ title, artwork, liked, countText, track, clip, theme, spinning, reduced, band }, ref) {
  const last = useRef(null);
  if (track) last.current = track;
  const over = track || last.current;
  const sleeve = band ? 120 : 220;
  const disc = Math.round(sleeve * 0.98);
  return (
    <div className="mu-hero" data-band={band || undefined}>
      <div className="mu-art" style={{ "--sleeve": sleeve + "px", "--disc": disc + "px" }}>
        <span className="mu-rec">
          <SpinningRecord spinning={spinning} reduced={reduced} size={disc} label={theme.accent} labelInk={theme.accentInk} />
        </span>
        <div className="mu-sleeve" ref={ref}>
          {liked ? <LikedArt /> : <Cover src={artwork} label={"Cover of " + title} />}
          <div className="mu-over" data-on={track ? "true" : "false"}>
            {over ? <Cover key={over.id} src={over.artwork} video={track && clip ? clip : null} label="" /> : null}
          </div>
        </div>
      </div>
      <div className="mu-meta">
        <p className="mu-label" role="status">{track ? (clip ? "Now previewing · Canvas" : "Now previewing") : "Playlist"}</p>
        <h2 className="mu-name-hero">{track ? track.title : title}</h2>
        <p className="mu-sub num">{track ? track.artist : countText}</p>
      </div>
    </div>
  );
});
