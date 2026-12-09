import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Cover } from "./Cover";
import { Icon } from "../../icons";
import { approvedSource, bulkLabel, formatTime, sourceState } from "./musicLogic";
import { EASE } from "../../lib/motion";

// Numbered rows, 56 px tall. The number turns into a checkbox on hover or focus; ticked rows keep it.
export function TrackList({ m, wide, onOpen, onBack, enterKey, reduced, band }) {
  const { tracks, selected, approved, matches, state } = m;
  const auto = state.auto || {};
  const active = new Set(state.sourceBatch?.active || []);
  const sel = new Set(selected);
  const rows = useRef(new Map());
  const ul = useRef(null);
  const [rove, setRove] = useState(null);
  const [skel, setSkel] = useState(false);
  const total = m.selectableCount;
  const rovingIndex = tracks.some((t) => t.index === rove) ? rove : tracks.some((t) => t.index === m.inspected) ? m.inspected : tracks[0]?.index;
  const loading = !tracks.length && (state.busy || m.opening);

  useEffect(() => {
    if (!loading) return void setSkel(false);
    const t = setTimeout(() => setSkel(true), 300);
    return () => clearTimeout(t);
  }, [loading]);

  // rows rise in from 300 ms (the first 12, 50 ms apart); later rows are simply there
  const entered = useRef("");
  useLayoutEffect(() => {
    if (!tracks.length || reduced || entered.current === enterKey) return;
    entered.current = enterKey;
    ul.current?.querySelectorAll(".trk").forEach((li, i) => {
      if (i >= 12) return;
      li.animate([{ opacity: 0, translate: "0 14px" }, { opacity: 1, translate: "0 0" }], { duration: 320, delay: 300 + i * 50, easing: EASE.out, fill: "backwards" });
    });
  }, [tracks.length, enterKey]);

  const move = (from, step) => {
    const i = tracks.findIndex((t) => t.index === from);
    const to = tracks[Math.max(0, Math.min(tracks.length - 1, i + step))];
    if (!to) return;
    setRove(to.index);
    rows.current.get(to.index)?.focus();
  };
  const key = (e, t) => {
    if (e.key === "ArrowDown") (e.preventDefault(), move(t.index, 1));
    else if (e.key === "ArrowUp") (e.preventDefault(), move(t.index, -1));
    else if (e.key === "Home") (e.preventDefault(), move(t.index, -tracks.length));
    else if (e.key === "End") (e.preventDefault(), move(t.index, tracks.length));
    else if (e.key === " ") (e.preventDefault(), void m.toggle(t.index));
    else if (e.key === "Enter") {
      e.preventDefault();
      if (m.inspected === t.index && !t.unavailable) m.openReview(t.index);
      else m.inspect(t.index);
      onOpen?.(t.index);
    }
  };
  const label = m.allChosen ? "Clear selection" : bulkLabel(total);
  return (
    <section className="tracks" aria-label="Songs">
      <div className="tracks-head">
        <button className="back-btn" onClick={onBack} aria-label="Back to playlists">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
          Playlists
        </button>
        {tracks.length ? (
          <p className="tracks-note num">
            {state.skipped ? <>{state.skipped} unavailable</> : null}
          </p>
        ) : null}
        {tracks.length ? (
          <button className="link" disabled={!total} onClick={() => void m.bulk()}>{label}</button>
        ) : null}
      </div>
      <div className="tracks-scroll" onScroll={() => m.clearHover()} aria-busy={loading}>
        {band}
        <ul
          ref={ul}
          className="track-list"
          role="list"
          aria-label={"Songs in " + (state.playlistTitle || "playlist")}
          key={m.activeID || "none"}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && m.setHover(null)}
          onMouseLeave={() => m.setHover(null)}
        >
          {tracks.map((t) => {
            const src = sourceState({ id: t.index, approved, matches, finding: m.finding, failed: m.failed, auto, active });
            const ytm = approvedSource(t.index, approved, matches) === "YouTube Music";
            const chosen = sel.has(t.index);
            return (
              <li
                key={t.index}
                className={"trk" + (chosen ? " chosen" : "") + (m.inspected === t.index ? " inspected" : "") + (t.unavailable ? " off" : "")}
                onMouseEnter={() => wide && m.setHover(t.index)}
                onMouseLeave={() => m.setHover((h) => (h === t.index ? null : h))}
              >
                <button
                  ref={(el) => (el ? rows.current.set(t.index, el) : rows.current.delete(t.index))}
                  className="trk-main"
                  data-row={t.index}
                  tabIndex={rovingIndex === t.index ? 0 : -1}
                  aria-current={m.inspected === t.index ? "true" : undefined}
                  aria-label={`${t.title}, ${t.artist}${t.duration ? ", " + formatTime(t.duration) : ""}. ${t.unavailable ? "Unavailable" : src === "—" ? "No source yet" : src}`}
                  onFocus={() => {
                    setRove(t.index);
                    if (wide) m.setHover(t.index);
                  }}
                  onPointerMove={(event) => {
                    if (wide && event.pointerType === "mouse") m.setHover((c) => (c === t.index ? c : t.index));
                  }}
                  onClick={() => {
                    m.inspect(t.index);
                    onOpen?.(t.index);
                  }}
                  onKeyDown={(e) => key(e, t)}
                >
                  <span className="track-number num" aria-hidden="true">{t.index}</span>
                  <Cover src={t.artwork} lazy />
                  <span className="trk-copy">
                    <b>{t.title}</b>
                    <span>{t.artist}{t.album ? " · " + t.album : ""}</span>
                  </span>
                  <span className="trk-dur num">{formatTime(t.duration)}</span>
                  <span key={src} className={"trk-src" + (src === "Approved ✓" || src === "Auto ✓" ? " ok" : src === "Needs review" ? " warn" : src === "No match" ? " none" : src === "Finding…" ? " busy" : "")}>
                    {t.unavailable ? "Unavailable" : src}
                    {ytm && !t.unavailable ? <abbr className="ytm" title="Source: YouTube Music">YTM</abbr> : null}
                  </span>
                </button>
                <label className="trk-check">
                  <input type="checkbox" tabIndex={-1} aria-label={"Select " + t.title} checked={chosen} disabled={t.unavailable} onChange={() => void m.toggle(t.index)} />
                  <span className="check-mark" aria-hidden="true">{chosen ? <Icon name="check" size={13} stroke={2.6} /> : null}</span>
                </label>
              </li>
            );
          })}
        </ul>
        {loading && skel ? (
          <ul className="skel-rows" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i}><i className="sk-cover" /><span><i style={{ width: 52 + ((i * 13) % 30) + "%" }} /><i style={{ width: 24 + ((i * 9) % 20) + "%" }} /></span></li>
            ))}
          </ul>
        ) : null}
        {loading ? <p className="sr-only" role="status">Loading songs…</p> : null}
        {!tracks.length && !loading ? (
          <div className="tracks-empty"><p className="quiet" role="status">No songs to show in this playlist.</p></div>
        ) : null}
      </div>
    </section>
  );
}
