"use strict";
const nodeFs = require("node:fs");
const nodePath = require("node:path");
const RENAME_ERROR =
  /\[WinError (5|32)\][^']*'(.+?\.temp\.[a-z0-9]+)'\s*->\s*'(.+?)'/i;
const DELAYS = [250, 500, 1000, 2000, 4000, 8000];
const RETRYABLE = ["EPERM", "EBUSY", "EACCES"];
const STAGING = ".clipdock-staging";
function unescapePath(value) {
  return value.replace(/\\\\/g, "\\");
}
function parseRenameError(text) {
  const m = RENAME_ERROR.exec(String(text || ""));
  if (!m) return null;
  return {
    code: Number(m[1]),
    src: unescapePath(m[2]),
    dst: unescapePath(m[3]),
  };
}
function stagingDir(folder) {
  const p = /^[A-Za-z]:[\\/]/.test(folder) ? nodePath.win32 : nodePath.posix;
  return p.join(folder, STAGING);
}
function inside(root, target, p = nodePath) {
  const relative = p.relative(root, target);
  return !(
    relative === ".." ||
    relative.startsWith(".." + p.sep) ||
    p.isAbsolute(relative)
  );
}
function realish(fs, value) {
  try {
    return fs.realpathSync(value);
  } catch {
    return value;
  }
}
function lockedMessage(tempPath) {
  return (
    "Windows kept the file locked (antivirus, Explorer preview or OneDrive). The download is complete in " +
    tempPath +
    ". Close Explorer windows on that folder or add an antivirus exclusion, then press Retry."
  );
}
// Moves src over dst, retrying while another process holds the file.
// Both paths must resolve inside `folder` (which includes its staging folder).
async function renameWithRetry(
  src,
  dst,
  {
    fs = nodeFs,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    folder,
    delays = DELAYS,
  } = {},
) {
  const root = realish(fs, folder);
  for (const target of [src, dst]) {
    const parent = realish(fs, nodePath.dirname(target));
    if (!inside(root, nodePath.join(parent, nodePath.basename(target))))
      throw Error("Refusing to move a file outside the chosen folder");
  }
  // yt-dlp's final name sits in the home folder; keep that name when the
  // locked destination is inside staging.
  const staging = stagingDir(folder);
  let final = dst;
  if (
    inside(realish(fs, staging), realish(fs, nodePath.dirname(dst))) ||
    inside(staging, nodePath.dirname(dst))
  ) {
    const relative = nodePath.relative(staging, dst);
    final = nodePath.join(folder, relative);
  }
  let last;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (attempt) await sleep(delays[attempt - 1]);
    try {
      try {
        fs.chmodSync(dst, 0o666);
      } catch {}
      fs.rmSync(dst, { force: true });
      fs.renameSync(src, dst);
      if (final !== dst) {
        try {
          fs.chmodSync(final, 0o666);
        } catch {}
        fs.mkdirSync(nodePath.dirname(final), { recursive: true });
        fs.rmSync(final, { force: true });
        fs.renameSync(dst, final);
      }
      return { path: final, retries: attempt };
    } catch (error) {
      last = error;
      if (!RETRYABLE.includes(error?.code)) throw error;
    }
  }
  const failure = Error(lockedMessage(src));
  failure.cause = last;
  throw failure;
}
// Synchronous rename that retries while an antivirus or indexer holds the file.
const SYNC_DELAYS = [50, 100, 200, 400, 800];
function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {}
}
function renameSyncWithRetry(
  src,
  dst,
  { fs = nodeFs, delays = SYNC_DELAYS, sleep = sleepSync } = {},
) {
  let last;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (attempt) sleep(delays[attempt - 1]);
    try {
      fs.renameSync(src, dst);
      return attempt;
    } catch (error) {
      last = error;
      if (!RETRYABLE.includes(error?.code)) throw error;
    }
  }
  throw last;
}
// Node fs calls fail on Windows paths of 260+ characters without the \\?\ prefix. Use only for fs calls.
function longPath(value, platform = process.platform) {
  const text = String(value || "");
  if (platform !== "win32" || text.length < 240 || text.startsWith("\\\\?\\"))
    return text;
  if (/^[A-Za-z]:[\\/]/.test(text))
    return "\\\\?\\" + text.replace(/\//g, "\\");
  if (/^\\\\[^?]/.test(text)) return "\\\\?\\UNC\\" + text.slice(2);
  return text;
}
module.exports = {
  renameSyncWithRetry,
  longPath,
  parseRenameError,
  renameWithRetry,
  stagingDir,
  lockedMessage,
  inside,
  STAGING,
};
