import React, { useEffect, useRef, useState } from "react";
import { statusLine } from "./musicLogic";

export function MusicHeader({ m }) {
  const { state, canvas } = m;
  const [open, setOpen] = useState(false);
  const wrap = useRef(null),
    button = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", away);
    wrap.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const line = statusLine(state);
  const account = state.account || state.displayName || "Spotify";
  const close = (restore = true) => {
    setOpen(false);
    if (restore) button.current?.focus();
  };
  const key = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...wrap.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === "Tab") close(false);
  };
  const run = (fn) => () => {
    close();
    fn();
  };
  const canvasAction = !canvas?.enabled ? "Connect Canvas" : !canvas.ready ? "Reconnect Canvas" : null;
  return (
    <header className="music-head" data-menu-open={open || undefined}>
      <h1>Music</h1>
      {state.connected ? (
        <div className="account music-account-actions" ref={wrap} onKeyDown={key}>
          <button className="account-btn" disabled={state.busy} onClick={() => void m.call("playlists")}>Reload playlists</button>
          <button ref={button} className="account-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {account}
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="m1.5 3.5 3.5 3.5 3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          </button>
          {open ? (
            <div className="menu" role="menu" aria-label="Account">
              <div className="menu-group" role="presentation">
                <span className="menu-label">Canvas</span>
                <span className="menu-note">{canvas?.status || "Optional animated artwork"}</span>
              </div>
              {canvasAction ? <button role="menuitem" onClick={run(() => void m.canvasCall("connect"))}>{canvasAction}</button> : null}
              {canvas?.enabled ? <button role="menuitem" onClick={run(() => void m.canvasCall("disconnect"))}>Disconnect Canvas</button> : null}
              <hr />
              <button role="menuitem" onClick={run(() => void m.call("disconnect"))}>Disconnect Spotify</button>
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="music-status" role="status">{line}</p>
    </header>
  );
}
