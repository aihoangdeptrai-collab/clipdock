import React, { memo, useEffect, useRef, useState } from "react";
import { duration } from "../../util";
import { MediaFrame } from "../../components/MediaFrame";
import { Icon } from "../../icons";
import { channelOf } from "./clusterLayout";
import { selectAllLabel } from "./searchLogic";

export const Tick = React.forwardRef(function Tick({ on, title, onToggle, className = "" }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={(on ? "Untick " : "Tick ") + title}
      tabIndex={-1}
      className={"tick " + className + (on ? " on" : "")}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(e);
      }}
    >
      <Icon name="check" size={12} stroke={3} />
    </button>
  );
});

// Moves focus between cards: Left/Right inside a shelf, Up/Down to the same place in the next shelf.
function moveFocus(e, shelfEl) {
  const cards = [...shelfEl.querySelectorAll("[data-card]")];
  const at = cards.indexOf(e.currentTarget.closest("[data-card]"));
  let to = null;
  if (e.key === "ArrowRight") to = cards[Math.min(cards.length - 1, at + 1)];
  else if (e.key === "ArrowLeft") to = cards[Math.max(0, at - 1)];
  else if (e.key === "Home") to = cards[0];
  else if (e.key === "End") to = cards.at(-1);
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const shelves = [...document.querySelectorAll("[data-shelf-row]")];
    const next = shelves[shelves.indexOf(shelfEl) + (e.key === "ArrowDown" ? 1 : -1)];
    const list = next ? [...next.querySelectorAll("[data-card]")] : [];
    to = list[Math.min(list.length - 1, at)];
  } else return false;
  e.preventDefault();
  to?.querySelector(".sc-body")?.focus();
  to?.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

/* A card tilts toward the pointer (up to 8 and 6 degrees, 600 px perspective, scale 1.06) with a light
   sheen sliding across the picture. Keyboard focus only scales it. All of it is written straight to
   the element from one animation frame, so hovering never costs a React render. */
function useTilt(ref, enabled) {
  const raf = useRef(0);
  const move = (e) => {
    if (!enabled || e.pointerType !== "mouse") return;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
    const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      el.dataset.tilt = "on";
      el.style.setProperty("--ry", (nx * 6).toFixed(2) + "deg");
      el.style.setProperty("--rx", (-ny * 8).toFixed(2) + "deg");
      el.style.setProperty("--sheen", (50 + nx * 50).toFixed(1) + "%");
    });
  };
  const leave = () => {
    cancelAnimationFrame(raf.current);
    const el = ref.current;
    if (!el) return;
    delete el.dataset.tilt;
    el.style.removeProperty("--ry");
    el.style.removeProperty("--rx");
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return { onPointerMove: move, onPointerLeave: leave };
}

// A 16:9 card: picture, duration, a tick circle, two lines of title and the channel.
export function Card({ item, ticked, tab, reduced, quality, onTick, onOpen, onAim, onHold, onRelease, shelfRef }) {
  const ref = useRef(null);
  const tilt = useTilt(ref, !reduced);
  return (
    <li className="sc-li" data-card={item.id}>
      <article
        ref={ref}
        className={"sc-card" + (ticked ? " ticked" : "")}
        {...tilt}
        onPointerEnter={(e) => e.pointerType === "mouse" && (onAim(item), onHold(item))}
        onPointerLeave={(e) => {
          tilt.onPointerLeave(e);
          onRelease(item);
        }}
        onFocus={() => onAim(item)}
      >
        <button
          className="sc-body"
          data-result={item.id}
          tabIndex={tab ? 0 : -1}
          aria-haspopup="dialog"
          aria-label={`${item.title}, ${channelOf(item)}, ${duration(item.duration)}${ticked ? ", ticked" : ""}`}
          onClick={(e) => (e.shiftKey ? (e.preventDefault(), onTick(e)) : onOpen(item))}
          onKeyDown={(e) => {
            if (e.key === " " && !e.ctrlKey) {
              e.preventDefault();
              onTick(e);
            } else if (shelfRef.current) moveFocus(e, shelfRef.current);
          }}
        >
          <span className="sc-pic">
            <MediaFrame src={item.thumbnail} kind="video" lazy />
            <span className="sc-dur num">{duration(item.duration)}</span>
            <i className="sc-sheen" aria-hidden="true" />
          </span>
          <span className="sc-title">{item.title}</span>
          <span className="sc-sub">{channelOf(item)}</span>
        </button>
        <Tick on={ticked} title={item.title} onToggle={onTick} className="sc-tick" />
      </article>
    </li>
  );
}

// A row in "Best matches": small picture, title, channel and length.
export function MatchRow({ item, ticked, tab, onTick, onOpen, onAim, onHold, onRelease, listRef }) {
  return (
    <li
      className={"bm-row" + (ticked ? " ticked" : "")}
      data-card={item.id}
      onPointerEnter={(e) => e.pointerType === "mouse" && (onAim(item), onHold(item))}
      onPointerLeave={() => onRelease(item)}
      onFocus={() => onAim(item)}
    >
      <button
        className="bm-body"
        data-result={item.id}
        tabIndex={tab ? 0 : -1}
        aria-haspopup="dialog"
        aria-label={`${item.title}, ${channelOf(item)}, ${duration(item.duration)}${ticked ? ", ticked" : ""}`}
        onClick={(e) => (e.shiftKey ? (e.preventDefault(), onTick(e)) : onOpen(item))}
        onKeyDown={(e) => {
          if (e.key === " " && !e.ctrlKey) (e.preventDefault(), onTick(e));
          else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            const rows = [...listRef.current.querySelectorAll(".bm-body")];
            const to = rows[rows.indexOf(e.currentTarget) + (e.key === "ArrowDown" ? 1 : -1)];
            if (to) (e.preventDefault(), to.focus());
          }
        }}
      >
        <span className="bm-pic"><MediaFrame src={item.thumbnail} kind="video" lazy /></span>
        <span className="bm-text">
          <span className="bm-title">{item.title}</span>
          <span className="bm-sub">{channelOf(item)} · <span className="num">{duration(item.duration)}</span></span>
        </span>
      </button>
      <Tick on={ticked} title={item.title} onToggle={onTick} className="bm-tick" />
    </li>
  );
}

// A horizontal shelf of cards: arrows, snap points, "Select all in Songs (12)", and an optional trailer.
export const Shelf = memo(function Shelf({ shelf, selected, reduced, quality, index, onTick, onTickAll, onOpen, onAim, onHold, onRelease, trailer, channel }) {
  const row = useRef(null), scroller = useRef(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const ids = shelf.items.map((i) => i.id);
  const read = () => {
    const el = scroller.current;
    if (el) setEdge({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
  };
  useEffect(() => {
    read();
    const ro = new ResizeObserver(read);
    scroller.current && ro.observe(scroller.current);
    return () => ro.disconnect();
  }, [shelf.items.length]);
  const page = (dir) => {
    const el = scroller.current;
    el?.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.8), behavior: reduced ? "auto" : "smooth" });
  };
  const first = ids.find((i) => selected.includes(i)) ?? ids[0];
  return (
    <section className="shelf" style={{ "--i": index }} aria-label={shelf.title} data-shelf-row ref={row}>
      <header className="shelf-head">
        <h3>
          {channel ? <span className="shelf-ava" aria-hidden="true">{shelf.title.slice(0, 1).toUpperCase()}</span> : null}
          {shelf.title} <small className="num">{shelf.items.length}</small>
        </h3>
        <button type="button" className="link shelf-all" onClick={() => onTickAll(shelf)}>{selectAllLabel(shelf.title, ids, selected)}</button>
        <span className="shelf-arrows">
          <button type="button" className="arrow" aria-label={`Scroll ${shelf.title} left`} disabled={edge.start} onClick={() => page(-1)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
          </button>
          <button type="button" className="arrow" aria-label={`Scroll ${shelf.title} right`} disabled={edge.end} onClick={() => page(1)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
          </button>
        </span>
      </header>
      <div className="shelf-scroll" ref={scroller} onScroll={read}>
        <ul className="shelf-list">
          {shelf.items.map((it) => (
            <Card
              key={it.id}
              item={it}
              ticked={selected.includes(it.id)}
              tab={it.id === first}
              reduced={reduced}
              quality={quality}
              shelfRef={row}
              onTick={(e) => onTick(shelf, it, e)}
              onOpen={onOpen}
              onAim={onAim}
              onHold={onHold}
              onRelease={onRelease}
            />
          ))}
          {trailer ? <li className="sc-li sc-trailer">{trailer}</li> : null}
        </ul>
      </div>
    </section>
  );
});
