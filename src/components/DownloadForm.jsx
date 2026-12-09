import React, { useEffect, useState } from "react";
import { Icon } from "../icons";
import { isReduced } from "../lib/motion";

export const VIDEO_FORMATS = [
  ["best", "Best source · original streams"],
  ["compatible", "MP4 · H.264 / AAC"],
  ["mkv", "MKV · original codecs"],
  ["mp4", "MP4 · original codecs"],
  ["webm", "WebM"],
];
export const AUDIO_FORMATS = [
  ["original", "Original audio"],
  ...["m4a", "mp3", "opus", "flac", "wav", "aac", "alac", "vorbis"].map((x) => [x, x.toUpperCase()]),
];
export const LOSSLESS = ["original", "flac", "wav", "alac"];

export function extension(opts) {
  return opts.kind === "video"
    ? opts.videoFormat === "best"
      ? "mkv"
      : opts.videoFormat === "compatible"
        ? "mp4"
        : opts.videoFormat
    : opts.audioFormat === "original"
      ? "source-codec"
      : { vorbis: "ogg", alac: "m4a" }[opts.audioFormat] || opts.audioFormat;
}

// "1080p MKV" or "MP3 320 kbps", the quality half of the Download button.
export function planText(opts) {
  if (opts.kind === "audio") {
    if (opts.audioFormat === "original") return "original audio";
    const f = opts.audioFormat.toUpperCase();
    return LOSSLESS.includes(opts.audioFormat) ? f : f + (opts.bitrate === "best" ? " best quality" : " " + opts.bitrate + " kbps");
  }
  return (opts.resolution ? opts.resolution + "p" : "best quality") + " " + extension(opts).toUpperCase();
}

function Row({ label, children, wide }) {
  return (
    <label className={"row" + (wide ? " row-wide" : "")}>
      <span className="row-label">{label}</span>
      <span className="row-control">{children}</span>
    </label>
  );
}

export function DownloadForm({
  opts, change, draft, commitDraft, preset, selected, formats, setFormats,
  inspecting, setInspecting, displayName, act, api, enqueue,
}) {
  const audio = opts.kind === "audio";
  const ext = extension(opts);
  return (
    <div className="form" id="dl-form" role="group" aria-label="Download options">
      <div className="rows">
        <div className="row">
          <span className="row-label">Download as</span>
          <span className="row-control" role="group" aria-label="Download type">
            <button
              className={"seg" + (opts.kind === "video" ? " on" : "")}
              aria-pressed={opts.kind === "video"}
              onClick={() => change({ kind: "video", exactFormat: "" })}
            >
              Video
            </button>
            <button
              className={"seg" + (opts.kind === "audio" ? " on" : "")}
              aria-pressed={opts.kind === "audio"}
              onClick={() => change({ kind: "audio", exactFormat: "" })}
            >
              Music
            </button>
          </span>
        </div>
        <Row label="Format">
          <select
            aria-label="Format"
            value={opts.kind === "video" ? opts.videoFormat : opts.audioFormat}
            onChange={(e) =>
              change(
                opts.kind === "video"
                  ? { videoFormat: e.target.value, exactFormat: "" }
                  : { audioFormat: e.target.value, exactFormat: "" },
              )
            }
          >
            {(opts.kind === "video" ? VIDEO_FORMATS : AUDIO_FORMATS).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </Row>
        {opts.kind === "video" ? (
          <Row label="Quality">
            <select
              aria-label="Quality"
              value={opts.resolution}
              onChange={(e) => change({ resolution: Number(e.target.value), exactFormat: "" })}
            >
              <option value={0}>Best available · uncapped</option>
              {[4320, 2160, 1440, 1080, 720, 480, 360].map((v) => (
                <option key={v} value={v}>
                  {v}p · exact
                </option>
              ))}
            </select>
          </Row>
        ) : (
          <Row label="Bitrate">
            <select
              aria-label="Bitrate"
              value={opts.bitrate}
              onChange={(e) => change({ bitrate: e.target.value })}
              disabled={LOSSLESS.includes(opts.audioFormat)}
            >
              {["best", "320", "256", "192", "128"].map((x) => (
                <option key={x} value={x}>
                  {x === "best" ? "Best available" : x + " kbps"}
                </option>
              ))}
            </select>
          </Row>
        )}
        <p className="note exact-note">
          {opts.kind === "video"
            ? opts.videoFormat === "compatible"
              ? "Compatibility can restrict quality. At Best available, the app rejects resolution, frame-rate or HDR loss."
              : opts.resolution
                ? `Exact ${opts.resolution}p: never falls back to a lower resolution. Source streams are copied, not re-encoded.`
                : "Best available keeps the highest resolution the source offers. Source streams are copied, not re-encoded."
            : opts.audioFormat === "original"
              ? "Keeps the source codec. Artwork and tags may remux the file."
              : "Conversion selected. Export bitrate cannot add detail missing from the source."}
        </p>
        <div className="row">
          <span className="row-label">Save to</span>
          <span className="row-control">
            <button className="link path" onClick={() => act(() => api.chooseFolder(opts.kind))} title={opts[opts.kind + "Folder"]}>
              {opts[opts.kind + "Folder"]}
            </button>
          </span>
        </div>
        <details className="more">
          <summary>Source formats and more options</summary>
          <div className="rows">
        <Row label="Preset">
          <select aria-label="Built-in preset" value="" onChange={(e) => preset(e.target.value)}>
            <option value="" disabled>
              Choose…
            </option>
            <option value="video">Best source</option>
            <option value="4k">4K exact</option>
            <option value="audio">Original audio</option>
            <option value="mp3">MP3 + artwork</option>
          </select>
        </Row>
        <div className="row">
          <span className="row-label">Source formats</span>
          <span className="row-control">
            <button
              className="link"
              disabled={selected.length !== 1 || inspecting}
              onClick={async () => {
                setInspecting(true);
                const result = await act(() => api.inspect(selected[0]));
                if (result) setFormats({ id: selected[0], ...result });
                setInspecting(false);
              }}
            >
              {inspecting ? "Inspecting…" : "Inspect source formats"}
            </button>
          </span>
        </div>
        {formats && selected.length === 1 && formats.id === selected[0] && (
          <>
            <Row label="Exact source ID">
              <select value={opts.exactFormat} onChange={(e) => change({ exactFormat: e.target.value })}>
                <option value="">Automatic · current quality setting</option>
                {formats.formats.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.id} · {f.width ? `${f.width}×${f.height}` : "audio"} · {f.fps ? f.fps + " fps · " : ""}
                    {f.video || f.audio} {f.audio && f.video ? "+ " + f.audio : ""}
                  </option>
                ))}
              </select>
            </Row>
            <p className="note">Exact IDs override the quality selector. Some contain only video or audio.</p>
          </>
        )}
        <Row label="File name">
          <input
            aria-label="Filename template"
            className="line"
            value={opts.kind === "video" ? opts.videoTemplate : opts.audioTemplate}
            onChange={(e) => change({ [opts.kind === "video" ? "videoTemplate" : "audioTemplate"]: e.target.value })}
          />
        </Row>
        <div className="tokens">
          {["title", "artist", "channel", "id", "index", "album", "date"].map((token) => (
            <button
              className="link"
              key={token}
              onClick={() => {
                const key = opts.kind === "video" ? "videoTemplate" : "audioTemplate";
                change({ [key]: opts[key] + "{" + token + "}" });
              }}
            >
              {token}
            </button>
          ))}
        </div>
        <Row label="Custom name">
          <input
            aria-label="Custom base name"
            className="line"
            placeholder="Optional"
            value={opts.customName}
            onChange={(e) => change({ customName: e.target.value })}
          />
        </Row>
        <div className="row">
          <span className="row-label">Example</span>
          <span className="row-control">
            <code className="example">
              {displayName}.{ext}
            </code>
          </span>
        </div>
        {[
          ["playlistFolder", "Create playlist subfolders"],
          ["artwork", audio ? "Embed cover artwork" : "Save thumbnail image"],
          ["embedMetadata", "Embed metadata"],
        ].map(([key, text]) => (
          <label className="row check" key={key}>
            <span className="row-label">{text}</span>
            <span className="row-control">
              <input type="checkbox" checked={opts[key]} onChange={(e) => change({ [key]: e.target.checked })} />
            </span>
          </label>
        ))}
            <label className="row check">
              <span className="row-label">Save subtitles</span>
              <span className="row-control">
                <input type="checkbox" checked={opts.subtitles} onChange={(e) => change({ subtitles: e.target.checked })} />
              </span>
            </label>
            <Row label="Languages">
              <input
                className="line"
                value={opts.subtitleLanguages}
                onBlur={commitDraft}
                onChange={(e) => draft({ subtitleLanguages: e.target.value })}
              />
            </Row>
            <label className="row check">
              <span className="row-label">Include automatic captions</span>
              <span className="row-control">
                <input type="checkbox" checked={opts.autoSubtitles} onChange={(e) => change({ autoSubtitles: e.target.checked })} />
              </span>
            </label>
            <Row label="Trim start">
              <input
                className="line"
                placeholder="00:00"
                value={opts.trimStart}
                onChange={(e) => draft({ trimStart: e.target.value })}
                onBlur={commitDraft}
              />
            </Row>
            <Row label="Trim end">
              <input
                className="line"
                placeholder="HH:MM:SS"
                value={opts.trimEnd}
                onChange={(e) => draft({ trimEnd: e.target.value })}
                onBlur={commitDraft}
              />
            </Row>
            <Row label="Speed limit">
              <input
                className="line"
                placeholder="Unlimited · e.g. 2M"
                value={opts.rateLimit}
                onChange={(e) => draft({ rateLimit: e.target.value })}
                onBlur={commitDraft}
              />
            </Row>
            <label className="row check">
              <span className="row-label">Remove sponsors (SponsorBlock)</span>
              <span className="row-control">
                <input type="checkbox" checked={opts.sponsorBlock} onChange={(e) => change({ sponsorBlock: e.target.checked })} />
              </span>
            </label>
            <label className="row check">
              <span className="row-label">Replace existing files</span>
              <span className="row-control">
                <input type="checkbox" checked={opts.overwrite} onChange={(e) => change({ overwrite: e.target.checked })} />
              </span>
            </label>
            {["title", "artist", "album"].map((key) => (
              <Row key={key} label={key[0].toUpperCase() + key.slice(1) + " tag"}>
                <input className="line" value={opts[key + "Override"]} onChange={(e) => change({ [key + "Override"]: e.target.value })} />
              </Row>
            ))}
            <p className="note">Trims may follow nearby keyframes. Metadata availability depends on the source.</p>
          </div>
        </details>
      </div>
      <p className="note after">Source and saved-file quality are checked. Ctrl+D downloads the selection.</p>
    </div>
  );
}

// "C:\\Users\\Mia\\Videos\\ClipDock" becomes "C:\\…\\ClipDock"
export function shortPath(p) {
  const s = String(p || "");
  const parts = s.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 2) return s;
  const sep = s.includes("\\") ? "\\" : "/";
  return parts[0] + sep + "…" + sep + parts[parts.length - 1];
}

// The Download bar: pinned to the bottom of the inspector (or the page when compact). It says what
// will happen in one sentence, so it does not repeat the inspector: "2 chosen · 1080p MKV · Videos ▸
// Change · Download". The press shows for 120 ms; the label becomes "Added 2 ✓" once enqueue resolves.
export function DownloadBar({ opts, selected, enqueue, added, onChange, selectionLabel, downloadLabel = "Download" }) {
  const n = selected.length;
  const where = opts.kind === "audio" ? "Music" : "Videos";
  const folder = opts[opts.kind + "Folder"];
  const [press, setPress] = useState(false);
  useEffect(() => {
    if (!press) return;
    const t = setTimeout(() => setPress(false), 120);
    return () => clearTimeout(t);
  }, [press]);
  function change() {
    if (onChange) return onChange();
    const form = document.getElementById("dl-form");
    form?.scrollIntoView({ block: "nearest", behavior: isReduced() ? "auto" : "smooth" });
    form?.querySelector("select")?.focus({ preventScroll: true });
  }
  return (
    <div className="dlbar">
      <p className="dl-sum" title={folder}>
        <span className="num">{selectionLabel ?? (n ? `${n} chosen` : "Tick results for a batch")}</span>
        <span aria-hidden="true"> · </span>
        <span>{planText(opts)}</span>
        <span aria-hidden="true"> · </span>
        <span>{where}</span>{" "}
        <button className="link" onClick={change} aria-label={`Change format or folder. Saving to ${folder}`}>
          Change
        </button>
      </p>
      <button
        className={"download" + (added ? " added" : "") + (press ? " pressing" : "")}
        disabled={!n && !added}
        onClick={() => {
          setPress(true);
          enqueue();
        }}
        aria-live="polite"
      >
        <span className="lab lab-idle">{downloadLabel}</span>
        <span className="lab lab-added" aria-hidden={!added}>
          Added {added || n} <Icon name="check" size={16} stroke={2} />
        </span>
      </button>
    </div>
  );
}
