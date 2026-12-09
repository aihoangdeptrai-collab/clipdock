import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../icons";
import { Specimen } from "../components/Specimen";
import { AUDIO_FORMATS, LOSSLESS, VIDEO_FORMATS, extension } from "../components/DownloadForm";
import { exampleName, healthSummary, qualityExample } from "../lib/tabs";
import { bytes, summary } from "../util";

function Line({ label, children, hint }) {
  return (
    <div className="line-row">
      <span className="line-label">
        {label}
        {hint ? <small>{hint}</small> : null}
      </span>
      <span className="line-value">{children}</span>
    </div>
  );
}

// A group: heading, one sentence, grouped rows, and a specimen column only where it answers a question.
function Section({ id, title, intro, specimen, children }) {
  return (
    <section className="doc-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {intro && <p className="intro">{intro}</p>}
      <div className={"sec-grid" + (specimen ? " has-spec" : "")}>
        <div className="sec-rows">{children}</div>
        {specimen ? <div className="sec-spec">{specimen}</div> : null}
      </div>
    </section>
  );
}

const SAMPLE = { id: "a1b2c3", title: "Slow Morning Light", uploader: "Halden Row", artist: "Halden Row", album: "Slow Morning" };

function ToolsAndHealth({ snap, api, act, recheck, preflightBusy }) {
  const u = snap.updater || {};
  const [busy, setBusy] = useState("");
  const [diag, setDiag] = useState({ busy: false, file: "" });
  const run = async (key, fn) => {
    setBusy(key);
    try {
      return await act(fn);
    } finally {
      setBusy("");
    }
  };
  const working = !!u.busy || !!busy;
  const h = healthSummary(snap.health, snap.warnings || []);
  return (
    <Section id="tools" title="Tools and health" intro="ClipDock uses yt-dlp to talk to YouTube. Sites change often, so keep it current.">
      <Line label="yt-dlp" hint={u.lastCheck ? "Checked " + new Date(u.lastCheck).toLocaleString() : "Not checked yet"}>
        <span className="num">{u.version || "unknown"}</span>
        <span className="quiet">{u.source || "bundled"}</span>
      </Line>
      {u.available && (
        <Line label="Update">
          <span className="good">An update is available</span>
        </Line>
      )}
      {u.busy && (
        <p className="quiet sentence" role="status">
          yt-dlp is {u.busy}…
        </p>
      )}
      {u.error && <p className="warn sentence">{u.error}</p>}
      <div className="line-row">
        <span className="line-label">Updater</span>
        <span className="line-value actions">
          <button className="link" disabled={working} onClick={() => run("check", () => api.checkYtdlpUpdate?.())}>
            Check
          </button>
          {u.available && (
            <button className="quiet-btn" disabled={working} onClick={() => run("update", () => api.updateYtdlp?.())}>
              Update
            </button>
          )}
          {u.canRollback && (
            <button className="link" disabled={working} onClick={() => run("rollback", () => api.rollbackYtdlp?.())}>
              Roll back
            </button>
          )}
        </span>
      </div>
      <label className="line-row check">
        <span className="line-label">Nightly builds</span>
        <span className="line-value">
          <input type="checkbox" checked={!!u.nightly} disabled={working} onChange={(e) => run("channel", () => api.setYtdlpNightly?.(e.target.checked))} />
        </span>
      </label>
      <div className="line-row">
        <span className="line-label">Health</span>
        <span className="line-value">
          <span className={"state " + (h.ok ? "good" : "bad")} role="status">
            <Icon name={h.ok ? "check" : "warn"} size={14} stroke={1.5} /> {h.text}
          </span>
          <button className="link" onClick={recheck} disabled={preflightBusy}>
            {preflightBusy ? "Checking…" : "Re-check"}
          </button>
        </span>
      </div>
      <details className="more health-details">
        <summary>Details</summary>
        {Object.entries(snap.health?.tools || {}).map(([name, t]) => (
          <Line key={name} label={name}>
            <span className={t.ok ? "" : "bad"}>{t.ok ? t.version || "ok" : t.message || "unavailable"}</span>
          </Line>
        ))}
        {(snap.health?.folders || []).map((f) => (
          <Line key={f.kind} label={f.kind + " folder"}>
            <span title={f.path} className={f.ok ? "" : "bad"}>
              {f.freeBytes == null ? "free space unknown" : bytes(f.freeBytes) + " free"}
            </span>
          </Line>
        ))}
        {snap.health?.network && (
          <Line label="Network">
            <span>
              {snap.health.network.online ? "online" : "offline"} · proxy {snap.health.network.proxy || "none"}
              {h.showClock ? ` · clock off by ${Math.round(Math.abs(snap.health.network.skewMs) / 60000)} min` : ""}
            </span>
          </Line>
        )}
        {h.items.map((b, i) => (
          <p className={(b.level === "blocking" ? "bad" : "warn") + " sentence"} key={(b.code || "i") + i}>
            {b.message} {b.action}
          </p>
        ))}
        <p className="actions">
          <button className="link" onClick={() => act(api.checkTools)}>
            Check tools
          </button>
        </p>
      </details>
      <div className="line-row">
        <span className="line-label">Diagnostics</span>
        <span className="line-value diag">
          <button
            className="link"
            disabled={diag.busy}
            onClick={async () => {
              setDiag({ busy: true, file: "" });
              const file = await act(() => api.exportDiagnostics?.());
              setDiag({ busy: false, file: file || "" });
            }}
          >
            Export diagnostics
          </button>
          <span className="diag-status" role="status" aria-live="polite">
            {diag.busy ? "Exporting…" : diag.file ? "Saved to " + diag.file : ""}
          </span>
        </span>
      </div>
      <p className="quiet sentence">The report removes personal details from failed downloads. Tools are included with ClipDock, and a newer release updates them too.</p>
    </Section>
  );
}

const SECTIONS = [
  ["downloads", "Downloads"],
  ["output", "Output and quality"],
  ["names", "File naming"],
  ["cookies", "Cookies"],
  ["look", "Appearance"],
  ["tools", "Tools and health"],
  ["about", "About"],
];

// Pinned section index: the section nearest the top is marked (scroll-spy). One mark slides (140 ms).
function SectionIndex({ reduced }) {
  const [active, setActive] = useState("downloads");
  const [mark, setMark] = useState(null);
  const refs = useRef({});
  const first = useRef(true);
  useEffect(() => {
    const page = document.querySelector(".page");
    if (!page) return;
    let raf = 0;
    const spy = () => {
      raf = 0;
      const top = page.getBoundingClientRect().top + 96;
      let cur = SECTIONS[0][0];
      for (const [id] of SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= top) cur = id;
      }
      if (page.scrollTop + page.clientHeight >= page.scrollHeight - 4) cur = SECTIONS[SECTIONS.length - 1][0];
      setActive(cur);
    };
    const on = () => raf || (raf = requestAnimationFrame(spy));
    page.addEventListener("scroll", on, { passive: true });
    spy();
    return () => {
      page.removeEventListener("scroll", on);
      cancelAnimationFrame(raf);
    };
  }, []);
  useLayoutEffect(() => {
    const el = refs.current[active];
    if (el) setMark({ y: el.offsetTop, h: el.offsetHeight, still: first.current });
    first.current = false;
  }, [active]);
  return (
    <nav className="sindex" aria-label="Settings sections">
      {mark && <i className={"sindex-mark" + (mark.still ? " still" : "")} aria-hidden="true" style={{ height: mark.h, transform: `translateY(${mark.y}px)` }} />}
      {SECTIONS.map(([id, label]) => (
        <button
          key={id}
          ref={(el) => (refs.current[id] = el)}
          className={"sindex-link" + (active === id ? " on" : "")}
          aria-current={active === id ? "true" : undefined}
          onClick={() => {
            setActive(id);
            document.getElementById(id)?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
          }}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}

export function Settings({
  snap, state, opts, change, settings, reduced, systemReduced, appearance, setAppearance,
  name, setName, api, act, recheck, preflightBusy,
}) {
  const sample = snap.results?.[0] || SAMPLE;
  const systemDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = appearance === "system" ? (systemDark ? "dark" : "light") : appearance;
  const vOpts = { ...opts, kind: "video" },
    aOpts = { ...opts, kind: "audio" };
  return (
    <div className="settings">
      <SectionIndex reduced={!!reduced} />
      <div className="doc">
        <Section id="downloads" title="Downloads" intro="Where files go, and how many downloads run side by side.">
          {[
            ["video", "Videos"],
            ["audio", "Music"],
          ].map(([kind, label]) => (
            <div className="line-row" key={kind}>
              <span className="line-label">Save {label.toLowerCase()} to</span>
              <span className="line-value">
                <button className="link path" onClick={() => act(() => api.chooseFolder(kind))} title={opts[kind + "Folder"]}>
                  {opts[kind + "Folder"]}
                </button>
              </span>
            </div>
          ))}
          <label className="line-row">
            <span className="line-label">Simultaneous downloads</span>
            <span className="line-value">
              <select aria-label="Simultaneous downloads" value={state.concurrency} onChange={(e) => settings({ concurrency: Number(e.target.value) })}>
                {[1, 2, 3].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </span>
          </label>
          <p className="quiet sentence">Interrupted downloads reopen paused. Resume keeps partial files when the source allows it.</p>
        </Section>
        <Section
          id="output"
          title="Output and quality"
          intro="The format and quality new downloads start with. You can still change them on the Search page."
          specimen={
            <Specimen label="Output example" live>
              <p className="sp-line">
                <span className="sp-k">Video</span> <span className="num">{qualityExample(vOpts)}</span>
              </p>
              <p className="sp-line">
                <span className="sp-k">Music</span> <span className="num">{qualityExample(aOpts)}</span>
              </p>
            </Specimen>
          }
        >
          <label className="line-row">
            <span className="line-label">Video format</span>
            <span className="line-value">
              <select aria-label="Default video format" value={opts.videoFormat} onChange={(e) => change({ videoFormat: e.target.value, exactFormat: "" })}>
                {VIDEO_FORMATS.map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label className="line-row">
            <span className="line-label">Video quality</span>
            <span className="line-value">
              <select aria-label="Default video quality" value={opts.resolution} onChange={(e) => change({ resolution: Number(e.target.value), exactFormat: "" })}>
                <option value={0}>Best available · uncapped</option>
                {[4320, 2160, 1440, 1080, 720, 480, 360].map((v) => (
                  <option key={v} value={v}>
                    {v}p · exact
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label className="line-row">
            <span className="line-label">Music format</span>
            <span className="line-value">
              <select aria-label="Default music format" value={opts.audioFormat} onChange={(e) => change({ audioFormat: e.target.value, exactFormat: "" })}>
                {AUDIO_FORMATS.map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label className="line-row">
            <span className="line-label">Music bitrate</span>
            <span className="line-value">
              <select aria-label="Default music bitrate" value={opts.bitrate} onChange={(e) => change({ bitrate: e.target.value })} disabled={LOSSLESS.includes(opts.audioFormat)}>
                {["best", "320", "256", "192", "128"].map((x) => (
                  <option key={x} value={x}>
                    {x === "best" ? "Best available" : x + " kbps"}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <div className="preset-save">
            <input aria-label="Preset name" className="line" placeholder="Name these settings as a preset" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            <button
              className="quiet-btn"
              onClick={async () => {
                await act(() => api.savePreset(name));
                setName("");
              }}
              disabled={!name.trim()}
            >
              Save current
            </button>
          </div>
          {state.presets.map((p) => (
            <div className="line-row" key={p.id}>
              <span className="line-label">
                {p.name}
                <small>{summary(p.options)}</small>
              </span>
              <span className="line-value">
                <button className="link" onClick={() => act(() => api.preset(p.id, "apply"))}>
                  Use
                </button>
                <button className="link" onClick={() => act(() => api.preset(p.id, "delete"))}>
                  Delete
                </button>
              </span>
            </div>
          ))}
          {!state.presets.length && <p className="quiet sentence">No saved presets yet.</p>}
        </Section>
        <Section
          id="names"
          title="File naming"
          intro="Templates decide how saved files are named. Use {title}, {channel}, {id}, {artist}, {album}, {date} or {index}."
          specimen={
            <Specimen label="Example file name" live>
              <p className="sp-file">
                {exampleName(vOpts, sample)}.{extension(vOpts)}
              </p>
              <p className="sp-file">
                {exampleName(aOpts, sample)}.{extension(aOpts)}
              </p>
            </Specimen>
          }
        >
          <label className="line-row">
            <span className="line-label">Videos</span>
            <span className="line-value grow">
              <input aria-label="Video file name template" className="line" value={opts.videoTemplate} onChange={(e) => change({ videoTemplate: e.target.value })} />
            </span>
          </label>
          <label className="line-row">
            <span className="line-label">Music</span>
            <span className="line-value grow">
              <input aria-label="Music file name template" className="line" value={opts.audioTemplate} onChange={(e) => change({ audioTemplate: e.target.value })} />
            </span>
          </label>
        </Section>
        <Section id="cookies" title="Cookies" intro="Only needed for age-restricted or members-only videos. Public search needs no account.">
          <label className="line-row">
            <span className="line-label">Use cookies from</span>
            <span className="line-value">
              <select value={opts.cookieBrowser} onChange={(e) => change({ cookieBrowser: e.target.value })}>
                {["none", "chrome", "firefox", "brave", "edge", "opera"].map((x) => (
                  <option key={x} value={x}>
                    {x === "none" ? "None · public content" : x[0].toUpperCase() + x.slice(1)}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <Line label="cookies.txt">{opts.cookieFile || "None chosen"}</Line>
          <p className="actions">
            <button className="link" onClick={() => act(() => api.chooseCookieFile?.())}>
              Use cookies.txt…
            </button>
            <button className="link" disabled={!opts.cookieFile} onClick={() => act(() => api.clearCookieFile?.())}>
              Clear
            </button>
          </p>
        </Section>
        <Section
          id="look"
          title="Appearance"
          intro="Paper in daylight, ink at night."
          specimen={
            <Specimen label="Both themes">
              <div className="swatches">
                {[
                  ["light", "Light"],
                  ["dark", "Dark"],
                ].map(([k, t]) => (
                  <span key={k} className={"sw sw-" + k + (theme === k ? " on" : "")}>
                    <b>Aa</b>
                    <i />
                    <small>{t}</small>
                  </span>
                ))}
              </div>
            </Specimen>
          }
        >
          <label className="line-row">
            <span className="line-label">Theme</span>
            <span className="line-value">
              <select aria-label="Appearance" value={appearance} onChange={(e) => setAppearance(e.target.value)}>
                <option value="system">Match this PC</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </span>
          </label>
          <label className="line-row check">
            <span className="line-label">Reduce animations</span>
            <span className="line-value">
              <input type="checkbox" checked={!!reduced} disabled={systemReduced} onChange={(e) => settings({ reduceAnimations: e.target.checked })} />
            </span>
          </label>
          <p className="quiet sentence">
            {systemReduced
              ? "Your PC asks for reduced motion, and that takes priority."
              : "Pages swap at once, numbers jump to their value, and nothing slides or flies. Nothing is hidden."}
          </p>
        </Section>
        <ToolsAndHealth snap={snap} api={api} act={act} recheck={recheck} preflightBusy={preflightBusy} />
        <Section id="about" title="About">
          <p className="colophon">ClipDock 5.3 · Windows portable edition. Search and site support depend on YouTube and the included engine.</p>
        </Section>
      </div>
    </div>
  );
}
