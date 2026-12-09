import React from "react";
import { thumb } from "../../util";
import { Icon } from "../../icons";
import { batchLabel, batchNote } from "./searchLogic";

// The batch bar: slides up when anything is ticked. "5 selected", a stack of the first five pictures,
// the format summary with Change, Download 5, and Clear.
export function BatchBar({ items, count, plan, where, folder, added, reduced, onChange, onDownload, onClear }) {
  const note = batchNote(count);
  return (
    <div className="batch" data-on={count > 0 || undefined} inert={count === 0 || undefined} role="region" aria-label="Batch download">
      <p className="batch-count"><span className="num">{count}</span> selected</p>
      <span className="batch-stack" aria-hidden="true">
        {items.slice(0, 5).map((it, k) => (
          <span key={it.id} className="bs-thumb" style={{ "--k": k }}>{thumb(it.thumbnail) ? <img src={thumb(it.thumbnail)} alt="" /> : null}</span>
        ))}
        {count > 5 ? <span className="bs-more num">+{count - 5}</span> : null}
      </span>
      <p className="batch-sum" title={folder}>
        <span>{plan}</span><span aria-hidden="true"> · </span><span>{where}</span>{" "}
        <button type="button" className="link" onClick={onChange} aria-haspopup="dialog">Change</button>
        {note ? <small className="batch-note" role="status">{note}</small> : null}
      </p>
      <button type="button" className={"primary batch-go" + (added ? " added" : "")} disabled={!count && !added} onClick={onDownload} aria-live="polite">
        {added ? <>Added {added} <Icon name="check" size={15} stroke={2.4} /></> : batchLabel(count)}
      </button>
      <button type="button" className="link batch-clear" onClick={onClear}>Clear</button>
    </div>
  );
}
