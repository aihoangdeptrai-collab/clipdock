import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { friendlyError } from "../../util";
import {
  CANVAS_WAIT,
  bulkTarget,
  createTokenGuard,
  nextToReview,
  resolveActiveID,
  selectableIndices,
  findCollection,
} from "./musicLogic";

const KEY = "clipdock.music.collection";
const readStored = () => {
  try {
    return localStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
};
const writeStored = (v) => {
  try {
    if (v) localStorage.setItem(KEY, v);
  } catch {}
};

// Playlist size and length are remembered, so the board can say "73 songs · 4 h 12 m" before a playlist loads.
const SIZES = "clipdock.music.sizes";
const readSizes = () => {
  try {
    return new Map(Object.entries(JSON.parse(localStorage.getItem(SIZES)) || {}));
  } catch {
    return new Map();
  }
};
const writeSizes = (map) => {
  try {
    localStorage.setItem(SIZES, JSON.stringify(Object.fromEntries([...map].slice(-300))));
  } catch {}
};

// All Music state and its rules live here (spec Step 3). The backend stays the source of truth for
// the loaded tracks, selections, matches and approvals; this hook owns what the interface remembers.
export function useMusicState({ active, reduced, wide, onError, onQueued }) {
  const api = window.clipdock;
  const [state, setState] = useState(null),
    [canvas, setCanvas] = useState(null),
    [clientID, setClientID] = useState(""),
    [activeID, setActiveID] = useState(readStored),
    [inspected, setInspected] = useState(null),
    [hover, setHover] = useState(null),
    [pinned, setPinned] = useState(null),
    [reviewing, setReviewing] = useState(null),
    [finding, setFinding] = useState(null),
    [failed, setFailed] = useState(() => new Map()),
    [rematched, setRematched] = useState(() => new Set()),
    [asset, setAsset] = useState(null),
    [format, setFormat] = useState("original"),
    [queued, setQueued] = useState(null),
    [connectError, setConnectError] = useState("");
  const finds = useRef(createTokenGuard()),
    looks = useRef(createTokenGuard()),
    restored = useRef(false),
    latest = useRef([]),
    stateRef = useRef(null),
    loadedRef = useRef(null),
    queue = useRef(Promise.resolve()),
    [loaded, setLoadedState] = useState(null),
    [previews, setPreviews] = useState(() => new Map()),
    [sizes, setSizes] = useState(readSizes),
    [shown, setShown] = useState(null),
    [opening, setOpening] = useState(false);

  const fail = useCallback((e) => onError?.(e), [onError]);
  const call = useCallback(
    async (action, value, extra) => {
      try {
        return await api.spotify(action, value, extra);
      } catch (e) {
        fail(e);
        return undefined;
      }
    },
    [api, fail],
  );

  // ---- bridge subscriptions
  useEffect(() => {
    if (!api?.spotify) return;
    let live = true;
    const receive = (s) => {
      if (!live) return;
      stateRef.current = s;
      setState(s);
    };
    api.spotify("snapshot").then(receive).catch(fail);
    api.canvas("snapshot").then((s) => live && setCanvas(s)).catch(fail);
    const off = api.onSpotify(receive),
      offCanvas = api.onCanvas((s) => live && setCanvas(s));
    return () => {
      live = false;
      off();
      offCanvas();
    };
  }, []);
  useEffect(() => {
    if (state?.clientID) setClientID(state.clientID);
  }, [state?.clientID]);

  const tracks = state?.tracks || [];
  const playlists = state?.playlists || [];
  const selected = state?.selected || [];
  useEffect(() => {
    latest.current = state?.selected || [];
  }, [state?.selected]);
  const approved = state?.approved || {};
  const matches = state?.matches || {};
  const byIndex = useMemo(() => new Map(tracks.map((t) => [t.index, t])), [state?.tracks]);

  // ---- remembered collection: the board is the default view, so nothing is loaded until a tile is opened
  useEffect(() => {
    if (!state?.connected || !playlists.length || restored.current) return;
    restored.current = true;
    const stored = readStored();
    const id = resolveActiveID(playlists, state.playlistTitle, stored);
    setActiveID(id);
    if (state.tracks.length && id) {
      loadedRef.current = id;
      setLoadedState(id);
      remember(id, state.tracks);
    }
  }, [state?.connected, playlists.length]);
  useEffect(() => {
    if (state && !state.connected) {
      loadedRef.current = null;
      setLoadedState(null);
      setPreviews(new Map());
    }
  }, [state?.connected]);
  useEffect(() => {
    if (!state || !state.playlistTitle) return;
    const title = activeID === "liked" ? "Liked Songs" : findCollection(playlists, activeID)?.title;
    if (title !== state.playlistTitle) setActiveID(resolveActiveID(playlists, state.playlistTitle, activeID));
  }, [state?.playlistTitle]);
  useEffect(() => {
    if (activeID) writeStored(activeID);
  }, [activeID]);

  // ---- leaving the screen, the window or a collection releases hover and any playing clip
  const clearHover = useCallback(() => {
    setHover(null);
    setAsset(null);
  }, []);
  useEffect(() => {
    if (!active) {
      clearHover();
      void api?.canvas("cancel").catch(() => {});
    }
  }, [active]);
  useEffect(() => {
    window.addEventListener("blur", clearHover);
    return () => window.removeEventListener("blur", clearHover);
  }, []);

  // ---- Canvas: wait, request the hovered ID, accept the answer only for the still-current ID
  const hoveredTrack = byIndex.get(hover);
  const hoveredID = hoveredTrack?.id;
  const canvasOn = active && !reduced && wide && !reviewing && !!canvas?.ready;
  useEffect(() => {
    setAsset(null);
    if (!canvasOn || !hoveredID) return;
    const token = looks.current.issue(hoveredID);
    const timer = setTimeout(() => {
      api
        .canvas("lookup", hoveredID)
        .then((a) => {
          if (looks.current.isCurrent(token, hoveredID) && a?.trackID === hoveredID && a.url) setAsset({ trackID: hoveredID, url: a.url });
        })
        .catch(fail);
    }, CANVAS_WAIT);
    return () => {
      clearTimeout(timer);
      looks.current.invalidate();
      void api.canvas("cancel").catch(() => {});
    };
  }, [canvasOn, hoveredID]);
  const clip = asset && asset.trackID === hoveredID ? asset.url : null;

  // ---- Living Sleeve: the sleeve follows a song only after 180 ms on it, and returns 250 ms after leaving
  useEffect(() => {
    if (hover == null) {
      const t = setTimeout(() => setShown(null), 250);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setShown(hover), CANVAS_WAIT);
    return () => clearTimeout(t);
  }, [hover]);

  // ---- collections. Loads go through one queue: the backend refuses a second request while one runs.
  const setLoaded = (id) => {
    loadedRef.current = id;
    setLoadedState(id);
  };
  const remember = (id, list) => {
    if (!list?.length) return;
    const seconds = list.reduce((a, t) => a + (t.duration || 0), 0);
    setSizes((old) => {
      const next = new Map(old);
      next.delete(String(id));
      next.set(String(id), { n: list.length, s: Math.round(seconds) });
      writeSizes(next);
      return next;
    });
  };
  const ensureLoaded = useCallback(
    (id, { silent = false } = {}) => {
      id = String(id);
      const have = () => loadedRef.current === id && stateRef.current?.tracks?.length;
      if (have()) return Promise.resolve(true);
      const run = queue.current.then(async () => {
        if (have()) return true;
        try {
          await api.spotify("tracks", id);
          const snap = await api.spotify("snapshot");
          if (snap) {
            stateRef.current = snap;
            setState(snap);
          }
          setLoaded(id);
          remember(id, snap?.tracks);
          setPreviews((p) => new Map(p).set(id, { status: "ready", items: (snap?.tracks || []).slice(0, 3), count: snap?.tracks?.length }));
          return true;
        } catch (e) {
          if (!silent) fail(e);
          return false;
        }
      });
      queue.current = run.catch(() => {});
      return run;
    },
    [api, fail],
  );
  // The song preview under a board tile. It needs the playlist loaded into the backend, which would
  // clear ticks and approvals, so it only runs while nothing is ticked or approved.
  const requestPreview = useCallback(
    (id) => {
      id = String(id);
      const cur = previews.get(id);
      if (cur && cur.status !== "blocked") return;
      const s = stateRef.current;
      if (loadedRef.current === id && s?.tracks?.length) {
        setPreviews((p) => new Map(p).set(id, { status: "ready", items: s.tracks.slice(0, 3), count: s.tracks.length }));
        return;
      }
      if (!s || s.busy || s.selected?.length || Object.keys(s.approved || {}).length) {
        if (!cur) setPreviews((p) => new Map(p).set(id, { status: "blocked" }));
        return;
      }
      setPreviews((p) => new Map(p).set(id, { status: "loading" }));
      ensureLoaded(id, { silent: true }).then((ok) => {
        if (!ok) setPreviews((p) => new Map(p).set(id, { status: "none" }));
      });
    },
    [previews, ensureLoaded],
  );
  const openPlaylist = useCallback(
    (id) => {
      id = String(id);
      const same = loadedRef.current === id;
      finds.current.invalidate();
      setFinding(null);
      if (!same) {
        setFailed(new Map());
        setRematched(new Set());
      }
      setActiveID(id);
      setInspected(null);
      setReviewing(null);
      setPinned(null);
      if (!same) setQueued(null);
      clearHover();
      setOpening(true);
      return ensureLoaded(id).finally(() => setOpening(false));
    },
    [ensureLoaded, clearHover],
  );
  const chooseCollection = openPlaylist;

  // ---- selection
  const choose = (list) => {
    setQueued(null);
    latest.current = list; // fast keyboard toggles build on the previous toggle, not on a stale render
    return call("select", list);
  };
  const toggle = (index) => {
    const t = byIndex.get(index);
    if (!t || t.unavailable) return;
    const cur = latest.current;
    const has = cur.includes(index);
    return choose(has ? cur.filter((i) => i !== index) : [...cur, index]);
  };
  const target = bulkTarget(tracks);
  const picked = new Set(selected);
  const allChosen = target.length > 0 && picked.size === target.length && target.every((i) => picked.has(i));
  const bulk = () => choose(allChosen ? [] : target);
  const clearSelection = () => choose([]);

  // ---- finding and approving sources. Every find carries a token; an old answer is ignored.
  const find = useCallback(
    async (index, again = false, action = "match", value) => {
      const t = byIndex.get(index);
      if (!t) return;
      const token = finds.current.issue(index);
      setFinding(index);
      setFailed((f) => {
        const n = new Map(f);
        n.delete(index);
        return n;
      });
      if (again && approved[index]) setRematched((s) => new Set(s).add(index));
      let err = null;
      try {
        await api.spotify(action, index, value);
      } catch (e) {
        err = friendlyError(e);
      }
      if (!finds.current.isCurrent(token, index)) return;
      setFinding(null);
      if (err) setFailed((f) => new Map(f).set(index, err));
    },
    [api, byIndex, approved],
  );
  const inspect = (index) => {
    setInspected(index);
    setReviewing((current) => current === index ? current : null);
  };
  const openReview = (index) => {
    setInspected(index);
    setReviewing(index);
    clearHover();
    if (!state?.busy && !matches[index] && !failed.has(index) && finding !== index) void find(index);
  };
  const closeReview = () => setReviewing(null);
  // An approval is always for the track it was made on: the track ID travels with the click.
  const approve = async (index, candidateID) => {
    setQueued(null);
    setRematched((s) => {
      const n = new Set(s);
      n.delete(index);
      return n;
    });
    return call("approve", index, candidateID);
  };
  const next = () => nextToReview(tracks, selected, approved);
  const reviewNext = (after) => {
    const n = nextToReview(tracks, selected, approved, after);
    if (n != null) openReview(n);
  };

  const connect = async () => {
    setConnectError("");
    try {
      await api.spotify("connect", clientID);
    } catch (e) {
      setConnectError(friendlyError(e));
    }
  };

  // 6.1: search YouTube Music for every ticked song and approve only the exact matches
  const autoFind = () => call("autofind");
  const stopFinding = () => call("cancel-source-batch");

  const enqueue = async () => {
    const want = selected.length;
    const n = await call("enqueue", format);
    if (n === undefined) return;
    setQueued({ added: n, duplicates: Math.max(0, want - n) });
    onQueued?.(n);
  };
  const downloadPlaylist = async () => {
    setQueued(null);
    const result = await call("download-playlist", format);
    if (!result) return;
    setQueued({ added: result.added, duplicates: Math.max(0, result.total - result.added) });
    onQueued?.(result.added);
  };

  const view = {
    state, canvas, clientID, setClientID, tracks, playlists, selected, approved, matches, byIndex,
    activeID, inspected, hover, shown, sizes, autoFind, stopFinding, opening, pinned, loaded, previews, requestPreview, openPlaylist, ensureLoaded, reviewing, finding, failed, rematched, clip, format, queued,
    target, allChosen, selectableCount: selectableIndices(tracks).length,
    connect, connectError, call, chooseCollection, toggle, bulk, clearSelection, find, inspect, openReview, closeReview, approve,
    reviewNext, next, enqueue, downloadPlaylist, clearHover, setHover, setPinned, setFormat, setInspected, setReviewing, setQueued,
    canvasCall: (a) => api.canvas(a).catch(fail),
  };
  return view;
}
