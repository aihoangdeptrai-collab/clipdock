"use strict";
// Small network helpers. Every function takes an injectable `request` so tests never touch the network.
const https = require("node:https");
const ALLOWED_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
];
const USER_AGENT = "ClipDock-Updater";
// One HTTP hop, no redirect following. Resolves { statusCode, headers, body }.
function httpsRequestOnce(
  url,
  {
    method = "GET",
    timeout = 60000,
    maxBytes = 50 * 1024 * 1024,
    headers,
    signal,
  } = {},
) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value);
    };
    const req = https.request(url, { method, headers, signal }, (res) => {
      const status = res.statusCode || 0;
      if (method === "HEAD" || (status >= 300 && status < 400)) {
        res.resume();
        return done(null, {
          statusCode: status,
          headers: res.headers,
          body: Buffer.alloc(0),
        });
      }
      const chunks = [];
      let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          req.destroy();
          return done(
            Error(
              "Download exceeded the " +
                Math.round(maxBytes / 1048576) +
                " MB limit",
            ),
          );
        }
        chunks.push(chunk);
      });
      res.on("end", () =>
        done(null, {
          statusCode: status,
          headers: res.headers,
          body: Buffer.concat(chunks),
        }),
      );
      res.on("error", done);
    });
    const timer = setTimeout(() => {
      req.destroy();
      done(
        Error("Request timed out after " + Math.round(timeout / 1000) + " s"),
      );
    }, timeout);
    req.on("error", done);
    req.end();
  });
}
// Adapter so the app can use Electron's `net` (honours the system proxy) with the same contract.
function electronRequest(net) {
  return (
    url,
    {
      method = "GET",
      timeout = 60000,
      maxBytes = 50 * 1024 * 1024,
      headers = {},
    } = {},
  ) =>
    new Promise((resolve, reject) => {
      let settled = false;
      const done = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        error ? reject(error) : resolve(value);
      };
      const req = net.request({ url, method, redirect: "manual" });
      for (const [k, v] of Object.entries(headers)) req.setHeader(k, v);
      const timer = setTimeout(() => {
        req.abort();
        done(
          Error("Request timed out after " + Math.round(timeout / 1000) + " s"),
        );
      }, timeout);
      req.on("redirect", (statusCode, _method, redirectUrl) => {
        req.abort();
        done(null, {
          statusCode,
          headers: { location: redirectUrl },
          body: Buffer.alloc(0),
        });
      });
      req.on("response", (res) => {
        const lower = {};
        for (const [k, v] of Object.entries(res.headers))
          lower[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
        const chunks = [];
        let size = 0;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.abort();
            return done(
              Error(
                "Download exceeded the " +
                  Math.round(maxBytes / 1048576) +
                  " MB limit",
              ),
            );
          }
          chunks.push(chunk);
        });
        res.on("end", () =>
          done(null, {
            statusCode: res.statusCode,
            headers: lower,
            body: Buffer.concat(chunks),
          }),
        );
        res.on("error", done);
      });
      req.on("error", done);
      req.end();
    });
}
// GET with a host allowlist applied to every redirect hop.
async function fetchFollow(
  url,
  {
    request = httpsRequestOnce,
    hosts = ALLOWED_HOSTS,
    maxBytes = 50 * 1024 * 1024,
    timeout = 60000,
    maxRedirects = 5,
    signal,
  } = {},
) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let u;
    try {
      u = new URL(current);
    } catch {
      throw Error("Invalid update URL");
    }
    if (u.protocol !== "https:" || !hosts.includes(u.hostname.toLowerCase()))
      throw Error("Blocked update host: " + u.hostname);
    const res = await request(u.href, {
      method: "GET",
      timeout,
      maxBytes,
      signal,
      headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
    });
    if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
      const location = res.headers?.location;
      if (!location) throw Error("Redirect without a location");
      current = new URL(location, u).href;
      continue;
    }
    if (res.statusCode !== 200)
      throw Error("Update server answered HTTP " + res.statusCode);
    if (res.body.length > maxBytes)
      throw Error("Download is larger than the allowed limit");
    return res.body;
  }
  throw Error("Too many redirects");
}
// HTTPS HEAD for connectivity and clock checks. Resolves { status, date } and never follows redirects.
async function head(url, { request = httpsRequestOnce, timeout = 5000 } = {}) {
  const res = await request(url, {
    method: "HEAD",
    timeout,
    maxBytes: 1024,
    headers: { "User-Agent": USER_AGENT },
  });
  return { status: res.statusCode, date: res.headers?.date || null };
}
module.exports = {
  ALLOWED_HOSTS,
  USER_AGENT,
  httpsRequestOnce,
  electronRequest,
  fetchFollow,
  head,
};
