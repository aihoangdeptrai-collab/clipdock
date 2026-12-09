const { test } = require("node:test");
const assert = require("node:assert/strict");
const c = require("../electron/core.cjs");
const dirs = {
  videoFolder: "C:\\Users\\Test\\Videos",
  audioFolder: "C:\\Users\\Test\\Music",
};
test("uncapped original defaults never request re-encoding", () => {
  const o = c.options({}, dirs);
  const a = c.downloadArgs(
    { id: "x", title: "X", url: "https://youtube.com/watch?v=x" },
    o,
  );
  assert.equal(o.resolution, 0);
  assert.equal(o.audioFormat, "original");
  assert.equal(a[a.indexOf("-f") + 1], "bv+ba/b");
  assert.ok(!a.includes("--remux-video"));
  assert.equal(a[a.indexOf("--merge-output-format") + 1], "mkv");
  assert.ok(!a.includes("--recode-video"));
});
test("exact resolution supports portrait without a lower fallback", () => {
  let a = c.downloadArgs(
    { id: "x", title: "X", url: "https://youtube.com/watch?v=x" },
    c.options({ resolution: 2160 }, dirs),
  );
  assert.match(a[a.indexOf("-f") + 1], /height=2160/);
  assert.match(a[a.indexOf("-f") + 1], /width=2160/);
  assert.ok(!a[a.indexOf("-f") + 1].includes("<="));
});
test("Windows file names exclude devices, traversal, percent templates and trailing dots", () => {
  assert.equal(c.safeName("CON"), "_CON");
  assert.equal(c.safeName("NUL.txt"), "_NUL.txt");
  assert.ok(!c.safeName("../a:b?*<>|. ").match(/[<>:"/\\|?*]/));
  let name = c.fileName({ id: "a", title: "%(exec)s" }, c.options({}, dirs));
  assert.ok(name.includes("%%(exec)s"));
  assert.throws(() => c.options({ videoFolder: "relative" }, dirs));
});
test("search rejects non-web URLs and unbounded inputs", () => {
  assert.throws(() => c.searchArgs("file:///C:/secret", 3));
  assert.throws(() => c.searchArgs("x".repeat(2001), 3));
  assert.equal(c.searchArgs("a cat", 1000).at(-1), "ytsearch100:a cat");
});
test("source plan blocks compatibility resolution, fps and HDR loss", () => {
  const root = {
    requested_formats: [
      { vcodec: "avc1", width: 1920, height: 1080, fps: 30 },
      { acodec: "mp4a.40.2" },
    ],
    formats: [{ vcodec: "vp9", width: 3840, height: 2160, fps: 60 }],
  };
  assert.throws(() => c.plan(root, c.options({}, dirs)), /resolution/i);
  root.formats = [{ vcodec: "vp9", width: 1920, height: 1080, fps: 60 }];
  assert.throws(() => c.plan(root, c.options({}, dirs)), /frame rate/i);
  root.requested_formats[0].fps = 60;
  root.formats[0].dynamic_range = "HDR10";
  assert.throws(() => c.plan(root, c.options({}, dirs)), /HDR/);
});
test("portrait exact quality uses short edge", () => {
  const root = {
    vcodec: "vp9",
    acodec: "opus",
    width: 1080,
    height: 1920,
    fps: 60,
  };
  assert.equal(c.plan(root, c.options({ resolution: 1080 }, dirs)).width, 1080);
  assert.throws(
    () => c.plan(root, c.options({ resolution: 2160 }, dirs)),
    /2160p/,
  );
});
test("probe excludes attached cover art and reads fractional fps", () => {
  let q = c.probe({
    streams: [
      {
        codec_type: "video",
        codec_name: "mjpeg",
        disposition: { attached_pic: 1 },
      },
      {
        codec_type: "video",
        width: 3840,
        height: 2160,
        r_frame_rate: "60000/1001",
        codec_name: "vp9",
        color_transfer: "smpte2084",
      },
      { codec_type: "audio", codec_name: "opus" },
    ],
  });
  assert.equal(q.width, 3840);
  assert.ok(q.fps > 59);
  assert.equal(q.hdr, true);
});
test("saved dimensions, fps, codec, HDR and original audio cannot silently degrade", () => {
  const p = {
    width: 3840,
    height: 2160,
    fps: 60,
    videoCodec: "vp9",
    audioCodec: "opus",
    hdr: true,
  };
  const o = c.options({}, dirs);
  for (const change of [
    { width: 1920 },
    { fps: 30 },
    { videoCodec: "h264" },
    { audioCodec: "aac" },
    { hdr: false },
  ])
    assert.throws(() => c.verify({ ...p, ...change }, p, o), /Quality check/);
  assert.doesNotThrow(() => c.verify(p, p, o));
});
test("explicit audio conversion verifies requested output codec", () => {
  for (const [format, codec] of [
    ["mp3", "mp3"],
    ["m4a", "aac"],
    ["opus", "opus"],
    ["flac", "flac"],
    ["wav", "pcm"],
    ["alac", "alac"],
    ["vorbis", "vorbis"],
  ]) {
    let o = c.options({ kind: "audio", audioFormat: format }, dirs);
    assert.doesNotThrow(() =>
      c.verify({ audioCodec: codec }, { audioCodec: "opus" }, o),
    );
    assert.throws(() => c.verify({ audioCodec: "wrong" }, {}, o));
  }
});
test("metadata and options are bounded and passed as separate arguments", () => {
  assert.throws(() => c.options({ exactFormat: "137;rm" }, dirs));
  assert.throws(() => c.options({ rateLimit: "2M;bad" }, dirs));
  let o = c.options({ titleOverride: "A: $() % title" }, dirs);
  let a = c.downloadArgs(
    { id: "x", title: "X", url: "https://youtube.com/watch?v=x" },
    o,
  );
  assert.ok(a.includes("--parse-metadata"));
  assert.equal(a.at(-2), "--");
});
test("playlist context controls subfolders without treating keyword search as a playlist", () => {
  const entries = [
    { id: "a", title: "A", url: "https://youtube.com/watch?v=a" },
    { id: "b", title: "B", url: "https://youtube.com/watch?v=b" },
  ];
  const found = c.items({
    extractor_key: "YoutubeSearch",
    title: "Search results",
    entries,
  });
  assert.equal(found[0].playlistTitle, undefined);
  const playlist = c.items({
    extractor_key: "YoutubeTab",
    title: "An album",
    entries,
  });
  assert.equal(playlist[1].playlistTitle, "An album");
  assert.equal(playlist[1].playlistIndex, 2);
  assert.ok(
    c.fileName(playlist[1], c.options({}, dirs)).startsWith("An album/"),
  );
  const unique = c.items({
    entries: [
      entries[0],
      entries[0],
      { id: "bad", title: "Bad", url: "file:///secret" },
    ],
  });
  assert.equal(unique.length, 1);
});
