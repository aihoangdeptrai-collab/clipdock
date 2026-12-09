const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const w = require("../electron/winfs.cjs");
const c = require("../electron/core.cjs");
const SHOT =
  "ERROR: [WinError 5] Access is denied: 'C:\\\\Users\\\\Test\\\\Videos\\\\.clipdock-staging\\\\X [abc].temp.mkv' -> 'C:\\\\Users\\\\Test\\\\Videos\\\\.clipdock-staging\\\\X [abc].mkv'";
const dirs = {
  videoFolder: "C:\\Users\\Test\\Videos",
  audioFolder: "C:\\Users\\Test\\Music",
};
const item = { id: "x", title: "X", url: "https://youtube.com/watch?v=x" };
function temp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "clipdock-win-"));
  fs.mkdirSync(path.join(root, w.STAGING));
  return root;
}
test("rename error regex parses doubled backslashes", () => {
  const p = w.parseRenameError(SHOT);
  assert.equal(p.code, 5);
  assert.equal(
    p.src,
    "C:\\Users\\Test\\Videos\\.clipdock-staging\\X [abc].temp.mkv",
  );
  assert.equal(
    p.dst,
    "C:\\Users\\Test\\Videos\\.clipdock-staging\\X [abc].mkv",
  );
  assert.equal(w.parseRenameError("ERROR: something else"), null);
});
test("renameWithRetry recovers after two EPERM failures and moves out of staging", async () => {
  const root = temp(),
    src = path.join(root, w.STAGING, "X.temp.mkv"),
    dst = path.join(root, w.STAGING, "X.mkv");
  fs.writeFileSync(src, "media");
  let fails = 2,
    slept = [];
  const fake = {
    ...fs,
    renameSync(a, b) {
      if (a === src && fails-- > 0)
        throw Object.assign(Error("locked"), { code: "EPERM" });
      return fs.renameSync(a, b);
    },
  };
  const r = await w.renameWithRetry(src, dst, {
    fs: fake,
    folder: root,
    sleep: async (ms) => slept.push(ms),
  });
  assert.equal(r.retries, 2);
  assert.deepEqual(slept, [250, 500]);
  assert.equal(r.path, path.join(root, "X.mkv"));
  assert.equal(fs.readFileSync(r.path, "utf8"), "media");
  fs.rmSync(root, { recursive: true, force: true });
});
test("renameWithRetry fails with the friendly message after six retries", async () => {
  const root = temp(),
    src = path.join(root, w.STAGING, "X.temp.mkv");
  fs.writeFileSync(src, "media");
  const fake = {
    ...fs,
    renameSync() {
      throw Object.assign(Error("locked"), { code: "EBUSY" });
    },
  };
  let slept = 0;
  await assert.rejects(
    w.renameWithRetry(src, path.join(root, w.STAGING, "X.mkv"), {
      fs: fake,
      folder: root,
      sleep: async () => slept++,
    }),
    /Windows kept the file locked .* The download is complete in .*X\.temp\.mkv.*press Retry/,
  );
  assert.equal(slept, 6);
  fs.rmSync(root, { recursive: true, force: true });
});
test("renameWithRetry refuses paths outside the allowed folder", async () => {
  const root = temp(),
    other = temp();
  await assert.rejects(
    w.renameWithRetry(
      path.join(other, "a.temp.mkv"),
      path.join(other, "a.mkv"),
      {
        folder: root,
        sleep: async () => {},
      },
    ),
    /outside the chosen folder/,
  );
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(other, { recursive: true, force: true });
});
test("downloadArgs stages in a temp path and only forces overwrite on redo", () => {
  const o = c.options({}, dirs);
  let a = c.downloadArgs(item, o);
  assert.equal(a[a.indexOf("-P") + 1], dirs.videoFolder);
  assert.ok(a.includes("temp:" + dirs.videoFolder + "\\.clipdock-staging"));
  assert.ok(!a.includes("--remux-video"));
  assert.ok(a.includes("--no-overwrites"));
  a = c.downloadArgs(item, { ...o, forceRedo: true });
  assert.ok(a.includes("--force-overwrites"));
  assert.ok(!a.includes("--no-overwrites"));
});
test("friendlyError maps the screenshot message and disk-full errors", () => {
  const m = c.friendlyError(SHOT);
  assert.ok(!m.includes("\\\\"));
  assert.match(m, /Windows blocked access to the file/);
  assert.match(
    c.friendlyError("OSError: [Errno 28] No space left on device"),
    /disk is full/,
  );
  assert.equal(c.friendlyError("plain"), "plain");
});
test("long Windows paths truncate the title but keep the id suffix", () => {
  const o = c.options({ videoFolder: "C:\\" + "d".repeat(150) }, dirs);
  const n = c.fileName({ id: "abc", title: "T".repeat(150) }, o);
  assert.ok(n.endsWith(" [abc].%(ext)s"));
  assert.ok(o.videoFolder.length + n.length < 240);
});
