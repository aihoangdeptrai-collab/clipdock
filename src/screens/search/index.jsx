import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Browse } from "./Browse";
import { BatchBar } from "./BatchBar";
import { MatchRow, Shelf } from "./Cards";
import { TopResult } from "./Hero";
import { OptionsSheet } from "./OptionsSheet";
import { Room, useRoom } from "./Room";
import { addRecent, channelCount, channelOf, isUrl, removeRecent, suggest } from "./clusterLayout";
import {
  HOVER_RETURN_MS, HOVER_SWAP_MS, SCOPES, addIds, allTicked, applyScope, batchLabel, capBatch, channelShelves, layoutResults, rangeBetween, removeIds, scopeCounts, toggleId,
} from "./searchLogic";
import { planText } from "../../components/DownloadForm";
import { Record } from "../../components/Record";
import { useNarrow } from "../../util";
import "./search.css";

const RECENT_KEY = "clipdock.search.recent";
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const Magnifier = () => (
  <svg className="amb-mag" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
    <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" />
  </svg>
);

// The segmented scope switcher: one fill slides to the active segment.
function Scopes({ value, onChange, counts }) {
  const box = useRef(null);
  const [fill, setFill] = useState({ x: 0, w: 0, ready: false });
  useLayoutEffect(() => {
    const place = () => {
      const el = box.current?.querySelector(`[data-scope="${value}"]`);
      if (el) setFill({ x: el.offsetLeft, w: el.offsetWidth, ready: true });
    };
    place();
    const ro = new ResizeObserver(place);
    box.current && ro.observe(box.current);
    return () => ro.disconnect();
  }, [value]);
  return (
    <div className="scopes" role="group" aria-label="Show" ref={box}>
      <i className="scope-fill" aria-hidden="true" data-ready={fill.ready || undefined} style={{ transform: `translateX(${fill.x}px)`, width: fill.w }} />
      {SCOPES.map(([id, label]) => (
        <button key={id} type="button" data-scope={id} className={"scope" + (value === id ? " on" : "")} aria-pressed={value === id} onClick={() => onChange(id)}>
          {label}
          {id !== "all" && counts[id] !== undefined ? <span className="scope-n num">{counts[id]}</span> : null}
        </button>
      ))}
    </div>
  );
}

// Everything under the field for one set of results. Rendered twice during a new query: the old
// results fade out on top while the new ones rise in.
function Results({ lay, shelves, scope, ctx, out }) {
  const { selected, quality, reduced, swap } = ctx;
  const listRef = useRef(null);
  const top = ctx.swapItem || lay.top;
  const channelMode = scope === "channels";
  const rise = (i) => ({ "--i": i });
  // The shelves do not depend on which video the Top result is showing, so hovering a card (which swaps the
  // hero) never re-renders them. Handlers are read through a ref and stay the same functions.
  const live = useRef(ctx);
  live.current = ctx;
  const fx = useMemo(() => ({
    tick: (...a) => live.current.tick(...a), tickAll: (...a) => live.current.tickAll(...a), open: (i) => live.current.openOptions([i.id]),
    aim: (...a) => live.current.aim(...a), hold: (...a) => live.current.holdCard(...a), release: (...a) => live.current.releaseCard(...a),
    leave: (e) => e.pointerType === "mouse" && live.current.releaseCard(), more: () => live.current.loadMore(),
  }), []);
  const shelvesEl = useMemo(() => (
    <div className="shelves" onPointerLeave={fx.leave}>
      {shelves.map((sh, k) => (
        <Shelf
          key={sh.id}
          shelf={sh}
          index={k + 2}
          selected={selected}
          reduced={reduced}
          quality={quality}
          channel={sh.channel}
          onTick={fx.tick}
          onTickAll={fx.tickAll}
          onOpen={fx.open}
          onAim={fx.aim}
          onHold={fx.hold}
          onRelease={fx.release}
          trailer={ctx.canMore && k === shelves.length - 1 ? (
            <button type="button" className="sc-more" disabled={ctx.searching} onClick={fx.more}>
              <span>{ctx.searching ? "Loading…" : "Load more"}</span>
              <small>{ctx.searching ? "" : "Adds 20 results here"}</small>
            </button>
          ) : null}
        />
      ))}
    </div>
  ), [shelves, selected, reduced, ctx.canMore, ctx.searching]);
  return (
    <div className="res" data-out={out || undefined} inert={out || undefined} aria-hidden={out || undefined}>
      {!channelMode && top ? (
        <div className="res-top">
          <TopResult
            item={top}
            ticked={selected.includes(top.id)}
            quality={quality}
            swapped={!!ctx.swapItem && ctx.swapItem.id !== lay.top?.id}
            onTick={() => ctx.setTicks(toggleId(selected, top.id))}
            onDownload={(it) => ctx.download([it.id])}
            onOptions={(it) => ctx.openOptions([it.id])}
            onHold={ctx.holdHero}
            onRelease={ctx.releaseHero}
            onAim={ctx.aimNow}
          />
          {lay.matches.length ? (
            <section className="bm" aria-label="Best matches" style={rise(1)}>
              <h2>Best matches</h2>
              <ul ref={listRef}>
                {lay.matches.map((it, k) => (
                  <MatchRow
                    key={it.id}
                    item={it}
                    ticked={selected.includes(it.id)}
                    tab={k === 0}
                    listRef={listRef}
                    onTick={() => ctx.setTicks(toggleId(selected, it.id))}
                    onOpen={(i) => ctx.openOptions([i.id])}
                    onAim={ctx.aim}
                    onHold={ctx.holdCard}
                    onRelease={ctx.releaseCard}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}
      {shelvesEl}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="res skel" aria-hidden="true">
      <div className="res-top"><div className="top"><i className="sk sk-pic" /><i className="sk sk-line" style={{ width: "70%" }} /><i className="sk sk-line" style={{ width: "42%" }} /></div>
        <div className="bm">{[0, 1, 2, 3].map((i) => <i key={i} className="sk sk-row" />)}</div></div>
      <div className="shelves"><div className="shelf"><div className="shelf-list">{[0, 1, 2, 3, 4].map((i) => <i key={i} className="sk sk-card" />)}</div></div></div>
    </div>
  );
}

export function Search(props) {
  const { snap, results, query, setQuery, searchField, search, limit, selected, setSelected, setFocusId, act, api, opts, reduced, error, added, enqueue, form } = props;
  const reducedNow = !!reduced;
  const narrow = useNarrow(1159);
  const room = useRoom(reducedNow);
  const [scope, setScope] = useState("all");
  const [recents, setRecents] = useState(() => load(RECENT_KEY, []));
  const [notice, setNotice] = useState(null);
  const [sheet, setSheet] = useState(null); // ids the options sheet applies to
  const [swapItem, setSwapItem] = useState(null);
  const [gen, setGen] = useState(0);
  const [out, setOut] = useState(null);
  const [skel, setSkel] = useState(false);
  const [sugOpen, setSugOpen] = useState(false);
  const [sugI, setSugI] = useState(-1);
  const [sheetAdded, setSheetAdded] = useState(0);
  const timers = useRef({ swap: 0, back: 0, aim: 0, clear: 0 });
  const anchor = useRef(null), scroller = useRef(null), prev = useRef(null), root = useRef(null);
  const live = useRef({});

  const idle = !results.length || query.trim() === "";
  const scoped = useMemo(() => applyScope(results, scope), [results, scope]);
  const counts = useMemo(() => scopeCounts(results), [results]);
  const canMore = results.length >= limit && limit < 100 && !idle;
  const lay = useMemo(() => {
    const l = layoutResults(scoped, snap.query || query);
    if (canMore && !l.shelves.some((s) => s.id === "more")) l.shelves.push({ id: "more", title: "More results", items: [] });
    return l;
  }, [scoped, snap.query, canMore]);
  const shelves = useMemo(() => {
    if (scope !== "channels") return lay.shelves;
    const list = channelShelves(scoped);
    return list;
  }, [scope, lay, scoped]);
  const top = scope === "channels" ? null : lay.top;
  const quality = planText(opts);
  const where = opts.kind === "audio" ? "Music" : "Videos";
  const urlMode = results.length === 1 && isUrl(snap.query);
  const sugSources = useMemo(
    () => ({ recents, titles: results.map((r) => r.title), channels: [...new Set(results.map(channelOf))], library: (snap.state?.jobs || []).map((j) => j.item?.title) }),
    [recents, results, snap.state?.jobs],
  );
  const sug = sugOpen && !snap.searching ? suggest(query, sugSources) : [];
  const selectedItems = useMemo(() => selected.map((id) => results.find((r) => r.id === id)).filter(Boolean), [selected, results]);
  const sheetItems = useMemo(() => (sheet ? sheet.map((id) => results.find((r) => r.id === id)).filter(Boolean) : []), [sheet, results]);
  live.current = { selected, results, scoped, sheet, sugOpen };

  /* ---- the room light follows the top result, a hovered card, or a Browse tile ---- */
  useEffect(() => {
    if (idle) room.aim(null);
    else if (top) room.aim(top);
    else if (scoped[0]) room.aim(scoped[0]);
  }, [idle, top?.id, gen, room.mode, room.tones]);
  const aimNow = useCallback((it) => room.aim(it), [room.aim]);
  const aim = useCallback((it) => {
    clearTimeout(timers.current.aim);
    timers.current.aim = setTimeout(() => room.aim(it), 90);
  }, [room.aim]);

  /* ---- hovering a card for 300 ms swaps the Top result; leaving the shelves returns it after 600 ms ---- */
  const toTop = useCallback(() => {
    setSwapItem(null);
    room.aim(top || live.current.scoped[0] || null);
  }, [top?.id, room.aim]);
  const holdCard = useCallback((item) => {
    clearTimeout(timers.current.back);
    clearTimeout(timers.current.swap);
    timers.current.swap = setTimeout(() => setSwapItem(item), HOVER_SWAP_MS);
  }, []);
  const releaseCard = useCallback(() => {
    clearTimeout(timers.current.swap);
    clearTimeout(timers.current.back);
    clearTimeout(timers.current.aim);
    timers.current.back = setTimeout(toTop, HOVER_RETURN_MS);
  }, [toTop]);
  const holdHero = useCallback(() => {
    clearTimeout(timers.current.back);
    clearTimeout(timers.current.swap);
  }, []);
  const releaseHero = useCallback(() => {
    clearTimeout(timers.current.back);
    timers.current.back = setTimeout(toTop, HOVER_RETURN_MS);
  }, [toTop]);
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);
  // the header's own copy of the room is as tall as the page, so it lines up with the real one behind it
  useLayoutEffect(() => {
    const el = root.current, set = () => el.style.setProperty("--amb-h", el.clientHeight + "px");
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---- searching ---- */
  useEffect(() => {
    if (!snap.searching) return void setSkel(false);
    const t = setTimeout(() => setSkel(true), 300);
    return () => clearTimeout(t);
  }, [snap.searching]);
  async function submit(text) {
    const q = (typeof text === "string" ? text : query).trim();
    if (!q || snap.searching) return;
    if (typeof text === "string") setQuery(q);
    setRecents((r) => { const n = addRecent(r, q); save(RECENT_KEY, n); return n; });
    setNotice(null);
    setSwapItem(null);
    setSheet(null);
    prev.current = !idle ? { lay, shelves, scope, key: gen } : null;
    await search(false, q);
    setScope("all");
    setGen((g) => g + 1);
    scroller.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    if (!gen) return;
    const L = live.current;
    if (!L.results.length) setNotice(error ? { kind: "error", message: error } : { kind: "empty", q: snap.query || query });
    if (prev.current && L.results.length && !reducedNow) {
      setOut(prev.current);
      clearTimeout(timers.current.clear);
      timers.current.clear = setTimeout(() => setOut(null), 320);
    }
    prev.current = null;
  }, [gen]);
  const loadMore = () => search(true);

  /* ---- ticks ---- */
  const setTicks = (next) => setSelected(next);
  const tick = (shelf, item, e) => {
    const ids = shelf.items.map((i) => i.id);
    if (e?.shiftKey && anchor.current?.shelf === shelf.id && anchor.current.id !== item.id) {
      const range = rangeBetween(ids, anchor.current.id, item.id);
      setSelected((s) => addIds(s, range));
    } else setSelected((s) => toggleId(s, item.id));
    anchor.current = { shelf: shelf.id, id: item.id };
    setFocusId(item.id);
  };
  const tickAll = (shelf) => {
    const ids = shelf.items.map((i) => i.id);
    setSelected((s) => (allTicked(ids, s) ? removeIds(s, ids) : addIds(s, ids)));
  };
  const openOptions = (ids) => {
    setSheet(ids);
    setFocusId(ids[0]);
  };
  const closeSheet = () => {
    const first = sheet?.[0];
    setSheet(null);
    setSheetAdded(0);
    requestAnimationFrame(() => document.querySelector(`[data-result="${CSS.escape(first || "")}"]`)?.focus({ preventScroll: true }));
  };
  // Download: the ticked ids (at most 100 at a time), then the ticks clear a moment later
  const download = async (ids, { fromSheet = false } = {}) => {
    const { ids: take } = capBatch(ids);
    if (!take.length) return;
    const n = await enqueue(take);
    if (!n) return;
    if (fromSheet) setSheetAdded(n);
    clearTimeout(timers.current.clear);
    setTimeout(() => {
      setSelected((s) => removeIds(s, take));
      if (fromSheet) (setSheet(null), setSheetAdded(0));
    }, reducedNow ? 200 : 900);
  };

  /* ---- keyboard: Ctrl+A ticks what is shown, Esc clears the ticks ---- */
  useEffect(() => {
    const onKey = (e) => {
      const L = live.current;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "a" && !typing && !L.sheet) {
        if (!L.scoped.length) return;
        e.preventDefault();
        setSelected(L.scoped.map((i) => i.id));
      } else if (e.key === "Escape" && !L.sheet && !L.sugOpen && L.selected.length && !document.querySelector(".overlay") && !typing) {
        setSelected([]);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const ctx = {
    selected, quality, reduced: reducedNow, swapItem, setTicks, tick, tickAll, download: (ids) => download(ids), openOptions, holdCard, releaseCard, holdHero, releaseHero, aim, aimNow,
    canMore, searching: !!snap.searching, loadMore,
  };
  const hasBody = !idle && (scoped.length > 0 || scope !== "all");
  const stale = !!snap.searching && !idle;
  const noScope = !idle && scoped.length === 0;
  return (
    <div className="amb" ref={root} data-narrow={narrow || undefined} data-idle={idle || undefined} data-batch={selected.length > 0 || undefined}>
      <Room layers={room.layers} reduced={reducedNow} />
      <h1 className="sr-only">Search</h1>
      <header className="amb-top">
        <div className="amb-clip"><Room layers={room.layers} reduced={reducedNow} className="amb-room-top" /></div>
        <form className="amb-field" role="search" onSubmit={(e) => (e.preventDefault(), setSugOpen(false), void submit(sug[sugI]?.text))}>
          <Magnifier />
          <input
            ref={searchField}
            aria-label="Search YouTube"
            placeholder="Search YouTube or paste a link"
            value={query}
            onChange={(e) => (setQuery(e.target.value), setSugOpen(true), setSugI(-1))}
            onFocus={() => setSugOpen(true)}
            onBlur={() => setTimeout(() => setSugOpen(false), 140)}
            onKeyDown={(e) => {
              if (!sug.length) return;
              if (e.key === "ArrowDown") (e.preventDefault(), setSugI((i) => (i + 1 > sug.length - 1 ? -1 : i + 1)));
              else if (e.key === "ArrowUp") (e.preventDefault(), setSugI((i) => (i - 1 < -1 ? sug.length - 1 : i - 1)));
              else if (e.key === "Escape") (e.stopPropagation(), setSugOpen(false));
            }}
            role="combobox"
            aria-expanded={sug.length > 0}
            aria-controls="amb-sug"
            aria-autocomplete="list"
            aria-activedescendant={sugI >= 0 && sug[sugI] ? "amb-sug-" + sugI : undefined}
            maxLength={2000}
            autoComplete="off"
            spellCheck="false"
          />
          {snap.searching ? (
            <span className="amb-busy">
              <span role="status" aria-label="Searching">Searching…</span>
              <button type="button" className="link" aria-label="Cancel search" onClick={() => act(api.cancelSearch)}>Cancel</button>
            </span>
          ) : (
            <kbd className="amb-hint" aria-hidden="true"><b>Ctrl</b><b>F</b></kbd>
          )}
          <button type="submit" className="sr-only">Search</button>
          {sug.length ? (
            <ul className="amb-sug" id="amb-sug" role="listbox" aria-label="Suggestions">
              {sug.map((x, i) => (
                <li key={x.kind + x.text} id={"amb-sug-" + i} role="option" aria-selected={sugI === i} className={sugI === i ? "on" : ""} onMouseDown={(e) => (e.preventDefault(), setSugOpen(false), submit(x.text))}>
                  <Record size={16} variant="ink" label="var(--primary)" labelInk="currentColor" />
                  {x.prefix ? <span><span className="typed">{x.text.slice(0, query.trim().length)}</span><b>{x.text.slice(query.trim().length)}</b></span> : <span>{x.text}</span>}
                  <small>{x.kind === "recent" ? "Recent" : x.kind === "channel" ? "Channel" : x.kind === "library" ? "Library" : "Earlier result"}</small>
                </li>
              ))}
            </ul>
          ) : null}
        </form>
        {!idle ? (
          <div className="amb-scopes">
            <Scopes value={scope} onChange={(s) => (setScope(s), setSwapItem(null))} counts={counts} />
            <p className="amb-count" role="status">
              <span className="num">{scoped.length}</span> {scoped.length === 1 ? "result" : "results"} · <span className="num">{channelCount(scoped)}</span> {channelCount(scoped) === 1 ? "channel" : "channels"}
            </p>
          </div>
        ) : null}
      </header>
      <div className="amb-scroll" ref={scroller} onScroll={(e) => root.current?.toggleAttribute("data-scrolled", e.currentTarget.scrollTop > 2)}>
        {idle ? (
          <>
            <Browse
              recents={recents}
              notice={notice}
              onPick={(q) => submit(q)}
              onRemove={(q) => setRecents((r) => { const n = removeRecent(r, q); save(RECENT_KEY, n); return n; })}
              onClear={() => (setRecents([]), save(RECENT_KEY, []))}
              onRetry={() => submit(query)}
              onAimHue={room.aimHue}
            />
            {snap.searching && skel ? <Skeleton /> : null}
          </>
        ) : (
          <div className="amb-body" data-stale={stale || undefined}>
            {noScope ? (
              <p className="amb-none" role="status">Nothing in {SCOPES.find(([i]) => i === scope)?.[1]} for these results. <button type="button" className="link" onClick={() => setScope("all")}>Show all</button></p>
            ) : null}
            {hasBody && !noScope ? (
              <>
                {out ? <Results lay={out.lay} shelves={out.shelves} scope={out.scope} ctx={{ ...ctx, swapItem: null, canMore: false }} out key={"out" + out.key} /> : null}
                <Results key={gen + scope} lay={lay} shelves={shelves} scope={scope} ctx={ctx} />
              </>
            ) : null}
          </div>
        )}
      </div>
      <BatchBar
        items={selectedItems}
        count={selected.length}
        plan={quality}
        where={where}
        folder={opts[opts.kind + "Folder"]}
        added={added}
        reduced={reducedNow}
        onChange={() => openOptions(selected)}
        onDownload={() => download(selected)}
        onClear={() => setSelected([])}
      />
      {sheet && sheetItems.length ? (
        <OptionsSheet items={sheetItems} form={form} added={sheetAdded} onClose={closeSheet} onDownload={() => download(sheet, { fromSheet: true })} />
      ) : null}
    </div>
  );
}
