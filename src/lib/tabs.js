// ClipDock 5.3 pure helpers for Search, Queue, Library and Settings. No DOM, no React: unit-tested.

/* ---------- Queue: phases derived from real job signals only ---------- */
export const PHASES = [
  ["check", "Source check"],
  ["transfer", "Transfer"],
  ["assembly", "Assembly"],
  ["verify", "Verify"],
  ["saved", "Saved"],
];
const MERGE = /\[(Merger|ExtractAudio|VideoRemuxer|VideoConvertor|EmbedThumbnail|Metadata|Fixup\w*)\]/;
const clamp = (n) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));

// Which phase a job is in, using only what the service reports: job.status, job.message,
// job.progress, job.retry and the yt-dlp log. A phase with no percent is `fill: null` (indeterminate).
// When no signal names a phase the result is current "working" with every segment idle.
export function derivePhases(job = {}) {
  const idx = (id) => PHASES.findIndex(([k]) => k === id);
  const merged = MERGE.test(String(job.log || "").slice(-3000));
  const make = (current, { frozen = false, fill = null, label } = {}) => {
    const at = idx(current);
    return {
      current,
      label: label || (at >= 0 ? PHASES[at][1] : "Working…"),
      frozen,
      indeterminate: at < 0 && !frozen,
      percent: current === "transfer" && fill != null ? Math.round(fill * 100) : null,
      segments: PHASES.map(([id, name], i) => {
        const past = i < at || (id === "saved" && at === i);
        // Assembly is only "done" when the log shows a merge/convert step; otherwise it was not needed.
        const skipped = past && id === "assembly" && !merged;
        return {
          id,
          label: name,
          state: skipped ? "skipped" : past ? "done" : i === at ? "active" : "idle",
          fill: skipped ? 0 : past ? 1 : i === at ? (id === "transfer" ? fill : null) : 0,
        };
      }),
    };
  };
  const p = clamp(Number(job.progress));
  const msg = String(job.message || "");
  if (job.status === "completed") return make("saved");
  if (job.status === "queued") return { current: "waiting", label: "Waiting", frozen: false, indeterminate: false, percent: null, segments: make("working").segments };
  if (job.status === "paused" || job.retry) {
    const label = job.retry ? "Waiting to retry" : "Paused";
    return p > 0 ? make("transfer", { frozen: true, fill: p, label }) : { ...make("working", { frozen: true }), label };
  }
  if (/^checking saved/i.test(msg)) return make("verify");
  if (/^checking source/i.test(msg)) return make("check");
  if (/^downloading/i.test(msg)) {
    if (merged && p >= 0.99) return make("assembly");
    return make("transfer", { fill: p > 0 ? p : null });
  }
  return make("working");
}

/* ---------- Queue: where "needs attention" goes ---------- */
// 0 failures: nowhere. 1-2: above active work, unless the window is at least 1280 px wide. 3+: right column.
export const attentionPlacement = (failures, width) => (!failures ? "none" : failures >= 3 || width >= 1280 ? "side" : "above");

// "Change settings" is offered only when the fix lives in Settings.
export const needsSettings = (code) => /^(PATH|FORMAT|COOKIE_.+|AGE_LOGIN)$/.test(String(code || ""));

export function queueSummary(c) {
  return [c.downloading && `${c.downloading} downloading`, c.waiting && `${c.waiting} waiting`, c.attention && `${c.attention} need${c.attention === 1 ? "s" : ""} attention`]
    .filter(Boolean)
    .join(" · ");
}

/* ---------- Library ---------- */
// Library shows saved files only. Cancelled and failed jobs are history and never count as saved.
export function partitionLibrary(jobs) {
  const newest = (a, b) => b.createdAt - a.createdAt;
  return {
    saved: jobs.filter((j) => j.status === "completed").sort(newest),
    history: jobs.filter((j) => j.status === "cancelled" || j.status === "failed").sort(newest),
  };
}
export const SORT_FLIP_MAX = 60;
// Sorting moves items (FLIP by job id) only when few are visible; otherwise it is an opacity change.
export const shouldFlipSort = (visible) => visible > 0 && visible <= SORT_FLIP_MAX;

/* ---------- Search / Settings specimens ---------- */
// The file name a template produces for a sample item (same tokens the service replaces).
export function exampleName(opts, item) {
  if (opts.customName) return opts.customName;
  const tpl = opts.kind === "video" ? opts.videoTemplate : opts.audioTemplate;
  return String(tpl).replace(/\{(title|channel|artist|album|id|date|index)\}/g, (_, k) =>
    ({
      title: opts.titleOverride || item?.title || "Video title",
      channel: item?.uploader || "Channel",
      artist: opts.artistOverride || item?.artist || "Unknown artist",
      album: opts.albumOverride || item?.album || "",
      id: item?.id || "video-id",
      date: item?.uploadDate || "",
      index: "001",
    })[k],
  );
}
export function qualityExample(opts) {
  if (opts.kind === "audio") {
    if (opts.audioFormat === "original") return "Original audio · source codec kept";
    return String(opts.audioFormat).toUpperCase() + (["flac", "wav", "alac"].includes(opts.audioFormat) ? " · lossless" : " · " + (opts.bitrate === "best" ? "best available" : opts.bitrate + " kbps"));
  }
  return opts.resolution ? `${opts.resolution}p · exact · no lower fallback` : "Best available · uncapped";
}

/* ---------- Settings: health in one line ---------- */
export const CLOCK_NOTE_MS = 5 * 60 * 1000;
export function healthSummary(health, extraWarnings = []) {
  if (!health) return { ok: false, count: 0, text: "No health report yet", items: [] };
  const blocking = (health.blocking || []).map((b) => ({ ...b, level: "blocking" }));
  const skew = Math.abs(health.network?.skewMs ?? 0);
  const warnings = [...(health.warnings || []), ...extraWarnings]
    .filter((w) => !(/clock/i.test(w.code || "") && skew < CLOCK_NOTE_MS))
    .map((w) => ({ ...w, level: "warning" }));
  const items = [...blocking, ...warnings];
  const text = !items.length
    ? "All tools ready"
    : `${items.length} problem${items.length === 1 ? "" : "s"}: ${String(items[0].message).replace(/\.$/, "")}`;
  return { ok: !items.length, count: items.length, text, items, showClock: skew >= CLOCK_NOTE_MS };
}
