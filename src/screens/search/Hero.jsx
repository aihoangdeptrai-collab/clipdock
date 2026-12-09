import React, { useEffect, useRef, useState } from "react";
import { duration, thumb } from "../../util";
import { Still } from "../../components/MediaFrame";
import { channelOf } from "./clusterLayout";
import { WORD_STEP, titleWords } from "./searchLogic";
import { Tick } from "./Cards";

// A picture that crossfades to the next one over 300 ms inside the same 16:9 frame.
function Crossfade({ src, title }) {
  const url = thumb(src) || null;
  const [layers, setLayers] = useState([{ k: 0, url }]);
  const n = useRef(0);
  useEffect(() => {
    setLayers((l) => (l.at(-1).url === url ? l : [...l.slice(-1), { k: ++n.current, url }]));
  }, [url]);
  useEffect(() => {
    if (layers.length < 2) return;
    const t = setTimeout(() => setLayers((l) => l.slice(-1)), 340);
    return () => clearTimeout(t);
  }, [layers.length, layers.at(-1).k]);
  return (
    <span className="th-frame">
      {layers.map((l, i) => (l.url ? <img key={l.k} className={"th-img" + (i > 0 ? " in" : "")} src={l.url} alt="" decoding="async" /> : <Still key={l.k} kind="video" title={title} />))}
    </span>
  );
}

// The Top result: the real top match, or whichever card the pointer has rested on for 300 ms. It never
// takes focus; its buttons act on the video shown.
export function TopResult({ item, ticked, quality, swapped, onTick, onDownload, onOptions, onHold, onRelease, onAim }) {
  if (!item) return null;
  return (
    <section className="top" aria-label="Top result" data-swapped={swapped || undefined} onPointerEnter={(e) => e.pointerType === "mouse" && (onHold(), onAim(item))} onPointerLeave={(e) => e.pointerType === "mouse" && onRelease()}>
      <p className="top-kicker">{swapped ? "Previewing" : "Top result"}</p>
      <div className={"top-pic" + (ticked ? " ticked" : "")}>
        <Crossfade src={item.thumbnail} title={item.title} />
        <span className="top-dur num">{duration(item.duration)}</span>
        <Tick on={ticked} title={item.title} onToggle={onTick} className="top-tick" />
      </div>
      <h2 className="top-title" key={item.id} aria-label={item.title}>
        {titleWords(item.title).map(({ w, i }) => (
          <span key={i} className="w" aria-hidden="true" style={{ "--d": Math.min(i, 24) * WORD_STEP + "ms" }}>{w}{" "}</span>
        ))}
      </h2>
      <p className="top-meta">{channelOf(item)} · <span className="num">{duration(item.duration)}</span> · {quality}</p>
      <div className="top-actions">
        <button type="button" className="primary" onClick={() => onDownload(item)}>Download</button>
        <button type="button" className="quiet-btn" aria-haspopup="dialog" onClick={() => onOptions(item)}>Options</button>
      </div>
    </section>
  );
}
