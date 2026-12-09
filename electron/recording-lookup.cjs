"use strict";

const { httpsRequestOnce } = require("./net.cjs");
const { version } = require("../package.json");
const { setTimeout: delay } = require("node:timers/promises");

let availableAt = 0;

function videoId(value) {
  try {
    if (typeof value !== "string" || value.length > 2000) return null;
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const id = url.hostname === "youtu.be" ? url.pathname.slice(1)
      : ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(url.hostname) && url.pathname === "/watch"
        ? url.searchParams.get("v") : null;
    return /^[\w-]{11}$/.test(id || "") ? id : null;
  } catch {
    return null;
  }
}

const stores = [
  ["Bandcamp", "bandcamp.com"],
  ["SoundCloud", "soundcloud.com"],
  ["Qobuz", "qobuz.com"],
  ["Apple Music", "music.apple.com"],
];

function recordingSources(recordings) {
  const links = new Map();
  for (const recording of recordings) {
    for (const rel of recording.relations || []) {
      try {
        const url = new URL(rel.url?.resource);
        if (url.protocol !== "https:" || url.username || url.password || url.port) continue;
        const store = stores.find(([, host]) => url.hostname === host || url.hostname.endsWith("." + host));
        if (store && !links.has(store[0])) links.set(store[0], { label: store[0], url: url.href });
      } catch {}
    }
  }
  return [...links.values()];
}

async function lookupRecording(isrc, signal, request = httpsRequestOnce) {
  if (!/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc || "")) return [];
  const now = Date.now();
  const start = Math.max(now, availableAt);
  availableAt = start + 1050;
  if (start > now) await delay(start - now, undefined, { signal });
  const url = new URL("https://musicbrainz.org/ws/2/isrc/" + isrc);
  url.searchParams.set("inc", "artist-credits+releases+url-rels");
  url.searchParams.set("fmt", "json");
  const response = await request(url, {
    headers: { "User-Agent": `ClipDock/${version}`, Accept: "application/json" },
    timeout: 6000, maxBytes: 1024 * 1024, signal,
  });
  if (response.statusCode === 404) return [];
  if (response.statusCode !== 200) throw Error("MusicBrainz lookup failed. Try again.");
  const data = JSON.parse(response.body.toString());
  return Array.isArray(data.recordings) ? data.recordings : [];
}

module.exports = { videoId, lookupRecording, recordingSources };
