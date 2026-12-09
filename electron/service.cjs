"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const core = require("./core.cjs");
const winfs = require("./winfs.cjs");
const net = require("./net.cjs");
const { Updater, compareVersions } = require("./updater.cjs");
const { runPreflight } = require("./preflight.cjs");
const { RollingLog, redact } = require("./logger.cjs");
const STALE_CODES = new Set(["JS_RUNTIME", "HTTP_403"]);
const DAY = 24 * 3600 * 1000;
const STALE_FILE = /\.(part|ytdl)$|\.part-Frag\d+$|\.temp\./i;
function runTool(
  executable,
  args,
  { onLine = () => {}, signal, timeout = 0 } = {},
) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      shell: false,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
        PYTHONIOENCODING: "utf-8",
        PYTHONDONTWRITEBYTECODE: "1",
      },
    });
    let stdout = "",
      stderr = "",
      pending = "",
      settled = false,
      overflow = false,
      timedOut = false,
      timer = null;
    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      error ? reject(error) : resolve(value);
    }
    function stop() {
      if (process.platform === "win32" && child.pid) {
        const killer = spawn(
          path.join(
            process.env.SystemRoot || "C:\\Windows",
            "System32",
            "taskkill.exe",
          ),
          ["/PID", String(child.pid), "/T", "/F"],
          { shell: false, windowsHide: true },
        );
        killer.on("error", () => {
          child.kill();
        });
      } else child.kill("SIGTERM");
    }
    if (signal?.aborted) {
      stop();
      finish(Error("Cancelled"));
      return;
    }
    signal?.addEventListener("abort", stop, { once: true });
    if (timeout)
      timer = setTimeout(() => {
        timedOut = true;
        stop();
      }, timeout);
    child.on("error", (error) => finish(error));
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      pending += chunk.toString("utf8");
      if (stdout.length > 32 * 1024 * 1024) {
        overflow = true;
        stop();
      }
      let index;
      while ((index = pending.indexOf("\n")) >= 0) {
        onLine(pending.slice(0, index).replace(/\r$/, ""));
        pending = pending.slice(index + 1);
      }
      if (pending.length > 262144) pending = pending.slice(-65536);
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-65536);
      onLine(chunk.toString("utf8"));
    });
    child.on("close", (code) => {
      if (pending) onLine(pending);
      if (signal?.aborted) return finish(Error("Cancelled"));
      if (timedOut)
        return finish(
          Error("Tool timed out. Check your connection or retry later."),
        );
      if (overflow)
        return finish(Error("Tool response exceeded the safe size limit"));
      if (code !== 0)
        return finish(
          Error(
            "Exit " +
              code +
              ": " +
              (stderr || "Tool stopped unexpectedly").slice(-5000),
          ),
        );
      finish(null, { stdout, stderr });
    });
  });
}
class Service {
  constructor({
    stateFile,
    tools,
    dirs,
    platform = process.platform,
    runner = runTool,
    sleep,
    dataDir,
    request,
    statfs = fs.statfsSync,
    resolveProxy,
    gate = false,
    now = Date.now,
  }) {
    this.sleep = sleep;
    this.now = now;
    this.file = stateFile;
    this.dataDir = dataDir || path.dirname(stateFile);
    this.tools = { ...tools };
    this.bundledYtdlp = tools.ytdlp;
    this.statfs = statfs;
    this.resolveProxy = resolveProxy;
    this.gateEnabled = gate;
    this.proxy = null;
    this.health = null;
    this.throttleUntil = 0;
    this.updaterBusy = "";
    this.updaterError = "";
    this.updaterInfo = { source: "bundled", version: "" };
    this.log = new RollingLog({ dir: path.join(this.dataDir, "logs") });
    this.updater = new Updater({
      dir: path.join(this.dataDir, "tools"),
      python: tools.python,
      runner: (...a) => this.runner(...a),
      request,
    });
    this.dirs = dirs;
    this.platform = platform;
    this.runner = runner;
    this.listeners = new Set();
    this.active = new Map();
    this.results = [];
    this.query = "";
    this.searching = false;
    this.searchRun = null;
    this.searchGeneration = 0;
    this.inspectionRun = null;
    this.toolVersions = {};
    this.error = null;
    this.saving = true;
    this.saveTimer = null;
    this.state = {
      version: 1,
      options: core.options({}, dirs, platform),
      jobs: [],
      presets: [],
      concurrency: 1,
      reduceAnimations: false,
      updater: {
        nightly: false,
        lastCheck: 0,
        available: false,
        latestSha: "",
      },
    };
    this.load();
  }
  load() {
    if (!fs.existsSync(this.file)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (!raw || !Array.isArray(raw.jobs) || !Array.isArray(raw.presets))
        throw Error("Invalid saved state");
      this.state = {
        ...this.state,
        options: core.options(raw.options, this.dirs, this.platform),
        concurrency: Math.max(1, Math.min(3, Number(raw.concurrency) || 1)),
        reduceAnimations: raw.reduceAnimations === true,
        updater: {
          nightly: raw.updater?.nightly === true,
          lastCheck: Number(raw.updater?.lastCheck) || 0,
          available: raw.updater?.available === true,
          latestSha:
            typeof raw.updater?.latestSha === "string"
              ? raw.updater.latestSha.slice(0, 64)
              : "",
        },
        presets: raw.presets.map((p) => ({
          id: String(p.id),
          name: core.safeName(p.name),
          options: core.options(p.options, this.dirs, this.platform),
        })),
        jobs: raw.jobs.map((j) => {
          if (
            typeof j.id !== "string" ||
            ![
              "queued",
              "running",
              "paused",
              "completed",
              "failed",
              "cancelled",
            ].includes(j.status)
          )
            throw Error("Invalid saved job");
          core.webURL(j.item.url);
          return {
            ...j,
            options: core.options(j.options, this.dirs, this.platform),
            status: ["queued", "running"].includes(j.status)
              ? "paused"
              : j.status,
          };
        }),
      };
    } catch (error) {
      // Move the unreadable file aside and start fresh; fall back to a copy, then to read-only protection.
      const aside = path.join(
        path.dirname(this.file),
        "state.corrupt-" + this.now() + ".json",
      );
      try {
        try {
          winfs.renameSyncWithRetry(this.file, aside);
        } catch {
          fs.copyFileSync(this.file, aside);
        }
        this.error =
          "Saved data could not be read. The original was preserved as " +
          path.basename(aside) +
          " and ClipDock started fresh.";
        this.log.write("state-corrupt", { aside: path.basename(aside) });
      } catch {
        this.saving = false;
        this.error =
          "Saved data could not be read or preserved. Saving and new downloads are disabled to protect the original.";
      }
    }
  }
  persist() {
    if (!this.saving)
      throw Error("Saving is disabled to protect existing data");
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const temp = this.file + "." + randomUUID() + ".tmp";
      fs.writeFileSync(temp, JSON.stringify(this.state), {
        encoding: "utf8",
        mode: 0o600,
      });
      winfs.renameSyncWithRetry(temp, this.file);
    } catch (error) {
      this.saving = false;
      this.error = "Could not save app data: " + error.message;
      this.emit();
      throw Error(this.error);
    }
  }
  snapshot() {
    return {
      state: this.state,
      results: this.results,
      query: this.query,
      searching: this.searching,
      toolVersions: this.toolVersions,
      error: this.error,
      platform: this.platform,
      health: this.health,
      updater: this.updaterStatus(),
      warnings: this.warnings(),
    };
  }
  emit() {
    for (const listener of this.listeners) listener(this.snapshot());
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  engine(args, opts) {
    return this.runner(
      this.tools.python,
      [
        "-I",
        "-X",
        "utf8",
        "-B",
        this.tools.ytdlp,
        ...this.engineArgs(),
        ...args,
      ],
      opts,
    );
  }
  engineArgs() {
    return [
      "--ffmpeg-location",
      path.dirname(this.tools.ffmpeg),
      "--js-runtimes",
      "deno:" + this.tools.deno,
    ];
  }
  folders() {
    return {
      video: this.state.options.videoFolder,
      audio: this.state.options.audioFolder,
    };
  }
  async detectProxy() {
    const env = process.env;
    const fromEnv =
      env.HTTPS_PROXY || env.https_proxy || env.ALL_PROXY || env.all_proxy;
    if (fromEnv && /^(https?|socks[45]h?):\/\//i.test(fromEnv)) return fromEnv;
    if (!this.resolveProxy) return null;
    try {
      const r = String(await this.resolveProxy("https://www.youtube.com"));
      const m = /^\s*(PROXY|HTTPS|SOCKS5?|SOCKS4)\s+([^\s;]+)/i.exec(r);
      if (!m) return null;
      const scheme = {
        proxy: "http",
        https: "https",
        socks: "socks5",
        socks5: "socks5",
        socks4: "socks4",
      }[m[1].toLowerCase()];
      return scheme + "://" + m[2];
    } catch {
      return null;
    }
  }
  // Checks tools, folders, disk space and connectivity. Stored as `health` in the snapshot.
  async preflight() {
    this.proxy = await this.detectProxy();
    const report = await runPreflight({
      tools: this.tools,
      folders: this.folders(),
      runner: this.runner,
      statfs: this.statfs,
      platform: this.platform,
      now: this.now,
      proxy: this.proxy
        ? redact(this.proxy.replace(/\/\/[^@/]*@/, "//"))
        : null,
      head: (url) => net.head(url, { request: this.request }),
    });
    for (const [name, t] of Object.entries(report.tools))
      this.toolVersions[name] = t.ok
        ? t.version
        : "Unavailable: " + (t.message || "not found");
    this.markStaleVersion();
    this.health = report;
    this.preflightRan = true;
    this.log.write("preflight", {
      ok: report.ok,
      blocking: report.blocking.map((b) => b.code),
      warnings: report.warnings.map((w) => w.code),
      versions: this.toolVersions,
      online: report.network.online,
    });
    this.emit();
    return report;
  }
  markStaleVersion() {
    const v = this.toolVersions["yt-dlp"] || "";
    this.updaterInfo.version = /^\d{4}\.\d{2}\.\d{2}[.\d]*/.exec(v)?.[0] || "";
    const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(v);
    if (m && Date.now() - Date.UTC(+m[1], +m[2] - 1, +m[3]) > 90 * 86400000)
      this.toolVersions["yt-dlp"] +=
        " (older than 90 days; use Update yt-dlp in Settings)";
  }
  async refreshTools() {
    await this.selectEngine();
    await this.preflight();
    return this.toolVersions;
  }
  // Prefer the user-updated yt-dlp when it runs and is not older than the bundled one.
  async selectEngine() {
    this.tools.ytdlp = this.bundledYtdlp;
    this.updaterInfo.source = "bundled";
    if (!this.updater.hasUserCopy()) return;
    try {
      const user = await this.updater.version(this.updater.userPath);
      let bundled = null;
      try {
        bundled = await this.updater.version(this.bundledYtdlp);
      } catch {}
      if (!bundled || compareVersions(user, bundled) >= 0) {
        this.tools.ytdlp = this.updater.userPath;
        this.updaterInfo.source = "user";
      }
    } catch (error) {
      this.log.write("engine-fallback", { reason: error.message });
    }
  }
  updaterStatus() {
    const u = this.state.updater;
    return {
      nightly: u.nightly,
      lastCheck: u.lastCheck,
      available: u.available,
      source: this.updaterInfo.source,
      version: this.updaterInfo.version,
      busy: this.updaterBusy,
      error: this.updaterError,
      canRollback: this.updater.hasPrevious() || this.updater.hasUserCopy(),
    };
  }
  warnings() {
    const out = [];
    const w = core.cookieWarning(this.state.options, this.platform);
    if (w) out.push({ code: "COOKIE_CHROMIUM", message: w });
    if (this.state.options.cookieFile) {
      const bad = this.cookieFileProblem(this.state.options.cookieFile);
      if (bad) out.push({ code: "COOKIE_FILE", message: bad });
    }
    if (this.error) out.push({ code: "STATE", message: this.error });
    return out;
  }
  cookieFileProblem(file) {
    try {
      const st = fs.statSync(winfs.longPath(file, this.platform));
      if (!st.isFile()) return "The cookies file is not a file.";
      if (st.size === 0) return "The cookies file is empty.";
      if (st.size > 5 * 1024 * 1024)
        return "The cookies file is larger than 5 MB.";
      return null;
    } catch {
      return "The cookies file could not be found: " + path.basename(file);
    }
  }
  async checkYtdlp({ force = false } = {}) {
    const u = this.state.updater;
    if (this.updaterBusy) throw Error("yt-dlp is already " + this.updaterBusy);
    if (!force && this.now() - u.lastCheck < DAY) return this.updaterStatus();
    this.updaterBusy = "checking";
    this.updaterError = "";
    this.emit();
    try {
      const r = await this.updater.check({
        nightly: u.nightly,
        activePath: this.tools.ytdlp,
      });
      u.available = r.available;
      u.latestSha = r.latestSha;
      u.lastCheck = this.now();
      this.persistQuiet();
      this.log.write("ytdlp-check", { available: r.available });
    } catch (error) {
      this.updaterError = "Update check failed: " + error.message;
      this.log.write("ytdlp-check-failed", { error: error.message });
    } finally {
      this.updaterBusy = "";
      this.emit();
    }
    return this.updaterStatus();
  }
  async updateYtdlp({ internal = false } = {}) {
    if (this.updaterBusy) throw Error("yt-dlp is already " + this.updaterBusy);
    if (
      this.active.size > (internal ? 1 : 0) ||
      this.searchRun ||
      this.inspectionRun
    )
      throw Error(
        "Wait for active downloads and searches to finish before updating yt-dlp.",
      );
    this.updaterBusy = "updating";
    this.updaterError = "";
    this.emit();
    try {
      const r = await this.updater.install({
        nightly: this.state.updater.nightly,
      });
      this.tools.ytdlp = this.updater.userPath;
      this.updaterInfo = { source: "user", version: r.version };
      this.state.updater.available = false;
      this.state.updater.lastCheck = this.now();
      this.persistQuiet();
      this.log.write("ytdlp-updated", { version: r.version });
      this.toolVersions["yt-dlp"] = r.version;
    } catch (error) {
      this.updaterError = error.message;
      this.log.write("ytdlp-update-failed", { error: error.message });
      throw error;
    } finally {
      this.updaterBusy = "";
      this.emit();
    }
    return this.updaterStatus();
  }
  async rollbackYtdlp() {
    if (this.updaterBusy) throw Error("yt-dlp is already " + this.updaterBusy);
    if (this.active.size || this.searchRun || this.inspectionRun)
      throw Error("Wait for active downloads and searches to finish first.");
    this.updaterBusy = "rolling back";
    this.updaterError = "";
    this.emit();
    try {
      await this.updater.rollback();
      await this.selectEngine();
      this.state.updater.available = false;
      this.state.updater.lastCheck = 0;
      this.persistQuiet();
      this.log.write("ytdlp-rollback", { source: this.updaterInfo.source });
      const v = await this.runner(
        this.tools.python,
        ["-I", "-X", "utf8", "-B", this.tools.ytdlp, "--version"],
        { timeout: 20000 },
      ).catch(() => null);
      if (v) {
        this.toolVersions["yt-dlp"] = v.stdout.split("\n")[0];
        this.markStaleVersion();
      }
    } catch (error) {
      this.updaterError = error.message;
      throw error;
    } finally {
      this.updaterBusy = "";
      this.emit();
    }
    return this.updaterStatus();
  }
  setUpdateChannel(nightly) {
    if (typeof nightly !== "boolean") throw Error("Invalid channel");
    this.state.updater.nightly = nightly;
    this.state.updater.available = false;
    this.state.updater.lastCheck = 0;
    this.persist();
    this.emit();
    return this.updaterStatus();
  }
  persistQuiet() {
    try {
      this.persist();
    } catch {}
  }
  // Startup work: engine choice, preflight, stale-file cleanup and a daily update check.
  async init() {
    try {
      this.cleanStaging();
      await this.selectEngine();
      await this.preflight();
      if (this.active.size === 0 && this.health?.network?.online)
        await this.checkYtdlp();
    } catch (error) {
      this.log.write("init-failed", { error: error.message });
    }
  }
  // Deletes abandoned partial files older than 7 days from the hidden staging folders.
  cleanStaging(maxAge = 7 * DAY) {
    let removed = 0;
    for (const folder of new Set(Object.values(this.folders()))) {
      const staging = winfs.stagingDir(folder);
      let names;
      try {
        names = fs.readdirSync(winfs.longPath(staging, this.platform));
      } catch {
        continue;
      }
      for (const name of names) {
        if (!STALE_FILE.test(name)) continue;
        const file = path.join(staging, name);
        try {
          const st = fs.statSync(winfs.longPath(file, this.platform));
          if (st.isFile() && this.now() - st.mtimeMs > maxAge) {
            fs.rmSync(winfs.longPath(file, this.platform), { force: true });
            removed++;
          }
        } catch {}
      }
    }
    if (removed) this.log.write("staging-cleanup", { removed });
    return removed;
  }
  exportDiagnostics() {
    const home = require("node:os").homedir();
    const r = (v) => redact(v, home);
    const jobs = this.state.jobs
      .filter((j) => j.status === "failed" || j.errorCode)
      .slice(-30)
      .map((j) => ({
        status: j.status,
        errorCode: j.errorCode || null,
        message: r(String(j.message || "").slice(0, 400)),
        attempts: j.autoRetries || 0,
        log: r(String(j.log || "").slice(-600)),
      }));
    const text = [
      "ClipDock diagnostics " + new Date(this.now()).toISOString(),
      "platform: " + this.platform + " " + process.arch,
      "electron: " +
        (process.versions.electron || "n/a") +
        "  node: " +
        process.versions.node,
      "",
      "== Tool versions ==",
      JSON.stringify(this.toolVersions, null, 2),
      "== yt-dlp updater ==",
      JSON.stringify(this.updaterStatus(), null, 2),
      "== Preflight ==",
      r(JSON.stringify(this.health, null, 2)),
      "== Recent failed jobs (redacted) ==",
      JSON.stringify(jobs, null, 2),
      "== Last 200 log lines ==",
      ...this.log.tail(200).map(r),
      "",
    ].join("\n");
    const dir = path.join(this.dataDir, "logs");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "diagnostics-" + this.now() + ".txt");
    fs.writeFileSync(file, text, "utf8");
    return file;
  }
  setOptions(raw) {
    const next = core.options(raw, this.dirs, this.platform);
    if (next.cookieFile) {
      const bad = this.cookieFileProblem(next.cookieFile);
      if (bad) throw Error(bad);
    }
    this.state.options = next;
    this.persist();
    this.emit();
    return next;
  }
  setSettings(raw) {
    if (
      !raw ||
      !Number.isInteger(raw.concurrency) ||
      raw.concurrency < 1 ||
      raw.concurrency > 3 ||
      typeof raw.reduceAnimations !== "boolean"
    )
      throw Error("Invalid settings");
    this.state.concurrency = raw.concurrency;
    this.state.reduceAnimations = raw.reduceAnimations;
    this.persist();
    this.emit();
    this.pump();
  }
  async search(query, limit = 20) {
    const args = core.searchArgs(query, limit);
    this.cancelSearch();
    const generation = ++this.searchGeneration;
    const controller = new AbortController();
    this.searchRun = controller;
    this.searching = true;
    this.query = query;
    this.error = null;
    this.emit();
    try {
      const cookies = core.cookieArgs(this.state.options);
      const r = await this.engine(
        [...cookies, ...core.runtimeArgs(this.runtimeOptions()), ...args],
        {
          signal: controller.signal,
          timeout: 90000,
        },
      );
      if (generation !== this.searchGeneration) return;
      this.results = core.items(JSON.parse(r.stdout));
      return this.results;
    } catch (error) {
      if (generation === this.searchGeneration && !controller.signal.aborted) {
        this.error = error.message;
        throw error;
      }
    } finally {
      if (generation === this.searchGeneration) {
        this.searching = false;
        this.searchRun = null;
        this.emit();
      }
    }
  }
  cancelSearch() {
    this.searchGeneration++;
    this.searchRun?.abort();
    this.searchRun = null;
    this.searching = false;
    this.emit();
  }
  async inspect(id) {
    const item = this.results.find((i) => i.id === id);
    if (!item) throw Error("Select a current result");
    this.inspectionRun?.abort();
    const controller = new AbortController();
    this.inspectionRun = controller;
    try {
      const r = await this.engine(
        [
          ...core.base,
          "--dump-single-json",
          "--skip-download",
          "--no-playlist",
          ...core.cookieArgs(this.state.options),
          ...core.runtimeArgs(this.runtimeOptions()),
          "--",
          item.url,
        ],
        { signal: controller.signal, timeout: 120000 },
      );
      const root = JSON.parse(r.stdout);
      return {
        item: core.items(root)[0],
        formats: (root.formats || [])
          .filter((f) => !f.has_drm)
          .map((f) => ({
            id: String(f.format_id),
            width: f.width,
            height: f.height,
            fps: f.fps,
            video: core.codec(f.vcodec),
            audio: core.codec(f.acodec),
            extension: f.ext,
            note: f.format_note,
            size: f.filesize || f.filesize_approx,
          })),
      };
    } finally {
      if (this.inspectionRun === controller) this.inspectionRun = null;
    }
  }
  enqueue(ids) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 100)
      throw Error("Select up to 100 results");
    if (!this.saving)
      throw Error(
        "Saving is disabled; protect existing data before downloading",
      );
    const options = structuredClone(this.state.options);
    const selected = [...new Set(ids)].map((id) => {
      const item = this.results.find((i) => i.id === id);
      if (!item)
        throw Error("A selected result is no longer available. Search again.");
      return item;
    });
    return this.enqueueEntries(selected.map((item) => ({ item, options })));
  }
  enqueueEntries(entries, limit = 100) {
    if (!this.saving)
      throw Error(
        "Saving is disabled; protect existing data before downloading",
      );
    if (!Array.isArray(entries) || !entries.length || entries.length > limit)
      throw Error(`Select up to ${limit} items`);
    const validated = entries.map((entry) => {
      if (
        !entry?.item ||
        typeof entry.item.id !== "string" ||
        typeof entry.item.title !== "string"
      )
        throw Error("Invalid media item");
      core.webURL(entry.item.url);
      return {
        item: structuredClone(entry.item),
        options: core.options(entry.options, this.dirs, this.platform),
      };
    });
    let inserted = 0;
    const jobKey = (item, options) => JSON.stringify([item.url, options]);
    const existing = new Set(this.state.jobs
      .filter((job) => ["queued", "running", "paused"].includes(job.status))
      .map((job) => jobKey(job.item, job.options)));
    for (const { item, options } of validated) {
      const key = jobKey(item, options);
      if (existing.has(key)) continue;
      existing.add(key);
      this.state.jobs.push({
        id: randomUUID(),
        item: structuredClone(item),
        options: structuredClone(options),
        status: "queued",
        progress: 0,
        message: "Waiting",
        log: "",
        createdAt: Date.now(),
      });
      inserted++;
    }
    this.persist();
    this.emit();
    this.pump();
    return inserted;
  }
  runtimeOptions(job = {}) {
    return { altClient: job.altClient === true, proxy: this.proxy };
  }
  effectiveConcurrency() {
    return this.now() < this.throttleUntil ? 1 : this.state.concurrency;
  }
  pump() {
    if (!this.saving) return;
    while (this.saving && this.active.size < this.effectiveConcurrency()) {
      const job = this.state.jobs.find(
        (j) => j.status === "queued" && !this.active.has(j.id),
      );
      if (!job) break;
      const controller = new AbortController();
      this.active.set(job.id, controller);
      void this.run(job, controller);
    }
  }
  prepareStaging(folder) {
    const staging = winfs.stagingDir(folder);
    try {
      fs.mkdirSync(staging, { recursive: true });
    } catch {
      return;
    }
    if (this.platform !== "win32") return;
    try {
      const attrib = spawn(
        path.join(
          process.env.SystemRoot || "C:\\Windows",
          "System32",
          "attrib.exe",
        ),
        ["+H", "+I", staging],
        { shell: false, windowsHide: true, stdio: "ignore" },
      );
      attrib.on("error", () => {});
    } catch {}
  }
  findLeftover(job, folder) {
    const staging = winfs.stagingDir(folder);
    const id = "[" + job.item.id + "]";
    for (const dir of [staging, folder]) {
      try {
        const hit = fs
          .readdirSync(dir)
          .find((n) => /\.temp\.[a-z0-9]+$/i.test(n) && n.includes(id));
        if (hit) return path.join(dir, hit);
      } catch {}
    }
    return null;
  }
  // Finishes a rename that a Windows process kept locked. Returns true on success.
  async recover(job, parsed, folder) {
    const { src, dst } = parsed;
    const done = await winfs.renameWithRetry(src, dst, {
      folder,
      sleep: this.sleep,
    });
    job.outputPath = done.path;
    job.log = (
      job.log +
      "\nRecovered locked file after " +
      done.retries +
      " retries\n"
    ).slice(-24000);
    return true;
  }
  async download(job, controller, folder) {
    let lastUpdate = 0;
    const args = core.downloadArgs(job.item, {
      ...job.options,
      ...this.runtimeOptions(job),
      forceRedo: job.forceRedo === true,
      fallbackBest: job.fallbackBest === true,
    });
    return this.engine(args, {
      signal: controller.signal,
      onLine: (line) => {
        job.log = (job.log + line + "\n").slice(-24000);
        if (line.startsWith("CDPROGRESS:")) {
          try {
            const p = JSON.parse(line.slice(11));
            let total = p.total_bytes || p.total_bytes_estimate;
            if (total)
              job.progress = Math.max(
                0,
                Math.min(1, p.downloaded_bytes / total),
              );
          } catch {}
        }
        if (line.startsWith("CDOUTPUT:")) {
          try {
            job.outputPath = JSON.parse(line.slice(9));
          } catch {}
        }
        if (Date.now() - lastUpdate > 120) {
          lastUpdate = Date.now();
          this.emit();
        }
      },
    });
  }
  lp(p) {
    return winfs.longPath(p, this.platform);
  }
  async gate(job) {
    if (this.gateEnabled && !this.preflightRan) await this.preflight();
    const blocking = this.health?.blocking?.filter(
      (b) => b.code === "TOOLS_MISSING" || b.code === "VC_RUNTIME",
    );
    if (blocking?.length)
      throw Error(
        "ClipDock tools are missing or cannot run: " +
          blocking.map((b) => b.message).join("; ") +
          " " +
          blocking[0].action,
      );
    if (job.options.cookieFile) {
      const bad = this.cookieFileProblem(job.options.cookieFile);
      if (bad) throw Error(bad + " Choose another cookies.txt in Settings.");
    }
    const folder =
      job.options.kind === "video"
        ? job.options.videoFolder
        : job.options.audioFolder;
    const { freeBytes, BLOCK_FREE } = require("./preflight.cjs");
    const free = freeBytes(fs, this.statfs, folder);
    if (free !== null && free < BLOCK_FREE)
      throw Error(
        "No space left on device: only " +
          Math.round(free / 1048576) +
          " MB free for " +
          folder,
      );
  }
  // Waits `ms`, rejecting with "Cancelled" if the job is paused or cancelled meanwhile.
  backoff(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(Error("Cancelled"));
      let timer;
      const onAbort = () => {
        clearTimeout(timer);
        reject(Error("Cancelled"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      const done = () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      };
      if (this.sleep) this.sleep(ms).then(done, done);
      else timer = setTimeout(done, ms);
    });
  }
  async tryAutoUpdate(job) {
    if (
      this.active.size > 1 ||
      this.searchRun ||
      this.inspectionRun ||
      this.updaterBusy
    )
      return false;
    try {
      const status = await this.checkYtdlp({ force: true });
      if (!status.available) return false;
      await this.updateYtdlp({ internal: true });
      return true;
    } catch (error) {
      this.log.write("auto-update-failed", {
        job: job.id,
        error: error.message,
      });
      return false;
    }
  }
  // Decides whether a failed attempt gets another go. Returns true after waiting, false to fail.
  async planRetry(job, controller, error) {
    const c = core.classifyError(error.message);
    job.errorCode = c.code === "UNKNOWN" ? undefined : c.code;
    this.log.write("job-error", {
      job: job.id,
      code: c.code,
      retries: job.autoRetries || 0,
      text: String(error.message).slice(-300),
    });
    if (STALE_CODES.has(c.code) && !job.updateTried) {
      job.updateTried = true;
      job.message = "Updating yt-dlp…";
      this.emit();
      if (await this.tryAutoUpdate(job)) {
        if (c.code === "HTTP_403") job.altClient = true;
        job.message = "yt-dlp updated, retrying";
        job.errorCode = undefined;
        this.emit();
        return true;
      }
    }
    const plan = core.retryPlan(c.code, job.autoRetries || 0, {
      altClient: job.altClient === true,
      fallbackBest: job.fallbackBest === true,
    });
    if (!plan.retry) return false;
    job.autoRetries = (job.autoRetries || 0) + 1;
    if (plan.altClient) job.altClient = true;
    if (plan.fallbackBest) {
      job.fallbackBest = true;
      job.warning =
        "The requested quality was unavailable; downloading the best available instead.";
    }
    if (c.code === "FILE_LOCK") job.forceRedo = true;
    if (plan.throttle) this.throttleUntil = this.now() + 5 * 60000;
    job.retry = {
      attempt: job.autoRetries,
      max: 3,
      code: c.code,
      at: this.now() + plan.delayMs,
    };
    job.message =
      plan.delayMs > 0
        ? "Retrying in " +
          Math.round(plan.delayMs / 1000) +
          " s (" +
          c.code.toLowerCase().replace("_", " ") +
          ", attempt " +
          job.autoRetries +
          " of 3)"
        : "Retrying";
    this.emit();
    try {
      if (plan.delayMs > 0) await this.backoff(plan.delayMs, controller.signal);
    } finally {
      job.retry = null;
    }
    return true;
  }
  async attempt(job, controller) {
    job.message = "Checking source quality…";
    this.emit();
    try {
      const info = await this.engine(
        core.inspectionArgs(job.item, {
          ...job.options,
          ...this.runtimeOptions(job),
          fallbackBest: job.fallbackBest === true,
        }),
        {
          signal: controller.signal,
          timeout: 120000,
          onLine: (line) => {
            if (!line.trim().startsWith("{"))
              job.log = (job.log + line + "\n").slice(-24000);
          },
        },
      );
      job.plannedQuality = core.plan(
        JSON.parse(info.stdout),
        job.fallbackBest
          ? {
              ...job.options,
              exactFormat: job.options.exactFormat || "best-available",
            }
          : job.options,
      );
      if (controller.signal.aborted || job.status !== "running") return;
      job.message = "Downloading selected source…";
      this.emit();
      const folder =
        job.options.kind === "video"
          ? job.options.videoFolder
          : job.options.audioFolder;
      if (this.platform === "win32") this.prepareStaging(folder);
      let output = null;
      if (job.forceRedo) {
        // A finished temp file left by a locked rename: recover it, don't redownload.
        const leftover = this.findLeftover(job, folder);
        const guess = leftover && {
          src: leftover,
          dst: leftover.replace(/\.temp(\.[a-z0-9]+)$/i, "$1"),
        };
        if (guess) {
          try {
            await this.recover(job, guess, folder);
            output = { stdout: "" };
          } catch {}
        }
      }
      if (!output) {
        try {
          output = await this.download(job, controller, folder);
        } catch (error) {
          if (controller.signal.aborted) throw error;
          const parsed = winfs.parseRenameError(error.message + "\n" + job.log);
          if (!parsed) throw error;
          const root = fs.existsSync(folder) ? fs.realpathSync(folder) : folder;
          const ok = [parsed.src, parsed.dst].every((p) =>
            winfs.inside(root, p),
          );
          if (!ok) throw error;
          job.message = "Recovering locked file…";
          this.emit();
          try {
            await this.recover(job, parsed, folder);
          } catch (failure) {
            job.log = (job.log + "\n" + error.message).slice(-24000);
            throw failure;
          }
          output = { stdout: "" };
        }
      }
      job.forceRedo = false;
      for (const line of output.stdout.split("\n"))
        if (line.startsWith("CDOUTPUT:"))
          job.outputPath = JSON.parse(line.slice(9));
      if (controller.signal.aborted || job.status !== "running") return;
      if (!job.outputPath || !fs.existsSync(this.lp(job.outputPath)))
        throw Error("The tool finished without a saved media file");
      const relative = path.relative(
        fs.realpathSync(this.lp(folder)),
        fs.realpathSync(this.lp(job.outputPath)),
      );
      if (
        relative.startsWith(".." + path.sep) ||
        relative === ".." ||
        path.isAbsolute(relative)
      )
        throw Error("Saved path is outside the chosen folder");
      job.message = "Checking saved quality…";
      this.emit();
      const result = await this.runner(
        this.tools.ffprobe,
        ["-v", "error", "-show_streams", "-of", "json", "-i", job.outputPath],
        { signal: controller.signal, timeout: 120000 },
      );
      if (controller.signal.aborted || job.status !== "running") return;
      job.actualQuality = core.probe(JSON.parse(result.stdout));
      core.verify(job.actualQuality, job.plannedQuality, job.options);
      job.status = "completed";
      job.progress = 1;
      job.message = "Saved · quality checked";
    } finally {
      this.emit();
    }
  }
  async run(job, controller) {
    job.status = "running";
    job.message = "Checking source quality…";
    try {
      this.persist();
      this.emit();
      this.log.write("job-start", {
        job: job.id,
        kind: job.options.kind,
        source: this.updaterInfo.source,
        ytdlp: this.updaterInfo.version,
      });
      await this.gate(job);
      for (;;) {
        try {
          await this.attempt(job, controller);
          break;
        } catch (error) {
          if (job.status !== "running" || controller.signal.aborted)
            throw error;
          if (!(await this.planRetry(job, controller, error))) throw error;
        }
      }
      if (job.status === "completed")
        this.log.write("job-done", { job: job.id });
    } catch (error) {
      if (job.status === "running") {
        job.status = controller.signal.aborted ? "paused" : "failed";
        if (controller.signal.aborted)
          job.message = "Paused · partial files kept";
        else {
          const c = core.classifyError(error.message);
          job.errorCode = c.code === "UNKNOWN" ? undefined : c.code;
          job.errorAction = c.action;
          job.message =
            c.code === "FILE_LOCK" && /kept the file locked/.test(error.message)
              ? error.message
              : c.message;
          this.log.write("job-failed", { job: job.id, code: c.code });
        }
        job.log = (job.log + "\n" + error.message).slice(-24000);
      }
    } finally {
      job.forceRedo = false;
      job.retry = null;
      this.active.delete(job.id);
      try {
        this.persist();
      } catch {}
      this.emit();
      this.pump();
    }
  }
  action(id, action) {
    const job = this.state.jobs.find((j) => j.id === id);
    if (!job) throw Error("Job no longer exists");
    if (action === "pause" && ["queued", "running"].includes(job.status)) {
      job.status = "paused";
      job.message = "Paused · partial files kept";
      this.active.get(id)?.abort();
    } else if (
      action === "cancel" &&
      ["queued", "running", "paused", "failed"].includes(job.status)
    ) {
      job.status = "cancelled";
      job.message = "Cancelled · files kept";
      this.active.get(id)?.abort();
    } else if (
      action === "resume" &&
      ["failed", "paused"].includes(job.status)
    ) {
      if (job.status === "failed") job.forceRedo = true;
      job.status = "queued";
      job.message = "Waiting";
    } else throw Error("This action is unavailable for that job");
    this.persist();
    this.emit();
    this.pump();
  }
  pauseAll() {
    for (const j of this.state.jobs)
      if (["queued", "running"].includes(j.status)) {
        j.status = "paused";
        j.message = "Paused · partial files kept";
        this.active.get(j.id)?.abort();
      }
    this.persist();
    this.emit();
  }
  resumeAll() {
    for (const j of this.state.jobs)
      if (j.status === "paused") {
        j.status = "queued";
        j.message = "Waiting";
      }
    this.persist();
    this.emit();
    this.pump();
  }
  clearHistory() {
    this.state.jobs = this.state.jobs.filter(
      (j) => !["completed", "cancelled"].includes(j.status),
    );
    this.persist();
    this.emit();
  }
  savePreset(name) {
    if (typeof name !== "string" || !name.trim() || name.length > 80)
      throw Error("Name the preset (up to 80 characters)");
    if (this.state.presets.length >= 100)
      throw Error("Remove a saved preset before adding more");
    const options = {
      ...structuredClone(this.state.options),
      exactFormat: "",
      customName: "",
      titleOverride: "",
      artistOverride: "",
      albumOverride: "",
    };
    this.state.presets.push({ id: randomUUID(), name: name.trim(), options });
    this.persist();
    this.emit();
  }
  preset(id, action) {
    const p = this.state.presets.find((p) => p.id === id);
    if (!p) throw Error("Preset not found");
    if (action === "apply") this.setOptions(p.options);
    else if (action === "delete") {
      this.state.presets = this.state.presets.filter((p) => p.id !== id);
      this.persist();
      this.emit();
    } else throw Error("Unknown preset action");
  }
  shutdown() {
    this.cancelSearch();
    this.inspectionRun?.abort();
    this.pauseAll();
  }
}
module.exports = { Service, runTool };
