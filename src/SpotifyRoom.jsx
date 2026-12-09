import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMusicState } from "./screens/music/useMusicState";
import { MusicHeader } from "./screens/music/MusicHeader";
import { ConnectPanel } from "./screens/music/ConnectPanel";
import { Cover } from "./screens/music/Cover";
import { LikedArt } from "./screens/music/LikedArt";
import { Board } from "./screens/music/Board";
import { PlaylistView } from "./screens/music/PlaylistView";
import { ActionBar } from "./screens/music/ActionBar";
import { BREAKPOINT } from "./screens/music/musicLogic";
import { useCoverTheme } from "./lib/useCoverColor";
import { Wash } from "./components/Wash";
import { SPRING_EASING } from "./lib/motion";
import "./screens/music/music.css";

export { MovingCover } from "./screens/music/Cover";

const RECORD_TUCK_MS = 260;
const PLAYLIST_CLEAR_MS = 350;
const COVER_RETURN_MS = 650;

function useWide() {
  const q = `(min-width: ${BREAKPOINT}px)`;
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const fn = (e) => setWide(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [q]);
  return wide;
}

// Reveal the same gradient as the settled wash through a broad, feathered mask.
function Spread({ spec, theme, reduced }) {
  const fill = useRef(null);
  useLayoutEffect(() => {
    if (!spec || reduced || !fill.current) return;
    const { from, to, w, h, dir, stage } = spec;
    const x = from.left + from.width / 2 - stage.left;
    const y = from.top + from.height / 2 - stage.top;
    // Grow past the edges as the full-room wash takes over.
    const corner = Math.hypot(Math.max(to.x, w - to.x), Math.max(to.y, h - to.y));
    const far = corner / 0.55;

    const frame = (offset, radius, cx, cy, opacity, brightness, saturation) => ({
      offset,
      maskSize: `${radius * 2}px ${radius * 2}px`,
      maskPosition: `${cx - radius}px ${cy - radius}px`,
      opacity,
      filter: `brightness(${brightness}) saturate(${saturation})`,
    });
    const frames = dir === "in" ? [
      frame(0, from.width * 1.15, x, y, 0, 1.65, 1.45),
      frame(0.17, from.width * 1.7, x, y, 0.92, 1.65, 1.45),
      frame(0.5, far * 0.62, x + (to.x - x) * 0.4, y + (to.y - y) * 0.4, 0.84, 1.1, 1.08),
      frame(1, far, to.x, to.y, 0, 1, 1),
    ] : [
      frame(0, corner / 0.22, to.x, to.y, 1, 1, 1),
      frame(0.34, far * 0.76, to.x + (x - to.x) * 0.24, to.y + (y - to.y) * 0.24, 0.95, 1, 1),
      frame(0.72, Math.max(from.width * 1.65, far * 0.27), to.x + (x - to.x) * 0.76, to.y + (y - to.y) * 0.76, 0.68, 1, 1),
      frame(1, from.width * 0.78, x, y, 0, 1, 1),
    ];
    const animation = fill.current.animate(frames, {
      duration: dir === "in" ? 840 : COVER_RETURN_MS,
      easing: dir === "in" ? "cubic-bezier(.3, 0, .28, 1)" : "ease-in-out",
      fill: "both",
    });
    return () => animation.cancel();
  }, [spec, reduced]);

  if (!spec || reduced) return null;
  return (
    <div className="mu-spread" aria-hidden="true">
      <i className="mu-spread-fill" ref={fill} style={{ background: `radial-gradient(ellipse 120% 110% at ${spec.to.x}px ${spec.to.y}px, ${theme.washA}, ${theme.washB} 78%)` }} />
    </div>
  );
}

export function SpotifyRoom({ active, reduced, onError, onQueued, onOpenQueue, audioFolder, onChooseFolder }) {
  const wide = useWide();
  const m = useMusicState({ active, reduced, wide, onError, onQueued });
  // board -> opening -> playlist -> tucking -> clearing -> closing -> board
  const [stage, setStage] = useState("board");
  const [chosen, setChosen] = useState(null); // { id, from }
  const [spread, setSpread] = useState(null);
  const [landed, setLanded] = useState(false);
  const [washAt, setWashAt] = useState("76% 36%");
  const area = useRef(null), timer = useRef(0);
  const boardScroll = useRef(0), returnStart = useRef(null), returnCover = useRef(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const [openingTarget, setOpeningTarget] = useState(null);
  const state = m.state;
  const collection = m.playlists.find((p) => String(p.id) === m.activeID);
  const liked = m.activeID === "liked";
  const baseTheme = useCoverTheme(liked ? undefined : collection?.artwork, m.activeID);
  const shownTrack = m.byIndex?.get(m.shown);
  const trackTheme = useCoverTheme(shownTrack?.artwork, shownTrack?.id, { enabled: !!shownTrack && wide });
  const washTheme = shownTrack && wide ? { ...baseTheme, washA: trackTheme.washA, washB: trackTheme.washB, accent: trackTheme.accent, accentInk: trackTheme.accentInk } : baseTheme;
  const inView = stage !== "board";

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!active) return;
    const esc = (e) => {
      if (e.key !== "Escape" || stage !== "playlist" || document.querySelector(".overlay")) return;
      if (m.reviewing != null || e.defaultPrevented) return;
      e.preventDefault();
      back();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  });
  // leaving Music, or losing the connection, returns to the board
  useEffect(() => {
    if (state && !state.connected) (setStage("board"), setChosen(null), setSpread(null));
  }, [state?.connected]);

  const geometry = useCallback(() => {
    const stageRect = area.current.getBoundingClientRect();
    return { stage: stageRect, w: stageRect.width, h: stageRect.height };
  }, []);
  // where the hero sleeve's centre sits in the stage (the sleeve itself may be mid-flight, so use its frame)
  const heroCentre = () => {
    const art = area.current?.querySelector(".mu-art");
    if (!art) return null;
    const r = art.getBoundingClientRect(), g = geometry(), s = parseFloat(getComputedStyle(art).getPropertyValue("--sleeve")) || 220;
    return { x: r.left + s / 2 - g.stage.left, y: r.top + s / 2 - g.stage.top };
  };
  function open(id, coverEl) {
    if (stage !== "board") return;
    boardScroll.current = area.current?.querySelector(".mu-board")?.scrollTop || 0;
    setChosen({ id, from: coverEl.getBoundingClientRect() });
    void m.openPlaylist(id);
    if (reduced) return void setStage("playlist");
    setStage("opening");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStage("playlist"), 900);
  }
  function back() {
    if (stage !== "playlist" && stage !== "opening") return;
    returnStart.current = (returnCover.current || area.current?.querySelector(".mu-sleeve"))?.getBoundingClientRect() || null;
    setOpeningTarget(null);
    clearTimeout(timer.current);
    if (!reduced) return void setStage("tucking");
    clearPlaylist();
  }
  function clearPlaylist() {
    m.closeReview();
    m.clearHover();
    if (reduced) return void (setStage("board"), setChosen(null), setSpread(null));
    setLanded(false);
    setStage("clearing");
  }
  useLayoutEffect(() => {
    if (stage !== "clearing") return;
    const clearTimer = setTimeout(() => setStage("closing"), PLAYLIST_CLEAR_MS);
    return () => clearTimeout(clearTimer);
  }, [stage]);
  useEffect(() => {
    if (stage !== "closing") return;
    timer.current = setTimeout(() => {
      setStage("board");
      setChosen(null);
      setReturnTarget(null);
      setSpread(null);
    }, 900);
    return () => clearTimeout(timer.current);
  }, [stage]);
  // measured after layout and before paint, so the wash never flashes
  useLayoutEffect(() => {
    if (stage === "opening" && chosen) {
      const to = heroCentre(), g = geometry();
      const sleeve = area.current.querySelector(".mu-sleeve");
      if (sleeve && !reduced) setOpeningTarget({ start: chosen.from, box: sleeve.getBoundingClientRect(), rotation: 0 });
      if (to) {
        setWashAt(`${to.x}px ${to.y}px`);
        setSpread({ ...g, from: chosen.from, to, dir: "in" });
      }
    } else if (stage === "playlist") {
      setSpread(null);
      setOpeningTarget(null);
      const to = heroCentre();
      if (to) setWashAt(`${to.x}px ${to.y}px`);
    }
  }, [stage, wide]);

  // The board is mounted again on Back. Measure once it has restored its scroll.
  const measureReturn = useCallback((board) => {
    if (stage !== "closing") return;
    const id = chosen?.id || m.activeID;
    const tile = board.querySelector(`[data-tile="${CSS.escape(id || "")}"]`);
    const cover = tile?.querySelector(".mu-cover");
    const start = returnStart.current;
    if (!cover || !start?.width || !start.height) {
      setLanded(true);
      return;
    }
    const box = cover.getBoundingClientRect();
    const rotation = parseFloat(getComputedStyle(tile).getPropertyValue("--rot")) || 0;
    setReturnTarget({ start, box, side: cover.offsetWidth, rotation });
    const to = heroCentre();
    if (to) setSpread({ ...geometry(), from: box, to, dir: "out" });
  }, [stage, chosen?.id, m.activeID, geometry]);

  const flight = stage === "opening" ? openingTarget : stage === "closing" ? returnTarget : null;
  useLayoutEffect(() => {
    const el = returnCover.current;
    if (!flight || !el) return;
    const { start, box, side, rotation } = flight;
    const dx = box.left + box.width / 2 - (start.left + start.width / 2);
    const dy = box.top + box.height / 2 - (start.top + start.height / 2);
    const animation = el.animate([
      { transform: "none" },
      { transform: `translate(${dx}px, ${dy}px) rotate(${rotation}deg) scale(${(side ?? box.width) / start.width}, ${(side ?? box.height) / start.height})` },
    ], {
      duration: stage === "closing" ? COVER_RETURN_MS : 600,
      easing: stage === "closing" ? "cubic-bezier(.32, .02, .2, 1)" : SPRING_EASING.gentle.easing,
      fill: "forwards",
    });
    animation.onfinish = () => {
      if (stage === "opening") setOpeningTarget(null);
      else {
        setLanded(true);
        setReturnTarget(null);
      }
    };
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [flight, stage]);

  if (!state)
    return (
      <section hidden={!active} className="music-room mu-room">
        <p className="quiet music-opening">Opening your music…</p>
      </section>
    );
  // every tone follows the playlist cover, or the hovered song's cover while one is shown
  const vars = { ...baseTheme.vars, ...(shownTrack && wide ? trackTheme.vars : {}) };
  const showBoard = stage === "board" || stage === "opening" || stage === "closing";
  const showView = inView;
  return (
    <section ref={area} hidden={!active} className={"music-room mu-room" + (wide ? " mr-wide" : " mr-compact")} data-stage={stage} aria-label="Music" style={vars}>
      {state.connected && showView ? (
        <div className="mu-washes" data-stage={stage} data-return-wash={spread?.dir === "out" || undefined}>
          <div className="mu-washbase">
            <Wash theme={washTheme} at={washAt} />
          </div>
          <Spread spec={spread} theme={baseTheme} reduced={reduced} />
        </div>
      ) : null}
      <MusicHeader m={m} />
      {!state.connected ? (
        <ConnectPanel m={m} />
      ) : (
        <div className="mu-stage">
          {showBoard ? (
            <div className="mu-layer board" data-stage={stage}>
              <Board m={m} phase={stage === "opening" ? "leaving" : stage === "closing" ? "entering" : "rest"} chosenId={stage === "closing" && landed ? null : chosen?.id} onOpen={open} reduced={reduced} wide={wide} restoreScroll={boardScroll.current} onReady={measureReturn} />
            </div>
          ) : null}
          {showView ? (
            <div className="mu-layer view" data-stage={stage}>
              <PlaylistView
                m={m}
                wide={wide}
                reduced={reduced}
                tuckMs={RECORD_TUCK_MS}
                onTucked={clearPlaylist}
                phase={stage === "playlist" ? "playlist" : stage}
                returning={!!flight || landed && stage === "closing"}
                theme={washTheme}
                collection={liked ? { liked: true, id: "liked" } : collection}
                onBack={back}
                active={active}
              />
            </div>
          ) : null}
        </div>
      )}
      {flight ? (
        <div className="playlist-return-cover" data-direction={stage} ref={returnCover} aria-hidden="true" style={{
          left: flight.start.left, top: flight.start.top,
          width: flight.start.width, height: flight.start.height,
        }}>
          {liked ? <LikedArt /> : <Cover src={collection?.artwork} />}
        </div>
      ) : null}
      {state.connected && inView ? (
        <ActionBar m={m} reduced={reduced} phase={stage} audioFolder={audioFolder} onChooseFolder={onChooseFolder} onOpenQueue={onOpenQueue} theme={washTheme} />
      ) : null}
    </section>
  );
}
