"use strict";
const { _electron: electron } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
(async () => {
  const root = path.resolve(__dirname, ".."),
    work = path.resolve(root, "../../work/windows-update"),
    data = path.join(work, "electron-state");
  fs.rmSync(data, { recursive: true, force: true });
  const app = await electron.launch({
    args: [root, "--data-directory", data],
    env: {
      ...process.env,
      CLIPDOCK_TEST_MAC_RESOURCES: path.resolve(
        root,
        "../ClipDock.app/Contents/Resources",
      ),
    },
    timeout: 60000,
  });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error("PAGEERROR", e.message);
    });
    page.on("console", (m) => {
      if (m.type() === "error") console.error("CONSOLE", m.text());
    });
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "Music", exact: true }).click();
    await page
      .getByRole("heading", { name: "Music", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Connect Spotify", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Queue", exact: true }).click();
    await page.getByRole("button", { name: "Music", exact: true }).click();
    assert.equal(
      await app.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
      ),
      1,
    );
    assert.equal(
      await page.evaluate(async () =>
        JSON.stringify(await window.clipdock.spotify("snapshot")).includes(
          "access_token",
        ),
      ),
      false,
    );
    await assert.rejects(
      page.evaluate(() => window.clipdock.spotify("not-an-action")),
      /Unknown Spotify action/,
    );
    await app.evaluate(
      async ({ BrowserWindow, session }, { root, data }) => {
        const require = process
          .getBuiltinModule("module")
          .createRequire(root + "/package.json");
        const { Canvas } = require(
          require("node:path").join(root, "electron/canvas.cjs"),
        );
        const part = session.fromPartition("persist:clipdock-canvas");
        await part.protocol.handle("https", (request) => {
          const url = new URL(request.url);
          if (url.hostname === "open.spotify.com")
            return new Response(
              `<html><body><h1>Canvas fixture</h1><script>fetch('https://api-partner.spotify.com/pathfinder/v2/query',{method:'POST',headers:{authorization:'Bearer fixture-only','client-token':'fixture-client'},body:'{}'});</script></body></html>`,
              { headers: { "Content-Type": "text/html" } },
            );
          if (url.hostname === "api-partner.spotify.com")
            return new Response(
              JSON.stringify({
                data: {
                  trackUnion: {
                    canvas: { url: "https://canvaz.scdn.co/fixture.mp4" },
                  },
                },
              }),
              {
                headers: {
                  "Content-Type": "application/json",
                  "Access-Control-Allow-Origin": "https://open.spotify.com",
                },
              },
            );
          return new Response("", { status: 404 });
        });
        globalThis.canvasFixture = new Canvas({
          directory: data,
          parent: BrowserWindow.getAllWindows()[0],
        });
        globalThis.canvasFixture.connect();
      },
      { root, data },
    );
    let ready = false;
    for (let i = 0; i < 80; i++) {
      ready = await app.evaluate(() => globalThis.canvasFixture.state.ready);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(ready, true, "Canvas preload observes session readiness");
    assert.equal(
      await app.evaluate(() => globalThis.canvasFixture.window.isVisible()),
      false,
      "Connection window hides after readiness",
    );
    await app.evaluate(() => globalThis.canvasFixture.connect());
    assert.equal(
      await app.evaluate(() => globalThis.canvasFixture.window.isVisible()),
      false,
      "Connected session does not reopen",
    );
    const lookup = await app.evaluate(() =>
      globalThis.canvasFixture.lookup("0VjIjW4GlUZAMYd2vXMi3b"),
    );
    assert.deepEqual(lookup, {
      trackID: "0VjIjW4GlUZAMYd2vXMi3b",
      url: "https://canvaz.scdn.co/fixture.mp4",
    });
    assert.equal(
      JSON.stringify(
        await app.evaluate(() => globalThis.canvasFixture.snapshot()),
      ).includes("fixture-only"),
      false,
    );
    await app.evaluate(async () => {
      await globalThis.canvasFixture.disconnect();
      globalThis.canvasFixture.shutdown();
    });
    assert.equal(errors.length, 0, errors.join("\n"));
    await page.screenshot({
      path: path.join(work, "spotify-windows-disconnected.png"),
    });
    const video = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 160;
      c.height = 160;
      const ctx = c.getContext("2d"),
        stream = c.captureStream(12),
        chunks = [];
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const finished = new Promise((resolve) => {
        recorder.ondataavailable = (e) => chunks.push(e.data);
        recorder.onstop = async () =>
          resolve(
            Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())),
          );
      });
      let n = 0;
      const timer = setInterval(() => {
        ctx.fillStyle = n++ % 2 ? "#ce7557" : "#7e946b";
        ctx.fillRect(0, 0, 160, 160);
      }, 80);
      recorder.start();
      await new Promise((r) => setTimeout(r, 600));
      recorder.stop();
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      return finished;
    });
    await app.evaluate(
      async ({ BrowserWindow, session, ipcMain }, { root, data, video }) => {
        const require = process
            .getBuiltinModule("module")
            .createRequire(root + "/package.json"),
          { Spotify } = require(root + "/electron/spotify.cjs");
        const parent = BrowserWindow.getAllWindows()[0];
        const svg =
          '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#c8795a"/><circle cx="80" cy="80" r="55" fill="#354a3b"/><circle cx="80" cy="80" r="18" fill="#eee1bc"/></svg>';
        await session.defaultSession.protocol.handle(
          "https",
          (request) =>
            new Response(
              new URL(request.url).hostname === "canvaz.scdn.co"
                ? Buffer.from(video)
                : svg,
              {
                headers: {
                  "Content-Type":
                    new URL(request.url).hostname === "canvaz.scdn.co"
                      ? "video/webm"
                      : "image/svg+xml",
                  "Access-Control-Allow-Origin": "*",
                },
              },
            ),
        );
        globalThis.queuedFixture = [];
        const service = {
          state: { options: {} },
          engine: async () => ({
            stdout: JSON.stringify({
              entries: [
                {
                  id: "fixturevideo",
                  title: "Song One official audio",
                  uploader: "Artist",
                  duration: 120,
                  url: "https://www.youtube.com/watch?v=fixturevideo",
                },
              ],
            }),
          }),
          enqueueEntries: (entries) => {
            globalThis.queuedFixture = entries;
            return entries.length;
          },
        };
        globalThis.spotifyFixture = new Spotify({
          directory: data,
          storage: {},
          open: () => {},
          service,
          changed: (s) => parent.webContents.send("spotify-state", s),
        });
        const a = globalThis.spotifyFixture;
        a.state = {
          ...a.state,
          connected: true,
          playlistTitle: "Weekend records",
          playlists: [
            {
              id: "0VjIjW4GlUZAMYd2vXMi3b",
              title: "Weekend records",
              count: 2,
              artwork: "https://i.scdn.co/fixture.svg",
            },
          ],
          tracks: [
            {
              id: "0VjIjW4GlUZAMYd2vXMi3b",
              index: 1,
              title: "Song One",
              artist: "Artist",
              album: "Album One",
              duration: 120,
              artwork: "https://i.scdn.co/one.svg",
              url: "https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b",
            },
            {
              id: "4uLU6hMCjMI75M1A2tKUQC",
              index: 2,
              title: "Song Two",
              artist: "Another Artist",
              album: "Album Two",
              duration: 180,
              artwork: "https://i.scdn.co/two.svg",
              url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
            },
          ],
        };
        ipcMain.removeHandler("spotify");
        ipcMain.handle("spotify", (_event, action, value, extra) => {
          switch (action) {
            case "snapshot":
              return a.snapshot();
            case "select":
              return a.select(value);
            case "match":
              return a.match(value);
            case "approve":
              return a.approve(value, extra);
            case "enqueue":
              return a.enqueue(value);
            case "open":
              return;
            default:
              throw Error("Unexpected fixture action " + action);
          }
        });
        ipcMain.removeHandler("canvas");
        ipcMain.handle("canvas", async (_event, action, id) => {
          if (action === "snapshot")
            return {
              ready: true,
              enabled: true,
              status: "Canvas connected · fixture",
            };
          if (action === "lookup") {
            await new Promise((r) =>
              setTimeout(r, id.startsWith("0V") ? 250 : 5),
            );
            return {
              trackID: id,
              url: id.startsWith("0V")
                ? "https://canvaz.scdn.co/fixture.mp4"
                : null,
            };
          }
          return;
        });
        a.emit();
        parent.webContents.send("canvas-state", {
          ready: true,
          enabled: true,
          status: "Canvas connected · fixture",
        });
      },
      { root, data, video },
    );
    await page.locator("li.trk").first().waitFor();
    assert.equal(
      await page.locator("video").count(),
      0,
      "Idle covers must not autoplay",
    );
    await app.evaluate(({ BrowserWindow, app }) => {
      const w = BrowserWindow.getAllWindows()[0];
      w.show();
      w.focus();
      app.focus({ steal: true });
    });
    await page.waitForTimeout(300);
    await page.locator("li.trk").first().dispatchEvent("mouseover");
    await page.waitForTimeout(700);
    console.log(
      "HOVER",
      await page.evaluate(() => ({
        focus: document.hasFocus(),
        hero: document.querySelector(".insp-title").textContent,
        hover: [...document.querySelectorAll(":hover")].map((e) => e.className),
      })),
    );
    assert.equal(
      await page.locator("video").count(),
      1,
      "Only the inspector plays the hovered Canvas clip",
    );
    assert.equal(
      await page.locator(".insp-title").innerText(),
      "Song One",
    );
    await page.waitForFunction(() =>
      [...document.querySelectorAll("video")].every(
        (v) => v.currentTime > 0 && v.muted && v.loop && !v.paused,
      ),
    );
    await page.locator("li.trk").nth(1).dispatchEvent("mouseover");
    await page.waitForTimeout(450);
    assert.equal(
      await page.locator("video").count(),
      0,
      "Song without Canvas keeps its cover",
    );
    assert.equal(
      await page.locator(".insp-title").innerText(),
      "Song Two",
    );
    await page.locator("li.trk").first().dispatchEvent("mouseover");
    await page.locator("li.trk").nth(1).dispatchEvent("mouseover");
    await page.waitForTimeout(600);
    assert.equal(
      await page.locator("video").count(),
      0,
      "Late previous response cannot replace current cover",
    );
    await page
      .getByRole("checkbox", { name: "Select Song One", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector('input[aria-label="Select Song One"]').checked,
    );
    await page
      .getByRole("button", { name: "Find source", exact: true })
      .first()
      .click();
    await page.getByRole("button", { name: "Approve source", exact: true }).click();
    await page
      .getByRole("button", { name: "Queue 1 song", exact: true })
      .click();
    assert.equal(
      await app.evaluate(() => globalThis.queuedFixture[0].options.audioFormat),
      "original",
    );
    assert.equal(
      await app.evaluate(
        () => globalThis.queuedFixture[0].options.titleOverride,
      ),
      "Song One",
    );
    await page
      .getByRole("button", { name: "Close review", exact: true })
      .click();
    await page.locator("li.trk").first().dispatchEvent("mouseout");
    await page.locator("li.trk").nth(1).dispatchEvent("mouseout");
    assert.equal(
      await page.locator("video").count(),
      0,
      "Mouse leave stops all Canvas playback",
    );
    await page.screenshot({
      path: path.join(work, "spotify-windows-listening-room.png"),
    });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Reduce animations", { exact: true }).check();
    await page.getByRole("button", { name: "Music", exact: true }).click();
    await page.locator("li.trk").first().dispatchEvent("mouseover");
    await page.waitForTimeout(500);
    assert.equal(
      await page.locator("video").count(),
      0,
      "Reduced motion keeps artwork still",
    );
    assert.equal(errors.length, 0, errors.join("\n"));
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1000, 600),
    );
    await page.waitForTimeout(200);
    await page.evaluate(
      () => document.querySelector(".tracks-scroll")?.scrollTo(0, 0),
    );
    await page.mouse.move(650, 400);
    await page.mouse.wheel(0, 700);
    await page.waitForTimeout(250);
    assert.equal(
      await page.locator(".tracks-scroll").evaluate((e) => e.scrollTop > 0),
      true,
      "Listening Room must support wheel scrolling at minimum window size",
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      "No horizontal overflow at minimum size",
    );
    await page.screenshot({
      path: path.join(work, "spotify-windows-minimum.png"),
    });
    console.log(
      "PASS hover-only playback, real video looping/mute, following hero, absent-Canvas fallback, stale-response rejection, source review, original-audio queue and reduced motion. UI/provider data are fixtures.",
    );
    console.log(
      "PASS Electron startup, navigation, IPC allowlist, isolated Canvas bridge, automatic dismissal, no reopen, filtered asset response and disconnect. Provider responses are fixtures; runtime is macOS.",
    );
  } catch (e) {
    const p = await app.firstWindow();
    console.error(
      await p
        .locator("body")
        .innerText()
        .catch(() => "No body"),
    );
    await p
      .screenshot({ path: path.join(work, "electron-failure.png") })
      .catch(() => {});
    throw e;
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
