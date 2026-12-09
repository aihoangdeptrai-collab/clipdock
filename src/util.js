import { useEffect, useState } from "react";

export function quality(q) {
  if (!q) return "";
  return [
    q.width && q.height ? `${q.width} × ${q.height}` : null,
    q.fps ? `${Math.round(q.fps)} fps` : null,
    q.videoCodec?.toUpperCase(),
    q.audioCodec?.toUpperCase(),
    q.hdr ? "HDR" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function summary(o) {
  if (!o) return "";
  return o.kind === "audio"
    ? o.audioFormat === "original"
      ? "Original audio"
      : String(o.audioFormat).toUpperCase() + " export"
    : (o.videoFormat === "best"
        ? "Original streams"
        : String(o.videoFormat).toUpperCase()) +
        " · " +
        (o.resolution ? o.resolution + "p exact" : "Best available");
}

export function duration(d) {
  if (!Number.isFinite(d)) return "—";
  const n = Math.floor(Math.max(0, d));
  return n >= 3600
    ? `${Math.floor(n / 3600)}:${String(Math.floor(n / 60) % 60).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`
    : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
}

// Only https thumbnails are shown, plus data: images (used by local previews and tests).
export function thumb(url) {
  if (typeof url !== "string") return undefined;
  if (/^data:image\//.test(url)) return url;
  try {
    return new URL(url).protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

// Pulls the latest size and speed out of a yt-dlp progress log.
export function progressText(log) {
  const tail = String(log || "").slice(-3000);
  const sizes = [...tail.matchAll(/of\s+~?\s*([\d.]+\s*[KMGT]?i?B)\b/g)];
  const speeds = [...tail.matchAll(/at\s+([\d.]+\s*[KMGT]?i?B\/s)/g)];
  const size = sizes.at(-1)?.[1].replace(/\s+/g, "");
  const speed = speeds.at(-1)?.[1].replace(/\s+/g, "");
  return [speed, size].filter(Boolean).join(" · ");
}

export function bytes(n) {
  if (!Number.isFinite(n)) return "unknown";
  return n >= 1024 ** 3
    ? (n / 1024 ** 3).toFixed(1) + " GB"
    : Math.round(n / 1048576) + " MB";
}

export function friendlyError(e) {
  return String(e?.message || e).replace(
    /^Error invoking remote method '[^']+': Error: /,
    "",
  );
}

export function useNarrow(max = 1149) {
  const q = `(max-width: ${max}px)`;
  const [narrow, setNarrow] = useState(matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const fn = (e) => setNarrow(e.matches);
    m.addEventListener("change", fn);
    return () => m.removeEventListener("change", fn);
  }, [q]);
  return narrow;
}
