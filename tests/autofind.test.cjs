// ClipDock 6.1: automatic source finding through YouTube Music.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const core = require("../electron/core.cjs");
const s = require("../electron/spotify-core.cjs");
const { Spotify } = require("../electron/spotify.cjs");

const track = (o = {}) => ({ index: 1, title: "Bohemian Rhapsody", artist: "Queen", album: "A Night At The Opera", duration: 354.3, ...o });
const song = (o = {}) => ({ id: "BSTsnWoslP4", title: "Bohemian Rhapsody", artist: "Queen", artists: ["Queen"], album: "A Night At The Opera", duration: 354, uploader: "Queen Official", url: "https://www.youtube.com/watch?v=BSTsnWoslP4", ...o });
const ID = (n) => ("vid" + String(n).padStart(8, "0")).slice(0, 11);

test("musicSearchArgs: fixed origin and path, only the query is user data", () => {
  const a = core.musicSearchArgs({ artist: "Øneheart", title: "Snowfall" });
  const url = a.at(-1);
  assert.equal(a.at(-2), "--");
  assert.ok(url.startsWith("https://music.youtube.com/search?q=") && url.endsWith("#songs"));
  assert.equal(new URL(url).searchParams.get("q"), "Øneheart Snowfall");
  assert.ok(url.includes(encodeURIComponent("Øneheart Snowfall")) && !url.includes(" "));
  for (const f of ["--dump-single-json", "--skip-download", "--playlist-end"]) assert.ok(a.includes(f));
  assert.equal(a[a.indexOf("--playlist-end") + 1], "3");
  assert.equal(a[a.indexOf("--extractor-args") + 1], "youtube:skip=hls,dash,translated_subs");
  assert.ok(!a.includes("--flat-playlist"), "the full shape carries artist and duration");
  // hostile text stays inside q: no second parameter, host change or fragment change
  const t = core.musicSearchArgs({ artist: "a&evil=1#x", title: "/../..@evil.test? \\ \"quote\"" }).at(-1);
  const u = new URL(t);
  assert.equal(u.origin, "https://music.youtube.com");
  assert.equal(u.pathname, "/search");
  assert.equal(u.hash, "#songs");
  assert.deepEqual([...u.searchParams.keys()], ["q"]);
  assert.equal(core.musicSearchArgs({ artist: "A", title: "B" }, 99)[core.musicSearchArgs({ artist: "A", title: "B" }, 99).indexOf("--playlist-end") + 1], "10");
  assert.throws(() => core.musicSearchArgs({ artist: " ", title: "" }));
  assert.throws(() => core.musicSearchArgs({ artist: "x".repeat(700), title: "y" }));
});

test("normaliser: diacritics, feat. parts and noise words", () => {
  assert.equal(s.fold("Øneheart Sơn Tùng Đức Łódź Straße"), "oneheart son tung duc lodz strasse");
  assert.deepEqual([...s.cleanTitle("Hello (feat. Adele) - 2011 Remaster [Official Audio]").tokens], ["hello"]);
  assert.deepEqual(s.cleanTitle("Hello (feat. Adele)").feats, ["adele"]);
  assert.deepEqual([...s.cleanTitle("Song - Topic").tokens], ["song"]);
  assert.deepEqual([...s.cleanTitle("Song - Remastered 2011").tokens], ["song"]);
  assert.deepEqual([...s.cleanTitle("Song (Live at Wembley)").tokens].sort(), ["at", "live", "song", "wembley"]);
  assert.deepEqual([...s.cleanTitle("Don't Stop Me Now (Official Video)").tokens], ["dont", "stop", "me", "now"]);
  assert.deepEqual(s.artistSets("Sơn Tùng M-TP").map((x) => [...x]), [["son", "tung", "m", "tp"]]);
  assert.deepEqual(s.artistSets("A, B feat. C & D x E").map((x) => [...x]), [["a"], ["b"], ["c"], ["d"], ["e"]]);
  assert.deepEqual(s.artistSets(["Queen", "David Bowie"]).length, 2);
});

test("confidence: an exact YouTube Music match is approved on its own", () => {
  const ranked = s.rankCandidates(track(), [song(), song({ id: "r4BYQMyPqR8", artist: "Sungha Jung", artists: ["Sungha Jung"], album: "Covers", duration: 367, url: "https://www.youtube.com/watch?v=r4BYQMyPqR8" })]);
  assert.equal(ranked[0].item.id, "BSTsnWoslP4");
  assert.ok(ranked[0].confidence >= 0.95, String(ranked[0].confidence));
  assert.ok(ranked[0].reasons.includes("Same artist") && ranked[0].reasons.some((r) => /Duration ±\d s/.test(r)) && ranked[0].reasons.includes("Same album"));
  assert.equal(ranked[0].source, "YouTube Music");
  assert.equal(s.autoApproval(ranked), "BSTsnWoslP4");
  assert.ok(ranked[1].confidence < ranked[0].confidence - 0.15);
});
test("confidence: a Topic upload with a noisy title and a remaster still matches", () => {
  const t = track({ title: "Snowfall - Remastered", artist: "Øneheart, reidenshi", album: "Snowfall", duration: 120 });
  const c = song({ id: "AAAAAAAAAAA", title: "Snowfall", artist: "Oneheart", artists: ["Oneheart", "Reidenshi"], album: "Snowfall", duration: 121, url: "https://music.youtube.com/watch?v=AAAAAAAAAAA" });
  const [top] = s.rankCandidates(t, s.normalizeEntries([c]));
  assert.ok(top.flags.artist && top.flags.title, JSON.stringify(top.reasons));
  assert.equal(s.autoApproval([top]), "AAAAAAAAAAA");
});
test("confidence: a live version needs review, unless the Spotify title is live too", () => {
  const live = song({ id: "LIVEAAAAAAA", title: "Bohemian Rhapsody (Live at Wembley)", album: "Live Magic", duration: 354, url: "https://www.youtube.com/watch?v=LIVEAAAAAAA" });
  const r = s.rankCandidates(track(), [live]);
  assert.ok(r[0].reasons.includes("Live version"));
  assert.equal(s.autoApproval(r), null);
  const own = s.rankCandidates(track({ title: "Bohemian Rhapsody (Live at Wembley)", album: "Live Magic" }), [live]);
  assert.ok(!own[0].reasons.includes("Live version"));
  assert.equal(s.autoApproval(own), "LIVEAAAAAAA");
});
test("confidence: each variant word is a penalty unless the Spotify song has it", () => {
  for (const [word, label] of [["Remix", "Remix"], ["Cover", "Cover"], ["Sped Up", "Sped up"], ["Slowed", "Slowed"], ["8D Audio", "8D audio"], ["Karaoke Version", "Karaoke"], ["Instrumental", "Instrumental"]]) {
    const r = s.rankCandidates(track(), [song({ title: `Bohemian Rhapsody (${word})` })]);
    assert.ok(r[0].reasons.includes(label), word + " " + r[0].reasons);
    assert.equal(s.autoApproval(r), null, word);
  }
});
test("confidence: 5 s off is a review, 3 s is fine", () => {
  assert.equal(s.autoApproval(s.rankCandidates(track(), [song({ duration: 359 })])), null);
  const near = s.rankCandidates(track(), [song({ duration: 351.5 })]);
  assert.equal(s.autoApproval(near), "BSTsnWoslP4");
  assert.ok(near[0].reasons.some((x) => /Duration ±3 s/.test(x)));
  assert.equal(s.autoApproval(s.rankCandidates(track(), [song({ duration: undefined })])), null, "no duration, no auto");
  assert.ok(s.rankCandidates(track(), [song({ duration: 359 })])[0].reasons.some((x) => /Duration differs by 0:05/.test(x)));
});
test("confidence: a near tie goes to review", () => {
  const twin = song({ id: "TWINAAAAAAA", album: "Greatest Hits", duration: 355, url: "https://www.youtube.com/watch?v=TWINAAAAAAA" });
  const r = s.rankCandidates(track(), [song(), twin]);
  assert.ok(r[0].confidence - r[1].confidence < s.AUTO_GAP, r.map((x) => x.confidence).join());
  assert.equal(s.autoApproval(r), null);
});
test("confidence: a different artist with the same title is not approved", () => {
  const r = s.rankCandidates(track(), [song({ artist: "Sungha Jung", artists: ["Sungha Jung"], uploader: "Sungha Jung" })]);
  assert.ok(r[0].reasons.includes("Different artist"));
  assert.equal(s.autoApproval(r), null);
});
test("confidence: a fallback YouTube result is never auto-approved", () => {
  const exact = song({ uploader: "Queen - Topic" });
  const r = s.rankCandidates(track(), [exact], "YouTube");
  assert.equal(r[0].source, "YouTube");
  assert.ok(r[0].confidence > 0.8);
  assert.equal(s.autoApproval(r), null);
  assert.equal(s.autoApproval([]), null);
  // "Artist - Title" style titles still read as the same song
  const f = s.rankCandidates(track(), [{ id: "FALLBACKAAA", title: "Queen - Bohemian Rhapsody (Official Video Remastered)", uploader: "Queen Official", duration: 355, url: "https://www.youtube.com/watch?v=FALLBACKAAA" }], "YouTube");
  assert.ok(f[0].flags.artist && f[0].flags.title, JSON.stringify(f[0].reasons));
});
test("entry parsing: full and flat shapes, watch URL normalisation, duplicates", () => {
  const full = core.items({
    extractor_key: "YoutubeMusicSearchURL",
    webpage_url: "https://music.youtube.com/search?q=x#songs",
    entries: [
      { id: "BSTsnWoslP4", title: "Bohemian Rhapsody", artist: "Queen", artists: ["Queen"], album: "A Night At The Opera", duration: 354, webpage_url: "https://music.youtube.com/watch?v=BSTsnWoslP4", uploader: "Queen Official" },
      { id: "BSTsnWoslP4", title: "dup", webpage_url: "https://www.youtube.com/watch?v=BSTsnWoslP4" },
    ],
  });
  assert.equal(full[0].artist, "Queen");
  assert.deepEqual(full[0].artists, ["Queen"]);
  assert.equal(full[0].album, "A Night At The Opera");
  assert.equal(full[0].duration, 354);
  const n = s.normalizeEntries(full);
  assert.equal(n.length, 1);
  assert.equal(n[0].url, "https://www.youtube.com/watch?v=BSTsnWoslP4");
  assert.equal(n[0].id, "BSTsnWoslP4");
  const flat = core.items({ _type: "playlist", extractor_key: "YoutubeMusicSearchURL", entries: [{ _type: "url", id: "BSTsnWoslP4", title: "Bohemian Rhapsody", url: "https://music.youtube.com/watch?v=BSTsnWoslP4", ie_key: "Youtube" }] });
  assert.equal(flat[0].artist, undefined);
  assert.equal(flat[0].duration, undefined);
  assert.equal(s.normalizeEntries(flat)[0].url, "https://www.youtube.com/watch?v=BSTsnWoslP4");
  assert.equal(s.autoApproval(s.rankCandidates(track(), s.normalizeEntries(flat))), null, "a flat entry has no duration, so it can never auto-approve");
  assert.equal(s.watchURL({ url: "https://youtu.be/BSTsnWoslP4" }), "https://www.youtube.com/watch?v=BSTsnWoslP4");
  assert.equal(s.watchURL({ id: "x", url: "https://evil.test/watch?v=BSTsnWoslP4" }), null);
  assert.equal(s.watchURL({ id: "short", url: "https://music.youtube.com/watch?v=bad" }), null);
});
test("summary text", () => {
  assert.equal(s.autoSummary({ found: 38, approved: 31, review: 7, none: 2 }), "38 found · 31 auto-approved · 7 need review · 2 no match");
  assert.match(s.autoSummary({ found: 1, approved: 0, review: 1, none: 0, stopped: true }), /^Search stopped\. 1 found/);
});

/* ---------- the batch ---------- */
function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clipdock-autofind-"));
  const storage = { isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async (t) => Buffer.from(t), decryptStringAsync: async (b) => b.toString() };
  const app = new Spotify({ directory, storage, open: async () => {}, service: { state: { options: {} }, enqueueEntries: (x) => x }, changed: () => {} });
  app.pause = async () => {};
  return { app, cleanup: () => (app.shutdown(), fs.rmSync(directory, { recursive: true, force: true })) };
}
const musicReply = (t, over = {}) => ({ stdout: JSON.stringify({ extractor_key: "YoutubeMusicSearchURL", entries: [{ id: ID(t.index), title: t.title, artist: t.artist, artists: [t.artist], album: t.album, duration: t.duration, webpage_url: "https://music.youtube.com/watch?v=" + ID(t.index), ...over }] }) });
const tracksOf = (n) => Array.from({ length: n }, (_, i) => ({ index: i + 1, id: "t" + i, title: "Song " + (i + 1), artist: "Artist", album: "Album", duration: 200 + i }));

test("autoFindSelected: approves exact matches, keeps the rest for review, tallies the result", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = tracksOf(5);
    a.state.selected = [1, 2, 3, 4, 5];
    a.state.approved = { 5: "already" };
    a.state.matches = { 5: [{ item: { id: "already" } }] };
    const queries = [];
    a.service.engine = async (args) => {
      const url = args.at(-1);
      queries.push(url);
      const t = a.state.tracks.find((x) => decodeURIComponent(url).includes(x.title + "") && !url.startsWith("ytsearch")) || null;
      if (!t) throw Error("unexpected " + url);
      if (t.index === 2) return musicReply(t, { duration: t.duration + 9 }); // too far off
      if (t.index === 3) return { stdout: JSON.stringify({ entries: [] }) }; // YouTube Music finds nothing, fallback below
      if (t.index === 4) return musicReply(t, { title: t.title + " (Live)" });
      return musicReply(t);
    };
    // song 3: the music search is empty, then the plain YouTube search answers too
    const base = a.service.engine;
    a.service.engine = async (args) => {
      if (args.at(-1).startsWith("ytsearch")) return { stdout: JSON.stringify({ entries: [{ id: ID(3), title: "Artist - Song 3", uploader: "Artist - Topic", duration: 202, url: "https://www.youtube.com/watch?v=" + ID(3) }] }) };
      return base(args);
    };
    await a.autoFindSelected();
    assert.deepEqual(a.state.approved, { 1: ID(1), 5: "already" }, JSON.stringify(a.state.approved));
    assert.deepEqual(a.state.auto, { 1: true });
    assert.equal(a.state.matches[1][0].source, "YouTube Music");
    assert.equal(a.state.matches[3][0].source, "YouTube", "the fallback is tagged");
    assert.ok(a.state.matches[2].length && !a.state.approved[2]);
    assert.ok(a.state.matches[4][0].reasons.includes("Live version"));
    assert.equal(queries.filter((q) => q.startsWith("https://music.youtube.com/search?q=")).length, 4, "approved song 5 is not searched");
    assert.equal(a.state.sourceBatch, null);
    assert.equal(a.state.busy, false);
    assert.equal(a.state.status, "4 found · 1 auto-approved · 3 need review · 0 no match");
    // a second pass skips songs that were already searched
    const before = queries.length;
    await a.autoFindSelected();
    assert.equal(queries.length, before);
  } finally {
    f.cleanup();
  }
});
test("autoFindSelected reuses a reviewed lookup and shares duplicate in-flight searches", async () => {
  const f = fixture();
  try {
    const a = f.app;
    const [first, second] = tracksOf(2);
    a.state.tracks = [first, second, { ...second, index: 3 }];
    a.state.selected = [1, 2, 3];
    let calls = 0;
    a.service.engine = async (args) => {
      calls++;
      const query = new URL(args.at(-1)).searchParams.get("q");
      return musicReply(query.endsWith(first.title) ? first : second);
    };

    await a.match(1);
    await a.autoFindSelected();
    assert.equal(calls, 2);
    assert.deepEqual(a.state.approved, { 1: ID(1), 2: ID(2), 3: ID(2) });
  } finally {
    f.cleanup();
  }
});

test("autoFindSelected: empty results and failed lookups are reported separately", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = tracksOf(3);
    a.state.selected = [1, 2, 3];
    a.service.engine = async (args) => {
      const url = decodeURIComponent(args.at(-1));
      if (url.includes("Song 1")) return musicReply(a.state.tracks[0]);
      if (url.includes("Song 2")) return { stdout: JSON.stringify({ entries: [] }) };
      throw Error("Network is unreachable");
    };
    await a.autoFindSelected();
    assert.deepEqual(a.state.matches[2], []);
    assert.deepEqual(a.state.matches[3], []);
    assert.equal(a.state.status, "1 found · 1 auto-approved · 0 need review · 1 no match · 1 lookup failed (retry available)");
  } finally {
    f.cleanup();
  }
});
test("autoFindSelected: runs four searches at a time, and Stop keeps what finished", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = tracksOf(6);
    a.state.selected = [1, 2, 3, 4, 5, 6];
    let live = 0, peak = 0, calls = 0, gate;
    const reached = new Promise((r) => (gate = r));
    a.service.engine = async (args, { signal }) => {
      calls++;
      live++;
      peak = Math.max(peak, live);
      const n = calls;
      try {
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, 5);
          signal.addEventListener("abort", () => (clearTimeout(t), reject(Error("Cancelled"))), { once: true });
          if (n >= 5) gate();
        });
        const idx = Number(/Song (\d)/.exec(decodeURIComponent(args.at(-1)))[1]);
        return musicReply(a.state.tracks[idx - 1]);
      } finally {
        live--;
      }
    };
    const running = a.autoFindSelected();
    await reached;
    assert.ok(a.state.sourceBatch?.mode === "auto" && a.state.sourceBatch.total === 6 && a.state.sourceBatch.active.length <= 4);
    a.cancelSourceBatch();
    await running;
    assert.equal(peak, 4);
    assert.ok(Object.keys(a.state.approved).length >= 1 && Object.keys(a.state.approved).length < 6);
    assert.match(a.state.status, /^Search stopped\. /);
    assert.equal(a.state.sourceBatch, null);
    assert.equal(a.state.busy, false);
  } finally {
    f.cleanup();
  }
});
test("autoFindSelected: a rate limit waits once, then stops without losing finished songs", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = tracksOf(4);
    a.state.selected = [1, 2, 3, 4];
    const waits = [];
    a.pause = async (ms) => void waits.push(ms);
    let hits = 0;
    a.service.engine = async (args) => {
      const idx = Number(/Song (\d)/.exec(decodeURIComponent(args.at(-1)))[1]);
      if (idx === 1) return musicReply(a.state.tracks[0]);
      hits++;
      throw Error("HTTP Error 429: Too Many Requests");
    };
    await a.autoFindSelected();
    assert.deepEqual(waits, [core.retryPlan("RATE_LIMIT").delayMs]);
    assert.ok(hits >= 2);
    assert.deepEqual(a.state.approved, { 1: ID(1) });
    assert.equal(a.state.matches[3], undefined, "unsearched songs stay unsearched so they can be retried");
    assert.match(a.state.status, /limiting searches/);
    assert.equal(a.state.busy, false);
  } finally {
    f.cleanup();
  }
});
test("a hand approval clears the auto flag; a new search forgets it", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = tracksOf(1);
    a.state.selected = [1];
    a.service.engine = async () => musicReply(a.state.tracks[0]);
    await a.autoFindSelected();
    assert.equal(a.state.auto[1], true);
    a.approve(1, ID(1));
    assert.equal(a.state.auto[1], undefined);
    a.state.auto[1] = true;
    await a.match(1);
    assert.equal(a.state.auto[1], undefined);
    assert.equal(a.state.approved[1], undefined);
  } finally {
    f.cleanup();
  }
});
test("candidates: music: false keeps the 6.0 plain search, the default tries YouTube Music first", async () => {
  const f = fixture();
  try {
    const a = f.app, seen = [];
    a.service.engine = async (args) => (seen.push(args.at(-1)), { stdout: JSON.stringify({ entries: [{ id: "legacy", title: "Song", uploader: "Artist", duration: 120, url: "https://www.youtube.com/watch?v=legacy" }] }) });
    await a.candidates({ title: "Song", artist: "Artist", duration: 120 }, undefined, { music: false });
    assert.match(seen[0], /^ytsearch5:/);
    seen.length = 0;
    await a.candidates({ title: "Song", artist: "Artist", duration: 120 });
    assert.match(seen[0], /^https:\/\/music\.youtube\.com\/search\?q=/);
    assert.equal(seen.length, 2, "entries without a valid id are dropped, so the plain search follows");
    assert.match(seen[1], /^ytsearch5:/);
  } finally {
    f.cleanup();
  }
});

test("fast lookup verifies the one plausible title without opening unrelated results", async () => {
  const f = fixture();
  try {
    const target = track();
    const calls = [];
    f.app.service.engine = async (args) => {
      calls.push(args.at(-1));
      if (args.includes("--flat-playlist")) {
        return { stdout: JSON.stringify({ entries: [
          { id: song().id, title: target.title },
          { id: "AAAAAAAAAAA", title: "Killer Queen" },
          { id: "BBBBBBBBBBB", title: "Radio Ga Ga" },
        ] }) };
      }
      assert.equal(args.at(-1), song().url);
      return { stdout: JSON.stringify(song()) };
    };
    assert.equal(s.autoApproval(await f.app.candidates(target, undefined, { fast: true })), song().id);
    assert.equal(calls.length, 2);
  } finally {
    f.cleanup();
  }
});

test("a weak YouTube Music result still triggers a YouTube fallback for review", async () => {
  const f = fixture();
  try {
    const target = track();
    const official = song({ id: "OFFICIAL123", url: "https://www.youtube.com/watch?v=OFFICIAL123" });
    f.app.service.engine = async (args) => ({
      stdout: JSON.stringify({ entries: args.at(-1).startsWith("ytsearch")
        ? [official]
        : [song({ title: target.title + " (Live)", album: "Live Magic" })] }),
    });
    const ranked = await f.app.candidates(target, undefined, { fast: true });
    assert.equal(ranked[0].item.id, official.id);
    assert.equal(ranked[0].source, "YouTube");
    assert.equal(s.autoApproval(ranked), null);
  } finally {
    f.cleanup();
  }
});

test("catalog retries with release metadata and skips yt-dlp for a strong match", async () => {
  const f = fixture();
  try {
    const queries = [];
    f.app.searchMusicCatalog = async (query) => {
      queries.push(query);
      return queries.length === 1 ? [] : [song()];
    };
    f.app.service.engine = async () => { throw Error("yt-dlp should not run"); };
    const ranked = await f.app.candidates(track(), undefined, { fast: true });
    assert.equal(s.autoApproval(ranked), song().id);
    assert.deepEqual(queries, [
      "Queen Bohemian Rhapsody",
      "Bohemian Rhapsody Queen A Night At The Opera",
    ]);
  } finally {
    f.cleanup();
  }
});

test("recording recovery uses the Spotify ISRC and returns linked sources for review", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = [track({ isrc: "GBABC1234567" })];
    a.findRecording = async (isrc) => {
      assert.equal(isrc, "GBABC1234567");
      return [{
        title: "Bohemian Rhapsody",
        length: 354000,
        relations: [
          { url: { resource: song().url } },
          { url: { resource: "https://www.qobuz.com/us-en/album/example" } },
          { url: { resource: "https://bandcamp.com.example.org/" } },
        ],
      }];
    };
    a.service.engine = async (args) => {
      assert.equal(args.at(-1), song().url);
      return { stdout: JSON.stringify(song()) };
    };
    await a.match(1, { deep: true });
    assert.equal(a.state.matches[1][0].item.id, song().id);
    assert.equal(a.state.approved[1], undefined);
    assert.deepEqual(a.state.tracks[0].recordingSources.map(({ label }) => label), ["Qobuz"]);
    await assert.rejects(a.match(1, { url: "https://youtube.com.example.org/watch?v=BSTsnWoslP4" }), /YouTube/);
    await a.match(1, { url: "https://youtu.be/BSTsnWoslP4?t=10" });
    assert.equal(a.state.matches[1].length, 1);
    assert.equal(a.state.approved[1], undefined);
  } finally {
    f.cleanup();
  }
});

test("downloadPlaylist finds and queues more than 100 songs into the playlist folder", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.playlistTitle = "Evening / Records";
    a.state.tracks = [...tracksOf(135), { ...tracksOf(1)[0], index: 136, unavailable: true }];
    a.service.state.options = { playlistFolder: false, audioFolder: "C:\\Music", audioTemplate: "{title}" };
    a.searchMusicCatalog = async (query) => {
      const index = Number(query.split(" ").at(-1));
      const t = a.state.tracks[index - 1];
      return [song({ id: ID(index), title: t.title, artist: t.artist, artists: [t.artist], album: t.album, duration: t.duration, url: "https://www.youtube.com/watch?v=" + ID(index) })];
    };
    const entries = [];
    a.service.enqueueEntries = (jobs, limit) => {
      assert.ok(limit >= jobs.length);
      entries.push(...jobs);
      return jobs.length;
    };
    assert.deepEqual(await a.downloadPlaylist("original"), { added: 135, total: 135 });
    assert.equal(entries.length, 135);
    assert.equal(entries[0].options.audioFolder, "C:\\Music");
    assert.equal(entries[0].options.audioFormat, "original");
    assert.ok(core.fileName(entries[0].item, entries[0].options).startsWith("Evening _ Records/"));
  } finally {
    f.cleanup();
  }
});

test("downloadPlaylist waits for review when one recording is unresolved", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = tracksOf(2);
    a.service.engine = async (args) => args.at(-1).includes("Song%201") ?
      musicReply(a.state.tracks[0]) : { stdout: JSON.stringify({ entries: [] }) };
    a.service.enqueueEntries = () => { throw Error("Unreviewed songs must not enter the queue"); };
    assert.equal(await a.downloadPlaylist("original"), null);
    assert.deepEqual(a.state.selected, [1, 2]);
    assert.equal(a.state.approved[1], ID(1));
    assert.equal(a.state.approved[2], undefined);
  } finally {
    f.cleanup();
  }
});
