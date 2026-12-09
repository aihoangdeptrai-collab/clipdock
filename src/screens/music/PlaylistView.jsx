import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Hero } from "./Hero";
import { TrackList } from "./TrackList";
import { Review } from "./Inspector";
import { totalTime, plural } from "./musicLogic";
import { EASE } from "../../lib/motion";

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

function useWindowActive() {
  const [on, setOn] = useState(() => !document.hidden && document.hasFocus());
  useEffect(() => {
    const upd = () => setOn(!document.hidden && document.hasFocus());
    window.addEventListener("focus", upd);
    window.addEventListener("blur", upd);
    document.addEventListener("visibilitychange", upd);
    return () => (window.removeEventListener("focus", upd), window.removeEventListener("blur", upd), document.removeEventListener("visibilitychange", upd));
  }, []);
  return on;
}

// Stage 2: songs on the left, the hero on the right (above the songs when compact).
export function PlaylistView({ m, wide, reduced, phase, returning, theme, collection, onBack, active, tuckMs, onTucked }) {
  const root = useRef(null), aside = useRef(null);
  const focused = useWindowActive();
  const [sheet, setSheet] = useState(false);
  const liked = m.activeID === "liked";
  const title = liked ? "Liked Songs" : m.state.playlistTitle || collection?.title || "";
  const n = m.tracks.length || collection?.count;
  const countText = [n !== undefined ? plural(n, "song", "songs") : "Saved songs", m.tracks.length ? totalTime(m.tracks) : null].filter(Boolean).join(" · ");
  const track = m.byIndex?.get(m.shown);
  const reviewing = m.reviewing != null;
  const showSheet = !wide && (sheet || reviewing);

  useLayoutEffect(() => {
    if (reduced || phase !== "opening") return;
    root.current?.querySelector(".mu-rec")?.animate([{ opacity: 0, translate: "-70px 0" }, { opacity: 1, translate: "0 0" }], { duration: 420, delay: 420, easing: EASE.out, fill: "backwards" });
    root.current?.querySelectorAll(".mu-meta").forEach((e) => e.animate([{ opacity: 0, translate: "0 14px" }, { opacity: 1, translate: "0 0" }], { duration: 360, delay: 300, easing: EASE.out, fill: "backwards" }));
  }, []);
  useLayoutEffect(() => {
    if (phase !== "tucking") return;
    const record = root.current?.querySelector(".mu-rec");
    if (!record || reduced) return void onTucked();
    const tuck = record.animate([
      { opacity: 1, translate: "0 0" },
      { opacity: 1, translate: "calc(var(--disc) * -.46) 0", offset: 0.88 },
      { opacity: 0, translate: "calc(var(--disc) * -.46) 0" },
    ], { duration: tuckMs, easing: EASE.in, fill: "forwards" });
    tuck.onfinish = onTucked;
    return () => {
      tuck.onfinish = null;
      if (tuck.playState !== "finished") tuck.cancel();
    };
  }, [phase, reduced, tuckMs]);
  useEffect(() => {
    if (wide || !active) setSheet(false);
  }, [wide, active]);
  useEffect(() => {
    if (!m.inspected) setSheet(false);
  }, [m.inspected]);
  useEffect(() => {
    if (showSheet) requestAnimationFrame(() => aside.current?.querySelector(FOCUSABLE)?.focus());
  }, [showSheet]);
  const closeSheet = () => {
    const row = m.inspected;
    setSheet(false);
    m.closeReview();
    requestAnimationFrame(() => document.querySelector(`[data-row="${row}"]`)?.focus({ preventScroll: true }));
  };
  const asideKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (!wide) closeSheet();
      else if (m.reviewing != null) m.closeReview();
    } else if (e.key === "Tab" && !wide) {
      const list = [...aside.current.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!list.length) return;
      const [first, last] = [list[0], list[list.length - 1]];
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    }
  };
  const spinning = active && focused && (phase === "opening" || phase === "playlist" || phase === "tucking");
  const hero = (
    <Hero
      title={title}
      artwork={collection?.artwork}
      liked={liked}
      countText={countText}
      track={wide ? track : null}
      clip={m.clip}
      theme={theme}
      spinning={spinning}
      reduced={reduced}
      band={!wide}
    />
  );
  return (
    <div className={"mu-pv" + (wide ? " wide" : " compact")} ref={root} data-phase={phase} data-returning={returning || undefined}>
      <TrackList
        m={m}
        wide={wide}
        reduced={reduced}
        enterKey={m.activeID + ":" + m.loaded}
        onBack={onBack}
        onOpen={(i) => !wide && void i}
        band={!wide ? hero : null}
      />
      {wide ? (
        <aside className="pv-hero" aria-label="Playlist and song details">
          <div className="pv-pane" data-on={!reviewing}>{hero}</div>
          <div className="pv-pane review" data-on={reviewing} inert={!reviewing || undefined} onKeyDown={asideKey}>
            {reviewing && m.byIndex.get(m.reviewing) ? <Review m={m} track={m.byIndex.get(m.reviewing)} /> : null}
          </div>
        </aside>
      ) : null}
      {!wide && showSheet ? <div className="sheet-scrim" onClick={closeSheet} aria-hidden="true" /> : null}
      {!wide ? (
        <aside ref={aside} className="mu-sheet" data-open={String(showSheet)} role="dialog" aria-modal="true" aria-label="Choose a source" inert={!showSheet || undefined} onKeyDown={asideKey}>
          <div className="sheet-head">
            <h2>{reviewing ? "Choose a source" : "Song details"}</h2>
            <button className="icon-btn" aria-label="Close song details" onClick={closeSheet}>
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
            </button>
          </div>
          {reviewing && m.byIndex.get(m.reviewing) ? <Review m={m} track={m.byIndex.get(m.reviewing)} /> : null}
        </aside>
      ) : null}
    </div>
  );
}
