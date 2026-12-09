import { useEffect, useState } from "react";
import { cachedPalette, fallbackPalette, samplePalette } from "./palette";
import { thumb } from "../util";

// Palette for an item: instant hash fallback, replaced by the sampled one when CORS allows.
export function usePalette(item) {
  const id = item ? String(item.id ?? item.title ?? "x") : "empty";
  const url = item ? thumb(item.thumbnail) : undefined;
  const [pal, setPal] = useState(() => (url && cachedPalette(url)) || fallbackPalette(id));
  useEffect(() => {
    const base = (url && cachedPalette(url)) || fallbackPalette(id);
    setPal(base);
    if (!url) return;
    let live = true;
    samplePalette(url).then((p) => live && p && setPal(p));
    return () => {
      live = false;
    };
  }, [id, url]);
  return pal;
}
