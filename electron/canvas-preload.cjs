"use strict";
const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame && location.origin === "https://open.spotify.com") {
  window.addEventListener("message", (event) => {
    if (
      event.source === window &&
      event.origin === "https://open.spotify.com" &&
      event.data?.type === "clipdock-canvas-ready"
    )
      ipcRenderer.send("canvas-ready");
  });
  contextBridge.executeInMainWorld({
    func: function () {
      if (
        location.origin !== "https://open.spotify.com" ||
        window.__clipdockCanvas
      )
        return;
      const originalFetch = window.fetch;
      let auth = "",
        client = "",
        ready = false,
        activeController = null;
      function partner(address) {
        try {
          const u = new URL(address, location.href);
          return (
            u.origin === "https://api-partner.spotify.com" &&
            u.pathname.startsWith("/pathfinder/")
          );
        } catch (_) {
          return false;
        }
      }
      function inspect(address, headers) {
        try {
          const u = new URL(address, location.href);
          if (
            u.origin !== "https://api-partner.spotify.com" ||
            !u.pathname.startsWith("/pathfinder/")
          )
            return;
          const h = new Headers(headers);
          const a = h.get("authorization"),
            c = h.get("client-token");
          if (a && /^Bearer [^\r\n]+$/.test(a) && a.length < 16384) auth = a;
          if (c && !/[\r\n]/.test(c) && c.length < 16384) client = c;
          if (auth && client && !ready) {
            ready = true;
            window.postMessage(
              { type: "clipdock-canvas-ready" },
              "https://open.spotify.com",
            );
          }
        } catch (_) {}
      }
      window.fetch = function (input, init) {
        try {
          const address =
            typeof input === "string" ? input : input.url || String(input);
          if (!partner(address)) return originalFetch.apply(window, arguments);
          const headers = new Headers((input && input.headers) || {});
          new Headers((init && init.headers) || {}).forEach((v, k) =>
            headers.set(k, v),
          );
          inspect(address, headers);
        } catch (_) {}
        return originalFetch.apply(window, arguments);
      };
      const requests = new WeakMap();
      const oldOpen = XMLHttpRequest.prototype.open;
      const oldHeader = XMLHttpRequest.prototype.setRequestHeader;
      const oldSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, address) {
        if (partner(address)) requests.set(this, { address, headers: {} });
        else requests.delete(this);
        return oldOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
        const entry = requests.get(this);
        if (entry) entry.headers[name] = value;
        return oldHeader.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        const entry = requests.get(this);
        if (entry) inspect(entry.address, entry.headers);
        return oldSend.apply(this, arguments);
      };
      Object.defineProperty(window, "__clipdockCanvas", {
        value: Object.freeze({
          cancel: function () {
            if (activeController) activeController.abort();
          },
          lookup: async function (body) {
            if (!ready || !auth || !client) return { status: 401 };
            if (activeController) activeController.abort();
            const controller = new AbortController();
            activeController = controller;
            const timer = setTimeout(() => controller.abort(), 15000);
            try {
              const response = await originalFetch.call(
                window,
                "https://api-partner.spotify.com/pathfinder/v2/query",
                {
                  method: "POST",
                  headers: {
                    Authorization: auth,
                    "client-token": client,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify(body),
                  signal: controller.signal,
                  redirect: "error",
                  credentials: "omit",
                },
              );
              if (response.status === 401 || response.status === 403)
                ready = false;
              const text = await response.text();
              if (text.length > 1048576) return { status: 502 };
              return {
                status: response.status,
                body: response.ok ? JSON.parse(text) : null,
              };
            } catch (_) {
              return { status: 0 };
            } finally {
              clearTimeout(timer);
              if (activeController === controller) activeController = null;
            }
          },
        }),
        configurable: false,
        writable: false,
      });
    },
  });
}
