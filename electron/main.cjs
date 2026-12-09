"use strict";
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  session,
  screen,
  safeStorage,
  net: electronNet,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { Service } = require("./service.cjs");
const net = require("./net.cjs");
const core = require("./core.cjs");
const { Spotify } = require("./spotify.cjs");
const { searchMusicCatalog } = require("./music-catalog.cjs");
const { Canvas } = require("./canvas.cjs");
let spotify, canvas, canvasAsked = false;
let window,
  service,
  closing = false,
  quittingPrompt = false;
app.setPath("userData", path.join(app.getPath("appData"), "ClipDock Windows"));
const dataIndex = process.argv.indexOf("--data-directory");
if (
  !app.isPackaged &&
  dataIndex >= 0 &&
  path.isAbsolute(process.argv[dataIndex + 1] || "")
)
  app.setPath("userData", process.argv[dataIndex + 1]);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (window) {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    }
  });
  app.whenReady().then(() => {
    const root = app.isPackaged
      ? process.resourcesPath
      : path.resolve(__dirname, "..", "vendor");
    // A Mac tool path is allowed only in an unpackaged developer test run.
    // Packaged Mac build: tools live in Contents/Resources/mac-tools
    // (same layout as the developer test folder).
    const macTest =
      process.platform === "darwin"
        ? app.isPackaged
          ? path.join(process.resourcesPath, "mac-tools")
          : process.env.CLIPDOCK_TEST_MAC_RESOURCES
        : null;
    const tools = macTest
      ? {
          python: path.join(macTest, "Python/bin/python3"),
          ytdlp: path.join(macTest, "tools/yt-dlp.pyz"),
          ffmpeg: path.join(macTest, "tools/ffmpeg"),
          ffprobe: path.join(macTest, "tools/ffprobe"),
          deno: path.join(macTest, "tools/deno"),
        }
      : {
          python: path.join(root, "tools/python/python.exe"),
          ytdlp: path.join(root, "tools/yt-dlp.pyz"),
          ffmpeg: path.join(root, "tools/ffmpeg.exe"),
          ffprobe: path.join(root, "tools/ffprobe.exe"),
          deno: path.join(root, "tools/deno.exe"),
        };
    const dirs = {
      videoFolder: path.join(app.getPath("downloads"), "ClipDock", "Video"),
      audioFolder: path.join(app.getPath("downloads"), "ClipDock", "Music"),
    };
    service = new Service({
      stateFile: path.join(app.getPath("userData"), "state.json"),
      tools,
      dirs,
      dataDir: app.getPath("userData"),
      request: net.electronRequest(electronNet),
      resolveProxy: (url) => session.defaultSession.resolveProxy(url),
      gate: true,
    });
    window = new BrowserWindow({
      width: Math.min(1320, screen.getPrimaryDisplay().workAreaSize.width),
      height: Math.min(900, screen.getPrimaryDisplay().workAreaSize.height),
      minWidth: Math.min(1000, screen.getPrimaryDisplay().workAreaSize.width),
      minHeight: Math.min(600, screen.getPrimaryDisplay().workAreaSize.height),
      title: "ClipDock",
      backgroundColor: "#151412",
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });
    const page = pathToFileURL(path.join(__dirname, "../dist/index.html")).href;
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    session.defaultSession.setPermissionRequestHandler(
      (_wc, _permission, callback) => callback(false),
    );
    session.defaultSession.setPermissionCheckHandler(() => false);
    function handle(channel, fn) {
      ipcMain.handle(channel, async (event, ...args) => {
        if (
          event.sender !== window.webContents ||
          event.senderFrame !== window.webContents.mainFrame ||
          event.senderFrame.url !== page
        )
          throw Error("Untrusted request");
        return fn(...args);
      });
    }
    spotify = new Spotify({
      searchMusicCatalog,
      directory: app.getPath("userData"),
      storage: safeStorage,
      open: (url) => shell.openExternal(url),
      service,
      changed: (state) => {
        if (!window.isDestroyed())
          window.webContents.send("spotify-state", state);
        // Ask for Canvas once per launch, right after Spotify connects.
        if (state.connected && canvas && !canvasAsked) {
          canvasAsked = true;
          void canvas.autoAsk().catch(() => {});
        }
      },
    });
    canvas = new Canvas({
      directory: app.getPath("userData"),
      parent: window,
      changed: (state) => {
        if (!window.isDestroyed())
          window.webContents.send("canvas-state", state);
      },
    });
    handle("spotify", async (action, value, extra) => {
      switch (action) {
        case "snapshot":
          return spotify.snapshot();
        case "connect":
          return spotify.connect(value);
        case "cancel":
          spotify.auth?.cancel();
          return;
        case "disconnect":
          return spotify.disconnect();
        case "playlists":
          return spotify.playlists();
        case "tracks":
          return spotify.tracks(value);
        case "select":
          return spotify.select(value);
        case "match":
          return spotify.match(value);
        case "find-recording":
          return spotify.match(value, { deep: true });
        case "match-link":
          return spotify.match(value, { url: extra ?? "" });
        case "match-selected":
          return spotify.matchSelected();
        case "autofind":
          return spotify.autoFindSelected();
        case "cancel-source-batch":
          return spotify.cancelSourceBatch();
        case "approve":
          return spotify.approve(value, extra);
        case "enqueue":
          return spotify.enqueue(value);
        case "download-playlist":
          return spotify.downloadPlaylist(value);
        case "download-store": {
          const track = spotify.state.tracks.find((item) => item.index === value);
          if (!track || track.unavailable) throw Error("Choose an available song.");
          const query = `${track.artist} ${track.title}`;
          const url = extra === "bandcamp" ? new URL("https://bandcamp.com/search") :
            extra === "soundcloud" ? new URL("https://soundcloud.com/search/sounds") : null;
          if (!url) throw Error("Unknown download source.");
          url.searchParams.set("q", query);
          return shell.openExternal(url.href);
        }
        case "recording-store": {
          const track = spotify.state.tracks.find((item) => item.index === value);
          const link = track?.recordingSources?.find((entry) => entry.label === extra);
          if (!link) throw Error("Choose a current recording link.");
          return shell.openExternal(link.url);
        }
        case "source": {
          const item = spotify.state.matches[value]?.find(
            (c) => c.item.id === extra,
          )?.item;
          if (!item) throw Error("Choose a current source.");
          const u = new URL(item.url);
          if (
            ![
              "www.youtube.com",
              "youtube.com",
              "youtu.be",
              "music.youtube.com",
            ].includes(u.hostname) ||
            u.protocol !== "https:"
          )
            throw Error("Unexpected source URL.");
          return shell.openExternal(u.href);
        }
        case "open": {
          const item = spotify.state.tracks.find((t) => t.index === value);
          if (!item) throw Error("Choose a loaded song.");
          return shell.openExternal(item.url);
        }
        default:
          throw Error("Unknown Spotify action");
      }
    });
    handle("canvas", (action, id) => {
      switch (action) {
        case "snapshot":
          return canvas.snapshot();
        case "connect":
          return canvas.connect();
        case "disconnect":
          return canvas.disconnect();
        case "lookup":
          return canvas.lookup(id);
        case "cancel":
          return canvas.cancel();
        default:
          throw Error("Unknown Canvas action");
      }
    });
    void spotify.init().catch((error) => {
      spotify.state.status = error.message;
      spotify.emit();
    });
    canvas.restore();
    handle("snapshot", () => service.snapshot());
    handle("options", (raw) => service.setOptions(raw));
    handle("settings", (raw) => service.setSettings(raw));
    handle("search", (query, limit) => service.search(query, limit));
    handle("cancel-search", () => service.cancelSearch());
    handle("inspect", (id) => service.inspect(id));
    handle("enqueue", (ids) => service.enqueue(ids));
    handle("job-action", (id, action) => service.action(id, action));
    handle("pause-all", () => service.pauseAll());
    handle("resume-all", () => service.resumeAll());
    handle("clear-history", () => service.clearHistory());
    handle("save-preset", (name) => service.savePreset(name));
    handle("preset", (id, action) => service.preset(id, action));
    handle("check-tools", () => service.refreshTools());
    handle("preflight", () => service.preflight());
    handle("updater", (action, value) => {
      switch (action) {
        case "status":
          return service.updaterStatus();
        case "check":
          return service.checkYtdlp({ force: true });
        case "update":
          return service.updateYtdlp();
        case "rollback":
          return service.rollbackYtdlp();
        case "channel":
          return service.setUpdateChannel(value);
        default:
          throw Error("Unknown updater action");
      }
    });
    handle("choose-cookie-file", async (clear) => {
      if (clear === true) {
        service.setOptions({ ...service.state.options, cookieFile: "" });
        return "";
      }
      const r = await dialog.showOpenDialog(window, {
        title: "Choose cookies.txt",
        filters: [
          { name: "Cookies (Netscape cookies.txt)", extensions: ["txt"] },
          { name: "All files", extensions: ["*"] },
        ],
        properties: ["openFile"],
      });
      if (r.canceled) return null;
      service.setOptions({
        ...service.state.options,
        cookieFile: r.filePaths[0],
      });
      return r.filePaths[0];
    });
    handle("export-diagnostics", () => {
      const file = service.exportDiagnostics();
      shell.showItemInFolder(file);
      return file;
    });
    handle("choose-folder", async (kind) => {
      if (!["video", "audio"].includes(kind))
        throw Error("Invalid folder type");
      const r = await dialog.showOpenDialog(window, {
        title: "Choose download folder",
        defaultPath: service.state.options[kind + "Folder"],
        properties: ["openDirectory", "createDirectory"],
      });
      if (r.canceled) return null;
      const folder = r.filePaths[0];
      service.setOptions({
        ...service.state.options,
        [kind + "Folder"]: folder,
      });
      return folder;
    });
    handle("open-job", async (id, reveal) => {
      if (typeof reveal !== "boolean") throw Error("Invalid file action");
      const j = service.state.jobs.find((j) => j.id === id);
      if (!j?.outputPath || !fs.existsSync(j.outputPath))
        throw Error("Saved file is no longer at its recorded path");
      if (reveal) shell.showItemInFolder(j.outputPath);
      else {
        if (
          ![
            ".mkv",
            ".mp4",
            ".webm",
            ".mp3",
            ".m4a",
            ".opus",
            ".ogg",
            ".flac",
            ".wav",
            ".aac",
            ".alac",
          ].includes(path.extname(j.outputPath).toLowerCase())
        )
          throw Error("Use Show in folder for this file type");
        const error = await shell.openPath(j.outputPath);
        if (error) throw Error(error);
      }
    });
    handle("open-source", (id) => {
      const i =
        service.results.find((i) => i.id === id) ||
        service.state.jobs.find((j) => j.item.id === id)?.item;
      if (!i) throw Error("Media is no longer available");
      return shell.openExternal(core.webURL(i.url));
    });
    service.subscribe((snapshot) => {
      if (window && !window.isDestroyed())
        window.webContents.send("snapshot", snapshot);
    });
    window.once("ready-to-show", () => {
      window.show();
      void service.init();
    });
    window.loadURL(page);
    window.on("close", async (event) => {
      if (closing) return;
      event.preventDefault();
      if (quittingPrompt) return;
      quittingPrompt = true;
      try {
        if (service.active.size) {
          const choice = await dialog.showMessageBox(window, {
            type: "question",
            buttons: ["Pause and quit", "Keep downloading"],
            defaultId: 1,
            cancelId: 1,
            title: "Downloads are active",
            message: "Pause downloads and quit?",
            detail:
              "The queue and partial files will be kept. Resume them next time.",
          });
          if (choice.response !== 0) return;
        }
        try {
          service.shutdown();
        } catch (error) {
          const choice = await dialog.showMessageBox(window, {
            type: "warning",
            buttons: ["Keep open", "Quit without saving"],
            defaultId: 0,
            cancelId: 0,
            message: "Could not save app data",
            detail: error.message,
          });
          if (choice.response === 0) return;
        }
        spotify.shutdown();
        canvas.shutdown();
        closing = true;
        window.close();
      } finally {
        quittingPrompt = false;
      }
    });
  });
  app.on("window-all-closed", () => app.quit());
}
