"use strict";
// Self-updater for the yt-dlp zipapp. Downloads only from the GitHub release hosts, verifies SHA-256,
// tests the new file with --version, then swaps it in atomically and keeps the previous copy.
const nodeFs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const net = require("./net.cjs");
const winfs = require("./winfs.cjs");
const MAX_BYTES = 50 * 1024 * 1024;
const REPOS = {
  stable: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/",
  nightly:
    "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/",
};
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
function parseSums(text, name = "yt-dlp") {
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m && m[2] === name) return m[1].toLowerCase();
  }
  return null;
}
// Versions look like 2026.10.26 or 2026.11.20.232654; compare numerically.
function compareVersions(a, b) {
  const x = String(a).split(".").map(Number),
    y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
class Updater {
  constructor({
    dir,
    python,
    runner,
    fs = nodeFs,
    request = net.httpsRequestOnce,
    platform = process.platform,
    maxBytes = MAX_BYTES,
    timeout = 60000,
  }) {
    this.dir = dir;
    this.python = python;
    this.runner = runner;
    this.fs = fs;
    this.request = request;
    this.platform = platform;
    this.maxBytes = maxBytes;
    this.timeout = timeout;
    this.userPath = path.join(dir, "yt-dlp");
    this.newPath = path.join(dir, "yt-dlp.new");
    this.prevPath = path.join(dir, "yt-dlp.prev");
  }
  hasUserCopy() {
    return this.fs.existsSync(this.userPath);
  }
  hasPrevious() {
    return this.fs.existsSync(this.prevPath);
  }
  // Runs `--version`; resolves the version string or throws.
  async version(file) {
    const r = await this.runner(
      this.python,
      ["-I", "-X", "utf8", "-B", file, "--version"],
      { timeout: 30000 },
    );
    const v = String(r.stdout || "")
      .split(/\r?\n/)[0]
      .trim();
    if (!/^\d{4}\.\d{2}\.\d{2}/.test(v))
      throw Error("yt-dlp did not report a valid version");
    return v;
  }
  sha(file) {
    return sha256(this.fs.readFileSync(file));
  }
  async latest(nightly, signal) {
    const base = nightly ? REPOS.nightly : REPOS.stable;
    const body = await net.fetchFollow(base + "SHA2-256SUMS", {
      request: this.request,
      maxBytes: 1024 * 1024,
      timeout: this.timeout,
      signal,
    });
    const sha = parseSums(body.toString("utf8"), "yt-dlp");
    if (!sha) throw Error("The release checksum list has no yt-dlp entry");
    return sha;
  }
  // Compares the latest release checksum to the file currently in use.
  async check({ nightly = false, activePath, signal }) {
    const latestSha = await this.latest(nightly, signal);
    const activeSha = this.sha(activePath);
    return { latestSha, activeSha, available: latestSha !== activeSha };
  }
  async install({ nightly = false, signal } = {}) {
    const base = nightly ? REPOS.nightly : REPOS.stable;
    const expected = await this.latest(nightly, signal);
    const body = await net.fetchFollow(base + "yt-dlp", {
      request: this.request,
      maxBytes: this.maxBytes,
      timeout: this.timeout,
      signal,
    });
    const actual = sha256(body);
    if (actual !== expected)
      throw Error("Checksum mismatch: the downloaded yt-dlp was rejected");
    const fs = this.fs;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.newPath, body, { mode: 0o755 });
    let version;
    try {
      version = await this.version(this.newPath);
    } catch (error) {
      try {
        fs.rmSync(this.newPath, { force: true });
      } catch {}
      throw Error("The new yt-dlp failed its --version test: " + error.message);
    }
    const hadCurrent = fs.existsSync(this.userPath);
    try {
      if (hadCurrent) {
        fs.rmSync(this.prevPath, { force: true });
        winfs.renameSyncWithRetry(this.userPath, this.prevPath, { fs });
      }
      winfs.renameSyncWithRetry(this.newPath, this.userPath, { fs });
    } catch (error) {
      try {
        if (
          hadCurrent &&
          !fs.existsSync(this.userPath) &&
          fs.existsSync(this.prevPath)
        )
          fs.renameSync(this.prevPath, this.userPath);
        fs.rmSync(this.newPath, { force: true });
      } catch {}
      throw Error("Could not install the new yt-dlp: " + error.message);
    }
    return { version, sha: actual };
  }
  // Restores the previous copy, or drops the user copy so the bundled one is used again.
  async rollback() {
    const fs = this.fs;
    if (fs.existsSync(this.prevPath)) {
      const version = await this.version(this.prevPath);
      fs.rmSync(this.userPath, { force: true });
      winfs.renameSyncWithRetry(this.prevPath, this.userPath, { fs });
      return { version, source: "user" };
    }
    if (fs.existsSync(this.userPath)) {
      fs.rmSync(this.userPath, { force: true });
      return { version: null, source: "bundled" };
    }
    throw Error("There is no earlier yt-dlp to restore");
  }
}
module.exports = { Updater, parseSums, compareVersions, sha256, REPOS };
