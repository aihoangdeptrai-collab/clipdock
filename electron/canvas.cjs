"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { BrowserWindow, session, ipcMain } = require("electron");
const s = require("./spotify-core.cjs");
function trusted(text) {
  try {
    const u = new URL(text);
    return (
      u.origin === "https://open.spotify.com" && !u.username && !u.password
    );
  } catch {
    return false;
  }
}
function loginURL(text) {
  try {
    const u = new URL(text);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      ["spotify.com", "accounts.google.com", "appleid.apple.com"].some(
        (h) => u.hostname === h || u.hostname.endsWith("." + h),
      )
    );
  } catch {
    return false;
  }
}

function pbVarint(n) {
  const out = [];
  while (n > 127) {
    out.push((n & 127) | 128);
    n >>>= 7;
  }
  out.push(n);
  return Buffer.from(out);
}
function pbField(num, bytes) {
  return Buffer.concat([
    pbVarint((num << 3) | 2),
    pbVarint(bytes.length),
    bytes,
  ]);
}
// Walks a protobuf message and returns every length-delimited field as {num, bytes}.
function pbRead(buf) {
  const fields = [];
  let i = 0;
  const varint = () => {
    let r = 0,
      shift = 0,
      b;
    do {
      if (i >= buf.length) throw Error("pb");
      b = buf[i++];
      r += (b & 127) * 2 ** shift;
      shift += 7;
    } while (b & 128);
    return r;
  };
  while (i < buf.length) {
    const tag = varint(),
      num = Math.floor(tag / 8),
      type = tag & 7;
    if (type === 0) varint();
    else if (type === 1) i += 8;
    else if (type === 5) i += 4;
    else if (type === 2) {
      const len = varint();
      fields.push({ num, bytes: buf.subarray(i, i + len) });
      i += len;
    } else throw Error("pb");
  }
  return fields;
}
class Canvas {
  constructor({ directory, parent, changed = () => {} }) {
    this.parent = parent;
    this.changed = changed;
    this.file = path.join(directory, "canvas-enabled.json");
    this.window = null;
    this.popups = new Set();
    this.revision = 0;
    this.cache = new Map();
    this.state = {
      enabled: false,
      ready: false,
      status: "Optional: connect Spotify Canvas for animated artwork.",
    };
    this.partition = session.fromPartition("persist:clipdock-canvas");
    this.partition.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    this.partition.setPermissionCheckHandler(() => false);
    this.auth = "";
    this.client = "";
    this.partition.webRequest.onBeforeSendHeaders(
      { urls: ["https://*.spotify.com/*"] },
      (d, cb) => {
        try {
          let a = "",
            c = "";
          for (const [k, v] of Object.entries(d.requestHeaders)) {
            const n = k.toLowerCase();
            if (n === "authorization") a = String(v);
            if (n === "client-token") c = String(v);
          }
          if (a && /^Bearer [^\r\n]+$/.test(a) && a.length < 16384)
            this.auth = a;
          if (c && !/[\r\n]/.test(c) && c.length < 16384) this.client = c;
        } catch {}
        cb({ requestHeaders: d.requestHeaders });
      },
    );
    this.readyHandler = (event) => {
      if (
        this.window &&
        !this.window.isDestroyed() &&
        event.sender === this.window.webContents &&
        event.senderFrame === event.sender.mainFrame &&
        trusted(event.senderFrame.url) &&
        trusted(this.window.webContents.getURL())
      )
        this.markReady();
    };
    ipcMain.on("canvas-ready", this.readyHandler);
    this.poll = null;
  }
  // Spotify keeps its web login in the sp_dc cookie inside ClipDock's own
  // persistent Canvas session. The value is never read or sent anywhere.
  async signedIn() {
    try {
      const c = await this.partition.cookies.get({
        domain: ".spotify.com",
        name: "sp_dc",
      });
      return c.some(
        (x) =>
          x.value &&
          (!x.expirationDate || x.expirationDate * 1000 > Date.now()),
      );
    } catch {
      return false;
    }
  }
  markReady() {
    if (this.state.ready) return;
    this.state = {
      enabled: true,
      ready: true,
      status: "Canvas connected · hover a song to preview.",
    };
    try {
      fs.writeFileSync(this.file, "true");
    } catch {
      this.state.status =
        "Connected for this session; Canvas preference could not be saved.";
    }
    if (this.window && !this.window.isDestroyed()) this.window.hide();
    for (const p of this.popups) if (!p.isDestroyed()) p.close();
    this.popups.clear();
    this.stopPoll();
    this.emit();
  }
  startPoll() {
    this.stopPoll();
    this.poll = setInterval(async () => {
      if (
        this.window &&
        !this.window.isDestroyed() &&
        trusted(this.window.webContents.getURL()) &&
        (await this.signedIn())
      )
        this.markReady();
    }, 1500);
  }
  stopPoll() {
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
  }
  // Called once per launch after Spotify connects: reuse a saved login
  // silently, otherwise open the sign-in window.
  async autoAsk() {
    if (this.state.ready) return this.snapshot();
    if (await this.signedIn()) {
      this.state.enabled = true;
      this.state.status = "Restoring Canvas session…";
      this.ensureWindow(false);
      this.startPoll();
      this.emit();
      return this.snapshot();
    }
    return this.connect();
  }
  snapshot() {
    return { ...this.state };
  }
  emit() {
    this.changed(this.snapshot());
  }
  restore() {
    try {
      if (JSON.parse(fs.readFileSync(this.file, "utf8")) === true) {
        this.state.enabled = true;
        this.state.status = "Restoring Canvas session…";
        this.ensureWindow(false);
        this.startPoll();
      }
    } catch (e) {
      if (e.code !== "ENOENT")
        this.state.status = "Canvas settings unavailable; reconnect if needed.";
    }
    this.emit();
  }
  secure(w) {
    w.webContents.on("will-navigate", (event, url) => {
      if (!loginURL(url)) event.preventDefault();
    });
    w.webContents.on("will-redirect", (event, url) => {
      if (!loginURL(url)) event.preventDefault();
    });
    w.webContents.setWindowOpenHandler(({ url }) =>
      loginURL(url)
        ? {
            action: "allow",
            overrideBrowserWindowOptions: {
              parent: this.window,
              width: 700,
              height: 760,
              webPreferences: {
                session: this.partition,
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
                webSecurity: true,
              },
            },
          }
        : { action: "deny" },
    );
    w.webContents.on("did-create-window", (child) => {
      this.popups.add(child);
      child.on("closed", () => this.popups.delete(child));
      this.secure(child);
    });
  }
  ensureWindow(show) {
    if (this.window && !this.window.isDestroyed()) {
      if (show) {
        this.window.show();
        this.window.focus();
      }
      return;
    }
    this.window = new BrowserWindow({
      parent: this.parent,
      width: 880,
      height: 760,
      title: "Connect Spotify Canvas — ClipDock",
      show,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "canvas-preload.cjs"),
        session: this.partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        backgroundThrottling: false,
      },
    });
    this.window.webContents.setAudioMuted(true);
    this.secure(this.window);
    this.window.on("close", (event) => {
      event.preventDefault();
      this.window.hide();
    });
    this.window.webContents.on("render-process-gone", () => {
      this.state.ready = false;
      this.state.status = "Canvas page stopped. Reconnect to reload it.";
      this.window?.destroy();
      this.window = null;
      this.emit();
    });
    void this.window.loadURL("https://open.spotify.com/").catch(() => {
      this.state.status =
        "Could not load Spotify Canvas. Check your connection.";
      this.emit();
    });
  }
  connect() {
    if (this.state.ready) {
      this.window?.hide();
      return this.snapshot();
    }
    this.ensureWindow(true);
    if (this.window.webContents.isCrashed()) this.window.reload();
    this.startPoll();
    this.state.status =
      "Sign in on Spotify. This window hides automatically when ready.";
    this.emit();
    return this.snapshot();
  }
  cancel() {
    this.revision++;
    if (this.window && !this.window.isDestroyed())
      void this.window.webContents
        .executeJavaScript("window.__clipdockCanvas?.cancel()")
        .catch(() => {});
  }
  // Fallback: Spotify's canvaz-cache service (protobuf). Returns an https MP4 URL or null.
  async canvaz(id) {
    const uri = Buffer.from("spotify:track:" + id);
    const req = pbField(1, pbField(1, uri));
    const r = await this.partition.fetch(
      "https://spclient.wg.spotify.com/canvaz-cache/v0/canvases",
      {
        method: "POST",
        headers: {
          authorization: this.auth,
          "client-token": this.client,
          "content-type": "application/x-protobuf",
          accept: "application/protobuf",
        },
        body: req,
      },
    );
    if (r.status !== 200) return { status: r.status, url: null };
    const buf = Buffer.from(await r.arrayBuffer());
    for (const c of pbRead(buf).filter((f) => f.num === 1))
      for (const f of pbRead(c.bytes)) {
        const text = f.bytes.toString("utf8");
        if (/^https:\/\/canvaz\.scdn\.co\/[^\s"]+\.mp4(\?[^\s"]*)?$/.test(text))
          return { status: 200, url: text };
      }
    return { status: 200, url: null };
  }
  async lookup(id) {
    const body = s.canvasBody(id);
    this.cancel();
    const revision = this.revision;
    if (
      !this.state.enabled ||
      !this.state.ready ||
      !this.window ||
      !trusted(this.window.webContents.getURL())
    )
      return { trackID: id, url: null };
    const cached = this.cache.get(id);
    if (cached && cached.expires > Date.now())
      return { trackID: id, url: cached.url };
    try {
      let result;
      if (!this.auth || !this.client) result = { status: 401 };
      else {
        const r = await this.partition.fetch(
          "https://api-partner.spotify.com/pathfinder/v2/query",
          {
            method: "POST",
            headers: {
              authorization: this.auth,
              "client-token": this.client,
              "content-type": "application/json;charset=UTF-8",
              accept: "application/json",
              "app-platform": "WebPlayer",
            },
            body: JSON.stringify(body),
          },
        );
        let parsed = null;
        try {
          parsed = await r.json();
        } catch {}
        result = { status: r.status, body: parsed };
      }
      if (revision !== this.revision) return { trackID: id, url: null };
      if (result?.status !== 200) {
        if ([401, 403].includes(result?.status) && !(await this.signedIn())) {
          this.state.ready = false;
          this.state.status = "Canvas session expired. Reconnect when ready.";
          this.emit();
        }
        return { trackID: id, url: null };
      }
      let url = null;
      try {
        url = s.canvasURL(result.body);
      } catch {}
      if (!url) {
        const f = await this.canvaz(id);
        if (revision !== this.revision) return { trackID: id, url: null };
        url = f.url;
      }
      if (this.cache.size >= 128)
        this.cache.delete(this.cache.keys().next().value);
      this.cache.set(id, { url, expires: Date.now() + 900000 });
      return { trackID: id, url };
    } catch {
      return { trackID: id, url: null };
    }
  }
  async disconnect() {
    this.stopPoll();
    this.cancel();
    this.window?.destroy();
    this.window = null;
    for (const p of this.popups) if (!p.isDestroyed()) p.destroy();
    this.popups.clear();
    this.cache.clear();
    fs.rmSync(this.file, { force: true });
    await this.partition.clearStorageData();
    this.state = {
      enabled: false,
      ready: false,
      status: "Canvas disconnected. Its separate web session was cleared.",
    };
    this.emit();
  }
  shutdown() {
    this.stopPoll();
    ipcMain.removeListener("canvas-ready", this.readyHandler);
    this.cancel();
    this.window?.destroy();
    for (const p of this.popups) if (!p.isDestroyed()) p.destroy();
  }
}
module.exports = { Canvas, trusted, loginURL };
