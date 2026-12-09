import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/fraunces/full-italic.css";
import "@fontsource-variable/bricolage-grotesque/standard.css";
import { SpotifyRoom } from "./SpotifyRoom";
import { api } from "./api";
import { friendlyError } from "./util";
import { queueGroups } from "./lib/queueCounts";
import { exampleName, partitionLibrary, queueSummary } from "./lib/tabs";
import { Nav } from "./components/Nav";
import { BlockingBanner } from "./components/Banner";
import { Modal } from "./components/Modal";
import { Search } from "./screens/search";
import { Queue } from "./screens/Queue";
import { Library } from "./screens/Library";
import { Settings } from "./screens/Settings";
import { DUR, EASE, directionOf, installTokens, waapi } from "./lib/motion";
import "./style.css";
import "./tabs.css";

const NAV = [
  ["search", "Search"],
  ["queue", "Queue"],
  ["library", "Library"],
  ["spotify", "Music"],
  ["settings", "Settings"],
];

installTokens();
const ORDER = NAV.map(([id]) => id);

function storedAppearance() {
  try {
    const v = localStorage.getItem("appearance");
    return ["light", "dark", "system"].includes(v) ? v : "dark";
  } catch {
    return "dark";
  }
}

function App() {
  const [snap, setSnap] = useState(null),
    [opts, setOpts] = useState(null),
    [page, setPage] = useState("search"),
    [view, setView] = useState("search"),
    [added, setAdded] = useState(0),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState([]),
    [focusId, setFocusId] = useState(null),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [formats, setFormats] = useState(null),
    [inspecting, setInspecting] = useState(false),
    [limit, setLimit] = useState(20),
    [libraryQuery, setLibraryQuery] = useState(""),
    [modal, setModal] = useState(null),
    [name, setName] = useState(""),
    [appearance, setAppearanceState] = useState(storedAppearance),
    [preflightBusy, setPreflightBusy] = useState(false),
    [systemReduced, setSystemReduced] = useState(
      matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
  const optsRef = useRef(null),
    pending = useRef(0),
    drafting = useRef(false),
    pendingSettings = useRef(null),
    initialized = useRef(false),
    searchField = useRef(null),
    addedTimer = useRef(0);
  const state = snap?.state,
    reduced = systemReduced || state?.reduceAnimations;

  function setAppearance(v) {
    setAppearanceState(v);
    try {
      localStorage.setItem("appearance", v);
    } catch {}
  }
  // Directional page change: the old page fades out (fast) while the new one slides 24px in from
  // the side the tab is on (slow, out); the tab underline springs at the same time.
  function go(id) {
    if (id === page && id === view) return;
    const dir = directionOf(ORDER, view, id) || 1;
    if (reduced) {
      setPage(id);
      setView(id);
      return;
    }
    const root = document.documentElement;
    root.dataset.dir = dir > 0 ? "fwd" : "back";
    if (document.startViewTransition) {
      const vt = document.startViewTransition(() =>
        flushSync(() => {
          setPage(id);
          setView(id);
        }),
      );
      vt.finished.catch(() => {}).finally(() => delete root.dataset.dir);
      return;
    }
    const el = document.querySelector(".page");
    setPage(id);
    const out = waapi(el, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.fast, easing: "linear" });
    const swap = () => {
      flushSync(() => setView(id));
      out?.cancel();
      waapi(document.querySelector(".page"), [{ opacity: 0, transform: `translateX(${24 * dir}px)` }, { opacity: 1, transform: "none" }], {
        duration: DUR.slow,
        easing: EASE.out,
        fill: "backwards",
      });
      delete root.dataset.dir;
    };
    if (out) out.finished.then(swap, swap);
    else swap();
  }
  const fail = (e) => setError(friendlyError(e));
  async function act(fn) {
    try {
      return await fn();
    } catch (e) {
      fail(e);
      return undefined;
    }
  }

  useEffect(() => {
    if (!api) {
      setError("The desktop bridge is unavailable. Open the packaged ClipDock app.");
      return;
    }
    let live = true;
    const receive = (s) => {
      if (!live) return;
      setSnap(
        pendingSettings.current
          ? { ...s, state: { ...s.state, ...pendingSettings.current } }
          : s,
      );
      if (!initialized.current) {
        setQuery(s.query);
        initialized.current = true;
      }
      if (!pending.current && !drafting.current) {
        optsRef.current = s.state.options;
        setOpts(s.state.options);
      }
    };
    api.snapshot().then(receive).catch(fail);
    const off = api.onSnapshot(receive);
    return () => {
      live = false;
      off();
    };
  }, []);
  useEffect(() => {
    const q = matchMedia("(prefers-reduced-motion: reduce)");
    const fn = (e) => setSystemReduced(e.matches);
    q.addEventListener("change", fn);
    return () => q.removeEventListener("change", fn);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (appearance === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", appearance);
  }, [appearance]);
  useEffect(() => {
    document.querySelector(".page")?.scrollTo(0, 0);
  }, [view]);
  useEffect(() => {
    document.documentElement.classList.toggle("reduced", !!reduced);
  }, [reduced]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  function settings(patch) {
    const next = {
      concurrency: state.concurrency,
      reduceAnimations: state.reduceAnimations,
      ...patch,
    };
    pendingSettings.current = next;
    setSnap((s) => ({ ...s, state: { ...s.state, ...next } }));
    api
      .settings(next)
      .catch(fail)
      .finally(() => {
        pendingSettings.current = null;
      });
  }
  function change(patch) {
    const next = { ...optsRef.current, ...patch };
    optsRef.current = next;
    setOpts(next);
    pending.current++;
    api
      .options(next)
      .catch(fail)
      .finally(() => pending.current--);
  }
  function draft(patch) {
    drafting.current = true;
    const next = { ...optsRef.current, ...patch };
    optsRef.current = next;
    setOpts(next);
  }
  function commitDraft() {
    pending.current++;
    api
      .options(optsRef.current)
      .then(() => {
        drafting.current = false;
        setError("");
      })
      .catch(fail)
      .finally(() => pending.current--);
  }
  function preset(which) {
    setFormats(null);
    const patch = {
      exactFormat: "",
      customName: "",
      titleOverride: "",
      artistOverride: "",
      albumOverride: "",
    };
    if (which === "video")
      Object.assign(patch, { kind: "video", videoFormat: "best", resolution: 0 });
    if (which === "audio")
      Object.assign(patch, { kind: "audio", audioFormat: "original", bitrate: "best" });
    if (which === "mp3")
      Object.assign(patch, { kind: "audio", audioFormat: "mp3", bitrate: "320", artwork: true });
    if (which === "4k")
      Object.assign(patch, { kind: "video", videoFormat: "best", resolution: 2160 });
    change(patch);
  }
  async function search(more = false, text) {
    if (snap?.searching) return;
    setError("");
    if (!more) setSelected([]); // "Load more" keeps what is ticked
    setFocusId(null);
    setFormats(null);
    const n = more ? Math.min(100, limit + 20) : 20;
    setLimit(n);
    if (more) setQuery(snap.query);
    else if (text !== undefined) setQuery(text);
    await act(() => api.search(more ? snap.query : (text ?? query), n));
  }
  async function enqueue(requested = selected) {
    const ids = requested.slice();
    if (!ids.length) return;
    const count = await act(async () => {
      await api.options(optsRef.current);
      return api.enqueue(ids);
    });
    if (count === undefined) return 0;
    if (count) {
      setAdded(count);
      clearTimeout(addedTimer.current);
      addedTimer.current = setTimeout(() => setAdded(0), 1400);
    } else setToast("Those items are already in the queue");
    return count;
  }
  async function recheck() {
    setPreflightBusy(true);
    await act(() => api.preflight?.());
    setPreflightBusy(false);
  }

  useEffect(() => {
    function key(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        go("search");
        setTimeout(() => searchField.current?.focus(), 0);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        if (page === "search" && selected.length) void enqueue();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        go("settings");
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        go(ORDER[Number(e.key) - 1]);
      }
      if (e.key === "Escape") {
        setModal(null);
        setError("");
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [selected, page, view, reduced]);

  if (!snap || !opts)
    return (
      <div className="loading">
        <span className="wordmark">ClipDock</span>
        <p>{error || "Starting up…"}</p>
      </div>
    );

  const results = snap.results,
    active = state.jobs.filter((j) => ["queued", "running", "paused"].includes(j.status)),
    failed = state.jobs.filter((j) => j.status === "failed"),
    { saved, history } = partitionLibrary(state.jobs),
    clearable = state.jobs.some((j) => ["completed", "cancelled"].includes(j.status)),
    focused = results.find((i) => i.id === focusId) || results[0];
  const displayName = exampleName(opts, focused);
  const qg = queueGroups(state.jobs);
  const live = qg.counts.running > 0;
  const activity = { running: live ? qg.counts.downloading : 0, waiting: live ? 0 : qg.counts.waiting, failed: qg.counts.attention, percent: qg.percent };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const queueText = queueSummary(qg.counts);
  const banner = error || snap.error;
  const heading = { search: "Search", queue: "Queue", library: "Library", spotify: "Music", settings: "Settings" }[view];
  return (
    <div className="app">
      <BlockingBanner blocking={snap.health?.blocking} busy={preflightBusy} recheck={recheck} />
      <Nav items={NAV} page={page} go={go} count={qg.counts.tab} reduced={!!reduced} activity={activity} />
      <main className="page" data-page={view}>
        {view !== "spotify" && view !== "search" && (
          <div className="page-head">
            <h1 className="page-title">{heading}</h1>
            {view === "queue" && <p className="head-sum">{queueText || "Nothing active"}</p>}
            {view === "library" && <p className="head-sum">{plural(saved.length, "file", "files")} saved on this PC</p>}
            {view === "queue" && (
              <p className="actions">
                <button className="link" onClick={() => act(api.pauseAll)} disabled={!active.some((j) => ["running", "queued"].includes(j.status))}>
                  Pause all
                </button>
                <button className="link" onClick={() => act(api.resumeAll)} disabled={!active.some((j) => j.status === "paused")}>
                  Resume
                </button>
              </p>
            )}
            {view === "library" && (
              <p className="actions">
                <button className="link" onClick={() => setModal({ type: "clear" })} disabled={!clearable}>
                  Clear history…
                </button>
              </p>
            )}
          </div>
        )}
        {view === "search" && <h1 className="sr-only">Search</h1>}
        {banner && (
          <div className="error" role="alert">
            <span>{banner}</span>
            <button className="link" aria-label="Dismiss error" onClick={() => setError("")}>
              Dismiss
            </button>
          </div>
        )}
        <SpotifyRoom
          active={view === "spotify"}
          reduced={!!reduced}
          onError={fail}
          onQueued={(n) => setToast(`${n} songs added to the queue`)}
          onOpenQueue={() => go("queue")}
          audioFolder={opts?.audioFolder}
          onChooseFolder={() => act(() => api.chooseFolder("audio"))}
        />
        {view === "search" && (
          <Search
            snap={snap}
            results={results}
            query={query}
            setQuery={setQuery}
            searchField={searchField}
            search={search}
            limit={limit}
            selected={selected}
            setSelected={setSelected}
            focused={focused}
            setFocusId={setFocusId}
            preset={preset}
            act={act}
            api={api}
            opts={opts}
            reduced={!!reduced}
            error={banner}
            added={added}
            enqueue={enqueue}
            form={{
              opts, change, draft, commitDraft, preset, selected, formats, setFormats,
              inspecting, setInspecting, displayName, act, api, enqueue,
            }}
          />
        )}
        {view === "queue" && (
          <Queue
            jobs={state.jobs}
            go={go}
            api={api}
            act={act}
            setModal={setModal}
            reduced={!!reduced}
          />
        )}
        {view === "library" && (
          <Library
            saved={saved}
            history={history}
            libraryQuery={libraryQuery}
            setLibraryQuery={setLibraryQuery}
            api={api}
            act={act}
            setModal={setModal}
            reduced={!!reduced}
          />
        )}
        {view === "settings" && (
          <Settings
            snap={snap}
            state={state}
            opts={opts}
            change={change}
            settings={settings}
            reduced={reduced}
            systemReduced={systemReduced}
            appearance={appearance}
            setAppearance={setAppearance}
            name={name}
            setName={setName}
            api={api}
            act={act}
            recheck={recheck}
            preflightBusy={preflightBusy}
          />
        )}
      </main>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      {modal && (
        <Modal
          modal={modal}
          close={() => setModal(null)}
          state={state}
          onClear={async () => {
            await act(api.clearHistory);
            setModal(null);
          }}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
