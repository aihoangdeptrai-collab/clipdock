import { useEffect, useMemo, useState } from "react";
import { hashString, kmeans } from "./palette";
import { coverTheme, fallbackCharacter } from "./coverTheme";
import { thumb } from "../util";

// Cover clusters are sampled lazily and cached by URL. null = unreadable (no CORS, no art).
const cache = new Map();
const waiting = new Map();
export function sampleClusters(url) {
  if (cache.has(url)) return Promise.resolve(cache.get(url));
  if (waiting.has(url)) return waiting.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = async () => {
      let out = null;
      try {
        await img.decode?.(); // decode off the main thread, so the first look at a thumbnail never stalls a frame
        const c = document.createElement("canvas");
        c.width = c.height = 32;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(img, 0, 0, 32, 32);
        const d = g.getImageData(0, 0, 32, 32).data;
        const px = [];
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push([d[i], d[i + 1], d[i + 2]]);
        out = px.length ? kmeans(px, 5) : null;
      } catch {
        out = null;
      }
      cache.set(url, out);
      waiting.delete(url);
      resolve(out);
    };
    img.onerror = () => (cache.set(url, null), waiting.delete(url), resolve(null));
    img.src = url;
  });
  waiting.set(url, p);
  return p;
}
export const cachedClusters = (url) => (url ? cache.get(url) : undefined);

// "light" or "dark", following the in-app setting and the system.
export function useColorMode() {
  const read = () => {
    const t = document.documentElement.getAttribute("data-theme");
    if (t === "dark" || t === "light") return t;
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };
  const [mode, setMode] = useState(read);
  useEffect(() => {
    const upd = () => setMode(read());
    const mo = new MutationObserver(upd);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", upd);
    return () => (mo.disconnect(), mq.removeEventListener("change", upd));
  }, []);
  return mode;
}

// The cover theme for an artwork URL. Until the cover is sampled (or when it can't be) a stable hue
// from `key` stands in, so a tile never flashes grey. `enabled` false skips sampling.
export function useCoverTheme(src, key, { enabled = true } = {}) {
  const url = thumb(src);
  const mode = useColorMode();
  const [clusters, setClusters] = useState(() => (url ? cachedClusters(url) : null) ?? undefined);
  useEffect(() => {
    if (!enabled || !url) return setClusters(undefined);
    const c = cachedClusters(url);
    if (c !== undefined) return setClusters(c);
    let live = true;
    sampleClusters(url).then((r) => live && setClusters(r));
    return () => void (live = false);
  }, [url, enabled]);
  return useMemo(() => {
    if (clusters) return coverTheme(clusters, mode);
    if (clusters === null && url) return coverTheme(fallbackCharacter(key ?? url, hashString), mode); // unreadable
    return coverTheme(null, mode); // not yet sampled: neutral
  }, [clusters, mode, key, url]);
}
