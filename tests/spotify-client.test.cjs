const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Spotify } = require("../electron/spotify.cjs");
function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clipdock-spotify-"));
  const storage = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (t) => Buffer.from(t),
    decryptStringAsync: async (b) => b.toString(),
  };
  const app = new Spotify({
    directory,
    storage,
    open: async () => {},
    service: { state: { options: {} }, enqueueEntries: (x) => x },
    changed: () => {},
  });
  return {
    app,
    directory,
    cleanup: () => {
      app.shutdown();
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}
test("expired OAuth access refreshes once and persists rotated refresh token before API use", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.token = { access: "expired", refresh: "old", expires: 0 };
    const calls = [];
    a.response = async (url, opts) => {
      calls.push(url);
      if (url.includes("/api/token"))
        return {
          status: 200,
          body: {
            access_token: "fresh",
            refresh_token: "rotated",
            expires_in: 3600,
          },
        };
      assert.equal(
        JSON.parse(fs.readFileSync(a.tokenFile)).token.refresh,
        "rotated",
      );
      assert.equal(opts.headers.Authorization, "Bearer fresh");
      return { status: 200, body: { items: [], next: null } };
    };
    await a.playlists();
    assert.equal(calls.length, 2);
    assert.equal(a.token.refresh, "rotated");
  } finally {
    f.cleanup();
  }
});
test("unsafe provider pagination fails without returning a partial library or forwarding credentials", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.token = {
      access: "test",
      refresh: "test",
      expires: Date.now() + 3600000,
    };
    let n = 0;
    a.response = async () => {
      n++;
      return {
        status: 200,
        body: { items: [], next: "https://evil.test/v1/me/playlists" },
      };
    };
    await assert.rejects(a.playlists(), /pagination/);
    assert.equal(n, 1);
    assert.deepEqual(a.state.playlists, []);
  } finally {
    f.cleanup();
  }
});
test("secure storage unavailable never creates a plaintext credential file", async () => {
  const f = fixture();
  try {
    f.app.storage.isAsyncEncryptionAvailable = async () => false;
    await assert.rejects(f.app.saveToken({ access: "secret" }), /Secure/);
    assert.equal(fs.existsSync(f.app.tokenFile), false);
  } finally {
    f.cleanup();
  }
});
test("disconnect during credential encryption cannot resurrect sign-in", async () => {
  const f = fixture();
  try {
    let release;
    f.app.storage.encryptStringAsync = () => new Promise((r) => (release = r));
    const saving = f.app.saveToken({ access: "secret" });
    await new Promise((r) => setImmediate(r));
    await f.app.disconnect();
    release(Buffer.from("encrypted"));
    await assert.rejects(saving, /cancelled/);
    assert.equal(fs.existsSync(f.app.tokenFile), false);
    assert.equal(f.app.token, null);
  } finally {
    f.cleanup();
  }
});
test("snapshots never expose tokens, and reviewed queue carries only chosen sources", () => {
  const f = fixture();
  try {
    const a = f.app;
    a.token = { access: "secret", refresh: "secret" };
    a.state.tracks = [
      {
        id: "0VjIjW4GlUZAMYd2vXMi3b",
        index: 1,
        title: "Song",
        artist: "Artist",
        album: "Album",
      },
    ];
    a.select([1]);
    assert.throws(() => a.enqueue("original"), /approved/);
    a.state.matches[1] = [
      {
        item: {
          id: "a",
          title: "Source",
          url: "https://www.youtube.com/watch?v=a",
        },
      },
    ];
    a.approve(1, "a");
    assert.equal(a.enqueue("original")[0].options.titleOverride, "Song");
    assert.equal(JSON.stringify(a.snapshot()).includes("secret"), false);
  } finally {
    f.cleanup();
  }
});

test("batch lookup searches only selected songs without candidates and preserves approvals", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = Array.from({ length: 4 }, (_, i) => ({ index: i + 1, title: `Song ${i + 1}`, artist: "Artist", duration: 120 }));
    a.state.selected = [1, 2, 3];
    a.state.approved = { 1: "approved-source" };
    a.state.matches = { 1: [{ item: { id: "approved-source" } }] };
    const calls = [];
    a.service.engine = async (args) => {
      calls.push(args.at(-1));
      if (args.at(-1).includes("Song 2")) throw Error("Unavailable");
      return { stdout: JSON.stringify({ entries: [{ id: "source3", title: "Song 3", uploader: "Artist", duration: 120, url: "https://www.youtube.com/watch?v=source3" }] }) };
    };
    await a.matchSelected();
    assert.equal(calls.length, 2);
    assert.match(calls[0], /Song 2/);
    assert.deepEqual(a.state.matches[2], []);
    assert.equal(a.state.matches[3][0].item.id, "source3");
    assert.deepEqual(a.state.approved, { 1: "approved-source" });
    assert.equal(a.state.sourceBatch, null);
    assert.equal(a.state.busy, false);
  } finally {
    f.cleanup();
  }
});

test("stopping a batch retains finished results and cancels the active source lookup", async () => {
  const f = fixture();
  try {
    const a = f.app;
    a.state.tracks = [1, 2, 3].map(index => ({ index, title: `Song ${index}`, artist: "Artist", duration: 120 }));
    a.state.selected = [1, 2, 3];
    let started;
    const entered = new Promise(resolve => { started = resolve; });
    let calls = 0;
    a.service.engine = async (_args, { signal }) => {
      calls++;
      if (calls === 1) return { stdout: JSON.stringify({ entries: [] }) };
      started();
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error("Cancelled")), { once: true }));
    };
    const running = a.matchSelected();
    await entered;
    a.cancelSourceBatch();
    await running;
    assert.equal(calls, 2);
    assert.deepEqual(a.state.matches, { 1: [] });
    assert.equal(a.state.sourceBatch, null);
    assert.match(a.state.status, /Search stopped/);
  } finally {
    f.cleanup();
  }
});
