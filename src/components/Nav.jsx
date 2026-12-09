import React, { useLayoutEffect, useRef, useState } from "react";
import { makeSpring } from "../lib/spring";
import { SPRING, barStyle, useTween } from "../lib/motion";

// One number that rolls upward when its value changes.
export function Roll({ value, reduced }) {
  const [pair, setPair] = useState({ prev: value, cur: value });
  const strip = useRef(null);
  const last = useRef(value);
  useLayoutEffect(() => {
    if (value === last.current) return;
    const from = last.current;
    last.current = value;
    if (reduced) return void setPair({ prev: value, cur: value });
    setPair({ prev: from, cur: value });
    const el = strip.current;
    if (!el) return;
    const dir = Number(value) >= Number(from) ? 1 : -1;
    el.dataset.dir = dir;
    const sp = makeSpring(0, (k) => (el.style.transform = `translateY(${-k * dir}em)`), {
      ...SPRING.gentle,
      reduced,
    });
    sp.jump(0);
    sp.to(1, () => {
      setPair({ prev: value, cur: value });
      el.style.transform = "";
    });
    return () => sp.stop();
  }, [value, reduced]);
  const down = pair.prev !== pair.cur && Number(pair.cur) < Number(pair.prev);
  return (
    <span className="roll num" aria-hidden="true">
      <span className="roll-strip" ref={strip} style={down ? { marginTop: "-1em" } : undefined}>
        {down ? (
          <>
            <span>{pair.cur}</span>
            <span>{pair.prev}</span>
          </>
        ) : (
          <>
            <span>{pair.prev}</span>
            {pair.prev !== pair.cur && <span>{pair.cur}</span>}
          </>
        )}
      </span>
    </span>
  );
}

export function Activity({ activity, go, reduced }) {
  const { running, waiting, failed, percent } = activity;
  const pct = Math.round(useTween(Math.round(percent * 100), { reduced }));
  const bar = barStyle(percent);
  if (!running && !waiting && !failed) return null;
  const busy = running || waiting;
  const label = running ? `Downloading ${running}, ${pct} percent` : waiting ? `Waiting ${waiting}` : "";
  const full = [label, failed ? `${failed} ${failed === 1 ? "needs" : "need"} attention` : ""].filter(Boolean).join(". ");
  return (
    <button className="activity" data-activity onClick={() => go("queue")} aria-label={full + ". Open Queue"} title="Open Queue">
      {busy && (
        <span className="activity-line">
          <span>{running ? "Downloading" : "Waiting"}</span>
          <Roll value={running || waiting} reduced={reduced} />
          {running > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="num activity-pct">{pct}%</span>
            </>
          )}
        </span>
      )}
      {failed > 0 && (
        <span className="activity-line bad">
          {busy && <span aria-hidden="true">·</span>}
          <Roll value={failed} reduced={reduced} />
          <span>{failed === 1 ? "needs" : "need"} attention</span>
        </span>
      )}
      {running > 0 && (
        <span className="activity-bar" aria-hidden="true">
          <i style={{ transform: `scaleX(${bar.scale})`, transitionDuration: bar.duration + "ms", transitionTimingFunction: bar.easing }} />
        </span>
      )}
    </button>
  );
}

// Wordmark and text tabs. A 2px ink line springs between the tabs; Ctrl+1…5 jump to them.
export function Nav({ items, page, go, count, reduced, activity }) {
  const refs = useRef({}),
    line = useRef(null),
    sx = useRef(null),
    sw = useRef(null),
    first = useRef(true);
  useLayoutEffect(() => {
    const el = refs.current[page];
    if (!el || !line.current) return;
    const apply = () => {
      line.current.style.transform = `translateX(${sx.current.value}px) scaleX(${sw.current.value})`;
    };
    if (!sx.current) {
      sx.current = makeSpring(el.offsetLeft, apply, { ...SPRING.snappy, reduced: () => document.documentElement.classList.contains("reduced") });
      sw.current = makeSpring(el.offsetWidth, apply, { ...SPRING.snappy, reduced: () => document.documentElement.classList.contains("reduced") });
    }
    if (first.current) {
      first.current = false;
      sx.current.jump(el.offsetLeft);
      sw.current.jump(el.offsetWidth);
    } else {
      sx.current.to(el.offsetLeft);
      sw.current.to(el.offsetWidth);
    }
  }, [page]);
  return (
    <header className="topbar">
      <span className="wordmark">ClipDock</span>
      <nav className="tabs" aria-label="Main">
        {items.map(([id, label], i) => (
          <button
            key={id}
            ref={(el) => (refs.current[id] = el)}
            data-nav={id}
            className={"tab" + (page === id ? " active" : "")}
            onClick={() => go(id)}
            aria-current={page === id ? "page" : undefined}
            aria-label={label}
            aria-keyshortcuts={"Control+" + (i + 1)}
            title={`${label} (Ctrl+${i + 1})`}
          >
            <span className="tab-label">{label}</span>
            {id === "queue" && count > 0 && (
              <span className="tab-count">
                (<Roll value={count} reduced={reduced} />)
              </span>
            )}
          </button>
        ))}
        <i className="tab-line" ref={line} aria-hidden="true" />
      </nav>
      <Activity activity={activity} go={go} reduced={reduced} />
    </header>
  );
}
