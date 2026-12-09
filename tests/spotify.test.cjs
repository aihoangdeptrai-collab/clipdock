const { test } = require("node:test");
const assert = require("node:assert/strict");
const s = require("../electron/spotify-core.cjs");
const id = "0VjIjW4GlUZAMYd2vXMi3b";
test("PKCE uses S256 without client secret; callback rejects a forged state", () => {
  const u = new URL(
    s.authorization("20861db79d7949fabfd366e6ae48344c", "verifier", "state"),
  );
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.has("client_secret"), false);
  assert.equal(s.callback("/callback?state=state&code=okay", "state"), "okay");
  assert.throws(() => s.callback("/callback?state=forged&code=x", "state"));
  assert.throws(() =>
    s.callback("/callback?state=state&state=state&code=x", "state"),
  );
});
test("pagination cannot send access tokens to another origin", () => {
  assert.equal(
    s.apiURL("https://api.spotify.com/v1/me/tracks").hostname,
    "api.spotify.com",
  );
  for (const u of [
    "https://evil.test/v1/me",
    "https://api.spotify.com@evil.test/v1/me",
    "http://api.spotify.com/v1/me",
  ])
    assert.throws(() => s.apiURL(u));
});
test("new and legacy track entries retain album art and skip unavailable tracks", () => {
  const track = {
    id,
    type: "track",
    name: "Song",
    duration_ms: 123000,
    artists: [{ name: "Artist" }],
    album: {
      name: "Album",
      images: [{ url: "https://i.scdn.co/image/test", width: 300 }],
    },
  };
  const p = s.trackPage({
    offset: 50,
    items: [
      { item: track },
      { track },
      { item: null },
      { item: { ...track, is_local: true } },
    ],
  });
  assert.equal(p.tracks.length, 2);
  assert.equal(p.skipped, 2);
  assert.equal(p.tracks[0].index, 51);
  assert.equal(p.tracks[0].duration, 123);
  assert.equal(p.tracks[0].artwork, "https://i.scdn.co/image/test");
});
test("ranking warns about alternate versions and duration mismatches", () => {
  const ranked = s.rank({ title: "Song", artist: "Artist", duration: 120 }, [
    {
      id: "cover",
      title: "Song cover live",
      uploader: "Artist",
      duration: 180,
    },
    { id: "official", title: "Song", uploader: "Artist", duration: 120 },
  ]);
  assert.equal(ranked[0].item.id, "official");
  assert.ok(ranked[1].warnings.length);
});
test("Canvas validates IDs and only accepts Spotify MP4 assets", () => {
  assert.equal(s.canvasBody(id).variables.trackUri, "spotify:track:" + id);
  assert.throws(() => s.canvasBody("bad"));
  assert.equal(s.canvasURL({ data: { trackUnion: { canvas: null } } }), null);
  assert.equal(
    s.canvasURL({
      data: { trackUnion: { canvas: { url: "https://canvaz.scdn.co/a.mp4" } } },
    }),
    "https://canvaz.scdn.co/a.mp4",
  );
  assert.throws(() =>
    s.canvasURL({
      data: { trackUnion: { canvas: { url: "https://evil.test/a.mp4" } } },
    }),
  );
  assert.throws(() => s.canvasURL({ errors: [{ message: "bad" }] }));
});
test("Spotify queue strips stale trims and tags each song without changing audio preservation", () => {
  const q = s.queueEntry(
    {
      track: { id, title: "Song", artist: "Artist", album: "Album", index: 2 },
      item: {
        id: "video",
        url: "https://www.youtube.com/watch?v=abc",
        title: "Source",
      },
    },
    "Playlist",
    {
      kind: "video",
      exactFormat: "x",
      customName: "old",
      trimStart: "10",
      trimEnd: "20",
      sponsorBlock: true,
    },
    "original",
  );
  assert.equal(q.options.kind, "audio");
  assert.equal(q.options.audioFormat, "original");
  assert.equal(q.options.exactFormat, "");
  assert.equal(q.options.trimStart, "");
  assert.equal(q.options.sponsorBlock, false);
  assert.equal(q.item.playlistTitle, "Playlist");
  assert.equal(q.options.titleOverride, "Song");
});

test("artwork tolerates null or malformed Spotify images", () => {
  const s = require("../electron/spotify-core.cjs");
  assert.equal(s.artwork(null), null);
  assert.equal(s.artwork(undefined), null);
  assert.equal(s.artwork([null, { url: null }]), null);
});
