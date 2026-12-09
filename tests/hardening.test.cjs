"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const c = require("../electron/core.cjs");
const net = require("../electron/net.cjs");
const w = require("../electron/winfs.cjs");
const { Updater, parseSums } = require("../electron/updater.cjs");
const { runPreflight } = require("../electron/preflight.cjs");
const { RollingLog, redact } = require("../electron/logger.cjs");
const { Service } = require("../electron/service.cjs");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "clipdock-hard-"));
const sha = (b) => createHash("sha256").update(b).digest("hex");

// ---- classifier ----
const SAMPLES = {
  JS_RUNTIME:
    "WARNING: [youtube] n challenge solving failed: No supported JavaScript runtime could be found",
  HTTP_403: "ERROR: unable to download video data: HTTP Error 403: Forbidden",
  BOT_CHECK:
    "ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies-from-browser",
  AGE_LOGIN:
    "ERROR: [youtube] abc: Sign in to confirm your age. This video may be inappropriate for some users.",
  COOKIE_DPAPI:
    "ERROR: Failed to decrypt with DPAPI. See https://github.com/yt-dlp/yt-dlp/issues/10927",
  RATE_LIMIT:
    "ERROR: unable to download video data: HTTP Error 429: Too Many Requests",
  GEO: "ERROR: [youtube] abc: The uploader has not made this video available in your country (not available in your country)",
  UNAVAILABLE:
    "ERROR: [youtube] abc: Video unavailable. This video has been removed by the uploader",
  DRM: "ERROR: [generic] This video is DRM protected",
  NETWORK:
    "ERROR: [youtube] abc: Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>",
  FILE_LOCK:
    "ERROR: [WinError 32] The process cannot access the file because it is being used by another process",
  DISK_FULL: "OSError: [Errno 28] No space left on device",
  PATH: "OSError: [WinError 206] The filename or extension is too long",
  FFMPEG:
    "ERROR: Postprocessing: ffprobe and ffmpeg not found. Please install or provide the path",
  FORMAT:
    "ERROR: [youtube] abc: Requested format is not available. Use --list-formats",
  VC_RUNTIME: "Exit 3221225781: ",
};
for (const [code, text] of Object.entries(SAMPLES))
  test("classifyError maps " + code, () => {
    const r = c.classifyError(text);
    assert.equal(r.code, code);
    assert.ok(r.message && r.action);
  });
test("classifyError keeps the Windows screenshot error and passes unknown text through", () => {
  const shot =
    "ERROR: [WinError 5] Access is denied: 'C:\\\\Users\\\\T\\\\V\\\\.clipdock-staging\\\\X [a].temp.mkv' -> 'C:\\\\Users\\\\T\\\\V\\\\X [a].mkv'";
  assert.equal(c.classifyError(shot).code, "FILE_LOCK");
  assert.deepEqual(c.classifyError("strange"), {
    code: "UNKNOWN",
    message: "strange",
    action: "",
  });
  assert.equal(
    c.classifyError("Permission denied: Cookies").code,
    "COOKIE_DPAPI",
  );
});
test("yt-dlp args carry hardened retries, cookies.txt, alternate client and proxy", () => {
  const dirs = { videoFolder: "C:\\V", audioFolder: "C:\\A" };
  const o = c.options(
    { cookieFile: "C:\\c\\cookies.txt", cookieBrowser: "firefox" },
    dirs,
  );
  const a = c.downloadArgs(
    { id: "x", title: "X", url: "https://youtube.com/watch?v=x" },
    { ...o, altClient: true, proxy: "http://p:8080" },
  );
  for (const f of [
    "--fragment-retries",
    "--retry-sleep",
    "--proxy",
    "--cookies",
  ])
    assert.ok(a.includes(f), f);
  assert.ok(!a.includes("--cookies-from-browser"));
  assert.equal(a[a.indexOf("--retries") + 1], "10");
  assert.ok(a.includes("youtube:player_client=default,mweb"));
  assert.equal(a[a.indexOf("--socket-timeout") + 1], "20");
  assert.throws(() => c.options({ cookieFile: "relative.txt" }, dirs));
  assert.ok(
    c
      .downloadArgs(
        { id: "x", title: "X", url: "https://a.b/c" },
        { ...o, fallbackBest: true },
      )
      .includes("bv*+ba/b/b"),
  );
});
test("Chromium cookie warning appears only on Windows without cookies.txt", () => {
  assert.match(
    c.cookieWarning({ cookieBrowser: "chrome" }, "win32"),
    /App-Bound/,
  );
  assert.equal(c.cookieWarning({ cookieBrowser: "firefox" }, "win32"), null);
  assert.equal(
    c.cookieWarning(
      { cookieBrowser: "edge", cookieFile: "C:\\c.txt" },
      "win32",
    ),
    null,
  );
  assert.equal(c.cookieWarning({ cookieBrowser: "chrome" }, "darwin"), null);
});
test("safeName guards every reserved Windows device name", () => {
  for (const n of [
    "CON",
    "prn",
    "AUX",
    "NUL",
    "COM1",
    "com9",
    "LPT1",
    "LPT9",
    "CON.txt",
    "nul.tar.gz",
    "CON ",
  ])
    assert.match(c.safeName(n), /^_/, n);
  for (const n of ["CONSOLE", "COM10", "LPT0", "aux1"])
    assert.equal(c.safeName(n), n, n);
});
test("longPath prefixes only Windows paths of 240+ characters", () => {
  const long = "C:\\" + "a".repeat(250);
  assert.ok(w.longPath(long, "win32").startsWith("\\\\?\\C:\\"));
  assert.equal(w.longPath("C:\\short", "win32"), "C:\\short");
  assert.equal(w.longPath(long, "darwin"), long);
  assert.ok(
    w
      .longPath("\\\\srv\\share\\" + "a".repeat(250), "win32")
      .startsWith("\\\\?\\UNC\\srv"),
  );
});

// ---- retry policy ----
test("retry policy backs off, stops at three and never retries permanent failures", () => {
  assert.deepEqual(
    [0, 1, 2].map((i) => c.retryPlan("NETWORK", i).delayMs),
    [5000, 20000, 60000],
  );
  assert.equal(c.retryPlan("NETWORK", 3).retry, false);
  assert.equal(c.retryPlan("RATE_LIMIT", 0).delayMs, 60000);
  assert.equal(c.retryPlan("FILE_LOCK", 1).retry, true);
  assert.equal(c.retryPlan("HTTP_403", 0).altClient, true);
  assert.equal(c.retryPlan("HTTP_403", 1, { altClient: true }).retry, false);
  for (const code of [
    "UNAVAILABLE",
    "DRM",
    "GEO",
    "AGE_LOGIN",
    "DISK_FULL",
    "UNKNOWN",
  ])
    assert.equal(c.retryPlan(code, 0).retry, false, code);
});
function serviceFixture(extra = {}) {
  const root = tmp();
  const dirs = {
    videoFolder: path.join(root, "V"),
    audioFolder: path.join(root, "A"),
  };
  const calls = [];
  const plan = extra.plan || (() => ({ stdout: "" }));
  const runner = async (exe, args, o = {}) => {
    calls.push([exe, args]);
    if (exe === "probe")
      return {
        stdout: JSON.stringify({
          streams: [
            {
              codec_type: "video",
              width: 1920,
              height: 1080,
              r_frame_rate: "30/1",
              codec_name: "vp9",
            },
            { codec_type: "audio", codec_name: "opus" },
          ],
        }),
      };
    if (args.includes("--version") || args.includes("-version"))
      return { stdout: "2026.11.01\n" };
    return plan(exe, args, o, calls);
  };
  const service = new Service({
    stateFile: path.join(root, "state.json"),
    dirs,
    tools: {
      python: "python",
      ytdlp: "engine.pyz",
      ffmpeg: "ffmpeg",
      ffprobe: "probe",
      deno: "deno",
    },
    platform: process.platform,
    runner,
    request:
      extra.request ||
      (async () => {
        throw Error("no network in tests");
      }),
    statfs: () => ({ bavail: 1e9, bsize: 4096 }),
    ...extra.service,
  });
  service.results = [{ id: "a", title: "A", url: "https://example.com/a" }];
  return {
    root,
    service,
    calls,
    dirs,
    cleanup: () => {
      for (const x of service.active.values()) x.abort();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
const until = async (fn) => {
  for (let i = 0; i < 300; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("Timed out");
};
function downloadingPlan(failures) {
  let n = 0;
  return (exe, args, o) => {
    if (args.includes("--dump-single-json"))
      return {
        stdout: JSON.stringify({
          vcodec: "vp9",
          acodec: "opus",
          width: 1920,
          height: 1080,
          fps: 30,
        }),
      };
    if (n++ < failures.length) throw Error(failures[n - 1]);
    const folder = args[args.indexOf("-P") + 1];
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, "ok.mkv");
    fs.writeFileSync(file, "x");
    return { stdout: "CDOUTPUT:" + JSON.stringify(file) + "\n" };
  };
}
test("network failures auto-retry with backoff and then succeed", async () => {
  const sleeps = [];
  const f = serviceFixture({
    plan: downloadingPlan([
      "Exit 1: Unable to download webpage getaddrinfo failed",
      "Exit 1: Connection reset",
    ]),
    service: {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    },
  });
  try {
    f.service.enqueue(["a"]);
    await until(() => f.service.state.jobs[0].status === "completed");
    assert.deepEqual(sleeps, [5000, 20000]);
    assert.equal(f.service.state.jobs[0].autoRetries, 2);
  } finally {
    f.cleanup();
  }
});
test("retries stop after three attempts and expose errorCode and action", async () => {
  const sleeps = [];
  const f = serviceFixture({
    plan: downloadingPlan(Array(10).fill("Exit 1: Connection reset by peer")),
    service: {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    },
  });
  try {
    f.service.enqueue(["a"]);
    await until(() => f.service.state.jobs[0].status === "failed");
    const j = f.service.state.jobs[0];
    assert.deepEqual(sleeps, [5000, 20000, 60000]);
    assert.equal(j.errorCode, "NETWORK");
    assert.ok(j.errorAction);
  } finally {
    f.cleanup();
  }
});
test("permanent errors fail at once without retrying", async () => {
  const sleeps = [];
  const f = serviceFixture({
    plan: downloadingPlan([
      "Exit 1: Video unavailable. This video has been removed",
    ]),
    service: {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    },
  });
  try {
    f.service.enqueue(["a"]);
    await until(() => f.service.state.jobs[0].status === "failed");
    assert.equal(sleeps.length, 0);
    assert.equal(f.service.state.jobs[0].errorCode, "UNAVAILABLE");
  } finally {
    f.cleanup();
  }
});
test("cancel aborts the retry backoff", async () => {
  const f = serviceFixture({
    plan: downloadingPlan(Array(5).fill("Exit 1: getaddrinfo failed")),
    service: { sleep: () => new Promise(() => {}) },
  });
  try {
    f.service.enqueue(["a"]);
    await until(() => f.service.state.jobs[0].retry);
    const id = f.service.state.jobs[0].id;
    f.service.action(id, "cancel");
    await until(() => f.service.active.size === 0);
    assert.equal(f.service.state.jobs[0].status, "cancelled");
    assert.equal(f.service.state.jobs[0].retry, null);
  } finally {
    f.cleanup();
  }
});
test("a 403 retries once with the alternate client", async () => {
  const seen = [];
  const base = downloadingPlan([
    "Exit 1: HTTP Error 403: Forbidden",
    "Exit 1: HTTP Error 403: Forbidden",
  ]);
  const f = serviceFixture({
    plan: (e, a, o) => {
      if (!a.includes("--dump-single-json"))
        seen.push(a.includes("youtube:player_client=default,mweb"));
      return base(e, a, o);
    },
    service: { sleep: async () => {} },
  });
  try {
    f.service.enqueue(["a"]);
    await until(() => f.service.state.jobs[0].status === "failed");
    assert.deepEqual(seen, [false, true]);
    assert.equal(f.service.state.jobs[0].errorCode, "HTTP_403");
  } finally {
    f.cleanup();
  }
});
test("a stale-engine failure updates yt-dlp and retries once", async () => {
  const body = Buffer.from("zipapp-bytes");
  const request = async (url) =>
    url.endsWith("SHA2-256SUMS")
      ? {
          statusCode: 200,
          headers: {},
          body: Buffer.from(sha(body) + "  yt-dlp\n"),
        }
      : { statusCode: 200, headers: {}, body };
  const f = serviceFixture({
    plan: downloadingPlan([
      "Exit 1: No supported JavaScript runtime could be found",
    ]),
    request,
  });
  try {
    fs.writeFileSync(path.join(f.root, "engine.pyz"), "old");
    f.service.tools.ytdlp = path.join(f.root, "engine.pyz");
    f.service.enqueue(["a"]);
    await until(() =>
      ["completed", "failed"].includes(f.service.state.jobs[0].status),
    );
    assert.equal(f.service.state.jobs[0].status, "completed");
    assert.equal(f.service.updaterInfo.source, "user");
    assert.equal(f.service.tools.ytdlp, f.service.updater.userPath);
  } finally {
    f.cleanup();
  }
});
test("a locked quality gate fails jobs when free space is below 300 MB", async () => {
  const f = serviceFixture({
    service: { statfs: () => ({ bavail: 100, bsize: 4096 }) },
  });
  try {
    f.service.enqueue(["a"]);
    await until(() => f.service.state.jobs[0].status === "failed");
    assert.equal(f.service.state.jobs[0].errorCode, "DISK_FULL");
  } finally {
    f.cleanup();
  }
});

// ---- updater ----
function updaterFixture({
  body = Buffer.from("new-yt-dlp"),
  sums,
  versionFails = false,
  hostOverride,
} = {}) {
  const dir = tmp();
  const requested = [];
  const request = async (url) => {
    requested.push(url);
    if (hostOverride && !url.includes("SHA2"))
      return {
        statusCode: 302,
        headers: { location: hostOverride },
        body: Buffer.alloc(0),
      };
    if (url.endsWith("SHA2-256SUMS"))
      return {
        statusCode: 200,
        headers: {},
        body: Buffer.from(
          sums ?? sha(body) + "  yt-dlp\n" + "f".repeat(64) + "  yt-dlp.exe\n",
        ),
      };
    if (url.includes("githubusercontent"))
      return { statusCode: 200, headers: {}, body };
    return {
      statusCode: 302,
      headers: { location: "https://objects.githubusercontent.com/x" },
      body: Buffer.alloc(0),
    };
  };
  const runner = async (exe, args) => {
    const file = args[args.indexOf("-B") + 1];
    if (versionFails && file.endsWith(".new")) throw Error("Exit 1: broken");
    return {
      stdout:
        "2026.11." + ((fs.readFileSync(file, "utf8").length % 90) + 10) + "\n",
    };
  };
  const u = new Updater({ dir, python: "python", runner, request });
  return {
    dir,
    u,
    requested,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}
test("updater parses the checksum list and installs a verified build with a rollback copy", async () => {
  assert.equal(
    parseSums("a".repeat(64) + " *yt-dlp\n" + "b".repeat(64) + "  yt-dlp.exe"),
    "a".repeat(64),
  );
  const f = updaterFixture();
  try {
    fs.writeFileSync(f.u.userPath, "old-build");
    const r = await f.u.install({});
    assert.match(r.version, /^2026\.11\./);
    assert.equal(fs.readFileSync(f.u.userPath, "utf8"), "new-yt-dlp");
    assert.equal(fs.readFileSync(f.u.prevPath, "utf8"), "old-build");
    assert.equal(fs.existsSync(f.u.newPath), false);
    assert.ok(f.requested.every((u) => u.startsWith("https://")));
    const back = await f.u.rollback();
    assert.equal(back.source, "user");
    assert.equal(fs.readFileSync(f.u.userPath, "utf8"), "old-build");
  } finally {
    f.cleanup();
  }
});
test("updater rejects a checksum mismatch and keeps the old copy", async () => {
  const f = updaterFixture({ sums: "0".repeat(64) + "  yt-dlp\n" });
  try {
    fs.writeFileSync(f.u.userPath, "old-build");
    await assert.rejects(f.u.install({}), /Checksum mismatch/);
    assert.equal(fs.readFileSync(f.u.userPath, "utf8"), "old-build");
    assert.equal(fs.existsSync(f.u.newPath), false);
  } finally {
    f.cleanup();
  }
});
test("updater rejects hosts outside the GitHub release allowlist", async () => {
  const f = updaterFixture({ hostOverride: "https://evil.example.com/yt-dlp" });
  try {
    await assert.rejects(f.u.install({}), /Blocked update host/);
  } finally {
    f.cleanup();
  }
  await assert.rejects(
    net.fetchFollow("http://github.com/x", { request: async () => ({}) }),
    /Blocked update host/,
  );
  await assert.rejects(
    net.fetchFollow("https://github.com.evil.com/x", {
      request: async () => ({}),
    }),
    /Blocked/,
  );
});
test("updater keeps the old copy when the new build fails --version", async () => {
  const f = updaterFixture({ versionFails: true });
  try {
    fs.writeFileSync(f.u.userPath, "old-build");
    await assert.rejects(f.u.install({}), /--version test/);
    assert.equal(fs.readFileSync(f.u.userPath, "utf8"), "old-build");
    assert.equal(fs.existsSync(f.u.newPath), false);
    assert.equal(fs.existsSync(f.u.prevPath), false);
  } finally {
    f.cleanup();
  }
});
test("updater enforces the size cap and the nightly channel URL", async () => {
  await assert.rejects(
    net.fetchFollow("https://github.com/x", {
      maxBytes: 3,
      request: async () => ({
        statusCode: 200,
        headers: {},
        body: Buffer.alloc(10),
      }),
    }),
    /larger/,
  );
  const f = updaterFixture();
  try {
    await f.u.install({ nightly: true });
    assert.ok(f.requested[0].includes("yt-dlp-nightly-builds"));
    const r = await f.u.check({ nightly: false, activePath: f.u.userPath });
    assert.equal(r.available, false);
  } finally {
    f.cleanup();
  }
});
test("rollback with no previous copy falls back to the bundled build", async () => {
  const f = updaterFixture();
  try {
    await assert.rejects(f.u.rollback(), /no earlier/);
    fs.writeFileSync(f.u.userPath, "only");
    assert.equal((await f.u.rollback()).source, "bundled");
    assert.equal(fs.existsSync(f.u.userPath), false);
  } finally {
    f.cleanup();
  }
});
test("the service prefers a working user copy, ignores a broken one and checks at most daily", async () => {
  let t = 10 * 86400000;
  const f = serviceFixture({ service: { now: () => t } });
  try {
    fs.mkdirSync(path.dirname(f.service.updater.userPath), { recursive: true });
    fs.writeFileSync(f.service.updater.userPath, "user-copy");
    await f.service.selectEngine();
    assert.equal(f.service.tools.ytdlp, f.service.updater.userPath);
    const original = f.service.runner;
    f.service.runner = async (exe, args, o) => {
      if (args.includes(f.service.updater.userPath))
        throw Error("Exit 1: broken");
      return original(exe, args, o);
    };
    await f.service.selectEngine();
    assert.equal(f.service.tools.ytdlp, "engine.pyz");
    let hits = 0;
    f.service.updater.latest = async () => {
      hits++;
      return "a".repeat(64);
    };
    f.service.updater.sha = () => "b".repeat(64);
    await f.service.checkYtdlp();
    await f.service.checkYtdlp();
    assert.equal(hits, 1);
    assert.equal(f.service.updaterStatus().available, true);
    t += 25 * 3600 * 1000;
    await f.service.checkYtdlp();
    assert.equal(hits, 2);
    f.service.active.set("x", new AbortController());
    await assert.rejects(f.service.updateYtdlp(), /Wait for active/);
    assert.equal(f.service.setUpdateChannel(true).nightly, true);
  } finally {
    f.cleanup();
  }
});

// ---- preflight ----
const okRunner = async () => ({ stdout: "1.0\n" });
const goodTools = {
  python: "python",
  ytdlp: "y.pyz",
  ffmpeg: "ffmpeg",
  ffprobe: "ffprobe",
  deno: "deno",
};
test("preflight reports a healthy system with versions and clock skew warning", async () => {
  const root = tmp();
  try {
    const r = await runPreflight({
      tools: goodTools,
      folders: { video: path.join(root, "V"), audio: path.join(root, "A") },
      runner: okRunner,
      statfs: () => ({ bavail: 1e9, bsize: 4096 }),
      head: async () => ({
        status: 200,
        date: new Date(Date.now() - 20 * 60000).toUTCString(),
      }),
    });
    assert.equal(r.ok, true);
    assert.equal(r.tools["yt-dlp"].version, "1.0");
    assert.ok(r.warnings.some((x) => x.code === "CLOCK_SKEW"));
    assert.equal(r.network.online, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("preflight blocks on a missing tool, the VC++ runtime, an unwritable folder and low disk", async () => {
  const root = tmp();
  try {
    const r = await runPreflight({
      tools: { ...goodTools, deno: "C:\\nope\\deno.exe" },
      platform: "win32",
      folders: { video: path.join(root, "V"), audio: path.join(root, "A") },
      runner: async (exe) => {
        if (exe === "python") {
          const e = Error("Exit 3221225781: ");
          throw e;
        }
        return { stdout: "x" };
      },
      statfs: () => ({ bavail: 10, bsize: 4096 }),
      head: async () => {
        throw Error("offline");
      },
    });
    const codes = r.blocking.map((b) => b.code);
    assert.ok(
      codes.includes("TOOLS_MISSING") &&
        codes.includes("VC_RUNTIME") &&
        codes.includes("DISK_FULL"),
    );
    assert.ok(
      r.blocking
        .find((b) => b.code === "TOOLS_MISSING")
        .message.includes("deno.exe"),
    );
    assert.equal(r.ok, false);
    assert.equal(r.network.online, false);
    assert.ok(r.warnings.some((x) => x.code === "OFFLINE"));
    const denied = await runPreflight({
      tools: goodTools,
      folders: { video: path.join(root, "V2"), audio: path.join(root, "A2") },
      runner: okRunner,
      statfs: () => ({ bavail: 1e9, bsize: 4096 }),
      head: async () => ({ status: 200 }),
      fs: {
        ...fs,
        writeFileSync() {
          throw Object.assign(Error("denied"), { code: "EPERM" });
        },
      },
    });
    const bad = denied.blocking.find((b) => b.code === "FOLDER_UNWRITABLE");
    assert.match(bad.action, /Controlled Folder Access/);
    const low = await runPreflight({
      tools: goodTools,
      folders: { video: path.join(root, "V"), audio: path.join(root, "A") },
      runner: okRunner,
      statfs: () => ({ bavail: 1e6, bsize: 1024 }),
      head: async () => ({ status: 200 }),
    });
    assert.ok(low.warnings.some((x) => x.code === "DISK_LOW"));
    assert.equal(low.ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("service preflight exposes health and a Windows proxy from the system resolver", async () => {
  const f = serviceFixture({
    request: async () => ({
      statusCode: 200,
      headers: { date: new Date().toUTCString() },
      body: Buffer.alloc(0),
    }),
    service: { resolveProxy: async () => "PROXY proxy.corp:8080; DIRECT" },
  });
  try {
    delete process.env.HTTPS_PROXY;
    delete process.env.https_proxy;
    delete process.env.ALL_PROXY;
    delete process.env.all_proxy;
    const r = await f.service.preflight();
    assert.equal(f.service.snapshot().health, r);
    assert.equal(f.service.proxy, "http://proxy.corp:8080");
    assert.ok(f.service.toolVersions["yt-dlp"]);
    const calls = f.calls.length;
    f.service.enqueue(["a"]);
    await until(
      () =>
        f.service.state.jobs[0].status === "failed" ||
        f.service.state.jobs[0].status === "completed",
    );
    assert.ok(f.calls.length > calls);
  } finally {
    f.cleanup();
  }
});

// ---- state, staging, logs ----
test("corrupt state.json is moved aside and ClipDock starts with defaults", () => {
  const root = tmp();
  try {
    const file = path.join(root, "state.json");
    fs.writeFileSync(file, "{not json");
    const s = new Service({
      stateFile: file,
      dirs: {
        videoFolder: path.join(root, "V"),
        audioFolder: path.join(root, "A"),
      },
      tools: goodTools,
      platform: process.platform,
      now: () => 42,
    });
    assert.equal(fs.existsSync(file), false);
    assert.equal(
      fs.readFileSync(path.join(root, "state.corrupt-42.json"), "utf8"),
      "{not json",
    );
    assert.deepEqual(s.state.jobs, []);
    assert.match(s.error, /started fresh/);
    s.setOptions(s.state.options);
    assert.ok(fs.existsSync(file));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("persist retries a transient EPERM rename", () => {
  let n = 0;
  const fake = {
    renameSync(a, b) {
      if (n++ < 2) throw Object.assign(Error("busy"), { code: "EPERM" });
    },
  };
  assert.equal(w.renameSyncWithRetry("a", "b", { fs: fake, sleep() {} }), 2);
  assert.throws(
    () =>
      w.renameSyncWithRetry("a", "b", {
        fs: {
          renameSync() {
            throw Object.assign(Error("x"), { code: "ENOENT" });
          },
        },
        sleep() {},
      }),
    /x/,
  );
});
test("startup cleanup removes only stale partial files from staging", () => {
  const f = serviceFixture();
  try {
    const staging = w.stagingDir(f.dirs.videoFolder);
    fs.mkdirSync(staging, { recursive: true });
    const old = Date.now() - 8 * 86400000;
    for (const n of ["a.part", "b.ytdl", "c.temp.mkv", "keep.mkv"]) {
      fs.writeFileSync(path.join(staging, n), "x");
      fs.utimesSync(path.join(staging, n), old / 1000, old / 1000);
    }
    fs.writeFileSync(path.join(staging, "fresh.part"), "x");
    fs.writeFileSync(path.join(f.dirs.videoFolder, "outside.part"), "x");
    assert.equal(f.service.cleanStaging(), 3);
    assert.deepEqual(fs.readdirSync(staging).sort(), [
      "fresh.part",
      "keep.mkv",
    ]);
    assert.ok(fs.existsSync(path.join(f.dirs.videoFolder, "outside.part")));
  } finally {
    f.cleanup();
  }
});
test("rolling log rotates at the size limit and redacts home paths and cookies", () => {
  const dir = tmp();
  try {
    const log = new RollingLog({ dir, maxBytes: 300, files: 3 });
    for (let i = 0; i < 40; i++)
      log.write("evt", {
        i,
        path: "C:\\Users\\Alice\\Videos",
        note: "Cookie: SID=secret",
      });
    assert.ok(fs.existsSync(path.join(dir, "clipdock.log.1")));
    assert.ok(!fs.existsSync(path.join(dir, "clipdock.log.3")));
    const all = log.tail(500).join("\n");
    assert.ok(!/Alice|secret/.test(all));
    assert.match(all, /%USERPROFILE%/);
    assert.equal(redact("/home/bob/x", "/home/bob"), "%USERPROFILE%/x");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("diagnostics bundle includes versions, preflight and redacted failures only", () => {
  const f = serviceFixture();
  try {
    f.service.toolVersions = { "yt-dlp": "2026.11.01" };
    f.service.state.jobs.push({
      id: "j",
      status: "failed",
      errorCode: "NETWORK",
      message: "failed in " + os.homedir() + " Cookie: abc",
      log: "",
      item: { url: "https://example.com/private-link" },
    });
    f.service.log.write("hello", {});
    const text = fs.readFileSync(f.service.exportDiagnostics(), "utf8");
    assert.match(text, /2026\.11\.01/);
    assert.match(text, /NETWORK/);
    assert.ok(!text.includes(os.homedir()) || os.homedir().length < 4);
    assert.ok(!text.includes("private-link"));
    assert.ok(!/Cookie: abc/.test(text));
  } finally {
    f.cleanup();
  }
});
test("cookie file option is validated and surfaced as a warning when it disappears", () => {
  const f = serviceFixture();
  try {
    const file = path.join(f.root, "cookies.txt");
    assert.throws(
      () =>
        f.service.setOptions({ ...f.service.state.options, cookieFile: file }),
      /could not be found/,
    );
    fs.writeFileSync(
      file,
      "# Netscape\n.example.com\tTRUE\t/\tFALSE\t0\tk\tv\n",
    );
    f.service.setOptions({ ...f.service.state.options, cookieFile: file });
    assert.equal(f.service.warnings().length, 0);
    fs.writeFileSync(file, Buffer.alloc(5 * 1024 * 1024 + 1));
    assert.match(f.service.warnings()[0].message, /5 MB/);
  } finally {
    f.cleanup();
  }
});
