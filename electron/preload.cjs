"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld(
  "clipdock",
  Object.freeze({
    spotify: (action, value, extra) =>
      ipcRenderer.invoke("spotify", action, value, extra),
    canvas: (action, id) => ipcRenderer.invoke("canvas", action, id),
    onSpotify: (callback) => {
      const fn = (_e, s) => callback(s);
      ipcRenderer.on("spotify-state", fn);
      return () => ipcRenderer.removeListener("spotify-state", fn);
    },
    onCanvas: (callback) => {
      const fn = (_e, s) => callback(s);
      ipcRenderer.on("canvas-state", fn);
      return () => ipcRenderer.removeListener("canvas-state", fn);
    },
    snapshot: () => ipcRenderer.invoke("snapshot"),
    onSnapshot: (callback) => {
      const fn = (_event, state) => callback(state);
      ipcRenderer.on("snapshot", fn);
      return () => ipcRenderer.removeListener("snapshot", fn);
    },
    options: (raw) => ipcRenderer.invoke("options", raw),
    settings: (raw) => ipcRenderer.invoke("settings", raw),
    search: (query, limit) => ipcRenderer.invoke("search", query, limit),
    cancelSearch: () => ipcRenderer.invoke("cancel-search"),
    inspect: (id) => ipcRenderer.invoke("inspect", id),
    enqueue: (ids) => ipcRenderer.invoke("enqueue", ids),
    jobAction: (id, action) => ipcRenderer.invoke("job-action", id, action),
    pauseAll: () => ipcRenderer.invoke("pause-all"),
    resumeAll: () => ipcRenderer.invoke("resume-all"),
    clearHistory: () => ipcRenderer.invoke("clear-history"),
    savePreset: (name) => ipcRenderer.invoke("save-preset", name),
    preset: (id, action) => ipcRenderer.invoke("preset", id, action),
    checkTools: () => ipcRenderer.invoke("check-tools"),
    preflight: () => ipcRenderer.invoke("preflight"),
    ytdlpStatus: () => ipcRenderer.invoke("updater", "status"),
    checkYtdlpUpdate: () => ipcRenderer.invoke("updater", "check"),
    updateYtdlp: () => ipcRenderer.invoke("updater", "update"),
    rollbackYtdlp: () => ipcRenderer.invoke("updater", "rollback"),
    setYtdlpNightly: (nightly) =>
      ipcRenderer.invoke("updater", "channel", nightly),
    chooseCookieFile: () => ipcRenderer.invoke("choose-cookie-file", false),
    clearCookieFile: () => ipcRenderer.invoke("choose-cookie-file", true),
    exportDiagnostics: () => ipcRenderer.invoke("export-diagnostics"),
    chooseFolder: (kind) => ipcRenderer.invoke("choose-folder", kind),
    openJob: (id, reveal) => ipcRenderer.invoke("open-job", id, reveal),
    openSource: (id) => ipcRenderer.invoke("open-source", id),
  }),
);
