"use strict";
const path = require("node:path");
const winfs = require("./winfs.cjs");
const base = [
  "--ignore-config",
  "--no-colors",
  "--socket-timeout",
  "20",
  "--retries",
  "10",
  "--fragment-retries",
  "10",
  "--extractor-retries",
  "3",
  "--retry-sleep",
  "http:exp=1:20",
  "--retry-sleep",
  "fragment:exp=1:20",
];
function webURL(value) {
  if (typeof value !== "string" || value.length > 3000)
    throw Error("Invalid video URL");
  let u;
  try {
    u = new URL(value);
  } catch {
    throw Error("Use a valid video URL");
  }
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
    throw Error("Use an HTTP or HTTPS video URL");
  return u.href;
}
function safeName(value) {
  let s = String(value ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "_")
    .replace(/[. ]+$/g, "")
    .trim();
  if (!s || s === "." || s === "..") s = "Untitled";
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s)) s = "_" + s;
  return [...s].slice(0, 160).join("");
}
function bounded(value, max = 1000) {
  if (typeof value !== "string" || value.length > max || value.includes("\0"))
    throw Error("Invalid or overlong setting");
  return value;
}
function options(raw = {}, dirs = {}, platform = "win32") {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Invalid settings");
  const o = {
    kind: "video",
    videoFormat: "best",
    audioFormat: "original",
    resolution: 0,
    bitrate: "best",
    videoFolder: dirs.videoFolder,
    audioFolder: dirs.audioFolder,
    videoTemplate: "{title} [{id}]",
    audioTemplate: "{artist} — {title} [{id}]",
    customName: "",
    playlistFolder: true,
    embedMetadata: true,
    artwork: true,
    subtitles: false,
    subtitleLanguages: "en,vi",
    autoSubtitles: false,
    overwrite: false,
    trimStart: "",
    trimEnd: "",
    sponsorBlock: false,
    cookieBrowser: "none",
    cookieFile: "",
    rateLimit: "",
    exactFormat: "",
    titleOverride: "",
    artistOverride: "",
    albumOverride: "",
  };
  for (const key of Object.keys(o)) {
    if (Object.hasOwn(raw, key)) {
      if (typeof o[key] === "boolean") {
        if (typeof raw[key] !== "boolean") throw Error("Invalid toggle");
        o[key] = raw[key];
      } else if (key === "resolution") {
        o[key] = raw[key];
      } else {
        o[key] = bounded(raw[key], key.endsWith("Folder") ? 2000 : 1000);
      }
    }
  }
  for (const [key, values] of Object.entries({
    kind: ["video", "audio"],
    videoFormat: ["best", "compatible", "mp4", "mkv", "webm"],
    audioFormat: [
      "original",
      "m4a",
      "mp3",
      "opus",
      "flac",
      "wav",
      "aac",
      "alac",
      "vorbis",
    ],
    bitrate: ["best", "128", "192", "256", "320"],
    cookieBrowser: ["none", "chrome", "firefox", "brave", "edge", "opera"],
  }))
    if (!values.includes(o[key])) throw Error("Invalid " + key);
  if (![0, 360, 480, 720, 1080, 1440, 2160, 4320].includes(o.resolution))
    throw Error("Choose a valid resolution");
  const p = platform === "win32" ? path.win32 : path.posix;
  for (const key of ["videoFolder", "audioFolder"])
    if (
      typeof o[key] !== "string" ||
      !p.isAbsolute(o[key]) ||
      o[key].includes("\0")
    )
      throw Error("Choose an absolute save folder");
  if (o.cookieFile && !p.isAbsolute(o.cookieFile))
    throw Error("Choose an absolute cookies.txt path");
  if (o.rateLimit && !/^[1-9][0-9]*(?:\.[0-9]+)?[KMG]?$/.test(o.rateLimit))
    throw Error("Use a speed limit such as 2M");
  if (o.exactFormat && !/^[A-Za-z0-9_.+\-]+$/.test(o.exactFormat))
    throw Error("Invalid source format ID");
  if (
    o.subtitles &&
    o.kind === "video" &&
    !/^[A-Za-z0-9_.,*\-]+$/.test(o.subtitleLanguages)
  )
    throw Error("Use subtitle language codes such as en,vi");
  if (o.trimStart || o.trimEnd) {
    let start = timestamp(o.trimStart || "0");
    if (o.trimEnd && timestamp(o.trimEnd) <= start)
      throw Error("Trim end must be after start");
  }
  return o;
}
function timestamp(s) {
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(s))
    throw Error("Use seconds or HH:MM:SS");
  let v = s.split(":").map(Number);
  if (v.slice(1).some((x) => x >= 60)) throw Error("Invalid time");
  return v.reduce((a, b) => a * 60 + b, 0);
}
function fileName(item, o) {
  let index = String(item.playlistIndex || 1).padStart(3, "0");
  let values = {
    title: o.titleOverride || item.title,
    channel: item.uploader || "YouTube",
    artist: o.artistOverride || item.artist || "Unknown artist",
    album: o.albumOverride || item.album || "",
    date: item.uploadDate || "",
    id: item.id,
    index,
  };
  let template = o.kind === "audio" ? o.audioTemplate : o.videoTemplate;
  let name = o.customName
    ? o.customName + " [" + item.id + "]"
    : template.replace(
        /\{(title|channel|artist|album|date|id|index)\}/g,
        (_, k) => values[k],
      );
  name = safeName(name);
  const folder = (o.kind === "audio" ? o.audioFolder : o.videoFolder) || "";
  const sub =
    o.playlistFolder && item.playlistTitle ? safeName(item.playlistTitle) : "";
  if (/^[A-Za-z]:[\\/]/.test(folder)) {
    // Keep the longest working path (staging + ".temp.<ext>") under 240 chars.
    const used =
      folder.length +
      1 +
      winfs.STAGING.length +
      1 +
      (sub ? sub.length + 1 : 0) +
      12;
    const room = Math.max(24, 240 - used);
    const suffix = " [" + item.id + "]";
    if ([...name].length > room) {
      const chars = [...name];
      name =
        name.endsWith(suffix) && room > suffix.length + 8
          ? chars
              .slice(0, room - [...suffix].length)
              .join("")
              .trimEnd() + suffix
          : chars.slice(0, room).join("").trimEnd();
    }
  }
  let result = name.replace(/%/g, "%%") + ".%(ext)s";
  if (sub) result = sub.replace(/%/g, "%%") + "/" + result;
  return result;
}
function searchArgs(query, limit = 20) {
  bounded(query, 2000);
  query = query.trim();
  if (!query) throw Error("Enter a search");
  limit = Math.max(1, Math.min(100, Math.trunc(Number(limit)) || 20));
  let target = query.includes("://")
    ? webURL(query)
    : "ytsearch" + limit + ":" + query;
  return [
    ...base,
    "--flat-playlist",
    "--dump-single-json",
    "--skip-download",
    "--playlist-end",
    String(limit),
    "--",
    target,
  ];
}
// ClipDock 6.1: YouTube Music song search for one Spotify track. Only the query is user data; the
// origin, path and fragment are fixed, and the built address is checked before it is used.
const MUSIC_ORIGIN = "https://music.youtube.com";
function musicSearchArgs(track, limit = 3) {
  const query = `${track?.artist ?? ""} ${track?.title ?? ""}`.replace(/\s+/g, " ").trim();
  if (!query) throw Error("Enter a search");
  bounded(query, 600);
  limit = Math.max(1, Math.min(10, Math.trunc(Number(limit)) || 3));
  const target = MUSIC_ORIGIN + "/search?q=" + encodeURIComponent(query) + "#songs";
  const u = new URL(target);
  if (u.origin !== MUSIC_ORIGIN || u.pathname !== "/search" || u.hash !== "#songs" || u.searchParams.get("q") !== query || [...u.searchParams.keys()].length !== 1)
    throw Error("Invalid music search");
  return [
    ...base,
    "--extractor-args", "youtube:skip=hls,dash,translated_subs",
    "--dump-single-json", "--skip-download", "--playlist-end", String(limit), "--", target,
  ];
}
function selection(o) {
  if (o.fallbackBest) return o.kind === "audio" ? "ba/b" : "bv*+ba/b/b";
  if (o.exactFormat) return o.exactFormat;
  if (o.kind === "audio") return o.audioFormat === "original" ? "ba" : "ba/b";
  let codec =
    o.videoFormat === "compatible"
      ? "[vcodec^=avc1]"
      : o.videoFormat === "webm"
        ? "[ext=webm]"
        : "";
  let audio =
    o.videoFormat === "compatible"
      ? "ba[acodec^=mp4a]"
      : o.videoFormat === "webm"
        ? "ba[ext=webm]"
        : "ba";
  let combined =
    o.videoFormat === "compatible"
      ? "[vcodec^=avc1][acodec^=mp4a]"
      : o.videoFormat === "webm"
        ? "[ext=webm]"
        : "";
  let dims = o.resolution
    ? [
        `[height=${o.resolution}][width>=${o.resolution}]`,
        `[width=${o.resolution}][height>=${o.resolution}]`,
      ]
    : [""];
  return [
    ...dims.map((d) => "bv" + codec + d + "+" + audio),
    ...dims.map((d) => "b" + combined + d),
  ].join("/");
}
const CHROMIUM = ["chrome", "edge", "brave", "opera"];
// cookies.txt wins over a browser; yt-dlp never sees cookie contents from us.
function cookieArgs(o) {
  if (o.cookieFile) return ["--cookies", o.cookieFile];
  return o.cookieBrowser && o.cookieBrowser !== "none"
    ? ["--cookies-from-browser", o.cookieBrowser]
    : [];
}
function cookieWarning(o, platform = "win32") {
  if (
    platform === "win32" &&
    !o.cookieFile &&
    CHROMIUM.includes(o.cookieBrowser)
  )
    return "Chromium browsers on Windows block cookie access (App-Bound Encryption); close the browser fully or use Firefox (or a cookies.txt file).";
  return null;
}
// Per-job extras: alternate YouTube client after a 403, and a detected proxy.
function runtimeArgs(o) {
  const a = [];
  if (o.altClient)
    a.push("--extractor-args", "youtube:player_client=default,mweb");
  if (
    typeof o.proxy === "string" &&
    /^(https?|socks[45]h?):\/\/[^\s]+$/i.test(o.proxy)
  )
    a.push("--proxy", o.proxy);
  return a;
}
function inspectionArgs(item, o) {
  return [
    ...base,
    "--dump-single-json",
    "--no-playlist",
    "--skip-download",
    "-f",
    selection(o),
    "-S",
    "res,fps,hdr",
    ...cookieArgs(o),
    ...runtimeArgs(o),
    "--",
    webURL(item.url),
  ];
}
function downloadArgs(item, o) {
  const home = o.kind === "video" ? o.videoFolder : o.audioFolder;
  const a = [
    ...base,
    "--newline",
    "--no-playlist",
    "--continue",
    "--no-simulate",
    o.overwrite || o.forceRedo ? "--force-overwrites" : "--no-overwrites",
    "--windows-filenames",
    "--progress-template",
    "download:CDPROGRESS:%(progress)j",
    "--print",
    "after_move:CDOUTPUT:%(filepath)j",
    "-P",
    home,
    "-P",
    "temp:" + winfs.stagingDir(home),
    "-o",
    fileName(item, o),
    "-f",
    selection(o),
    "-S",
    "res,fps,hdr",
  ];
  if (o.kind === "video") {
    let container =
      o.videoFormat === "best"
        ? "mkv"
        : o.videoFormat === "compatible"
          ? "mp4"
          : o.videoFormat;
    a.push("--merge-output-format", container);
  } else {
    a.push("-x");
    if (o.audioFormat !== "original") {
      a.push("--audio-format", o.audioFormat);
      if (!["flac", "wav", "alac"].includes(o.audioFormat))
        a.push("--audio-quality", o.bitrate === "best" ? "0" : o.bitrate + "K");
    }
  }
  if (o.embedMetadata) a.push("--embed-metadata", "--no-embed-info-json");
  if (o.artwork)
    a.push(
      ...(o.kind === "audio"
        ? ["--embed-thumbnail", "--convert-thumbnails", "jpg"]
        : ["--write-thumbnail"]),
    );
  if (o.subtitles && o.kind === "video") {
    a.push(
      "--write-subs",
      "--sub-langs",
      o.subtitleLanguages,
      "--convert-subs",
      "srt",
    );
    if (o.autoSubtitles) a.push("--write-auto-subs");
  }
  if (o.trimStart || o.trimEnd)
    a.push(
      "--download-sections",
      "*" +
        timestamp(o.trimStart || "0") +
        "-" +
        (o.trimEnd ? timestamp(o.trimEnd) : "inf"),
    );
  if (o.sponsorBlock) a.push("--sponsorblock-remove", "sponsor");
  a.push(...cookieArgs(o), ...runtimeArgs(o));
  if (o.rateLimit) a.push("--limit-rate", o.rateLimit);
  for (const key of ["title", "artist", "album"]) {
    let text = o[key + "Override"];
    if (text) {
      const literal =
        "%(id&|)s" + text.replace(/%/g, "%%").replace(/:/g, "\\:");
      a.push(
        "--parse-metadata",
        literal + ":%(" + key + ")s",
        "--parse-metadata",
        literal + ":%(meta_" + key + ")s",
      );
    }
  }
  return [...a, "--", webURL(item.url)];
}
// Stable error codes, matched against yt-dlp/Windows output. Order matters: first match wins.
const ERRORS = [
  [
    "COOKIE_DPAPI",
    /Failed to decrypt with DPAPI|could not copy (Chrome|Chromium|Edge|Brave|Opera) cookie database|Permission denied[^\n]*Cookies|Cookies[^\n]*Permission denied/i,
    "Chrome, Edge, Brave and Opera lock and encrypt their cookies on Windows (App-Bound Encryption, Chrome 127+), so ClipDock cannot read them.",
    "Use Firefox for cookies, export a cookies.txt file, or close the browser completely and retry.",
  ],
  [
    "FILE_LOCK",
    /\[WinError (5|32)\]|Errno 13|Permission denied|Access is denied|kept the file locked|EBUSY|EPERM/i,
    "Windows blocked access to the file (antivirus, Explorer preview, OneDrive or a read-only folder).",
    "Close Explorer windows on the folder or add an antivirus exclusion, then press Retry.",
  ],
  [
    "DISK_FULL",
    /No space left|\[Errno 28\]|not enough space|WinError 112|ENOSPC/i,
    "The disk is full.",
    "Free some space, then press Retry.",
  ],
  [
    "PATH",
    /WinError 206|WinError 123|filename too long|File name too long|path too long/i,
    "The file or folder name is too long for Windows.",
    "Choose a shorter save folder or turn off long filename templates.",
  ],
  [
    "VC_RUNTIME",
    /3221225781|0xc0000135|vcruntime140/i,
    "Python could not start because the Visual C++ runtime is missing.",
    "Install the Microsoft Visual C++ Redistributable (x64), then restart ClipDock.",
  ],
  [
    "JS_RUNTIME",
    /No supported JavaScript runtime|nsig extraction failed|n challenge|Signature solving failed|challenge solving failed/i,
    "YouTube changed its player and yt-dlp could not solve the challenge.",
    "Check that Deno is present in Settings, then update yt-dlp.",
  ],
  [
    "AGE_LOGIN",
    /age-restricted|Sign in to confirm your age|confirm your age|members-only|Join this channel|Private video/i,
    "This video needs a signed-in account (age-restricted, members-only or private).",
    "Choose cookies from Firefox (or a cookies.txt file) in Settings, or skip this video.",
  ],
  [
    "BOT_CHECK",
    /Sign in to confirm (you|that)|not a bot/i,
    "YouTube asked to confirm you are not a bot.",
    "Use cookies from Firefox (recommended) or a cookies.txt file, or wait and try on another network.",
  ],
  [
    "HTTP_403",
    /HTTP Error 403|403: Forbidden|\bForbidden\b/i,
    "YouTube refused the request (HTTP 403).",
    "Update yt-dlp. ClipDock retries once with an alternate client.",
  ],
  [
    "RATE_LIMIT",
    /HTTP Error 429|Too Many Requests|rate.?limit/i,
    "YouTube is rate-limiting this connection (HTTP 429).",
    "ClipDock waits and retries one download at a time. Try again later if it persists.",
  ],
  [
    "GEO",
    /not available in your country|geo.?restrict|blocked it in your country/i,
    "This video is not available from your location.",
    "It cannot be downloaded here.",
  ],
  [
    "DRM",
    /\bDRM\b|has_drm/,
    "This video is DRM-protected.",
    "DRM-protected media is not supported.",
  ],
  [
    "UNAVAILABLE",
    /Video unavailable|has been removed|no longer available|copyright|This video is not available/i,
    "The video is unavailable (removed, private or blocked).",
    "Nothing to retry; check the link.",
  ],
  [
    "FORMAT",
    /Requested format is not available/i,
    "The requested quality is not available for this video.",
    "ClipDock retries with the best available quality.",
  ],
  [
    "FFMPEG",
    /ffmpeg not found|ffmpeg is not installed|Postprocessing:|Conversion failed|ffprobe and ffmpeg not found/i,
    "FFmpeg could not process the download.",
    "Check tools in Settings; reinstall ClipDock if FFmpeg is missing.",
  ],
  [
    "TOOLS_MISSING",
    /ClipDock tools are missing|spawn [^\n]*ENOENT|TOOLS_MISSING/i,
    "A bundled tool is missing.",
    "Re-extract the full ClipDock folder and keep the resources beside ClipDock.exe.",
  ],
  [
    "NETWORK",
    /getaddrinfo|timed out|Connection reset|ENOTFOUND|ECONNRESET|ETIMEDOUT|Unable to download webpage|Unable to connect|CERTIFICATE_VERIFY_FAILED|Network is unreachable|Remote end closed/i,
    "The network connection failed.",
    "Check your internet, proxy or antivirus HTTPS scanning. ClipDock retries automatically.",
  ],
];
function classifyError(msg) {
  const text = String(msg ?? "").replace(/\\\\/g, "\\");
  for (const [code, re, message, action] of ERRORS)
    if (re.test(text)) return { code, message, action };
  return { code: "UNKNOWN", message: text, action: "" };
}
const BACKOFF = [5000, 20000, 60000];
const MAX_AUTO_RETRIES = 3;
// Pure retry policy. `done` is how many automatic retries the job already used.
function retryPlan(code, done = 0, used = {}) {
  if (done >= MAX_AUTO_RETRIES) return { retry: false };
  switch (code) {
    case "NETWORK":
    case "FILE_LOCK":
      return { retry: true, delayMs: BACKOFF[done] };
    case "RATE_LIMIT":
      return { retry: true, delayMs: 60000, throttle: true };
    case "HTTP_403":
      return used.altClient
        ? { retry: false }
        : { retry: true, delayMs: BACKOFF[done], altClient: true };
    case "FORMAT":
      return used.fallbackBest
        ? { retry: false }
        : { retry: true, delayMs: 0, fallbackBest: true };
    default:
      return { retry: false };
  }
}
function friendlyError(msg) {
  const c = classifyError(msg);
  return c.code === "UNKNOWN" ? c.message : c.message + " " + c.action;
}
function codec(value) {
  if (!value || ["none", "unknown"].includes(value)) return null;
  value = value.toLowerCase();
  for (const [re, name] of [
    [/^(avc1|h264)/, "h264"],
    [/^(vp09|vp9)/, "vp9"],
    [/^(av01|av1)/, "av1"],
    [/^(hev1|hvc1|hevc)/, "hevc"],
    [/^(mp4a|aac)/, "aac"],
    [/^pcm_/, "pcm"],
  ])
    if (re.test(value)) return name;
  return value;
}
function plan(root, o) {
  const selected = root.requested_formats || [root],
    video = selected.find((f) => codec(f.vcodec)),
    audio = selected.find((f) => codec(f.acodec));
  const q = {
    width: video?.width || root.width,
    height: video?.height || root.height,
    fps: video?.fps || root.fps,
    videoCodec: codec(video?.vcodec),
    audioCodec: codec(audio?.acodec),
    hdr: /HDR/i.test(video?.dynamic_range || root.dynamic_range || ""),
  };
  if (!q.videoCodec && !q.audioCodec)
    throw Error("Source codecs were not reported; quality cannot be checked");
  const edge = Math.min(q.width || 0, q.height || 0);
  if (o.kind === "video" && !o.exactFormat) {
    if (o.resolution && edge !== o.resolution)
      throw Error(
        `Requested ${o.resolution}p, but source selected ${edge}p. No lower fallback was downloaded.`,
      );
    const available = (root.formats || []).filter(
      (f) => codec(f.vcodec) && !f.has_drm,
    );
    if (
      !o.resolution &&
      Math.max(
        0,
        ...available.map((f) => Math.min(f.width || 0, f.height || 0)),
      ) > edge
    )
      throw Error(
        "This format lowers the available resolution. Choose Best source.",
      );
    let same = available.filter(
      (f) => Math.min(f.width || 0, f.height || 0) === edge,
    );
    let fps = Math.max(0, ...same.map((f) => f.fps || 0));
    if (fps > (q.fps || 0) + 0.5)
      throw Error(
        "This format lowers the available frame rate. Choose Best source.",
      );
    if (
      !q.hdr &&
      same.some(
        (f) => (f.fps || 0) >= fps - 0.5 && /HDR/i.test(f.dynamic_range || ""),
      )
    )
      throw Error("This format drops available HDR. Choose Best source.");
  }
  return q;
}
function probe(root) {
  const s = root.streams || [],
    v = s.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic),
    a = s.find((s) => s.codec_type === "audio");
  let fraction = v?.r_frame_rate || v?.avg_frame_rate || "0";
  let [n, d = 1] = fraction.split("/").map(Number);
  if (!v && !a) throw Error("No readable saved media streams");
  return {
    width: v?.width,
    height: v?.height,
    fps: d ? n / d : 0,
    videoCodec: codec(v?.codec_name),
    audioCodec: codec(a?.codec_name),
    hdr: ["smpte2084", "arib-std-b67"].includes(v?.color_transfer),
  };
}
function verify(actual, planned, o) {
  let mismatch = [];
  if (o.kind === "video") {
    if (
      planned.width &&
      (actual.width !== planned.width || actual.height !== planned.height)
    )
      mismatch.push("resolution changed");
    if (planned.fps && (actual.fps || 0) < planned.fps - 0.5)
      mismatch.push("frame rate lowered");
    if (planned.videoCodec && actual.videoCodec !== planned.videoCodec)
      mismatch.push("video codec changed");
    if (planned.hdr && !actual.hdr) mismatch.push("HDR lost");
  }
  if (o.kind === "video" || o.audioFormat === "original") {
    if (planned.audioCodec && planned.audioCodec !== actual.audioCodec)
      mismatch.push("original audio codec changed");
  } else {
    let expected = {
      m4a: "aac",
      aac: "aac",
      mp3: "mp3",
      opus: "opus",
      vorbis: "vorbis",
      flac: "flac",
      alac: "alac",
      wav: "pcm",
    }[o.audioFormat];
    if (actual.audioCodec !== expected)
      mismatch.push("audio is not " + o.audioFormat);
  }
  if (mismatch.length)
    throw Error(
      "Quality check: " + mismatch.join("; ") + ". The file was kept.",
    );
  return true;
}
function item(raw) {
  let url = raw.webpage_url || raw.original_url || raw.url;
  if (!url?.includes("://") && raw.id)
    url = "https://www.youtube.com/watch?v=" + encodeURIComponent(raw.id);
  webURL(url);
  return {
    id: String(raw.id || url).slice(0, 200),
    title: String(raw.title || "Untitled").slice(0, 2000),
    uploader: String(raw.uploader || raw.channel || ""),
    url,
    thumbnail: raw.thumbnail || raw.thumbnails?.at(-1)?.url,
    duration: raw.duration,
    artist: raw.artist,
    ...(Array.isArray(raw.artists) && raw.artists.length ? { artists: raw.artists.map((a) => String(a).slice(0, 200)).slice(0, 10) } : {}),
    album: raw.album,
    uploadDate: raw.upload_date,
    playlistTitle: raw.playlist_title,
    playlistIndex: raw.playlist_index,
  };
}
function items(root) {
  const isSearch =
    String(root.extractor_key || "")
      .toLowerCase()
      .includes("search") ||
    String(root.webpage_url || "").startsWith("ytsearch");
  const playlist =
    Array.isArray(root.entries) && !isSearch ? root.title : undefined;
  const seen = new Set();
  return (root.entries || [root]).flatMap((raw, index) => {
    if (!raw || typeof raw !== "object") return [];
    try {
      const result = item(raw);
      if (seen.has(result.url)) return [];
      seen.add(result.url);
      if (playlist) {
        result.playlistTitle = String(playlist).slice(0, 1000);
        result.playlistIndex = raw.playlist_index || index + 1;
      }
      return [result];
    } catch {
      return [];
    }
  });
}
module.exports = {
  base,
  webURL,
  safeName,
  options,
  fileName,
  searchArgs,
  musicSearchArgs,
  MUSIC_ORIGIN,
  inspectionArgs,
  downloadArgs,
  friendlyError,
  classifyError,
  retryPlan,
  cookieArgs,
  cookieWarning,
  runtimeArgs,
  ERRORS,
  plan,
  probe,
  verify,
  items,
  codec,
  timestamp,
};
