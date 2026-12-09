import React from "react";
import { derivePhases } from "../lib/tabs";

// A fine rail in five fixed segments. A segment fills only from a real signal (see derivePhases):
// the transfer segment follows the reported percent; check, assembly and verify show a shimmer while
// they are the current step. With no signal at all the whole rail shimmers under "Working…".
export function PhaseRail({ job, label = true }) {
  const ph = derivePhases(job);
  const unknown = ph.current === "working" && !ph.frozen && ph.label === "Working…";
  const name = ph.label + (ph.percent != null ? " " + ph.percent + " percent" : "");
  return (
    <div className="phases" data-frozen={ph.frozen || undefined} role="group" aria-label={"Progress: " + name}>
      <div className={"ph-rail" + (unknown ? " ph-unknown" : "")} aria-hidden="true">
        {ph.segments.map((s) => (
          <span key={s.id} className={"ph ph-" + s.id} data-state={s.state}>
            <i className={s.state === "active" && s.fill == null ? "indet" : ""} style={{ transform: `scaleX(${s.fill == null ? 1 : s.fill})` }} />
            {s.state === "active" ? (
              <svg className="ph-mark" width="9" height="6" viewBox="0 0 9 6">
                <path d="M0.75 0.75 4.5 5 8.25 0.75" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
              </svg>
            ) : null}
          </span>
        ))}
        {unknown ? <i className="ph-all indet" /> : null}
      </div>
      {label ? (
        <div className="ph-names" aria-hidden="true">
          {ph.segments.map((s) => (
            <span key={s.id} className={"ph-name ph-" + s.id + (s.state === "active" ? " now" : "")}>
              {s.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
