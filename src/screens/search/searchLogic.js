// Pure helpers for the Ambient search (ClipDock 6.1). No React, no DOM; unit-tested in tests/search-ambient.test.cjs.
import { LONG_SECS, channelOf, isSong, isUrl } from "./clusterLayout.js";

export const SCOPES = [["all", "All"], ["videos", "Videos"], ["songs", "Songs"], ["long", "Long mixes"], ["channels", "Channels"]];
export const PAGE = 20; // one search page; anything after it is "More results"
export const BATCH_CAP = 100; // the backend queues at most this many in one go

export const isLong = (i) => Number.isFinite(i.duration) && i.duration > LONG_SECS;
export function inScope(item, scope) {
  switch (scope) {
    case "videos": return !isSong(item);
    case "songs": return isSong(item);
    case "long": return isLong(item);
    default: return true; // all, channels
  }
}
export const applyScope = (items, scope) => (scope === "all" || scope === "channels" ? items : items.filter((i) => inScope(i, scope)));
export const scopeCounts = (items) => Object.fromEntries(SCOPES.map(([id]) => [id, id === "all" ? items.length : id === "channels" ? new Set(items.map(channelOf)).size : items.filter((i) => inScope(i, id)).length]));

const words = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
// How well a result reads like the query: shared words in the title count most, then the channel.
export function queryScore(item, query) {
  const q = new Set(words(query));
  if (!q.size) return 0;
  const t = new Set(words(item.title)), c = new Set(words(item.uploader));
  let n = 0;
  for (const w of q) n += t.has(w) ? 1 : c.has(w) ? 0.6 : 0;
  return n / q.size;
}
// Ranks by query score, then by the order YouTube returned. The first of these is the Top result.
export function rankResults(items, query) {
  return items.map((item, n) => ({ item, n, s: queryScore(item, query) })).sort((a, b) => b.s - a.s || a.n - b.n).map((x) => x.item);
}
export function layoutResults(items, query, { best = 4 } = {}) {
  const ranked = rankResults(items, query);
  const top = ranked[0] || null;
  const matches = ranked.slice(1, 1 + best);
  const used = new Set([top?.id, ...matches.map((m) => m.id)]);
  const rest = items.filter((i) => !used.has(i.id));
  const first = new Set(items.slice(0, PAGE).map((i) => i.id));
  const shelf = (id, title, list) => ({ id, title, items: list });
  const shelves = [
    shelf("songs", "Songs", rest.filter((i) => first.has(i.id) && isSong(i))),
    shelf("videos", "Videos", rest.filter((i) => first.has(i.id) && !isSong(i) && !isLong(i))),
    shelf("long", "Long mixes", rest.filter((i) => first.has(i.id) && !isSong(i) && isLong(i))),
    shelf("more", "More results", rest.filter((i) => !first.has(i.id))),
  ];
  return { top, matches, shelves: shelves.filter((s) => s.items.length) };
}
// Channels scope: one shelf per channel, biggest first (ties keep result order).
export function channelShelves(items) {
  const by = new Map();
  items.forEach((it, n) => {
    const k = channelOf(it);
    if (!by.has(k)) by.set(k, { id: "ch:" + k, title: k, items: [], first: n, channel: true });
    by.get(k).items.push(it);
  });
  return [...by.values()].sort((a, b) => b.items.length - a.items.length || a.first - b.first);
}

/* ---------- ticks ---------- */
export const toggleId = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
export const addIds = (list, ids) => [...list, ...ids.filter((i) => !list.includes(i))];
export const removeIds = (list, ids) => list.filter((i) => !ids.includes(i));
// Shift-click: everything between the anchor and the target in the same row, inclusive.
export function rangeBetween(ids, anchor, target) {
  const a = ids.indexOf(anchor), b = ids.indexOf(target);
  if (b < 0) return [];
  if (a < 0) return [target];
  return ids.slice(Math.min(a, b), Math.max(a, b) + 1);
}
export const allTicked = (ids, selected) => ids.length > 0 && ids.every((i) => selected.includes(i));
// "Select all in Songs (12)", or "Clear Songs (12)" once they are all ticked.
export const selectAllLabel = (title, ids, selected) => `${allTicked(ids, selected) ? "Clear" : "Select all in"} ${title} (${ids.length})`;
export function capBatch(ids, cap = BATCH_CAP) {
  return { ids: ids.slice(0, cap), over: Math.max(0, ids.length - cap) };
}
export const batchLabel = (n, cap = BATCH_CAP) => `Download ${Math.min(n, cap)}`;
export const batchNote = (n, cap = BATCH_CAP) => (n > cap ? `ClipDock queues ${cap} at a time. The first ${cap} of ${n} will go; tick the rest again afterwards.` : "");

/* ---------- presentation ---------- */
export const BROWSE = [
  { id: "live", label: "Live sessions", query: "live session full set", hue: 18 },
  { id: "docs", label: "Documentaries", query: "full documentary", hue: 205 },
  { id: "study", label: "Study mixes", query: "study mix 2 hours", hue: 150 },
  { id: "mv", label: "Music videos", query: "official music video", hue: 330 },
  { id: "pod", label: "Podcasts", query: "podcast full episode", hue: 48 },
  { id: "tiny", label: "Tiny desk", query: "tiny desk concert", hue: 270 },
];
// Title words, each with its stagger step, for the hero's word-by-word entrance.
export const titleWords = (title) => String(title || "").split(/\s+/).filter(Boolean).map((w, i) => ({ w, i }));
export const WORD_STEP = 60;
export const HOVER_SWAP_MS = 300, HOVER_RETURN_MS = 600;
export { isUrl };
