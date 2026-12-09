import React, { useEffect, useRef, useState } from "react";
import { ActiveRow, AttentionRow, DoneRow, WaitingRow } from "../components/JobPoster";
import { EmptyState, StripTray } from "../components/Specimen";
import { Roll } from "../components/Nav";
import { useFlip } from "../lib/motion";
import { queueGroups } from "../lib/queueCounts";
import { attentionPlacement } from "../lib/tabs";

const statusMap = (jobs) => new Map(jobs.map((j) => [j.id, j.status]));

function useViewportWidth() {
  const [w, setW] = useState(() => innerWidth);
  useEffect(() => {
    const on = () => setW(innerWidth);
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  return w;
}

function Group({ id, title, count, reduced, aside, children }) {
  return (
    <section className="qgroup" aria-labelledby={"qg-" + id}>
      <div className="qgroup-head">
        <h2 id={"qg-" + id}>
          <span>{title}</span> <Roll value={count} reduced={reduced} />
          <span className="sr-only"> {count}</span>
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

// Active transfers first. Needs attention sits above them for 1-2 failures, and in a right-hand
// column with 3 or more failures or on a window at least 1280 px wide.
export function Queue({ jobs, api, act, setModal, reduced, go }) {
  const root = useRef(null);
  const vw = useViewportWidth();
  const [seen, setSeen] = useState(() => statusMap(jobs));
  const [linger, setLinger] = useState(() => new Set()); // finished rows held for their saved settle
  const [fresh, setFresh] = useState(() => new Set()); // jobs that just failed (their message types in)
  // Derived during render, so a finished row never flashes into "Finished today" before its settle.
  const cur = statusMap(jobs);
  let moved = false;
  const nextLinger = new Set(linger),
    nextFresh = new Set(fresh);
  for (const [id, st] of cur) {
    const was = seen.get(id);
    if (was === st) continue;
    moved = true;
    if (st === "completed" && (was === "running" || was === "paused")) nextLinger.add(id);
    if (st === "failed" && was && was !== "failed") nextFresh.add(id);
  }
  if (moved || cur.size !== seen.size) {
    setSeen(cur);
    if (nextLinger.size !== linger.size) setLinger(nextLinger);
    if (nextFresh.size !== fresh.size) setFresh(nextFresh);
  }
  useEffect(() => {
    if (!linger.size) return;
    const t = setTimeout(() => setLinger(new Set()), reduced ? 0 : 900);
    return () => clearTimeout(t);
  }, [linger, reduced]);
  useEffect(() => {
    if (!fresh.size) return;
    const t = setTimeout(() => setFresh(new Set()), 1200);
    return () => clearTimeout(t);
  }, [fresh]);

  const g = queueGroups(jobs, { linger });
  const { attention: failed, downloading, waiting, done: doneToday, doneShown: shownDone } = g;
  const sig = [failed, downloading, waiting, shownDone].map((l) => l.map((j) => j.id).join(",")).join("|");
  useFlip(root, sig, { dur: 200 });

  if (!failed.length && !downloading.length && !waiting.length && !doneToday.length)
    return (
      <EmptyState art={<StripTray />} className="queue-empty">
        <p className="statement">Nothing downloading. Search to add something.</p>
        <p>
          <button className="link" onClick={() => go("search")}>
            Go to Search
          </button>
        </p>
      </EmptyState>
    );
  const common = { api, act, setModal, go };
  const place = attentionPlacement(failed.length, vw);
  const attention = failed.length > 0 && (
    <Group
      id="attention"
      title="Needs attention"
      count={g.counts.attention}
      reduced={reduced}
      aside={
        failed.length > 1 && (
          <button className="quiet-btn" onClick={() => failed.forEach((j) => act(() => api.jobAction(j.id, "resume")))}>
            Retry all
          </button>
        )
      }
    >
      <ul className="qlist">
        {failed.map((j) => (
          <AttentionRow key={j.id} job={j} fresh={fresh.has(j.id)} {...common} />
        ))}
      </ul>
    </Group>
  );
  return (
    <div className={"queue place-" + place} ref={root}>
      {place === "above" && attention}
      <div className="q-cols">
        <div className="q-main">
          {downloading.length > 0 && (
            <Group id="downloading" title="Downloading" count={g.counts.downloading} reduced={reduced}>
              <ul className="qlist qactive">
                {downloading.map((j) => (
                  <ActiveRow key={j.id} job={j} reduced={reduced} {...common} />
                ))}
              </ul>
            </Group>
          )}
          {waiting.length > 0 && (
            <Group id="waiting" title="Waiting" count={g.counts.waiting} reduced={reduced}>
              <ul className="qlist">
                {waiting.map((j) => (
                  <WaitingRow key={j.id} job={j} {...common} />
                ))}
              </ul>
            </Group>
          )}
          {doneToday.length > 0 && (
            <Group
              id="done"
              title="Finished today"
              count={g.counts.done}
              reduced={reduced}
              aside={
                <button className="link" onClick={() => go("library")}>
                  See all in Library →
                </button>
              }
            >
              <ul className="qlist">
                {shownDone.map((j) => (
                  <DoneRow key={j.id} job={j} {...common} />
                ))}
              </ul>
            </Group>
          )}
        </div>
        {place === "side" && <aside className="q-side">{attention}</aside>}
      </div>
    </div>
  );
}
