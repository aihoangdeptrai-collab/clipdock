import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_SOURCE, roomColors, roomSourceFor } from "../../lib/roomColor";
import { sampleClusters, useColorMode } from "../../lib/useCoverColor";
import { thumb } from "../../util";

// The page's own two colours, read from the live theme so the contrast check uses what is on screen.
function useTones(mode) {
  const [t, setT] = useState({ paper: "#151412", ink: "#f2efe8" });
  useLayoutEffect(() => {
    const cs = getComputedStyle(document.documentElement);
    const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : d);
    setT({ paper: hex(cs.getPropertyValue("--paper"), mode === "dark" ? "#151412" : "#f2efe8"), ink: hex(cs.getPropertyValue("--ink"), mode === "dark" ? "#f2efe8" : "#16140f") });
  }, [mode]);
  return t;
}

// The ambient room: a large layer behind the whole page. A new colour arrives as a new layer that
// fades in over about a second; the older layers are dropped once it has settled.
export function useRoom(reduced) {
  const mode = useColorMode();
  const tones = useTones(mode);
  const [layers, setLayers] = useState(() => [{ id: 0, colors: null }]);
  const seq = useRef(0), latest = useRef(null), want = useRef("");
  const settle = useRef(0);
  const paint = useCallback(
    (colors) => {
      const key = colors ? colors.a + colors.b : "none";
      if (key === latest.current) return;
      latest.current = key;
      const id = ++seq.current;
      setLayers((l) => [...l.slice(-2), { id, colors }]);
      clearTimeout(settle.current);
      settle.current = setTimeout(() => setLayers((l) => l.slice(-1)), reduced ? 0 : 1150);
    },
    [reduced],
  );
  // aim at an item's thumbnail colour (or a plain hue); the newest request wins
  const aim = useCallback(
    async (item) => {
      const url = thumb(item?.thumbnail);
      const id = String(item?.id ?? "");
      want.current = id;
      if (!item) return paint(roomColors(DEFAULT_SOURCE, mode, tones));
      const clusters = url ? await sampleClusters(url) : null;
      if (want.current !== id) return;
      paint(roomColors(roomSourceFor(clusters, id), mode, tones));
    },
    [mode, tones, paint],
  );
  const aimHue = useCallback((h) => {
    want.current = "hue" + h;
    paint(roomColors({ L: 0.6, C: 0.1, h }, mode, tones));
  }, [mode, tones, paint]);
  useEffect(() => () => clearTimeout(settle.current), []);
  return { layers, aim, aimHue, mode, tones };
}

export function Room({ layers, reduced, className = "" }) {
  return (
    <div className={"amb-room " + className} aria-hidden="true">
      {layers.map((l, k) =>
        l.colors ? (
          <i
            key={l.id}
            className="amb-light"
            data-new={k > 0 && !reduced ? "" : undefined}
            style={{ "--ra": l.colors.a, "--rb": l.colors.b }}
          />
        ) : null,
      )}
    </div>
  );
}
