import React, { useEffect, useRef } from "react";
import { duration, thumb } from "../../util";
import { MediaFrame } from "../../components/MediaFrame";
import { DownloadForm, planText } from "../../components/DownloadForm";
import { Icon } from "../../icons";
import { channelOf } from "./clusterLayout";
import { batchLabel, batchNote } from "./searchLogic";

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

// The options sheet: a right sheet with the download form. It applies to the ticked set when opened
// from the batch bar, or to the one video it was opened from.
export function OptionsSheet({ items, form, onClose, onDownload, added }) {
  const ref = useRef(null);
  const one = items.length === 1 ? items[0] : null;
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector(FOCUSABLE)?.focus();
    return () => prev?.isConnected && prev.focus?.({ preventScroll: true });
  }, []);
  const key = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") {
      const list = [...ref.current.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!list.length) return;
      const [a, b] = [list[0], list.at(-1)];
      if (e.shiftKey && document.activeElement === a) (e.preventDefault(), b.focus());
      else if (!e.shiftKey && document.activeElement === b) (e.preventDefault(), a.focus());
    }
  };
  const note = batchNote(items.length);
  return (
    <>
      <div className="os-scrim" onClick={onClose} aria-hidden="true" />
      <aside ref={ref} className="os" role="dialog" aria-modal="true" aria-label="Download options" onKeyDown={key}>
        <header className="os-head">
          <h2>{one ? "Download options" : `Options for ${items.length} selected`}</h2>
          <button type="button" className="icon-btn" aria-label="Close options" onClick={onClose}><Icon name="close" size={14} stroke={1.6} /></button>
        </header>
        <div className="os-scroll">
          {one ? (
            <div className="os-one">
              <MediaFrame src={one.thumbnail} kind="video" title={one.title} alt="" />
              <h3>{one.title}</h3>
              <p className="quiet">{channelOf(one)} · <span className="num">{duration(one.duration)}</span></p>
            </div>
          ) : (
            <div className="os-many">
              <span className="batch-stack" aria-hidden="true">
                {items.slice(0, 5).map((it, k) => (
                  <span key={it.id} className="bs-thumb" style={{ "--k": k }}>{thumb(it.thumbnail) ? <img src={thumb(it.thumbnail)} alt="" /> : null}</span>
                ))}
              </span>
              <p className="quiet">The same format and folder apply to all {items.length}.</p>
            </div>
          )}
          <DownloadForm {...form} selected={items.map((i) => i.id)} />
        </div>
        <footer className="os-foot">
          {note ? <p className="quiet small" role="status">{note}</p> : null}
          <p className="quiet small">{planText(form.opts)} · {form.opts.kind === "audio" ? "Music" : "Videos"}</p>
          <button type="button" className="primary os-go" onClick={onDownload}>{added ? <>Added {added} <Icon name="check" size={15} stroke={2.4} /></> : one ? "Download" : batchLabel(items.length)}</button>
        </footer>
      </aside>
    </>
  );
}
