import React from "react";
import { BROWSE } from "./searchLogic";

const G = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" };
const GLYPH = {
  live: (<><path d="M3 12h2.5l2-6 3 12 3-9 2 5 1.5-2H21" /></>),
  docs: (<><rect x="3.5" y="5.5" width="17" height="13" rx="1" /><path d="M3.5 9.5h17M7 5.5v4M12 5.5v4M17 5.5v4" /></>),
  study: (<><path d="M4 6.5c3-1.5 5.5-1.5 8 0 2.5-1.5 5-1.5 8 0V19c-3-1.5-5.5-1.5-8 0-2.5-1.5-5-1.5-8 0Z" /><path d="M12 6.5V19" /></>),
  mv: (<><rect x="3.5" y="5.5" width="17" height="13" rx="1" /><path d="m10 9.5 5 2.5-5 2.5Z" /></>),
  pod: (<><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>),
  tiny: (<><path d="M3.5 17.5h17M6 17.5V11h12v6.5" /><path d="M9 11V7.5h6V11" /></>),
};

// Before a search: recent searches as removable pills, and Browse tiles that run a preset query.
export function Browse({ recents, notice, onPick, onRemove, onClear, onRetry, onAimHue }) {
  return (
    <div className="browse">
      {notice ? (
        <p className="browse-notice" role="status">
          {notice.kind === "error" ? notice.message : <>No results for <b>{notice.q}</b>. Try fewer words.</>}
          {notice.kind === "error" ? <button type="button" className="link" onClick={onRetry}>Try again</button> : null}
        </p>
      ) : null}
      {recents.length ? (
        <section className="rc" aria-label="Recent searches">
          <header><h2>Recent</h2><button type="button" className="link" onClick={onClear}>Clear all</button></header>
          <ul>
            {recents.slice(0, 12).map((q) => (
              <li key={q} className="pill">
                <button type="button" className="pill-go" onClick={() => onPick(q)}>{q}</button>
                <button type="button" className="pill-x" aria-label={"Remove " + q} onClick={() => onRemove(q)}>×</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="bw" aria-label="Browse">
        <h2>Browse</h2>
        <ul>
          {BROWSE.map((b, i) => (
            <li key={b.id} style={{ "--h": b.hue, "--i": i }}>
              <button type="button" className="bw-tile" onClick={() => onPick(b.query)} onPointerEnter={() => onAimHue(b.hue)} onFocus={() => onAimHue(b.hue)}>
                <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" {...G}>{GLYPH[b.id]}</svg>
                <span>{b.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
