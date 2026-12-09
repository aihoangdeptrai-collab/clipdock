import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../icons";
import { Roll } from "../../components/Nav";
import { Record } from "../../components/Record";
import { actionBarState, autoPending, crateStack, destinationLabel, plural } from "./musicLogic";
import { flyClone, flightBusy } from "../../lib/motion";

const FORMATS = ["original", "mp3", "m4a", "opus", "flac", "wav"];

// The crate: every ticked song is a small record. A new one drops in from the row's cover, a removed
// one lifts out and fades, and on Queue the records slide off toward the Queue tab, 30 ms apart.
function Crate({ m, reduced, theme }) {
  const stack = crateStack(m.selected);
  const box = useRef(null);
  const prev = useRef(new Set(m.selected));
  const rects = useRef(new Map());
  const [ghosts, setGhosts] = useState([]);
  const [gone, setGone] = useState(false);
  const queuedBefore = useRef(false);

  useLayoutEffect(() => {
    const now = new Set(m.selected);
    const added = m.selected.filter((i) => !prev.current.has(i));
    const removed = [...prev.current].filter((i) => !now.has(i));
    prev.current = now;
    if (added.length || removed.length) setGone(false);
    if (!reduced) {
      removed.forEach((i) => {
        const r = rects.current.get(i);
        if (r) setGhosts((g) => [...g, { i, r }]);
      });
      if (added.length === 1 && !flightBusy()) {
        const i = added[0];
        const slot = box.current?.querySelector(`[data-crate="${i}"]`);
        const from = document.querySelector(`[data-row="${i}"]`)?.querySelector(".cover")?.getBoundingClientRect();
        if (slot && from) {
          slot.style.opacity = "0";
          const to = slot.getBoundingClientRect();
          flyClone(
            () => {
              const c = slot.cloneNode(true);
              c.style.opacity = "1";
              return c;
            },
            from,
            to,
            { dur: 360, arc: -48 },
          ).then(() => (slot.style.opacity = ""));
        }
      }
    }
    // remember where each slot sits so a removed record can lift out from the same place
    box.current?.querySelectorAll("[data-crate]").forEach((el) => rects.current.set(Number(el.dataset.crate), el.getBoundingClientRect()));
  }, [m.selected.join(",")]);
  useEffect(() => {
    if (!ghosts.length) return;
    const t = setTimeout(() => setGhosts([]), 200);
    return () => clearTimeout(t);
  }, [ghosts]);
  // queue: records slide to the right
  useEffect(() => {
    const q = !!m.queued;
    if (q && !queuedBefore.current) {
      const tab = document.querySelector('[data-nav="queue"]')?.getBoundingClientRect();
      const els = [...(box.current?.querySelectorAll("[data-crate]") || [])].slice(0, 12);
      if (!reduced)
        els.forEach((el, i) => {
          const r = el.getBoundingClientRect();
          el.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${(tab ? tab.left : window.innerWidth) - r.left}px, ${tab ? tab.top - r.top : 0}px) scale(.5)`, opacity: 0 }], { duration: 340, delay: i * 30, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" });
        });
      setGone(true);
    }
    queuedBefore.current = q;
  }, [m.queued]);

  if (!m.selected.length) return <div className="crate empty" aria-hidden="true"><span className="crate-slot" /></div>;
  return (
    <div className={"crate" + (gone ? " gone" : "")} ref={box} aria-label={`${m.selected.length} in the crate`}>
      {stack.shown.map((i, k) => {
        const ok = !!m.approved[i];
        return (
          <span key={i} className="crate-rec" data-crate={i} data-approved={ok || undefined} style={{ zIndex: k }}>
            <Record size={30} label={ok ? theme.accent : "#9a9588"} labelInk={theme.accentInk} />
          </span>
        );
      })}
      {stack.more ? <span className="crate-more num">+{stack.more}</span> : null}
      {ghosts.map((g) => (
        <span key={"g" + g.i} className="crate-ghost" style={{ left: g.r.left, top: g.r.top }}>
          <Record size={30} label="#9a9588" labelInk={theme.accentInk} />
        </span>
      ))}
    </div>
  );
}

export function ActionBar({ m, reduced, phase, audioFolder, onChooseFolder, onOpenQueue, theme }) {
  const s = actionBarState({ selected: m.selected, approved: m.approved, queued: m.queued });
  const [hold, setHold] = useState(false);
  const was = useRef(s.kind);
  useEffect(() => {
    if ((s.kind === "queued" || s.kind === "duplicate") && was.current !== s.kind && !reduced) {
      setHold(true);
      const t = setTimeout(() => setHold(false), Math.min(400, 340 + Math.min(m.selected.length, 12) * 30));
      was.current = s.kind;
      return () => clearTimeout(t);
    }
    was.current = s.kind;
  }, [s.kind]);
  const count = (n) => (
    <>
      <Roll value={n} reduced={reduced} />
      <span className="sr-only">{n}</span>
    </>
  );
  const batch = m.state.sourceBatch;
  const pending = autoPending(m.tracks, m.selected, m.approved, m.matches);
  const summary = /auto-approved · \d+ need review/.test(m.state.status || "") ? m.state.status : "";
  let body;
  if (batch?.mode === "auto")
    body = (
      <>
        <div className="bar-text auto-run" role="status">
          <span>Finding sources <span className="num">{batch.complete} / {batch.total}</span>{batch.title ? <> · <span className="auto-title">{batch.title}</span></> : null}</span>
          <i className="auto-meter" aria-hidden="true"><b style={{ width: Math.round((100 * batch.complete) / Math.max(1, batch.total)) + "%" }} /></i>
        </div>
        <button className="quiet-btn" onClick={() => void m.stopFinding()}>Stop</button>
      </>
    );
  else if (batch)
    body = (
      <>
        <p className="bar-text" role="status">
          Finding sources · {batch.complete} of {batch.total} searched
          <small className="quiet batch-track">{batch.title}</small>
        </p>
        <button className="quiet-btn" onClick={() => void m.call("cancel-source-batch")}>Stop search</button>
      </>
    );
  else if (hold) body = <p className="bar-text" aria-hidden="true" />;
  else if (s.kind === "none") body = (
    <>
      <p className="quiet bar-text">Select songs to download</p>
      <button className="primary" disabled={m.state.busy || !m.selectableCount} onClick={() => void m.downloadPlaylist()}>Download playlist</button>
    </>
  );
  else if (s.kind === "needs-review")
    body = (
      <>
        <div className="bar-text">
          <p role="status">{count(s.missing)} {s.missing === 1 ? "song needs" : "songs need"} a source</p>
          <small className="quiet auto-note">{summary ? summary + ". " : ""}Auto-approves only exact YouTube Music matches. Others wait for you.</small>
        </div>
        {pending.length > 0 ? (
          <>
            <button className="primary" disabled={m.state.busy} onClick={() => void m.autoFind()}>Auto-find sources ({pending.length})</button>
            <button className="quiet-btn" disabled={m.state.busy} onClick={() => m.reviewNext()}>Review manually</button>
          </>
        ) : (
          <button className="primary" disabled={m.state.busy} onClick={() => m.reviewNext()}>Review next song</button>
        )}
      </>
    );
  else if (s.kind === "ready")
    body = (
      <>
        <p className="bar-text quiet" role="status">All sources approved</p>
        <label className="field-inline">
          <span className="sr-only">Audio format</span>
          <select aria-label="Audio format" value={m.format} onChange={(e) => m.setFormat(e.target.value)}>
            {FORMATS.map((f) => <option key={f} value={f}>{f === "original" ? "Original audio" : f.toUpperCase()}</option>)}
          </select>
        </label>
        <button className="link dest" title={audioFolder} onClick={onChooseFolder}>{m.state.playlistTitle || destinationLabel(audioFolder)} ▾</button>
        <button className="primary" disabled={m.state.busy} onClick={() => void m.enqueue()}>{m.allChosen ? "Queue playlist" : <>Queue {count(s.count)} {s.count === 1 ? "song" : "songs"}</>}</button>
      </>
    );
  else
    body = (
      <p className="bar-text added" role="status">
        <span className="added-check"><Icon name="check" size={14} stroke={2.6} /></span>
        {s.added > 0 ? <>{plural(s.added, "song", "songs")} added to Queue</> : null}
        {s.added > 0 && s.duplicates > 0 ? " · " : null}
        {s.duplicates > 0 ? <>{s.duplicates} already in Queue</> : null}
        {" · "}
        <button className="link" onClick={onOpenQueue}>View Queue</button>
      </p>
    );
  return (
    <footer className={"action-bar " + s.kind} data-phase={phase} inert={phase !== "playlist" || undefined}>
      <Crate m={m} reduced={reduced} theme={theme} />
      {body}
    </footer>
  );
}
