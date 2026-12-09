import { contrast, hashString } from "../../lib/palette.js";
// Pure helpers for the Music screen (unit-tested in tests/music-state.test.cjs).
// Kept free of React and of the DOM so they can be loaded by node's test runner.

export const SELECT_CAP = 10000;
export const BREAKPOINT = 1160;
export const CANVAS_WAIT = 180;

export const formatTime = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "—");

export const formatDelta = (secs) => {
  const a = Math.abs(Math.round(secs));
  return `${secs < 0 ? "−" : "+"}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
};

// Above the loaded playlist limit, the label describes the capped selection.
export const bulkLabel = (total, cap = SELECT_CAP) => (total > cap ? `Select first ${cap}` : `Select all ${total}`);

export const selectableIndices = (tracks) => tracks.filter((t) => !t.unavailable).map((t) => t.index);
export const bulkTarget = (tracks, cap = SELECT_CAP) => selectableIndices(tracks).slice(0, cap);

// Collections are keyed by ID, never by name: two playlists may share a title.
export const collectionKey = (c) => (c.id === "liked" || c.id === undefined ? "liked" : String(c.id));
export function groupCollections(playlists) {
  const seen = new Map();
  return playlists.map((p) => {
    const key = collectionKey(p);
    seen.set(key, (seen.get(key) || 0) + 1);
    return { ...p, key };
  });
}
export const findCollection = (playlists, id) => playlists.find((p) => String(p.id) === String(id));

// Which collection ID is the loaded one? Prefer the remembered ID when its title matches the loaded
// title, so a duplicate name resolves to the playlist the user actually opened.
export function resolveActiveID(playlists, loadedTitle, remembered) {
  if (!loadedTitle) return remembered && (remembered === "liked" || findCollection(playlists, remembered)) ? remembered : null;
  if (loadedTitle === "Liked Songs" && (remembered === "liked" || !remembered)) return "liked";
  const r = remembered && findCollection(playlists, remembered);
  if (r && r.title === loadedTitle) return String(r.id);
  const byTitle = playlists.find((p) => p.title === loadedTitle);
  return byTitle ? String(byTitle.id) : loadedTitle === "Liked Songs" ? "liked" : null;
}

// Stale-response guard. Every async lookup takes a token; a result is applied only while the token
// is still the newest one AND it was issued for the same track.
export function createTokenGuard() {
  let n = 0;
  return {
    issue(id) {
      return { n: ++n, id };
    },
    invalidate() {
      n++;
    },
    isCurrent(token, id) {
      return !!token && token.n === n && (id === undefined || token.id === id);
    },
  };
}

export const needsSource = (selected, approved) => selected.filter((i) => !approved[i]);

// First selected song, in list order, that still needs a source.
export function nextToReview(tracks, selected, approved, after) {
  const sel = new Set(selected);
  const list = tracks.filter((t) => sel.has(t.index) && !approved[t.index]);
  if (after !== undefined) {
    const later = list.find((t) => t.index > after);
    if (later) return later.index;
  }
  return list.length ? list[0].index : null;
}

// none / needs-review / ready / queued / duplicate
export function actionBarState({ selected, approved, queued }) {
  if (queued && (queued.added > 0 || queued.duplicates > 0)) {
    return { kind: queued.duplicates > 0 ? "duplicate" : "queued", added: queued.added, duplicates: queued.duplicates };
  }
  if (!selected.length) return { kind: "none" };
  const missing = needsSource(selected, approved).length;
  if (missing) return { kind: "needs-review", missing };
  return { kind: "ready", count: selected.length };
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// "Music · ClipDock" from a Windows or POSIX path.
export function destinationLabel(path) {
  const parts = String(path || "").split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts.slice(-2).join(" · ") : "Choose folder";
}

export function sourceState({ id, approved, matches, finding, failed, auto, active }) {
  if (finding === id || active?.has(id)) return "Finding…";
  if (approved[id]) return auto?.[id] ? "Auto ✓" : "Approved ✓";
  if (failed?.has(id)) return "No match";
  const m = matches[id];
  if (!m) return "—";
  return m.length ? "Needs review" : "No match";
}
// "YTM" when the approved source came from YouTube Music.
export function approvedSource(index, approved, matches) {
  return matches[index]?.find((c) => c.item.id === approved[index])?.source || null;
}
// Ticked, available songs that Auto-find would still search (no approval, no earlier result).
export const autoPending = (tracks, selected, approved, matches) => {
  const sel = new Set(selected);
  return tracks.filter((t) => sel.has(t.index) && !t.unavailable && !approved[t.index] && !matches[t.index]?.length).map((t) => t.index);
};

// Why a candidate might be the wrong song. Spotify's own warnings first, then what we can compute.
export function mismatchReasons(track, candidate) {
  const out = [...(candidate.warnings || [])];
  const diff = (candidate.item.duration || 0) - (track.duration || 0);
  const has = (re) => out.some((w) => re.test(w));
  if (!has(/live/i) && /\blive\b/i.test(candidate.item.title || "") && !/\blive\b/i.test(track.title || "")) out.unshift("Live version");
  if (track.duration && candidate.item.duration && Math.abs(diff) >= 15 && !has(/duration/i)) out.push(`Duration differs by ${formatTime(Math.abs(diff))}`);
  return out;
}

// Contrast-checked accent: the sampled colour if it reads at 3:1 on the page, else the theme colour.
export function safeAccent(hot, paper, ink, contrast, hexToRgb) {
  try {
    return contrast(hexToRgb(hot), hexToRgb(paper)) >= 3 ? hot : ink;
  } catch {
    return ink;
  }
}

export const clampIndex = (i, len) => Math.max(0, Math.min(len - 1, i));

// Header status line: shown only while restoring a session or after an error.
export const looksLikeError = (s) => /could not|couldn't|can't|cannot|failed|error|denied|expired|unable|not allowed|timed out|rejected/i.test(s || "");
export function statusLine(state) {
  if (!state) return "";
  if (!state.connected && state.busy) return state.status || "Restoring your Spotify session…";
  if (state.connected && looksLikeError(state.status)) return state.status;
  return "";
}

// The crate shows at most 12 records; the rest become "+N".
export const CRATE_MAX = 12;
export function crateStack(selected, max = CRATE_MAX) {
  return { shown: selected.slice(0, max), more: Math.max(0, selected.length - max) };
}

// "4 h 12 m" from seconds; under an hour, "42 m".
export function timeText(seconds) {
  const m = Math.round((seconds || 0) / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} m` : `${m} m`;
}
export const totalTime = (tracks) => timeText(tracks.reduce((a, t) => a + (t.duration || 0), 0));

// Tile grid: how many columns, and how wide each tile, fill `width` evenly with tiles of lo..hi px.
export function tileGrid(width, { lo = 160, hi = 184, gap = 16 } = {}) {
  let n = Math.max(1, Math.ceil((width + gap) / (hi + gap)));
  let size = (width - gap * (n - 1)) / n;
  if (size < lo && n > 1) {
    const m = n - 1, s2 = (width - gap * (m - 1)) / m;
    if (s2 <= hi + 6) (n = m), (size = s2);
  }
  return { cols: n, size: Math.floor(size * 10) / 10 };
}

/* ---------- the scattered board (ClipDock 6.1) ---------- */
// Tile side by song count: bigger playlists are a little bigger. Unknown counts use a middle size.
export const tileSide = (songs) => Math.round(Math.max(112, Math.min(220, 96 + 6.5 * Math.sqrt(Math.max(0, songs ?? 40)))));
export const TILE_GAP = 60; // the spec asks for at least 48; the extra gives each halo room
const mulberry = (seed) => {
  let a = hashString(String(seed)) || 1;
  return () => ((a = (a + 0x6d2b79f5) | 0), (((t) => ((t ^ (t >>> 14)) >>> 0) / 4294967296)(Math.imul(a ^ (a >>> 15), 1 | a) ^ (Math.imul(a ^ (a >>> 7), 61 | a) + a ^ a))));
};
// How much room a ±5° rotation takes on each side of a square.
const swing = (side) => Math.ceil(side * 0.046);
// Where the disc and its caption go. A hovered tile is drawn 8% larger about its centre, so both are
// measured after that growth. The disc slides right when the caption fits there, otherwise left; the
// caption is at most 240 px wide and never reaches past the board edge.
export const DISC_RATIO = 0.96, DISC_SLIDE = 0.55, TEXT_MIN = 140, TEXT_MAX = 240, HOT_SCALE = 1.08, EDGE = 8, TUCK = 14;
export function reveal(x, side, width) {
  const inset = (side * (1 - DISC_RATIO)) / 2, disc = side * DISC_RATIO, c = side / 2;
  const grow = (rel) => c + (rel - c) * HOT_SCALE; // a point's place on the board, relative to the tile's left edge
  const ungrow = (abs) => c + (abs - c) / HOT_SCALE;
  const rightEdge = side * DISC_SLIDE + inset + disc; // disc's right edge when slid right
  const leftEdge = -side * DISC_SLIDE + inset; // disc's left edge when slid left
  const roomRight = (width - EDGE - x - grow(rightEdge - TUCK)) / HOT_SCALE;
  const roomLeft = (x + grow(leftEdge + TUCK) - EDGE) / HOT_SCALE;
  const discFitsRight = x + grow(rightEdge) <= width - EDGE, discFitsLeft = x + grow(leftEdge) >= EDGE;
  let dir;
  if (discFitsRight && roomRight >= TEXT_MIN) dir = 1;
  else if (discFitsLeft && roomLeft >= TEXT_MIN) dir = -1;
  else dir = roomRight >= roomLeft ? 1 : -1;
  const room = Math.max(0, dir > 0 ? roomRight : roomLeft);
  const tw = Math.floor(Math.max(Math.min(TEXT_MAX, room), Math.min(88, room)));
  // the caption starts a little behind the disc (tucked) and runs away from it
  const left = dir > 0 ? rightEdge - TUCK : leftEdge + TUCK - tw;
  void ungrow;
  return { dir, room, tw, left, disc: Math.round(disc) };
}
export const revealSide = (x, side, width) => {
  const r = reveal(x, side, width);
  return { dir: r.dir, room: r.room };
};
// A deterministic loose scatter: tiles go into rows in order; every row's spare width is shared out
// by seeded random weights, each tile floats a little inside its row band, and each gets a seeded
// rotation of 1.2 to 5 degrees. Edge to edge (rotation included) tiles are never closer than `gap`.
// `height` lets a short board spread out vertically. Returns tile boxes and the content height.
export function scatterLayout({ width, height = 0, sides, seed = "", gap = TILE_GAP, padX = 52, padTop = 64, padBottom = 72, reduced = false }) {
  const rnd = mulberry(seed);
  const W = Math.max(0, width - padX * 2);
  const sw = sides.map(swing);
  const box = sides.map((s, i) => s + sw[i] * 2);
  const rows = [];
  let cur = [], used = 0;
  box.forEach((b, i) => {
    if (cur.length && used + gap + b > W) (rows.push(cur), (cur = []), (used = 0));
    used += (cur.length ? gap : 0) + b;
    cur.push(i);
  });
  if (cur.length) rows.push(cur);
  const JITTER = 30; // a tile floats up to this far inside its band
  // inner spare width per row, so the last (short) row is not stretched wider than the rest
  const spare = rows.map((r) => W - r.reduce((a, i) => a + box[i], 0) - gap * (r.length - 1));
  const typical = rows.length > 1 ? [...spare.slice(0, -1).map((v, k) => v / Math.max(1, rows[k].length - 1))].sort((a, b) => a - b)[Math.floor((rows.length - 1) / 2)] : Infinity;
  const bands = rows.map((r) => Math.max(...r.map((i) => box[i])) + JITTER);
  const content = padTop + bands.reduce((a, b) => a + b, 0) + gap * (rows.length - 1) + padBottom;
  const extraV = height > content && rows.length ? Math.min(90, (height - content) / (rows.length + 1)) : 0;
  const out = new Array(sides.length);
  let y = padTop + extraV;
  rows.forEach((r, ri) => {
    const slots = r.length + 1;
    const weights = Array.from({ length: slots }, (_, k) => (k === 0 || k === slots - 1 ? 0.5 : 0.6) + rnd());
    const inner = Math.max(0, spare[ri]);
    const cap = typical === Infinity ? Infinity : Math.max(24, typical * 1.3);
    const total = weights.reduce((a, b) => a + b, 0);
    let shares = weights.map((w) => (inner * w) / total);
    let overflow = 0;
    shares = shares.map((v, k) => {
      if (k > 0 && k < slots - 1 && v > cap) return (overflow += v - cap), cap;
      return v;
    });
    if (overflow) (shares[0] += overflow / 2), (shares[slots - 1] += overflow / 2);
    let x = padX + shares[0];
    r.forEach((i, k) => {
      const side = sides[i];
      const dy = rnd() * (bands[ri] - box[i]);
      const mag = 1.2 + rnd() * 3.8;
      const rot = reduced ? 0 : (rnd() < 0.5 ? -mag : mag);
      const left = x + sw[i];
      out[i] = { i, x: Math.round(left * 10) / 10, y: Math.round((y + dy + sw[i]) * 10) / 10, side, rot: Math.round(rot * 100) / 100, row: ri, ...reveal(left, side, width) };
      x += box[i] + gap + shares[k + 1];
    });
    y += bands[ri] + gap;
  });
  const height2 = Math.max(height, rows.length ? y - gap + padBottom : 0);
  return { tiles: out, height: Math.ceil(height2), rows: rows.length, gap };
}
// The smallest edge-to-edge distance between rotated tiles (bounding boxes), for tests.
export function minTileGap(tiles) {
  let min = Infinity;
  const bb = tiles.map((t) => {
    const a = (Math.abs(t.rot) * Math.PI) / 180, e = t.side * (Math.cos(a) + Math.sin(a)), c = t.side / 2;
    return { l: t.x + c - e / 2, r: t.x + c + e / 2, t: t.y + c - e / 2, b: t.y + c + e / 2 };
  });
  for (let i = 0; i < bb.length; i++)
    for (let j = i + 1; j < bb.length; j++) {
      const dx = Math.max(bb[i].l - bb[j].r, bb[j].l - bb[i].r), dy = Math.max(bb[i].t - bb[j].b, bb[j].t - bb[i].b);
      min = Math.min(min, dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy));
    }
  return min;
}
// Text colours for the hover caption: the cover's tones if they read on the board, else the board's own.
export function boardTone(theme, paper, ink) {
  const ok = (c) => c && contrast(c, paper) >= 4.5;
  return { title: ok(theme?.title) ? theme.title : ink, text: ok(theme?.text) ? theme.text : ink, themed: ok(theme?.title) && ok(theme?.text) };
}
