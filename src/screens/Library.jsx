import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Film, isAudio, jobSize, qualityText } from "../components/JobPoster";
import { MediaFrame } from "../components/MediaFrame";
import { Overlay } from "../components/Modal";
import { Row } from "../components/Row";
import { ContactSheet, EmptyState } from "../components/Specimen";
import { justify } from "../lib/layout";
import { flyIn } from "../lib/flight";
import { shouldFlipSort } from "../lib/tabs";
import { useFlip, waapi, isReduced } from "../lib/motion";
import { bytes, duration, quality, summary, thumb } from "../util";

const SORTS = [
  ["newest", "Newest"],
  ["title", "Title"],
  ["size", "Size"],
];
const FILTERS = [
  ["all", "All"],
  ["video", "Video"],
  ["music", "Music"],
];
const VIEWS = [
  ["grid", "Grid"],
  ["list", "List"],
];

function Choice({ label, value, options, onChange }) {
  return (
    <div className="choice" role="group" aria-label={label}>
      <span className="choice-label">{label}</span>
      {options.map(([id, text]) => (
        <button key={id} className={"seg" + (value === id ? " on" : "")} aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

// Natural aspect ratio of each cover, measured once. Until it is known: 16:9 for video, 1:1 for music.
const measured = new Map();
function useRatios(list) {
  const [, bump] = useState(0);
  useEffect(() => {
    let live = true;
    for (const j of list) {
      const url = thumb(j.item.thumbnail);
      if (!url || measured.has(url)) continue;
      measured.set(url, 0);
      const img = new Image();
      img.onload = () => {
        measured.set(url, img.naturalWidth / img.naturalHeight || 0);
        if (live) bump((n) => n + 1);
      };
      img.onerror = () => measured.set(url, -1);
      img.src = url;
    }
    return () => {
      live = false;
    };
  }, [list]);
  return (j) => {
    const r = measured.get(thumb(j.item.thumbnail));
    return r > 0 ? r : isAudio(j) ? 1 : 16 / 9;
  };
}

const when = (t) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const kindName = (j) => (isAudio(j) ? "Music" : "Video");
function spec(j) {
  const q = j.actualQuality || j.plannedQuality;
  if (isAudio(j)) return [q?.audioCodec ? String(q.audioCodec).toUpperCase() : summary(j.options), q?.bitrate ? q.bitrate + " kbps" : null].filter(Boolean).join(" ");
  return qualityText(q) || summary(j.options);
}
const sizeText = (j) => {
  const real = Number(j.fileSize ?? j.bytes ?? j.size) > 0;
  return (real ? "" : "≈ ") + bytes(jobSize(j));
};

function Tile({ job: j, w, h, ratio, open, flipId }) {
  return (
    <button className="tile" style={{ width: w }} data-tile={j.id} data-flip={flipId} onClick={(e) => open(j, e.currentTarget)} title={j.item.title}>
      <MediaFrame src={j.item.thumbnail} kind={isAudio(j) ? "audio" : "video"} title={j.item.title} ratio={String(ratio)} lazy style={{ width: w, height: h }} className="tile-art" />
      <span className="tile-cap">
        <span className="tile-title">{j.item.title}</span>
        <span className="tile-sub num">
          {kindName(j)} · {spec(j)} · {when(j.createdAt)}
        </span>
      </span>
    </button>
  );
}

function Detail({ d, api, act, setModal, onClosed }) {
  const j = d.job;
  const frame = useRef(null),
    anim = useRef(null),
    closing = useRef(false);
  const [leaving, setLeaving] = useState(false);
  useLayoutEffect(() => {
    anim.current = flyIn(frame.current, d.from, 260);
    return () => anim.current?.cancel();
  }, []);
  function close() {
    if (closing.current) return;
    closing.current = true;
    const a = anim.current;
    if (!a || isReduced()) return onClosed();
    setLeaving(true);
    a.onfinish = null;
    a.reverse(); // from wherever it is right now, so closing halfway through opening is smooth
    a.onfinish = onClosed;
  }
  const q = j.actualQuality;
  const audio = isAudio(j);
  const facts = [
    ["Type", kindName(j)],
    ["Quality", audio ? spec(j) : quality(q) || spec(j)],
    ["Length", duration(j.item.duration)],
    ["Size", sizeText(j)],
    ["Saved", new Date(j.createdAt).toLocaleString()],
    ["Channel", j.item.uploader || "YouTube"],
    ["File", j.outputPath || "—"],
  ];
  return (
    <Overlay onClose={close} label={"Details for " + j.item.title} tone="paper" className={"detail" + (leaving ? " leaving" : "")}>
      <div className="detail-frame" ref={frame} style={{ "--ar": d.ratio }}>
        <MediaFrame src={j.item.thumbnail} kind={audio ? "audio" : "video"} title={j.item.title} ratio={String(d.ratio)} alt={j.item.title} />
      </div>
      <div className="detail-info">
        <h2 className="detail-title">{j.item.title}</h2>
        <dl className="facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className={k === "File" ? "path" : "num"}>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="detail-actions">
          <button data-autofocus className="primary-btn" onClick={() => act(() => api.openJob(j.id, false))}>
            Open
          </button>
          <button className="quiet-btn" onClick={() => act(() => api.openJob(j.id, true))}>
            Show in folder
          </button>
          <button className="link" onClick={() => setModal({ type: "log", id: j.id })}>
            Log
          </button>
          <button className="link" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </Overlay>
  );
}

export function Library({ saved, history, libraryQuery, setLibraryQuery, api, act, setModal, reduced }) {
  const [sort, setSort] = useState("newest"),
    [filter, setFilter] = useState("all"),
    [width, setWidth] = useState(0),
    [detail, setDetail] = useState(null),
    [view, setViewState] = useState(() => {
      try {
        return localStorage.getItem("libraryView") === "list" ? "list" : "grid";
      } catch {
        return "grid";
      }
    });
  const setView = (v) => {
    setViewState(v);
    try {
      localStorage.setItem("libraryView", v);
    } catch {}
  };
  const box = useRef(null),
    flipRoot = useRef(null),
    firstSort = useRef(true);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.floor(el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [saved.length, view]);
  const q = libraryQuery.toLowerCase();
  const shown = useMemo(() => {
    const list = saved
      .filter((j) => (filter === "all" ? true : filter === "music" ? isAudio(j) : !isAudio(j)))
      .filter((j) => [j.item.title, j.item.uploader, j.outputPath, summary(j.options)].join(" ").toLowerCase().includes(q));
    const by = {
      newest: (a, b) => b.createdAt - a.createdAt,
      title: (a, b) => a.item.title.localeCompare(b.item.title, undefined, { sensitivity: "base" }),
      size: (a, b) => jobSize(b) - jobSize(a),
    }[sort];
    return list.slice().sort(by);
  }, [saved, filter, q, sort]);
  const ratioOf = useRatios(shown);
  const rows = useMemo(
    () => (view === "grid" && width ? justify(shown.map(ratioOf), width, { target: 188, gap: 24 }) : []),
    // ratioOf changes identity each render; measured covers update through the bump state
    [shown, width, view, ratioOf],
  );
  const flip = shouldFlipSort(shown.length);
  const sig = view + ":" + shown.map((j) => j.id).join(",");
  useFlip(flipRoot, sig, { dur: 170, enabled: flip && !reduced });
  // more than 60 visible: no movement, just a 120 ms opacity change
  useEffect(() => {
    if (firstSort.current) return void (firstSort.current = false);
    if (!flip && !reduced) waapi(flipRoot.current, [{ opacity: 0.4 }, { opacity: 1 }], { duration: 120, easing: "linear" });
  }, [sort, filter]);

  function open(j, el) {
    const art = el.querySelector(".mediaframe") || el;
    setDetail({ job: j, from: art.getBoundingClientRect(), ratio: ratioOf(j), key: Date.now() });
  }
  if (!saved.length && !history.length)
    return (
      <EmptyState art={<ContactSheet />}>
        <p className="statement">Nothing saved yet.</p>
        <p className="quiet">Finished downloads are filed here, with a shortcut to each file.</p>
      </EmptyState>
    );
  return (
    <>
      <div className="lib-tools">
        <input
          className="library-search"
          placeholder="Search titles, channels or formats"
          aria-label="Search collection"
          value={libraryQuery}
          onChange={(e) => setLibraryQuery(e.target.value)}
        />
        <Choice label="Show" value={filter} options={FILTERS} onChange={setFilter} />
        <Choice label="Sort by" value={sort} options={SORTS} onChange={setSort} />
        <Choice label="View" value={view} options={VIEWS} onChange={setView} />
        <p className="lib-count" role="status">
          <span className="num">{shown.length}</span> {shown.length === 1 ? "file" : "files"}
        </p>
      </div>
      <div className="lib-body" ref={flipRoot}>
        {view === "grid" ? (
          <div className="justified" ref={box}>
            {rows.map((row, r) => (
              <div className="jrow" key={r}>
                {row.items.map(({ i, w, h }) => (
                  <Tile key={shown[i].id} job={shown[i]} w={Math.floor(w)} h={Math.round(h)} ratio={ratioOf(shown[i])} open={open} flipId={shown[i].id} />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div ref={box}>
            <ul className="llist">
              <li className="ri lhead" aria-hidden="true">
                <div className="ri-lead" />
                <div className="ri-main">Name</div>
                <div className="ri-meta lmeta">
                  <span>Type</span>
                  <span>Quality</span>
                  <span className="r">Size</span>
                  <span>Saved</span>
                </div>
                <div className="ri-actions" />
              </li>
              {shown.map((j) => (
                <Row
                  key={j.id}
                  className="lrow"
                  data-flip={j.id}
                  lead={<Film job={j} size="s" />}
                  meta={
                    <div className="lmeta num">
                      <span>{kindName(j)}</span>
                      <span>{spec(j)}</span>
                      <span className="r">{sizeText(j)}</span>
                      <span>{when(j.createdAt)}</span>
                    </div>
                  }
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
                  <button className="lname" data-tile={j.id} onClick={(e) => open(j, e.currentTarget.closest("li").querySelector(".mediaframe"))} title={j.item.title}>
                    {j.item.title}
                  </button>
                </Row>
              ))}
            </ul>
          </div>
        )}
      </div>
      {!shown.length && saved.length > 0 && <p className="quiet pad">No saved files match that. Try another word or filter.</p>}
      {history.length > 0 && (
        <details className="history">
          <summary>
            History <span className="num quiet">{history.length}</span> <span className="quiet">· cancelled or not saved, not counted above</span>
          </summary>
          <ul className="qlist">
            {history.map((j) => (
              <Row
                key={j.id}
                className="qrow compact"
                lead={<Film job={j} size="s" />}
                actions={
                  <button className="link" onClick={() => setModal({ type: "log", id: j.id })}>
                    Log
                  </button>
                }
              >
                <h3 title={j.item.title}>{j.item.title}</h3>
                <p className="quiet">{j.status === "failed" ? "Couldn't save" + (j.message ? " · " + j.message : "") : "Cancelled"}</p>
              </Row>
            ))}
          </ul>
        </details>
      )}
      {detail && (
        <Detail
          key={detail.key}
          d={detail}
          api={api}
          act={act}
          setModal={setModal}
          onClosed={() => setDetail((cur) => (cur && cur.key === detail.key ? null : cur))}
        />
      )}
    </>
  );
}
