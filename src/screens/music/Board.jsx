import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Cover } from "./Cover";
import { LikedArt } from "./LikedArt";
import { DISC_SLIDE, HOT_SCALE, groupCollections, plural, scatterLayout, tileSide, timeText } from "./musicLogic";
import { Record } from "../../components/Record";
import { useCoverTheme } from "../../lib/useCoverColor";
import { playlistCardTheme } from "../../lib/coverTheme";
import { cubicBezier, EASE } from "../../lib/motion";

// The deal: 90 ms apart, the last tile no later than 1.5 s after the first.
export const DEAL = (i) => Math.min(i * 90, 1500);

/* ---------- the record spins up fast and settles ----------
   The disc turns 0 -> 1800 degrees over 2600 ms on the authored curve. It hands over to the steady
   33 1/3 rpm turn (one per 1.8 s) at the moment the curve has slowed to exactly that speed, so the
   disc never stalls or jumps at the hand-off. */
export const SPIN = { turns: 1800, ms: 2600, easing: "cubic-bezier(.15,.6,.3,1)", steady: 1800 };
const curve = cubicBezier(0.15, 0.6, 0.3, 1);
export const HANDOFF = (() => {
  const want = 360 / SPIN.steady; // degrees per ms at one turn per 1.8 s
  for (let t = 0.2; t < 1; t += 0.0005) {
    const v = ((curve(t + 0.0005) - curve(t)) / 0.0005) * (SPIN.turns / SPIN.ms);
    if (v <= want) return t * SPIN.ms;
  }
  return SPIN.ms;
})();
const angleOf = (el) => {
  const r = getComputedStyle(el).rotate;
  const n = parseFloat(r);
  return Number.isFinite(n) ? (/turn/.test(r) ? n * 360 : n) : 0;
};
function useDiscSpin(ref, on, reduced) {
  const st = useRef({ anim: null, raf: 0, angle: 0 });
  useEffect(() => {
    const el = ref.current;
    const s = st.current;
    if (!el?.animate) return;
    const stop = () => {
      cancelAnimationFrame(s.raf);
      if (s.anim) {
        const a = angleOf(el);
        s.anim.cancel();
        s.anim = null;
        el.style.rotate = `${a % 360}deg`;
      }
    };
    if (!on || reduced) {
      stop();
      return;
    }
    el.style.rotate = "0deg";
    const burst = el.animate([{ rotate: "0deg" }, { rotate: SPIN.turns + "deg" }], { duration: SPIN.ms, easing: SPIN.easing, fill: "forwards" });
    s.anim = burst;
    const watch = () => {
      if (s.anim !== burst) return;
      if ((burst.currentTime ?? 0) >= HANDOFF) {
        const from = angleOf(el);
        burst.cancel();
        s.anim = el.animate([{ rotate: from + "deg" }, { rotate: from + 360 + "deg" }], { duration: SPIN.steady, iterations: Infinity, easing: "linear" });
        return;
      }
      s.raf = requestAnimationFrame(watch);
    };
    s.raf = requestAnimationFrame(watch);
    return stop;
  }, [on, reduced]);
}

function previewBounds(t, boardWidth) {
  const { tw, left, disc } = t;
  const slide = t.side * DISC_SLIDE * t.dir;
  const center = t.side / 2;
  const padding = t.side * 0.15;
  const discLeft = (t.side - disc) / 2 + slide;
  const leftLimit = center + (4 - t.x - center) / HOT_SCALE;
  const rightLimit = center + (boardWidth - 4 - t.x - center) / HOT_SCALE;
  const cardLeft = Math.max(leftLimit, Math.min(left, discLeft, 0) - padding);
  const cardRight = Math.min(rightLimit, Math.max(t.side, left + tw, discLeft + disc) + padding);
  return { cardLeft, cardRight };
}

function neighborShifts(tiles, active, width, height) {
  const shifts = new Map();
  if (!active) return shifts;

  const gap = 8;
  const { cardLeft, cardRight } = previewBounds(active, width);
  const toBoardX = (edge) => active.x + active.side / 2 + (edge - active.side / 2) * HOT_SCALE;
  const extra = active.side * (0.67 * HOT_SCALE - 0.5);
  const obstacles = [{
    left: toBoardX(cardLeft), right: toBoardX(cardRight),
    top: active.y - extra, bottom: active.y + active.side + extra,
  }];
  const neighbors = tiles.filter((tile) => tile !== active).map((tile) => {
    const half = tile.side / 2;
    const angle = tile.rot * Math.PI / 180;
    const radius = half * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
    return { tile, radius, x: tile.x + half, y: tile.y + half };
  });

  const touches = (x, y, radius, box) =>
    x + radius > box.left - gap && x - radius < box.right + gap &&
    y + radius > box.top - gap && y - radius < box.bottom + gap;

  // Each displaced cover joins the queue and clears room around its new position.
  for (const obstacle of obstacles) {
    for (const { tile, x, y, radius } of neighbors) {
      if (shifts.has(tile) || !touches(x, y, radius, obstacle)) continue;

      const xs = [x, radius, width - radius];
      const ys = [y, radius, height - radius];
      for (const box of obstacles) {
        xs.push(box.left - gap - radius, box.right + gap + radius);
        ys.push(box.top - gap - radius, box.bottom + gap + radius);
      }

      let closest;
      let distance = Infinity;
      for (const nx of xs) {
        if (nx < radius || nx > width - radius) continue;
        for (const ny of ys) {
          if (ny < radius || ny > height - radius) continue;
          const travel = (nx - x) ** 2 + (ny - y) ** 2;
          if (travel >= distance || obstacles.some((box) => touches(nx, ny, radius, box))) continue;
          closest = { x: nx, y: ny };
          distance = travel;
        }
      }
      if (!closest) continue;

      const { x: nx, y: ny } = closest;
      shifts.set(tile, `${nx - x}px ${ny - y}px`);
      obstacles.push({ left: nx - radius, right: nx + radius, top: ny - radius, bottom: ny + radius });
    }
  }
  return shifts;
}

function Tile({ c, t, boardWidth, shift, hot, chosen, count, time, reduced, onEnter, onLeave, onOpen }) {
  const theme = useCoverTheme(c.artwork, c.key);
  const cardTheme = useMemo(() => playlistCardTheme(theme), [theme]);
  const spin = useRef(null);
  const [seen, setSeen] = useState(false); // the disc is only drawn once a tile has been hot
  useEffect(() => void (hot && setSeen(true)), [hot]);
  useDiscSpin(spin, hot, reduced);
  const tone = playlistLight(c, theme);
  const disc = t.disc;
  const slide = t.side * DISC_SLIDE * t.dir;
  const { tw, left } = t;
  const { cardLeft, cardRight } = previewBounds(t, boardWidth);
  return (
    <li
      className="mu-tile"
      data-tile={c.key}
      data-hot={hot || undefined}
      data-chosen={chosen || undefined}
      data-dir={t.dir > 0 ? "right" : "left"}
      style={{ left: t.x, top: t.y, width: t.side, height: t.side, "--neighbor-shift": shift, "--s": t.side + "px", "--rot": t.rot + "deg", "--slide": slide + "px", "--rule-c": tone }}
      onPointerEnter={(e) => e.pointerType === "mouse" && onEnter(c.key)}
      onPointerLeave={(e) => e.pointerType === "mouse" && onLeave(c.key)}
      onFocus={() => onEnter(c.key)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onLeave(c.key)}
    >
      <span
        className="mu-preview-card"
        aria-hidden="true"
        style={{ left: cardLeft, width: cardRight - cardLeft, "--card-a": cardTheme.washA, "--card-b": cardTheme.washB }}
      />
      <span className="mu-disc" aria-hidden="true" style={{ width: disc, height: disc, top: (t.side - disc) / 2, left: (t.side - disc) / 2 }} onClick={(e) => onOpen(c.key, e.currentTarget.parentElement.querySelector(".mu-cover"))}>
        <span className="mu-spin" ref={spin}>
          {seen ? <Record size={disc} label={c.liked ? "#ff8c69" : theme.accent} labelInk={theme.accentInk} /> : null}
        </span>
      </span>
      <button
        className="mu-face"
        onClick={(e) => onOpen(c.key, e.currentTarget.querySelector(".mu-cover"))}
        aria-label={`${c.title}, ${count}${time ? ", " + time : ""}`}
      >
        <span className="mu-cover">{c.liked ? <LikedArt /> : <Cover src={c.artwork} lazy />}</span>
      </button>
      <div
        className="mu-info"
        aria-hidden="true"
        style={{ left, width: tw, "--ink-t": cardTheme.title, "--ink-s": cardTheme.text, fontSize: Math.round(t.side * 0.125 + 3) + "px" }}
      >
        <small className="mu-preview-label">{c.liked ? "Your library" : "Playlist"}</small>
        <b className="mu-name">{c.title}</b>
        <small className="mu-count num">{count}{time ? " · " + time : ""}</small>
      </div>
    </li>
  );
}

// Stage 1: every playlist is a tile, scattered. Liked Songs first, then Spotify's order.
export function Board({ m, phase, chosenId, onOpen, reduced, restoreScroll, onReady }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hoverId, setHoverId] = useState(null);
  const box = useRef(null), field = useRef(null);
  const timers = useRef({ open: 0 });
  const rows = useMemo(() => [{ id: "liked", key: "liked", title: "Liked Songs", liked: true }, ...groupCollections(m.playlists)], [m.playlists]);
  const sizeOf = (c) => m.sizes.get(c.key);
  const songsOf = (c) => {
    const p = m.previews.get(c.key);
    if (c.liked) return p?.count ?? sizeOf(c)?.n ?? (m.activeID === "liked" && m.tracks.length ? m.tracks.length : undefined);
    return c.count ?? sizeOf(c)?.n;
  };
  const sides = rows.map((c) => tileSide(songsOf(c)));
  const seed = rows.map((c) => c.key).join("|");
  const layout = useMemo(
    () => (size.w ? scatterLayout({ width: size.w, height: size.h, sides, seed, reduced }) : null),
    [size.w, size.h, seed, sides.join(","), reduced],
  );

  useLayoutEffect(() => {
    const el = box.current;
    const read = () => setSize((p) => (p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!layout) return;
    box.current.scrollTop = restoreScroll || 0;
    onReady?.(box.current);
  }, [!!layout, phase]);
  // the deal: in order, each tile fades in and rises 24 px from 0.9, 550 ms, 90 ms apart (cap 1.5 s).
  // A return from a playlist waits for the cover to land first.
  const dealt = useRef(false);
  useLayoutEffect(() => {
    if (!layout || dealt.current || phase === "leaving") return;
    dealt.current = true;
    if (reduced) return;
    const base = phase === "entering" ? 300 : 0;
    field.current?.querySelectorAll(".mu-tile").forEach((t, i) => {
      if (phase === "entering" && t.dataset.tile === chosenId) return; // the cover is about to land here
      const o = { duration: 550, delay: base + DEAL(i), easing: EASE.out, fill: "backwards" };
      t.animate([{ opacity: 0, translate: "0 24px", scale: 0.9 }, { opacity: 1, translate: "0 0", scale: 1 }], o);
      const h = field.current.querySelector(`[data-halo="${CSS.escape(t.dataset.tile)}"]`);
      h?.animate([{ opacity: 0 }, { opacity: getComputedStyle(h).opacity }], { ...o, easing: "linear" });
    });
  }, [!!layout]);
  // opening a playlist: every other tile shrinks to 0.9 and fades, 30 ms apart
  useLayoutEffect(() => {
    if (phase !== "leaving" || reduced) return;
    field.current?.querySelectorAll(".mu-tile").forEach((t, i) => {
      const halo = field.current.querySelector(`[data-halo="${CSS.escape(t.dataset.tile)}"]`);
      if (t.dataset.tile === chosenId) {
        halo?.animate([{ opacity: getComputedStyle(halo).opacity }, { opacity: 0 }], { duration: 500, fill: "forwards", easing: "linear" });
        return;
      }
      const o = { duration: 320, delay: Math.min(i * 30, 600), easing: EASE.out, fill: "forwards" };
      t.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.9 }], o);
      halo?.animate([{ opacity: getComputedStyle(halo).opacity }, { opacity: 0 }], o);
    });
  }, [phase]);

  const enter = (id) => {
    setHoverId(id);
    clearTimeout(timers.current.open);
    timers.current.open = setTimeout(() => m.requestPreview(id), 150);
  };
  const leave = (id) => {
    clearTimeout(timers.current.open);
    setHoverId((h) => (h === id ? null : h));
  };
  useEffect(() => () => clearTimeout(timers.current.open), []);

  const countOf = (c) => {
    const n = songsOf(c);
    return n === undefined ? "Saved songs" : plural(n, "song", "songs");
  };
  const timeOf = (c) => {
    const s = sizeOf(c)?.s;
    return s ? timeText(s) : null;
  };
  const order = layout ? layout.tiles.map((t, i) => ({ t, i })).sort((a, b) => a.t.row - b.t.row || a.t.x - b.t.x) : [];
  const activeTile = phase === "rest" && !reduced ? layout?.tiles[rows.findIndex((c) => c.key === hoverId)] : null;
  const shifts = useMemo(() => neighborShifts(layout?.tiles, activeTile, size.w, layout?.height), [layout, activeTile, size.w]);
  const empty = rows.length === 1 && !m.playlists.length;
  return (
    <div className="mu-board" ref={box} data-phase={phase}>
      {empty ? (
        <div className="mu-board-empty">
          <p className="quiet" role="status">{m.state.busy ? "Loading your playlists…" : "No playlists loaded."}</p>
          <button className="link" disabled={m.state.busy} onClick={() => void m.call("playlists")}>Load playlists</button>
        </div>
      ) : null}
      <div className="mu-field" ref={field} style={{ height: layout?.height || 0 }}>
        {layout ? (
          <>
            <div className="mu-halos" aria-hidden="true">
              {order.map(({ t, i }) => {
                const c = rows[i];
                return <HaloOf key={c.key} c={c} t={t} shift={shifts.get(t)} hot={hoverId === c.key} waiting={phase === "entering" && chosenId === c.key} />;
              })}
            </div>
            <ul className="mu-tiles" aria-label="Playlists">
              {order.map(({ t, i }) => {
                const c = rows[i];
                return (
                  <Tile
                    key={c.key}
                    c={c}
                    t={t}
                    boardWidth={size.w}
                    shift={shifts.get(t)}
                    hot={hoverId === c.key}
                    chosen={chosenId === c.key}
                    count={countOf(c)}
                    time={timeOf(c)}
                    reduced={reduced}
                    onEnter={enter}
                    onLeave={leave}
                    onOpen={onOpen}
                  />
                );
              })}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}

const playlistLight = (collection, theme) =>
  collection.liked ? "var(--primary)" : theme.neutral ? "var(--muted)" : theme.halo;

function HaloOf({ c, t, hot, shift, waiting }) {
  const theme = useCoverTheme(c.artwork, c.key);
  const tone = playlistLight(c, theme);
  const pad = t.side * 0.3;
  return (
    <i
      className="mu-halo"
      data-halo={c.key}
      data-hot={hot || undefined}
      data-waiting={waiting || undefined}
      style={{ left: t.x - pad, top: t.y - pad, width: t.side * 1.6, height: t.side * 1.6, "--neighbor-shift": shift, "--halo": tone, "--halo-o": theme.mode === "dark" ? 0.55 : 0.35, "--halo-hot": theme.mode === "dark" ? 0.8 : 0.5 }}
    />
  );
}
