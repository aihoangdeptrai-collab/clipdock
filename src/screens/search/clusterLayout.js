// Pure helpers for the Light Table search (ClipDock 6.0 section 4). No React, no DOM.
import { hashString } from "../../lib/palette.js";

export const URL_RE = /^\s*(https?:\/\/\S+|(?:www\.)?(?:youtube\.com|youtu\.be)\/\S+)\s*$/i;
export const isUrl = (q) => URL_RE.test(String(q || ""));

/* ---------- duration steps and chip filters ---------- */
export const LONG_SECS = 20 * 60;
export const SHORT_SECS = 4 * 60;
export function sizeStep(duration) {
  if (!Number.isFinite(duration) || duration < SHORT_SECS) return 0; // small
  return duration <= LONG_SECS ? 1 : 2; // medium, large
}
const NOT_SONG = /\b(full|documentary|tutorial|how to|how a|mix|podcast|vlog|review|walk|expedition|teardown|session|ambience|lesson)\b/i;
export function isSong(item) {
  const title = item.title || "", who = item.uploader || "", d = item.duration;
  if (/- topic$/i.test(who.trim())) return true;
  if (/official (audio|music video|lyric)|\(audio\)|\[audio\]|\blyrics?\b/i.test(title)) return true;
  return Number.isFinite(d) && d >= 60 && d <= 480 && /\s[-–—]\s/.test(title) && !NOT_SONG.test(title);
}
export const CHIPS = [
  ["all", "All"], ["videos", "Videos"], ["songs", "Songs"], ["long", "Long"], ["short", "Short"],
];
export function matchesChip(item, chip) {
  switch (chip) {
    case "videos": return !isSong(item);
    case "songs": return isSong(item);
    case "long": return Number.isFinite(item.duration) && item.duration > LONG_SECS;
    case "short": return Number.isFinite(item.duration) && item.duration < SHORT_SECS;
    default: return true;
  }
}
export const applyFilter = (items, chip) => (chip === "all" ? items : items.filter((i) => matchesChip(i, chip)));

/* ---------- channel clusters ---------- */
export const TOP_CLUSTERS = 4;
export const channelOf = (i) => (i.uploader || "").trim() || "YouTube";
export function groupClusters(items, top = TOP_CLUSTERS) {
  const by = new Map();
  items.forEach((it, n) => {
    const k = channelOf(it);
    if (!by.has(k)) by.set(k, { label: k, items: [], first: n });
    by.get(k).items.push(it);
  });
  const ranked = [...by.values()].sort((a, b) => b.items.length - a.items.length || a.first - b.first);
  const main = ranked.slice(0, top).map((c, i) => ({ id: "c" + i + ":" + c.label, label: c.label, items: c.items, other: false }));
  const rest = ranked.slice(top).flatMap((c) => c.items).sort((a, b) => items.indexOf(a) - items.indexOf(b));
  if (rest.length) main.push({ id: "others", label: "Others", items: rest, other: true });
  return main;
}
export const channelCount = (items) => new Set(items.map(channelOf)).size;

/* ---------- seeded randomness ---------- */
export function rng(seed) {
  let s = hashString(String(seed)) || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)), ((s ^= s >>> 16) >>> 0) / 4294967296);
}

/* ---------- table layout ---------- */
const RATIO = 16 / 9;
const BORDER = 4;
export const STEP_SCALE = [0.74, 0.88, 1];
// Splits `rect` among weighted items by recursive balanced cuts along the longer side.
function partition(entries, rect) {
  if (entries.length === 1) return [{ id: entries[0].id, ...rect }];
  const total = entries.reduce((a, e) => a + e.w, 0);
  let acc = 0, cut = 1, best = Infinity;
  for (let i = 1; i < entries.length; i++) {
    acc += entries[i - 1].w;
    const d = Math.abs(acc - total / 2);
    if (d < best) (best = d), (cut = i);
  }
  const a = entries.slice(0, cut), b = entries.slice(cut);
  const wa = a.reduce((s, e) => s + e.w, 0) / total;
  if (rect.w >= rect.h) {
    const w1 = rect.w * wa;
    return [...partition(a, { x: rect.x, y: rect.y, w: w1, h: rect.h }), ...partition(b, { x: rect.x + w1, y: rect.y, w: rect.w - w1, h: rect.h })];
  }
  const h1 = rect.h * wa;
  return [...partition(a, { x: rect.x, y: rect.y, w: rect.w, h: h1 }), ...partition(b, { x: rect.x, y: rect.y + h1, w: rect.w, h: rect.h - h1 })];
}

// The best column count for n photos in a w x h box (maximises the photo that fits).
function bestGrid(n, w, h, ratio = RATIO, extraH = 0) {
  let best = { cols: 1, rows: n, cell: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const cw = w / cols, ch = (h - extraH) / rows;
    const cell = Math.min(cw, ch * ratio);
    if (cell > best.cell) best = { cols, rows, cell };
  }
  return best;
}

export const LABEL_H = 30;
// layoutTable: clusters across a w x h table. Deterministic for (seed, input). Returns
// { photos: { [id]: {x,y,w,h,rot,cluster,order,step} }, labels: { [clusterId]: {x,y,w,h} } }.
// x,y is the top-left of the unrotated photo (border included); rot in degrees.
export function layoutTable(clusters, { w, h, seed = "", pad = 20 }) {
  const photos = {}, labels = {};
  if (!clusters.length || w < 40 || h < 40) return { photos, labels };
  const rand = rng("table:" + seed);
  const entries = clusters.map((c) => ({ id: c.id, w: c.items.length + 0.6 }));
  const regions = partition(entries, { x: 0, y: 0, w, h });
  const byId = new Map(regions.map((r) => [r.id, r]));
  for (const c of clusters) {
    const r = byId.get(c.id);
    const inner = { x: r.x + pad, y: r.y + pad, w: Math.max(40, r.w - pad * 2), h: Math.max(40, r.h - pad * 2) };
    const n = c.items.length;
    const g = bestGrid(n, inner.w, inner.h, RATIO, LABEL_H);
    const cellW = inner.w / g.cols, cellH = (inner.h - LABEL_H) / g.rows;
    const base = Math.min(cellW * 0.94, cellH * RATIO * 0.94);
    // the last row is centred when it is not full
    c.items.forEach((it, k) => {
      const col = k % g.cols, row = Math.floor(k / g.cols);
      const inRow = row === g.rows - 1 ? n - row * g.cols : g.cols;
      const shift = ((g.cols - inRow) * cellW) / 2;
      const step = sizeStep(it.duration);
      const pw = Math.max(48, base * STEP_SCALE[step]);
      const ph = pw / RATIO;
      const jx = (rand() - 0.5) * Math.max(0, cellW - pw) * 0.7, jy = (rand() - 0.5) * Math.max(0, cellH - ph) * 0.7;
      photos[it.id] = {
        x: inner.x + shift + col * cellW + (cellW - pw) / 2 + jx,
        y: inner.y + LABEL_H + row * cellH + (cellH - ph) / 2 + jy,
        w: pw, h: ph, rot: Math.round((rand() * 10 - 5) * 10) / 10, cluster: c.id, order: k, step,
      };
    });
    const corner = rand() < 0.5;
    labels[c.id] = { x: inner.x, y: inner.y, w: Math.min(inner.w, 260), h: 24, corner };
  }
  return { photos, labels };
}

// Compact windows: each cluster is a wrapped row of photos under its label. Returns the same shape
// plus the total content height.
export function layoutStack(clusters, { w, seed = "", pad = 24, photoW = 150 }) {
  const photos = {}, labels = {};
  const rand = rng("stack:" + seed);
  let y = pad;
  for (const c of clusters) {
    labels[c.id] = { x: pad, y, w: Math.min(w - pad * 2, 280), h: 24 };
    y += LABEL_H;
    const cols = Math.max(1, Math.floor((w - pad * 2 + 10) / (photoW + 10)));
    const pw = Math.min(photoW, (w - pad * 2 - (cols - 1) * 10) / cols);
    const ph = pw / RATIO;
    c.items.forEach((it, k) => {
      const col = k % cols, row = Math.floor(k / cols);
      photos[it.id] = { x: pad + col * (pw + 10), y: y + row * (ph + 14), w: pw, h: ph, rot: Math.round((rand() * 6 - 3) * 10) / 10, cluster: c.id, order: k, step: sizeStep(it.duration) };
    });
    y += Math.ceil(c.items.length / cols) * (ph + 14) + 12;
  }
  return { photos, labels, height: y + pad };
}

// Contact sheet for one cluster: 4 columns, 16:9, rotation 0.
export function layoutContact(cluster, { w, pad = 24, cols = 4, gap = 14 }) {
  const photos = {};
  const cw = (w - pad * 2 - gap * (cols - 1)) / cols, ch = cw / RATIO;
  const top = pad + LABEL_H + 8;
  cluster.items.forEach((it, k) => {
    const col = k % cols, row = Math.floor(k / cols);
    photos[it.id] = { x: pad + col * (cw + gap), y: top + row * (ch + gap), w: cw, h: ch, rot: 0, cluster: cluster.id, order: k, step: 1 };
  });
  const rows = Math.ceil(cluster.items.length / cols);
  return { photos, labels: { [cluster.id]: { x: pad, y: pad, w: 300, h: 24 } }, height: top + rows * (ch + gap) + pad };
}

// Largest overlap between two photos as a share of the smaller one (unrotated boxes).
export function maxOverlap(photos) {
  const list = Object.values(photos);
  let worst = 0;
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 0 && oy > 0) worst = Math.max(worst, (ox * oy) / Math.min(a.w * a.h, b.w * b.h));
    }
  return worst;
}

/* ---------- recent searches ---------- */
export const RECENT_MAX = 20;
export function addRecent(list, q, max = RECENT_MAX) {
  const t = String(q || "").trim();
  if (!t) return list;
  return [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, max);
}
export const removeRecent = (list, q) => list.filter((x) => x !== q);

/* ---------- hover preview: one owner at a time ---------- */
export const PREVIEW_FRAMES = ["", "1", "2", "3"];
export function createPreviewOwner() {
  let owner = null;
  return {
    claim(id) {
      const prev = owner;
      owner = id;
      return prev; // the caller stops the previous owner
    },
    release(id) {
      if (owner === id) owner = null;
    },
    get owner() {
      return owner;
    },
    isOwner: (id) => owner === id,
  };
}
export const previewURL = (id, frame) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${frame}.jpg`;

/* ---------- suggestions: local data only (recents, earlier result titles and channels, Library titles) ---------- */
export const SUGGEST_MAX = 7;
export function suggest(query, { recents = [], titles = [], channels = [], library = [] } = {}, max = SUGGEST_MAX) {
  const q = String(query || "").trim().toLowerCase();
  if (!q || isUrl(query)) return [];
  const seen = new Set([q]);
  const out = [];
  const take = (list, kind, pred) => {
    for (const raw of list) {
      const t = String(raw || "").trim();
      const k = t.toLowerCase();
      if (!t || seen.has(k) || !pred(k)) continue;
      seen.add(k);
      out.push({ text: t, kind, prefix: k.startsWith(q) });
    }
  };
  for (const pred of [(k) => k.startsWith(q), (k) => k.includes(q)])
    for (const [list, kind] of [[recents, "recent"], [channels, "channel"], [titles, "title"], [library, "library"]]) take(list, kind, pred);
  return out.slice(0, max);
}
