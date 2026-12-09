import React from "react";
import { Record } from "../../components/Record";

// Disconnected: a large sleeve with its record, drawn in the same hand as the rest of the app.
function Illustration() {
  return (
    <div className="cn-art" aria-hidden="true">
      <span className="cn-rec"><Record size={250} label="var(--primary)" labelInk="var(--paper)" /></span>
      <svg className="cn-sleeve" width="250" height="250" viewBox="0 0 250 250" fill="none">
        <rect width="250" height="250" style={{ fill: "var(--ink)" }} />
        <rect x="14" y="14" width="222" height="222" style={{ stroke: "var(--paper)" }} strokeOpacity=".35" />
        <g style={{ stroke: "var(--paper)" }} strokeOpacity=".5" strokeWidth="1.2" strokeLinecap="round">
          <path d="M44 150c20-60 62-84 118-76" /><path d="M44 164c24-70 74-98 142-88" /><path d="M44 178c28-82 86-112 166-100" />
        </g>
        <circle cx="168" cy="74" r="20" style={{ fill: "var(--primary)" }} />
        <path d="M44 204h92M44 216h56" style={{ stroke: "var(--paper)" }} strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export function ConnectPanel({ m }) {
  const { state } = m;
  return (
    <section className="connect" aria-labelledby="connect-title">
      <Illustration />
      <div className="connect-copy">
        <h2 id="connect-title">Bring your playlists</h2>
        <p>Connect Spotify, pick songs, review a YouTube source for each, and save them as quality-checked audio.</p>
        <div className="connect-row">
          <button className="primary" disabled={state.busy} onClick={() => void m.connect()}>Connect Spotify</button>
          {state.busy ? <button className="link" onClick={() => void m.call("cancel")}>Cancel sign-in</button> : null}
          {m.connectError ? (
            <p className="connect-error" role="alert">{m.connectError}</p>
          ) : state.busy ? (
            <p className="quiet" role="status">{state.status || "Waiting for Spotify…"}</p>
          ) : null}
        </div>
        <details className="setup">
          <summary>Setup</summary>
          <label className="field">
            Spotify Client ID
            <input className="line" aria-label="Spotify Client ID" value={m.clientID} onChange={(e) => m.setClientID(e.target.value)} spellCheck="false" maxLength={32} />
          </label>
          <p>Create an app at developer.spotify.com, add redirect <code>http://127.0.0.1:43827/callback</code>, add your account under User Management. No client secret is needed.</p>
          <p className="quiet">ClipDock doesn’t need Premium to save songs, but Spotify’s developer rules can still require it for the app owner.</p>
        </details>
      </div>
    </section>
  );
}
