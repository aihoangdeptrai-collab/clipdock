import React, { useEffect, useRef, useState } from "react";
import { Icon } from "../icons";
import { Row } from "./Row";
import { PhaseRail } from "./PhaseRail";
import { MediaFrame } from "./MediaFrame";
import { useTween, useTyped } from "../lib/motion";
import { needsSettings } from "../lib/tabs";
import { progressText, summary } from "../util";

const RETRY_NAMES = {
  RATE_LIMIT: "Rate limited",
  HTTP_429: "Rate limited",
  FORMAT: "Format unavailable",
  HTTP_403: "Access refused",
  FILE_LOCK: "File is locked",
  NETWORK: "Network problem",
  TIMEOUT: "Timed out",
};
const retryName = (code) =>
  RETRY_NAMES[code] || (code ? code[0] + code.slice(1).toLowerCase().replaceAll("_", " ") : "Temporary problem");

function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function checked(q, audio) {
  if (audio) return q?.audioCodec ? "Saved · " + String(q.audioCodec).toUpperCase() + " checked" : "Saved · quality checked";
  return q?.height ? `Saved · ${q.height}p checked` : "Saved · quality checked";
}
export const qualityText = (q) => (q?.height ? q.height + "p" + (q.fps && q.fps > 30 ? Math.round(q.fps) : "") : "");
export const isAudio = (j) => j.options?.kind === "audio";

// Estimated size when the service does not report one (duration x a typical bitrate).
export function jobSize(j) {
  const n = Number(j.fileSize ?? j.bytes ?? j.size);
  if (Number.isFinite(n) && n > 0) return n;
  const d = Number(j.item?.duration) || 0;
  const h = j.actualQuality?.height || j.plannedQuality?.height || 720;
  const mbps = isAudio(j) ? 0.16 : h >= 2160 ? 20 : h >= 1440 ? 12 : h >= 1080 ? 6 : h >= 720 ? 3 : 1.5;
  return (d * mbps * 1e6) / 8;
}

// A film-frame thumbnail: the original image in a fixed 16:9 box, with a still when it is missing.
export function Film({ job, size = "m" }) {
  return (
    <span className={"film film-" + size}>
      <MediaFrame src={job.item.thumbnail} kind={isAudio(job) ? "audio" : "video"} lazy />
    </span>
  );
}

const formatLine = (j) => {
  const q = j.actualQuality || j.plannedQuality;
  const bits = isAudio(j) ? [summary(j.options)] : [summary(j.options), q?.fps && q.fps > 30 ? Math.round(q.fps) + " fps" : null];
  return bits.filter(Boolean).join(" · ");
};

function Actions({ j, api, act, setModal, only }) {
  return (
    <>
      {["queued", "running"].includes(j.status) && (
        <button className="link" onClick={() => act(() => api.jobAction(j.id, "pause"))}>
          Pause
        </button>
      )}
      {j.status === "paused" && (
        <button className="link" onClick={() => act(() => api.jobAction(j.id, "resume"))}>
          Resume
        </button>
      )}
      {["queued", "running", "paused", "failed"].includes(j.status) && (
        <button className="link" onClick={() => act(() => api.jobAction(j.id, "cancel"))}>
          Cancel
        </button>
      )}
      <button className="link" onClick={() => setModal({ type: "log", id: j.id })}>
        Log
      </button>
    </>
  );
}
export { Actions as JobActions };

// Active transfer: thumbnail | title + format | phase rail | numbers | Pause Cancel Log
export function ActiveRow({ job: j, api, act, setModal, reduced }) {
  const p = Math.max(0, Math.min(1, Number(j.progress) || 0));
  const done = j.status === "completed";
  const retry = j.retry;
  const now = useNow(!!retry);
  const left = retry ? Math.max(0, retry.at - now) : 0;
  const pct = Math.round(useTween(Math.round(p * 100), { reduced }));
  const speed = j.status === "running" ? progressText(j.log) : "";
  const prev = useRef(j.status);
  const [settle, setSettle] = useState(false);
  useEffect(() => {
    if (prev.current !== "completed" && j.status === "completed") {
      setSettle(true);
      const t = setTimeout(() => setSettle(false), 200);
      prev.current = j.status;
      return () => clearTimeout(t);
    }
    prev.current = j.status;
  }, [j.status]);
  const known = (j.status === "running" || j.status === "paused" || retry) && p > 0;
  return (
    <Row
      className={"qa job-" + j.status + (settle ? " settle" : "")}
      data-flip={j.id}
      data-job={j.id}
      lead={<Film job={j} size="l" />}
      meta={
        <div className="qa-meta">
          <PhaseRail job={j} />
          <p className="qa-nums">
            {done ? (
              <span className="qa-saved good">
                <Icon name="check" size={14} stroke={1.5} /> Saved
              </span>
            ) : (
              <>
                <span className="qa-pct num">{known || j.status === "paused" ? pct + "%" : "—"}</span>
                {j.status === "paused" ? <span>Paused</span> : null}
                {speed ? <span className="num quiet">{speed}</span> : null}
              </>
            )}
          </p>
        </div>
      }
      actions={<Actions j={j} api={api} act={act} setModal={setModal} />}
    >
      <h3 title={j.item.title}>{j.item.title}</h3>
      <p className="qa-sub quiet">{formatLine(j)}</p>
      {retry && (
        <p className="qa-warn">
          Waiting to retry · {retryName(retry.code)}. Trying again in <span className="num">{Math.ceil(left / 1000)} s</span> (<span className="num">{retry.attempt}</span> of{" "}
          <span className="num">{retry.max || 3}</span>)
        </p>
      )}
      {j.warning && <p className="qa-warn">{j.warning}</p>}
    </Row>
  );
}

const openRaw = new Set(); // "Technical details" keeps its open state across polling and regrouping

// Needs attention: the plain cause, the fix, Retry, and Change settings only when the fix is in Settings.
export function AttentionRow({ job: j, api, act, setModal, fresh, go }) {
  const msg = useTyped(j.message || "Couldn't save this one.", !!fresh);
  const raw = (j.log || "").trim().slice(-1500);
  const [open, setOpen] = useState(() => openRaw.has(j.id));
  return (
    <Row
      className="qrow attention"
      data-flip={j.id}
      data-job={j.id}
      lead={<Film job={j} />}
      actions={
        <>
          <button className="primary-btn" onClick={() => act(() => api.jobAction(j.id, "resume"))}>
            Retry
          </button>
          {needsSettings(j.errorCode) && (
            <button className="quiet-btn" onClick={() => go("settings")}>
              Change settings
            </button>
          )}
          <button className="link" onClick={() => act(() => api.jobAction(j.id, "cancel"))}>
            Cancel
          </button>
          <button className="link" onClick={() => setModal({ type: "log", id: j.id })}>
            Log
          </button>
        </>
      }
    >
      <h3 title={j.item.title}>{j.item.title}</h3>
      <p className="bad cause">
        <Icon name="warn" size={14} stroke={1.5} /> <span aria-label={j.message}>{msg}</span>
      </p>
      {j.errorAction && <p className="hint">{j.errorAction}</p>}
      {raw && (
        <details
          className="raw"
          open={open}
          onToggle={(e) => {
            const o = e.currentTarget.open;
            o ? openRaw.add(j.id) : openRaw.delete(j.id);
            setOpen(o);
          }}
        >
          <summary>Technical details</summary>
          <pre>{raw}</pre>
        </details>
      )}
    </Row>
  );
}

// Waiting: a compact row (thumbnail, title, plan).
export function WaitingRow({ job: j, api, act, setModal }) {
  const audio = isAudio(j);
  const q = j.actualQuality || j.plannedQuality;
  const meta = [j.status === "paused" ? "Paused" : "Waiting", audio ? String(j.options?.audioFormat || "audio").toUpperCase() : qualityText(q)].filter(Boolean).join(" · ");
  return (
    <Row className="qrow compact" data-flip={j.id} data-job={j.id} lead={<Film job={j} size="s" />} actions={<Actions j={j} api={api} act={act} setModal={setModal} />}>
      <h3 title={j.item.title}>{j.item.title}</h3>
      <p className="quiet">{meta}</p>
    </Row>
  );
}

// Finished today: compact, with Open and Show in folder.
export function DoneRow({ job: j, api, act }) {
  const audio = isAudio(j);
  return (
    <Row
      className="qrow compact done"
      data-flip={j.id}
      data-job={j.id}
      data-flip-new=""
      lead={<Film job={j} size="s" />}
      actions={
        <>
          <button className="link" onClick={() => act(() => api.openJob(j.id, false))}>
            Open
          </button>
          <button className="link" onClick={() => act(() => api.openJob(j.id, true))}>
            Show in folder
          </button>
        </>
      }
    >
      <h3 title={j.item.title}>{j.item.title}</h3>
      <p className="good">
        <Icon name="check" size={14} stroke={1.5} /> <span>{checked(j.actualQuality, audio)}</span>
      </p>
    </Row>
  );
}
