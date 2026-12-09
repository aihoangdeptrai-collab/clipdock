const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Service, runTool } = require("../electron/service.cjs");
const wait = async (fn) => {
  for (let i = 0; i < 150; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw Error("Timed out");
};
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "clipdock-"));
  const dirs = {
    videoFolder: path.join(root, "Video"),
    audioFolder: path.join(root, "Music"),
  };
  let calls = 0;
  const runner = async (exe, args, { signal, onLine = () => {} } = {}) => {
    calls++;
    if (exe === "probe") {
      await new Promise((r) => setTimeout(r, 20));
      return {
        stdout: JSON.stringify({
          streams: [
            {
              codec_type: "video",
              width: 1920,
              height: 1080,
              r_frame_rate: "60/1",
              codec_name: "vp9",
            },
            { codec_type: "audio", codec_name: "opus" },
          ],
        }),
      };
    }
    if (args.includes("--dump-single-json"))
      return {
        stdout: JSON.stringify({
          vcodec: "vp9",
          acodec: "opus",
          width: 1920,
          height: 1080,
          fps: 60,
        }),
      };
    if (args.includes("--version")) return { stdout: "fixture" };
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, 65);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(t);
          reject(Error("Cancelled"));
        },
        { once: true },
      );
    });
    let folder = args[args.indexOf("-P") + 1];
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, String(calls) + ".mkv");
    fs.writeFileSync(file, "fixture");
    onLine(
      "CDPROGRESS:" +
        JSON.stringify({ downloaded_bytes: 50, total_bytes: 100 }),
    );
    onLine("CDOUTPUT:" + JSON.stringify(file));
    return { stdout: "CDOUTPUT:" + JSON.stringify(file) + "\n" };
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
  });
  service.results = [
    { id: "a", title: "A", url: "https://example.com/a" },
    { id: "b", title: "B", url: "https://example.com/b" },
  ];
  return {
    root,
    service,
    cleanup() {
      service.searchRun?.abort();
      for (const c of service.active.values()) c.abort();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
test("queue snapshots options, prevents duplicates and enforces concurrency", async () => {
  const f = fixture(),
    s = f.service;
  try {
    assert.equal(s.enqueue(["a", "b"]), 2);
    assert.equal(s.active.size, 1);
    assert.equal(s.enqueue(["a"]), 0);
    s.setOptions({ ...s.state.options, resolution: 2160 });
    assert.equal(s.state.jobs[0].options.resolution, 0);
    await wait(() => s.state.jobs.every((j) => j.status === "completed"));
    assert.ok(s.state.jobs.every((j) => j.actualQuality.width === 1920));
    assert.ok(s.state.jobs.every((j) => fs.existsSync(j.outputPath)));
    s.clearHistory();
    assert.equal(s.state.jobs.length, 0);
    assert.ok(fs.readdirSync(f.root + "/Video").length);
  } finally {
    f.cleanup();
  }
});
test("pause, resume and cancellation do not lose files or queue state", async () => {
  const f = fixture(),
    s = f.service;
  try {
    s.enqueue(["a"]);
    s.action(s.state.jobs[0].id, "pause");
    assert.equal(s.state.jobs[0].status, "paused");
    await wait(() => s.active.size === 0);
    s.action(s.state.jobs[0].id, "resume");
    await wait(() => s.state.jobs[0].status === "completed");
    s.enqueue(["b"]);
    s.action(s.state.jobs[1].id, "cancel");
    await wait(() => s.active.size === 0);
    assert.equal(s.state.jobs[1].status, "cancelled");
  } finally {
    f.cleanup();
  }
});
test("successful tool exit still fails quality mismatch and keeps file", async () => {
  const f = fixture(),
    s = f.service,
    original = s.runner;
  try {
    s.runner = async (exe, args, o) =>
      exe === "probe"
        ? {
            stdout: JSON.stringify({
              streams: [
                {
                  codec_type: "video",
                  width: 640,
                  height: 360,
                  r_frame_rate: "30/1",
                  codec_name: "h264",
                },
                { codec_type: "audio", codec_name: "aac" },
              ],
            }),
          }
        : original(exe, args, o);
    s.enqueue(["a"]);
    await wait(() => s.state.jobs[0].status === "failed");
    assert.match(s.state.jobs[0].message, /Quality check/);
    assert.ok(fs.existsSync(s.state.jobs[0].outputPath));
    s.clearHistory();
    assert.equal(s.state.jobs.length, 1);
  } finally {
    f.cleanup();
  }
});
test("interrupted queue reopens paused and malformed state is preserved", async () => {
  const f = fixture(),
    s = f.service;
  try {
    s.state.jobs = [
      {
        id: "recover",
        item: s.results[0],
        options: s.state.options,
        status: "running",
      },
    ];
    s.persist();
    const other = new Service({
      stateFile: s.file,
      dirs: s.dirs,
      tools: s.tools,
      platform: process.platform,
    });
    assert.equal(other.state.jobs[0].status, "paused");
    fs.writeFileSync(s.file, "{bad");
    const broken = new Service({
      stateFile: s.file,
      dirs: s.dirs,
      tools: s.tools,
      platform: process.platform,
    });
    assert.match(broken.error, /preserved/);
    const aside = fs
      .readdirSync(f.root)
      .find((n) => /^state\.corrupt-\d+\.json$/.test(n));
    assert.ok(aside);
    assert.equal(fs.readFileSync(path.join(f.root, aside), "utf8"), "{bad");
    assert.equal(fs.existsSync(s.file), false);
    assert.equal(broken.state.jobs.length, 0);
    assert.equal(broken.saving, true);
  } finally {
    f.cleanup();
  }
});
test("disk-write failures stop pumping and retain actionable error", async () => {
  const f = fixture(),
    s = f.service;
  try {
    s.file = path.join(f.root, "not-a-dir", "state.json");
    fs.writeFileSync(path.dirname(s.file), "occupied");
    assert.throws(() => s.enqueue(["a"]), /Could not save/);
    assert.equal(s.saving, false);
    assert.equal(s.active.size, 0);
  } finally {
    f.cleanup();
  }
});
test("real subprocess drains both pipes and preserves split Unicode", async () => {
  const r = await runTool(process.execPath, [
    "-e",
    `process.stderr.write('z'.repeat(150000));let b=Buffer.from('Việt Nam');process.stdout.write(b.subarray(0,3));setTimeout(()=>{process.stdout.write(b.subarray(3));},20)`,
  ]);
  assert.equal(r.stdout, "Việt Nam");
  assert.equal(r.stderr.length, 65536);
});
test("real process errors preserve stderr and cancellation settles", async () => {
  await assert.rejects(
    runTool(process.execPath, [
      "-e",
      "console.error('specific failure');process.exit(7)",
    ]),
    /specific failure/,
  );
  const c = new AbortController();
  const p = runTool(process.execPath, ["-e", "setTimeout(()=>{},20000)"], {
    signal: c.signal,
  });
  setTimeout(() => c.abort(), 40);
  await assert.rejects(p, /Cancelled/);
});
test("large single-line metadata remains parseable without an unbounded log-line buffer", async () => {
  const r = await runTool(process.execPath, [
    "-e",
    `process.stdout.write(JSON.stringify({title:'x'.repeat(400000)}))`,
  ]);
  assert.equal(JSON.parse(r.stdout).title.length, 400000);
});
test("bounded inspection timeout stops a real stalled child", async () => {
  const start = Date.now();
  await assert.rejects(
    runTool(process.execPath, ["-e", "setTimeout(()=>{},10000)"], {
      timeout: 70,
    }),
    /timed out/,
  );
  assert.ok(Date.now() - start < 2000);
});
test("reusable presets exclude per-item names, tags and source IDs", () => {
  const f = fixture(),
    s = f.service;
  try {
    s.setOptions({
      ...s.state.options,
      customName: "One song",
      exactFormat: "137",
      titleOverride: "Only this title",
    });
    s.savePreset("My video preset");
    const o = s.state.presets[0].options;
    assert.equal(o.customName, "");
    assert.equal(o.exactFormat, "");
    assert.equal(o.titleOverride, "");
    assert.equal(o.videoTemplate, s.state.options.videoTemplate);
  } finally {
    f.cleanup();
  }
});
test("a stale result in a batch cannot leave hidden queued work", () => {
  const f = fixture(),
    s = f.service;
  try {
    assert.throws(() => s.enqueue(["a", "missing"]), /no longer/);
    assert.equal(s.state.jobs.length, 0);
    assert.equal(s.active.size, 0);
  } finally {
    f.cleanup();
  }
});
test("external Spotify queue entries validate atomically and retain independent settings", () => {
  const f = fixture();
  try {
    f.service.pump = () => {};
    const a = {
      item: {
        id: "a",
        title: "Song",
        url: "https://www.youtube.com/watch?v=a",
      },
      options: {
        ...f.service.state.options,
        kind: "audio",
        titleOverride: "Song",
        audioFormat: "original",
      },
    };
    assert.throws(() =>
      f.service.enqueueEntries([
        a,
        { ...a, options: { ...a.options, audioFolder: "" } },
      ]),
    );
    assert.equal(f.service.state.jobs.length, 0);
    assert.equal(f.service.enqueueEntries([a]), 1);
    assert.equal(f.service.enqueueEntries([a]), 0);
    assert.equal(f.service.state.jobs[0].options.kind, "audio");
    assert.equal(f.service.state.options.kind, "video");
  } finally {
    f.cleanup();
  }
});
