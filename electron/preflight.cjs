"use strict";
const nodeFs = require("node:fs");
const path = require("node:path");
const net = require("./net.cjs");
const WARN_FREE = 2 * 1024 ** 3;
const BLOCK_FREE = 300 * 1024 ** 2;
const SKEW_MS = 5 * 60 * 1000;
const VC_HINT =
  "Install the Microsoft Visual C++ Redistributable (x64) from Microsoft, then restart ClipDock.";
// Nearest folder that exists, so statfs works before a download folder is created.
function existingAncestor(fs, folder, p = path) {
  let current = folder;
  for (let i = 0; i < 64; i++) {
    try {
      if (fs.existsSync(current)) return current;
    } catch {}
    const parent = p.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return current;
}
function freeBytes(fs, statfs, folder) {
  try {
    const s = statfs(existingAncestor(fs, folder));
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}
function toolProblem(error, exe) {
  const text = String(error?.code || "") + " " + String(error?.message || "");
  if (/3221225781|0xc0000135|vcruntime/i.test(text))
    return {
      code: "VC_RUNTIME",
      message: "Python could not start: the Visual C++ runtime is missing.",
      action: VC_HINT,
    };
  return {
    code: "TOOLS_MISSING",
    message: "A bundled tool is missing or cannot run: " + exe,
    action:
      "Re-extract the full ClipDock folder (keep resources beside ClipDock.exe) and reinstall.",
  };
}
async function checkTools({ tools, runner, fs, platform }) {
  const specs = [
    ["Python", tools.python, ["--version"]],
    [
      "yt-dlp",
      tools.python,
      ["-I", "-X", "utf8", "-B", tools.ytdlp, "--version"],
      tools.ytdlp,
    ],
    ["FFmpeg", tools.ffmpeg, ["-version"]],
    ["FFprobe", tools.ffprobe, ["-version"]],
    ["Deno", tools.deno, ["--version"]],
  ];
  const out = {};
  const blocking = [];
  for (const [name, exe, args, file = exe] of specs) {
    const entry = { path: file, ok: false, version: "" };
    out[name] = entry;
    const p = platform === "win32" ? path.win32 : path.posix;
    if (p.isAbsolute(file) && !fs.existsSync(file)) {
      Object.assign(entry, {
        code: "TOOLS_MISSING",
        message: "Missing: " + file,
      });
      blocking.push({
        code: "TOOLS_MISSING",
        message: name + " is missing: " + file,
        action: "Re-extract the full ClipDock folder and reinstall.",
      });
      continue;
    }
    try {
      const r = await runner(exe, args, { timeout: 20000 });
      entry.ok = true;
      entry.version = String(r.stdout || "")
        .split(/\r?\n/)[0]
        .trim();
    } catch (error) {
      const problem = toolProblem(error, exe);
      Object.assign(entry, { code: problem.code, message: error.message });
      blocking.push({ ...problem, message: name + ": " + problem.message });
      if (name === "Python") continue;
    }
  }
  return { tools: out, blocking };
}
function checkFolders({ folders, fs, statfs }) {
  const result = [];
  const blocking = [];
  const warnings = [];
  for (const [kind, folder] of Object.entries(folders)) {
    const entry = {
      kind,
      path: folder,
      ok: true,
      writable: true,
      freeBytes: null,
    };
    result.push(entry);
    try {
      fs.mkdirSync(folder, { recursive: true });
      const probe = path.join(
        folder,
        ".clipdock-probe-" + process.pid + ".tmp",
      );
      fs.writeFileSync(probe, "ok");
      fs.rmSync(probe, { force: true });
    } catch (error) {
      entry.ok = entry.writable = false;
      const denied = ["EPERM", "EACCES"].includes(error?.code);
      entry.message = denied
        ? "ClipDock cannot write to this folder."
        : "This folder cannot be used: " + error.message;
      blocking.push({
        code: "FOLDER_UNWRITABLE",
        message: kind + " folder: " + entry.message + " (" + folder + ")",
        action: denied
          ? "Choose another folder. Windows Controlled Folder Access or folder permissions may be blocking ClipDock; allow ClipDock.exe or pick a folder inside your user profile."
          : "Choose another folder.",
      });
      continue;
    }
    const free = freeBytes(fs, statfs, folder);
    entry.freeBytes = free;
    if (free !== null && free < BLOCK_FREE) {
      entry.ok = false;
      blocking.push({
        code: "DISK_FULL",
        message:
          "Almost no disk space left for the " +
          kind +
          " folder (" +
          Math.round(free / 1048576) +
          " MB free).",
        action: "Free some disk space or choose another folder.",
      });
    } else if (free !== null && free < WARN_FREE)
      warnings.push({
        code: "DISK_LOW",
        message:
          "Low disk space for the " +
          kind +
          " folder (" +
          (free / 1024 ** 3).toFixed(1) +
          " GB free).",
        action: "Free some space before large downloads.",
      });
  }
  return { folders: result, blocking, warnings };
}
async function checkNetwork({ head, now, proxy }) {
  const network = {
    online: false,
    status: null,
    skewMs: null,
    proxy: proxy || null,
  };
  const warnings = [];
  try {
    const r = await head("https://www.youtube.com");
    network.online = true;
    network.status = r.status;
    if (r.date) {
      const remote = Date.parse(r.date);
      if (Number.isFinite(remote)) {
        network.skewMs = now() - remote;
        if (Math.abs(network.skewMs) > SKEW_MS)
          warnings.push({
            code: "CLOCK_SKEW",
            message:
              "Your PC clock differs from internet time by " +
              Math.round(Math.abs(network.skewMs) / 60000) +
              " minutes.",
            action:
              "Set the Windows clock to sync automatically; TLS and sign-in tokens can fail otherwise.",
          });
      }
    }
  } catch (error) {
    network.error = error.message;
    warnings.push({
      code: "OFFLINE",
      message: "YouTube could not be reached.",
      action:
        "Check your internet connection, proxy or antivirus HTTPS scanning. Downloads are not blocked.",
    });
  }
  return { network, warnings };
}
async function runPreflight({
  tools,
  folders,
  runner,
  fs = nodeFs,
  statfs = nodeFs.statfsSync,
  head = (url) => net.head(url),
  platform = process.platform,
  now = Date.now,
  proxy = null,
}) {
  const t = await checkTools({ tools, runner, fs, platform });
  const f = checkFolders({ folders, fs, statfs });
  const n = await checkNetwork({ head, now, proxy });
  const blocking = [...t.blocking, ...f.blocking];
  const warnings = [...f.warnings, ...n.warnings];
  return {
    at: now(),
    ok: blocking.length === 0,
    blocking,
    warnings,
    tools: t.tools,
    folders: f.folders,
    network: n.network,
  };
}
module.exports = {
  runPreflight,
  freeBytes,
  existingAncestor,
  toolProblem,
  BLOCK_FREE,
  WARN_FREE,
  VC_HINT,
};
