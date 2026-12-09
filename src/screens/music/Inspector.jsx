import React, { useState } from "react";
import { Cover } from "./Cover";
import { formatDelta, formatTime, mismatchReasons, nextToReview } from "./musicLogic";

export function Review({ m, track }) {
  const [link, setLink] = useState("");
  const idx = track.index;
  const cands = m.matches[idx] || [];
  const loading = m.finding === idx;
  const err = m.failed.get(idx);
  const ok = m.approved[idx];
  const another = nextToReview(m.tracks, m.selected, m.approved, idx);
  const more = another != null && another !== idx;
  return (
    <div className="review">
      <header className="review-head">
        <Cover src={track.artwork} className="review-thumb" />
        <div>
          <p className="quiet">Source for</p>
          <h3 className="insp-title">{track.title}</h3>
        </div>
        <button className="icon-btn" aria-label="Close review" onClick={() => m.closeReview()}>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
        </button>
      </header>
      <div className="review-body">
        {loading ? (
          <p className="review-state" role="status">Finding sources for {track.title}…</p>
        ) : err ? (
          <div className="review-state" role="alert">
            <p>{err}</p>
            <button className="primary" disabled={m.state.busy} onClick={() => void m.find(idx)}>Retry</button>
          </div>
        ) : !cands.length ? (
          <div className="review-state">
            <p>No YouTube match found.</p>
            <button className="primary" disabled={m.state.busy} onClick={() => void m.find(idx, false, "find-recording")}>Find this recording</button>
          </div>
        ) : (
          <ul className="cands" role="list" aria-label="YouTube sources">
            {cands.map((c) => {
              const reasons = mismatchReasons(track, c);
              const delta = (c.item.duration || 0) - (track.duration || 0);
              const picked = ok === c.item.id;
              return (
                <li key={c.item.id} className={"cand" + (picked ? " picked" : "")}>
                  <Cover src={c.item.thumbnail} lazy />
                  <div className="cand-copy">
                    <b>{c.item.title}</b>
                    <span>{c.item.uploader}{c.source ? <> · <span className={"src-tag" + (c.source === "YouTube Music" ? " ytm-on" : "")}>{c.source}</span></> : null}</span>
                    <span className="num">
                      {formatTime(c.item.duration)} <em className={Math.abs(delta) >= 15 ? "off" : ""}>({formatDelta(delta)})</em>
                    </span>
                    {reasons.length ? <span className="reason">{reasons.join(" · ")}</span> : null}
                    <details className="estimate">
                      <summary>Details</summary>
                      <span>Match estimate <span className="num">{c.score}%</span></span>
                      {c.reasons?.length ? <span>{c.reasons.join(" · ")}</span> : null}
                    </details>
                  </div>
                  <div className="cand-actions">
                    <button className="link" onClick={() => void m.call("source", idx, c.item.id)}>Preview</button>
                    <button
                      className={picked ? "quiet-btn on" : "primary"}
                      aria-pressed={picked}
                      onClick={() => void m.approve(idx, c.item.id)}
                    >
                      {picked ? (m.state.auto?.[idx] ? "Auto-approved ✓" : "Approved ✓") : "Approve source"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <footer className="review-foot">
        {m.rematched.has(idx) && !ok ? <p className="quiet" role="status">Previous approval cleared. Choose a source again.</p> : null}
        {!ok && !loading ? (
          <>
            <form className="review-source-link" onSubmit={(event) => {
              event.preventDefault();
              void m.find(idx, false, "match-link", link.trim());
            }}>
              <label className="quiet small" htmlFor={`source-link-${idx}`}>YouTube source link</label>
              <div className="review-store-links">
                <input id={`source-link-${idx}`} type="url" value={link} onChange={(event) => setLink(event.target.value)} required />
                <button className="quiet-btn" disabled={m.state.busy || !link.trim()}>Check link</button>
              </div>
            </form>
            <div className="review-stores">
              <p className="quiet small">Look for an artist download</p>
              <div className="review-store-links">
                <button className="quiet-btn" onClick={() => void m.call("download-store", idx, "bandcamp")}>Search Bandcamp</button>
                <button className="quiet-btn" onClick={() => void m.call("download-store", idx, "soundcloud")}>Search SoundCloud</button>
              </div>
            </div>
            {track.recordingSources?.length ? (
              <div className="review-stores">
                <p className="quiet small">Links for this recording</p>
                <div className="review-store-links">
                  {track.recordingSources.map(({ label }) => (
                    <button key={label} className="quiet-btn" onClick={() => void m.call("recording-store", idx, label)}>{label}</button>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : null}
        <div className="review-foot-row">
          {cands.length || err ? (
            <button className="link" disabled={loading || m.state.busy} onClick={() => void m.find(idx, false, "find-recording")}>Find this recording</button>
          ) : null}
          {ok && more ? <button className="primary" onClick={() => m.reviewNext(idx)}>Review next song</button> : null}
        </div>
      </footer>
    </div>
  );
}
