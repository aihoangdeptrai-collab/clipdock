"use strict";
const { createHash } = require("node:crypto");
const redirect = "http://127.0.0.1:43827/callback";
function validID(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9]{22}$/.test(id))
    throw Error("Invalid Spotify ID");
  return id;
}
function authorization(clientID, verifier, state) {
  if (!/^[a-f\d]{32}$/i.test(clientID))
    throw Error("Enter the 32-character Spotify Client ID.");
  return (
    "https://accounts.spotify.com/authorize?" +
    new URLSearchParams({
      client_id: clientID,
      response_type: "code",
      redirect_uri: redirect,
      scope:
        "playlist-read-private playlist-read-collaborative user-library-read",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      state,
    })
  );
}
function callback(path, state) {
  const u = new URL(path, redirect);
  if (
    u.origin !== new URL(redirect).origin ||
    u.pathname !== "/callback" ||
    u.hash ||
    u.searchParams.getAll("state").length !== 1 ||
    !state ||
    u.searchParams.get("state") !== state
  )
    throw Error("Spotify sign-in state did not match.");
  if (u.searchParams.has("error")) throw Error("Spotify sign-in was declined.");
  const code = u.searchParams.get("code");
  if (u.searchParams.getAll("code").length !== 1 || !code || code.length > 4096)
    throw Error("Missing authorization code.");
  return code;
}
function apiURL(text) {
  const u = new URL(text);
  if (
    u.protocol !== "https:" ||
    u.hostname !== "api.spotify.com" ||
    u.port ||
    u.username ||
    u.password ||
    u.hash ||
    !u.pathname.startsWith("/v1/")
  )
    throw Error("Unexpected Spotify pagination address.");
  return u;
}
function artwork(images) {
  return (
    (Array.isArray(images) ? images : [])
      .filter((i) => {
        if (!i || typeof i.url !== "string") return false;
        try {
          const u = new URL(i.url);
          return u.protocol === "https:" && !u.username && !u.password;
        } catch {
          return false;
        }
      })
      .sort(
        (a, b) =>
          Math.abs((a.width || 300) - 300) - Math.abs((b.width || 300) - 300),
      )[0]?.url || null
  );
}
function trackPage(root) {
  if (!Array.isArray(root.items))
    throw Error(
      "Spotify did not return playlist items. Check ownership or collaboration access.",
    );
  let skipped = 0;
  const tracks = [];
  for (const [pos, row] of root.items.entries()) {
    const t = row?.item ?? row?.track;
    if (
      !t ||
      row.is_local ||
      t.is_local ||
      t.type !== "track" ||
      t.is_playable === false ||
      !t.id ||
      !t.name
    ) {
      skipped++;
      continue;
    }
    validID(t.id);
    tracks.push({
      id: t.id,
      title: t.name,
      artist: (Array.isArray(t.artists) ? t.artists : []).map((a) => a?.name).filter(Boolean).join(", "),
      album: t.album?.name || "",
      ...(t.external_ids?.isrc ? { isrc: String(t.external_ids.isrc).toUpperCase() } : {}),
      duration: t.duration_ms / 1000 || null,
      index: (root.offset || 0) + pos + 1,
      artwork: artwork(t.album?.images),
      url: "https://open.spotify.com/track/" + t.id,
    });
  }
  return { tracks, skipped };
}
function words(s) {
  return new Set(
    (s || "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  );
}
function rank(track, items) {
  const title = words(track.title),
    artist = words(track.artist);
  const share = (a, b) => [...a].filter((w) => b.has(w)).length / (a.size || 1);
  return items
    .map((item) => {
      const source = words(item.title + " " + item.uploader),
        warnings = [];
      let score = 50 * share(title, source) + 25 * share(artist, source);
      if (track.duration && item.duration) {
        const d = Math.abs(track.duration - item.duration);
        if (d <= 3) score += 25;
        else if (d <= 10) score += 12;
        else {
          score -= 20;
          warnings.push("Duration differs");
        }
      } else warnings.push("Duration unavailable");
      if (
        [
          "live",
          "cover",
          "remix",
          "karaoke",
          "instrumental",
          "sped",
          "slowed",
          "nightcore",
          "acoustic",
        ].some((w) => source.has(w) && !title.has(w))
      ) {
        score -= 30;
        warnings.push("Possible different version");
      }
      if (share(title, source) < 1) warnings.push("Title differs");
      return {
        item,
        score: Math.max(0, Math.min(100, Math.round(score))),
        warnings,
      };
    })
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
}
/* ---------- ClipDock 6.1: automatic source finding through YouTube Music ---------- */
const FOLD = { "ø": "o", "đ": "d", "ł": "l", "æ": "ae", "œ": "oe", "ß": "ss", "ð": "d", "þ": "th", "ı": "i" };
// lowercase, diacritics removed (including letters that do not decompose, like ø and đ)
function fold(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[øđłæœßðþı]/g, (c) => FOLD[c])
    .replace(/['’`´]/g, "");
}
const tokenize = (text) => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const NOISE_WORDS = new Set(
  "official audio video music lyric lyrics visualizer visualiser hd hq 4k remaster remastered version single album mono stereo deluxe edition explicit clean full song topic radio edit video clip".split(" "),
);
const isNoise = (words) => words.length > 0 && words.every((w) => NOISE_WORDS.has(w) || /^\d{4}$/.test(w));
// "Song (feat. X) - 2011 Remaster [Official Audio]" -> { tokens, feats }
function cleanTitle(raw) {
  let text = fold(raw);
  const feats = [];
  text = text.replace(/[([]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/g, (_, who) => (feats.push(who.trim()), " "));
  text = text.replace(/\s(?:feat\.?|ft\.?|featuring)\s+(.+)$/g, (_, who) => (feats.push(who.trim()), " "));
  text = text.replace(/[([]([^)\]]*)[)\]]/g, (whole, inner) => (isNoise(tokenize(inner)) ? " " : whole));
  const parts = text.split(/\s[-–—]\s/);
  while (parts.length > 1 && isNoise(tokenize(parts.at(-1)))) parts.pop();
  return { tokens: new Set(tokenize(parts.join(" "))), feats };
}
// "A, B feat. C & D" -> [Set(a), Set(b), Set(c), Set(d)]. Accepts a list too.
function artistSets(value) {
  const list = Array.isArray(value) ? value : [value];
  const names = list.flatMap((v) => fold(v).split(/\s*(?:,|;|\/|&|\+|\band\b|\bx\b|\bfeat\.?|\bfeaturing\b|\bft\.?|\bwith\b|\bvs\.?)\s+|\s*(?:,|;|\/|&)\s*/));
  return names.map((n) => new Set(tokenize(n))).filter((t) => t.size);
}
const dice = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return (2 * n) / (a.size + b.size);
};
const sameName = (a, b) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / Math.max(a.size, b.size) >= 0.75;
};
const VARIANTS = [
  ["live", /\blive\b|\ben vivo\b|\bconcert\b/, "Live version"],
  ["remix", /\bremix(?:ed)?\b|\brmx\b/, "Remix"],
  ["cover", /\bcovers?\b/, "Cover"],
  ["sped", /\bsped up\b|\bspeed(?:ed)? up\b|\bspeedup\b/, "Sped up"],
  ["slowed", /\bslowed\b|\bslowed down\b/, "Slowed"],
  ["8d", /\b8d\b/, "8D audio"],
  ["karaoke", /\bkaraoke\b/, "Karaoke"],
  ["instrumental", /\binstrumental\b/, "Instrumental"],
  ["nightcore", /\bnightcore\b/, "Nightcore"],
];
const variantsOf = (text) => {
  const t = fold(text);
  return new Set(VARIANTS.filter(([, re]) => re.test(t)).map(([k]) => k));
};
const PRIMARY = "YouTube Music";
const AUTO_GAP = 0.15;
const AUTO_SECONDS = 3;
const clock = (secs) => `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, "0")}`;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const durationScore = (d) => (d == null ? 0.3 : d <= 1 ? 1 : d <= 3 ? 0.9 : d <= 5 ? 0.55 : d <= 10 ? 0.3 : d <= 20 ? 0.1 : 0);

// How sure are we that `item` is the Spotify `track`? 0..1 plus plain-language reasons.
function assess(track, item, source = PRIMARY) {
  const want = artistSets(track.artist);
  let have = artistSets(item.artists?.length ? item.artists : item.artist);
  if (!have.length) have = artistSets(String(item.uploader || "").replace(/\s*-\s*topic$/i, "").replace(/vevo$/i, "").replace(/\bofficial\b/gi, ""));
  const wantTitle = cleanTitle(track.title).tokens, got = cleanTitle(item.title);
  // fallback titles often read "Artist - Song": the artist words do not count against the title
  const gotTokens = new Set(got.tokens);
  if (!have.length || source !== PRIMARY) for (const set of want) if ([...set].every((w) => gotTokens.has(w) && !wantTitle.has(w))) for (const w of set) gotTokens.delete(w);
  const matched = want.filter((w) => have.some((h) => sameName(w, h)) || (source !== PRIMARY && [...w].every((t) => got.tokens.has(t) && !wantTitle.has(t))));
  const primary = want.length > 0 && matched.includes(want[0]);
  const ratio = want.length ? matched.length / want.length : 0;
  const artistSame = primary || ratio >= 0.5;
  const artistPart = primary ? 0.7 + 0.3 * ratio : 0.6 * ratio;
  const titleScore = dice(wantTitle, gotTokens);
  const titleSame = titleScore >= 0.85;
  const durDiff = track.duration && item.duration ? Math.abs(track.duration - item.duration) : null;
  const albumSame = !!(track.album && item.album) && dice(cleanTitle(track.album).tokens, cleanTitle(item.album).tokens) >= 0.8;
  const own = variantsOf(track.title + " " + (track.album || ""));
  const found = variantsOf(item.title + " " + (item.album || ""));
  const penalties = VARIANTS.filter(([k]) => found.has(k) && !own.has(k)).map(([k, , label]) => ({ key: k, label }));
  let confidence = 0.38 * artistPart + 0.32 * titleScore + 0.22 * durationScore(durDiff) + 0.08 * (albumSame ? 1 : 0);
  if (penalties.length) confidence *= 0.6;
  if (!artistSame) confidence *= 0.5;
  if (titleScore < 0.5) confidence *= 0.5;
  if (source !== PRIMARY) confidence *= 0.9;
  confidence = Math.round(clamp01(confidence) * 1000) / 1000;
  const warnings = [], reasons = [];
  (artistSame ? reasons : warnings).push(artistSame ? "Same artist" : "Different artist");
  (titleSame ? reasons : warnings).push(titleSame ? "Same title" : "Title differs");
  if (durDiff == null) warnings.push("Duration unavailable");
  else if (durDiff <= AUTO_SECONDS) reasons.push(`Duration ±${Math.round(durDiff)} s`);
  else warnings.push(`Duration differs by ${clock(durDiff)}`);
  if (albumSame) reasons.push("Same album");
  for (const p of penalties) warnings.push(p.label);
  reasons.push(...warnings);
  return {
    item,
    source,
    score: Math.round(confidence * 100),
    confidence,
    reasons,
    warnings,
    flags: { artist: artistSame, title: titleSame, penalties: penalties.map((p) => p.key), durDiff, album: albumSame },
  };
}
function rankCandidates(track, items, source = PRIMARY) {
  return items.map((item) => assess(track, item, source)).sort((a, b) => b.confidence - a.confidence || a.item.id.localeCompare(b.item.id));
}
// The id to approve on its own, or null. Only an exact YouTube Music match that clearly beats the rest.
function autoApproval(ranked) {
  const top = ranked?.[0];
  if (!top || top.source !== PRIMARY) return null;
  const f = top.flags;
  if (!f.artist || !f.title || f.penalties.length || f.durDiff == null || f.durDiff > AUTO_SECONDS) return null;
  const next = ranked[1];
  if (next && top.confidence - next.confidence < AUTO_GAP) return null;
  return top.item.id;
}
// Watch addresses always point at www.youtube.com, whichever site the entry came from.
function watchURL(item) {
  let id = typeof item?.id === "string" && /^[\w-]{11}$/.test(item.id) ? item.id : null;
  try {
    const u = new URL(item.url);
    if (!id && ["music.youtube.com", "www.youtube.com", "youtube.com"].includes(u.hostname)) id = u.searchParams.get("v");
    if (!id && u.hostname === "youtu.be") id = u.pathname.slice(1);
  } catch {}
  return id && /^[\w-]{11}$/.test(id) ? "https://www.youtube.com/watch?v=" + id : null;
}
// Entries from core.items (full or flat shape) -> downloadable items, deduplicated.
function normalizeEntries(items) {
  const seen = new Set(), out = [];
  for (const item of items || []) {
    const url = watchURL(item);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ ...item, id: url.slice(-11), url });
  }
  return out;
}
function autoSummary({ found, approved, review, none, stopped }) {
  return `${stopped ? "Search stopped. " : ""}${found} found · ${approved} auto-approved · ${review} need review · ${none} no match`;
}
function canvasBody(id) {
  validID(id);
  return {
    operationName: "canvas",
    variables: { trackUri: "spotify:track:" + id },
    extensions: {
      persistedQuery: {
        version: 1,
        sha256Hash:
          "575138ab27cd5c1b3e54da54d0a7cc8d85485402de26340c2145f0f6bb5e7a9f",
      },
    },
  };
}
function canvasURL(root) {
  if (
    root?.errors?.length ||
    !root?.data ||
    !Object.hasOwn(root.data, "trackUnion")
  )
    throw Error("Spotify Canvas is unavailable. Keeping the thumbnail.");
  const t = root.data.trackUnion;
  if (t === null) return null;
  if (!t || !Object.hasOwn(t, "canvas"))
    throw Error("Canvas response changed.");
  if (t.canvas === null || t.canvas?.url === null) return null;
  const text = t.canvas?.url;
  if (typeof text !== "string" || text.length > 8192)
    throw Error("Invalid Canvas asset.");
  const u = new URL(text);
  if (
    u.protocol !== "https:" ||
    u.hostname !== "canvaz.scdn.co" ||
    u.port ||
    u.username ||
    u.password ||
    !u.pathname.toLowerCase().endsWith(".mp4")
  )
    throw Error("Unexpected Canvas address.");
  return u.href;
}
function queueEntry(pair, playlist, options, format) {
  if (!["original", "mp3", "m4a", "opus", "flac", "wav"].includes(format))
    throw Error("Invalid audio format");
  const { track, item } = pair;
  return {
    item: {
      ...item,
      title: track.title,
      artist: track.artist,
      album: track.album,
      playlistTitle: playlist,
      playlistIndex: track.index,
    },
    options: {
      ...options,
      kind: "audio",
      audioFormat: format,
      bitrate: "best",
      exactFormat: "",
      customName: "",
      trimStart: "",
      trimEnd: "",
      sponsorBlock: false,
      titleOverride: track.title,
      artistOverride: track.artist,
      albumOverride: track.album,
      embedMetadata: true,
      artwork: true,
    },
  };
}
module.exports = {
  redirect,
  validID,
  authorization,
  callback,
  apiURL,
  artwork,
  trackPage,
  rank,
  fold,
  cleanTitle,
  artistSets,
  assess,
  rankCandidates,
  autoApproval,
  watchURL,
  normalizeEntries,
  autoSummary,
  AUTO_GAP,
  AUTO_SECONDS,
  canvasBody,
  canvasURL,
  queueEntry,
};
