"use strict";
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { randomBytes } = require("node:crypto");
const core = require("./core.cjs");
const s = require("./spotify-core.cjs");
const { videoId, lookupRecording, recordingSources } = require("./recording-lookup.cjs");
const AUTO_FIND_CONCURRENCY = 4;
const PLAYLIST_LIMIT = 10000;

class Spotify {
  constructor({ directory, storage, open, service, changed = () => {}, music = true, searchMusicCatalog, findRecording = lookupRecording }) {
    this.dir = directory;
    this.storage = storage;
    this.open = open;
    this.service = service;
    this.changed = changed;
    this.searchMusicCatalog = searchMusicCatalog;
    this.findRecording = findRecording;
    this.music = music; // 6.1: YouTube Music first. Tests and old callers can turn it off.
    this.autoDone = new Set();
    this.pause = (ms, signal) =>
      new Promise((resolve) => {
        const timer = setTimeout(done, ms);
        function done() {
          clearTimeout(timer);
          signal?.removeEventListener("abort", done);
          resolve();
        }
        signal?.addEventListener("abort", done, { once: true });
      });
    this.token = null;
    this.auth = null;
    this.generation = 0;
    this.controllers = new Set();
    this.configFile = path.join(directory, "spotify-config.json");
    this.tokenFile = path.join(directory, "spotify-token.bin");
    let config = {};
    try {
      config = JSON.parse(fs.readFileSync(this.configFile, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT")
        this.configError = "Could not read Spotify settings.";
    }
    this.state = {
      clientID: config.clientID || "20861db79d7949fabfd366e6ae48344c",
      connected: false,
      busy: false,
      status: this.configError || "Connect to your Spotify library.",
      playlists: [],
      tracks: [],
      playlistTitle: "",
      selected: [],
      matches: {},
      approved: {},
      auto: {},
      skipped: 0,
    };
  }
  snapshot() {
    return structuredClone(this.state);
  }
  emit() {
    this.changed(this.snapshot());
  }
  async init() {
    try {
      if (fs.existsSync(this.tokenFile)) {
        if (!(await this.storage.isAsyncEncryptionAvailable()))
          throw Error("Secure credential storage is unavailable.");
        const record = JSON.parse(
          await this.storage.decryptStringAsync(
            fs.readFileSync(this.tokenFile),
          ),
        );
        if (record.clientID !== this.state.clientID)
          throw Error("Reconnect after changing the Client ID.");
        if (
          !record.token ||
          typeof record.token.access !== "string" ||
          typeof record.token.refresh !== "string" ||
          !Number.isFinite(record.token.expires)
        )
          throw Error("Invalid saved Spotify sign-in.");
        this.token = record.token;
        this.state.connected = true;
        this.state.status = "Spotify connected.";
      }
    } catch {
      this.state.status =
        "Spotify sign-in could not be restored. Connect again; existing credentials were kept.";
    }
    this.emit();
  }
  async saveToken(token, generation = this.generation) {
    if (!(await this.storage.isAsyncEncryptionAvailable()))
      throw Error(
        "Secure credential storage unavailable. No plaintext credentials were saved.",
      );
    const sealed = await this.storage.encryptStringAsync(
      JSON.stringify({ clientID: this.state.clientID, token }),
    );
    if (generation !== this.generation)
      throw Error("Spotify operation cancelled.");
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.tokenFile + ".tmp", sealed, { mode: 0o600 });
    fs.renameSync(this.tokenFile + ".tmp", this.tokenFile);
    this.token = token;
  }
  async response(url, options = {}) {
    const controller = new AbortController();
    this.controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const r = await fetch(url, {
        ...options,
        redirect: "error",
        signal: controller.signal,
      });
      const reader = r.body?.getReader();
      let text = "",
        bytes = 0;
      const decode = new TextDecoder();
      if (reader)
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.length;
          if (bytes > 16 * 1024 * 1024) {
            controller.abort();
            throw Error("Spotify response too large.");
          }
          text += decode.decode(value, { stream: true });
        }
      text += decode.decode();
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {}
      return { status: r.status, body };
    } finally {
      clearTimeout(timer);
      this.controllers.delete(controller);
    }
  }
  async requestToken(fields, generation = this.generation) {
    const r = await this.response("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...fields, client_id: this.state.clientID }),
    });
    if (generation !== this.generation)
      throw Error("Spotify operation cancelled.");
    if (r.status !== 200)
      throw Error(
        `Spotify authorization HTTP ${r.status}. Check Client ID, redirect URI and developer app access.`,
      );
    const t = r.body,
      refresh = t?.refresh_token || this.token?.refresh;
    if (
      !t?.access_token ||
      !refresh ||
      !Number.isFinite(t.expires_in) ||
      t.expires_in <= 0
    )
      throw Error("Incomplete Spotify authorization response.");
    await this.saveToken(
      {
        access: t.access_token,
        refresh,
        expires: Date.now() + t.expires_in * 1000,
      },
      generation,
    );
  }
  async get(address, retry = true) {
    s.apiURL(address);
    if (!this.token) throw Error("Connect Spotify first.");
    if (this.token.expires < Date.now() + 60000)
      await this.requestToken({
        grant_type: "refresh_token",
        refresh_token: this.token.refresh,
      });
    const r = await this.response(address, {
      headers: { Authorization: "Bearer " + this.token.access },
    });
    if (r.status === 401 && retry) {
      await this.requestToken({
        grant_type: "refresh_token",
        refresh_token: this.token.refresh,
      });
      return this.get(address, false);
    }
    if (r.status !== 200)
      throw Error(
        `Spotify HTTP ${r.status}. ` +
          ({
            403: "Check developer app access, Premium eligibility, and playlist ownership/collaboration.",
            429: "Rate limited. Wait before trying again; no automatic retry loop was started.",
            401: "Sign-in expired. Connect again.",
          }[r.status] || "Try again later."),
      );
    if (!r.body) throw Error("Invalid Spotify response.");
    return r.body;
  }
  async operation(fn) {
    if (this.state.busy) throw Error("Wait for the current Spotify operation.");
    this.state.busy = true;
    this.emit();
    const generation = this.generation;
    try {
      return await fn(generation);
    } catch (e) {
      if (generation === this.generation) this.state.status = e.message;
      throw e;
    } finally {
      if (generation === this.generation) {
        this.state.busy = false;
        this.emit();
      }
    }
  }
  async connect(clientID) {
    if (this.auth)
      throw Error(
        "Spotify sign-in is already open. Complete it or cancel first.",
      );
    const verifier = randomBytes(48).toString("base64url"),
      state = randomBytes(32).toString("base64url");
    const address = s.authorization(clientID, verifier, state);
    if (this.state.busy) throw Error("Wait for the current Spotify operation.");
    if (this.token && clientID !== this.state.clientID)
      throw Error("Disconnect Spotify before changing the Client ID.");
    this.state.clientID = clientID;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.configFile, JSON.stringify({ clientID }));
    return this.operation(async (generation) => {
      const code = await new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("Content-Security-Policy", "default-src 'none'");
          if (req.method !== "GET" || req.headers.host !== "127.0.0.1:43827") {
            res.writeHead(400);
            res.end("Unexpected callback.");
            return;
          }
          try {
            const code = s.callback(req.url, state);
            res.end(
              "ClipDock received your Spotify approval. You may close this tab.",
            );
            finish(null, code);
          } catch (e) {
            res.writeHead(400);
            res.end(
              "Sign-in was declined or the state did not match. Return to ClipDock.",
            );
            if (
              new URL(req.url, s.redirect).searchParams.get("state") === state
            )
              finish(e);
          }
        });
        const timer = setTimeout(
          () => finish(Error("Spotify sign-in timed out. Connect again.")),
          180000,
        );
        const finish = (error, value) => {
          clearTimeout(timer);
          this.auth = null;
          server.close();
          server.closeAllConnections();
          error ? reject(error) : resolve(value);
        };
        this.auth = {
          cancel: () => finish(Error("Spotify sign-in cancelled.")),
        };
        server.once("error", (e) =>
          finish(
            Error(
              e.code === "EADDRINUSE"
                ? "Port 43827 is in use. Close another ClipDock sign-in and retry."
                : e.message,
            ),
          ),
        );
        server.listen(43827, "127.0.0.1", () => {
          this.state.status =
            "Approve Spotify in your browser. Return here afterward.";
          this.emit();
          Promise.resolve(this.open(address)).catch(finish);
        });
      });
      await this.requestToken(
        {
          grant_type: "authorization_code",
          code,
          code_verifier: verifier,
          redirect_uri: s.redirect,
        },
        generation,
      );
      if (generation !== this.generation) return;
      this.state.connected = true;
      this.state.status = "Spotify connected.";
    });
  }
  async playlists() {
    return this.operation(async (generation) => {
      let next = "https://api.spotify.com/v1/me/playlists?limit=50";
      const seen = new Set(),
        result = [];
      while (next) {
        if (seen.has(next) || seen.size >= 200)
          throw Error(
            "Playlist pagination repeated or exceeded 10,000 entries.",
          );
        seen.add(next);
        const root = await this.get(next);
        if (generation !== this.generation) return;
        if (!Array.isArray(root.items))
          throw Error("Spotify playlists unavailable.");
        for (const p of root.items) {
          if (!p?.id || !p.name) continue;
          s.validID(p.id);
          result.push({
            id: p.id,
            title: p.name,
            count: (p.items || p.tracks)?.total,
            artwork: s.artwork(p.images),
            url: "https://open.spotify.com/playlist/" + p.id,
          });
        }
        next = root.next ? s.apiURL(root.next).href : null;
      }
      this.state.playlists = result;
      this.state.status = `${result.length} playlists loaded.`;
    });
  }
  async tracks(id) {
    return this.operation(async (generation) => {
      if (id !== "liked") {
        s.validID(id);
        if (!this.state.playlists.some((p) => p.id === id))
          throw Error("Choose a loaded playlist.");
      }
      let next =
        "https://api.spotify.com/v1/" +
        (id === "liked" ? "me/tracks" : "playlists/" + id + "/items") +
        "?limit=50";
      const seen = new Set(),
        tracks = [];
      let skipped = 0;
      while (next) {
        if (seen.has(next) || seen.size >= 200)
          throw Error("Track pagination repeated or exceeded 10,000 entries.");
        seen.add(next);
        const root = await this.get(next);
        if (generation !== this.generation) return;
        const p = s.trackPage(root);
        tracks.push(...p.tracks);
        skipped += p.skipped;
        next = root.next ? s.apiURL(root.next).href : null;
      }
      this.state.tracks = tracks;
      this.state.skipped = skipped;
      this.state.selected = [];
      this.state.matches = {};
      this.state.approved = {};
      this.state.auto = {};
      this.autoDone = new Set();
      this.state.playlistTitle =
        id === "liked"
          ? "Liked Songs"
          : this.state.playlists.find((p) => p.id === id).title;
      this.state.status = `${tracks.length} songs loaded · ${skipped} unavailable entries skipped.`;
    });
  }
  select(indices) {
    const available = new Set(this.state.tracks.filter((track) => !track.unavailable).map((track) => track.index));
    if (
      !Array.isArray(indices) ||
      indices.length > PLAYLIST_LIMIT ||
      indices.some((i) => !available.has(i))
    )
      throw Error("Choose available songs from the loaded playlist.");
    this.state.selected = [...new Set(indices)];
    this.emit();
  }
  async downloadPlaylist(format) {
    if (this.state.busy) throw Error("Wait for the current Spotify operation.");
    const generation = this.generation;
    const tracks = this.state.tracks;
    const indices = tracks.filter((track) => !track.unavailable).map((track) => track.index);
    if (!indices.length) throw Error("This playlist has no available songs.");
    this.select(indices);
    await this.autoFindSelected();
    if (generation !== this.generation || tracks !== this.state.tracks) return null;
    const selected = new Set(this.state.selected);
    if (selected.size !== indices.length || indices.some((index) => !selected.has(index) || !this.state.approved[index])) return null;
    return { added: this.enqueue(format), total: indices.length };
  }
  // Candidate sources for one song, best first. YouTube Music songs are tried first (they carry
  // artist, album and exact duration); a plain YouTube search is the fallback. `music: false`
  // keeps the 6.0 search for callers that want it.
  async candidates(track, signal, { music = this.music, fast = false } = {}) {
    const cookies = this.service.state.options.cookieBrowser;
    const cookieArgs = !cookies || cookies === "none" ? [] : ["--cookies-from-browser", cookies];
    let musicMatches = [];
    const suitable = (match) => match.flags.artist && match.flags.title && !match.flags.penalties.length;
    if (music && fast && this.searchMusicCatalog && !cookieArgs.length) {
      const primary = track.artist.split(",")[0].trim();
      const normal = `${track.artist} ${track.title}`;
      const alternate = `${track.title} ${primary} ${track.album || ""}`.trim();
      const results = new Map();
      try {
        for (const query of new Set([normal, alternate])) {
          if (query.length > 600) continue;
          for (const item of await this.searchMusicCatalog(query, signal)) results.set(item.id, item);
          musicMatches = s.rankCandidates(track, [...results.values()]);
          if (musicMatches.some((match) => suitable(match) && match.flags.durDiff != null && match.flags.durDiff <= 5)) {
            return musicMatches;
          }
        }
      } catch (e) {
        if (signal?.aborted || core.classifyError(e?.message).code === "RATE_LIMIT") throw e;
      }
    }
    if (music) {
      try {
        const args = core.musicSearchArgs(track, 3);
        const lookup = async (search, timeout = 90000) => {
          const r = await this.service.engine([...cookieArgs, ...search], { timeout, signal });
          return s.normalizeEntries(core.items(JSON.parse(r.stdout)));
        };
        let searchFully = true;
        if (fast) {
          try {
            const flat = await lookup(["--flat-playlist", ...args], 15000);
            searchFully = flat.length > 0;
            if (flat.length && flat.every((item) => item.duration && (item.artist || item.artists?.length))) {
              if (flat.length) musicMatches = s.rankCandidates(track, flat);
              searchFully = false;
            }
            const title = s.cleanTitle(track.title).tokens;
            const plausible = flat.filter((item) => item.title === "Untitled" ||
              [...s.cleanTitle(item.title).tokens].some((word) => title.has(word)));
            if (searchFully && plausible.length === 1 && plausible[0].title !== "Untitled") {
              const details = await lookup([...args.slice(0, -1), plausible[0].url], 25000);
              const complete = flat.map((item) => details.find((entry) => entry.id === item.id) || item);
              const ranked = s.rankCandidates(track, complete);
              if (details.some((entry) => entry.id === s.autoApproval(ranked))) return ranked;
              if (details.some((entry) => entry.id === plausible[0].id && entry.duration && (entry.artist || entry.artists?.length))) {
                musicMatches = ranked.filter((match) => match.item.id === plausible[0].id);
                searchFully = false;
              }
            }
          } catch (e) {
            if (signal?.aborted || core.classifyError(e?.message).code === "RATE_LIMIT") throw e;
          }
        }
        if (searchFully) {
          const found = await lookup(args, fast ? 35000 : 90000);
          if (found.length) musicMatches = s.rankCandidates(track, found);
        }
      } catch (e) {
        if (signal?.aborted || core.classifyError(e?.message).code === "RATE_LIMIT") throw e;
      }
    }
    if (musicMatches.some((match) => suitable(match) && match.flags.durDiff != null && match.flags.durDiff <= 10)) return musicMatches;
    try {
      const response = await this.service.engine(
        [...cookieArgs, ...core.searchArgs(`${track.artist} ${track.title} official audio`, 5)],
        { timeout: fast ? 20000 : 90000, signal },
      );
      const items = core.items(JSON.parse(response.stdout));
      if (!music) return s.rank(track, items).map((c) => ({ ...c, source: "YouTube" }));
      const existing = new Set(musicMatches.map((match) => match.item.id));
      const fallback = s.rankCandidates(track, s.normalizeEntries(items), "YouTube");
      return [...musicMatches, ...fallback.filter((match) =>
        !existing.has(match.item.id) && (!musicMatches.length || suitable(match)))]
        .sort((a, b) => b.confidence - a.confidence);
    } catch (e) {
      if (signal?.aborted || core.classifyError(e?.message).code === "RATE_LIMIT" || !musicMatches.length) throw e;
      return musicMatches;
    }
  }
  async inspectSource(track, id, signal) {
    const url = "https://www.youtube.com/watch?v=" + id;
    const { stdout } = await this.service.engine(
      core.inspectionArgs({ url }, { ...this.service.state.options, kind: "audio" }),
      { timeout: 25000, signal },
    );
    const item = s.normalizeEntries(core.items(JSON.parse(stdout))).find((entry) => entry.id === id);
    if (!item) throw Error("That YouTube source could not be verified.");
    return s.assess(track, item, "YouTube");
  }
  async match(index, { deep = false, url } = {}) {
    return this.operation(async (generation) => {
      const track = this.state.tracks.find((t) => t.index === index);
      if (!track || track.unavailable) throw Error("Choose an available song.");
      if (url !== undefined) {
        const id = videoId(url);
        if (!id) throw Error("Enter a YouTube or YouTube Music video link.");
        const match = await this.inspectSource(track, id);
        if (generation !== this.generation) return;
        this.state.matches[index] = [match, ...(this.state.matches[index] || []).filter((entry) => entry.item.id !== id)];
        this.state.status = "Source loaded for review.";
        return;
      }
      if (deep) {
        const controller = new AbortController();
        this.controllers.add(controller);
        try {
          const recordings = await this.findRecording(track.isrc, controller.signal);
          const recording = recordings.reduce((best, entry) => {
            const difference = (item) => Math.abs((item.length || 0) / 1000 - track.duration);
            return !best || difference(entry) < difference(best) ? entry : best;
          }, null);
          const linked = recordingSources(recording ? [recording] : []);
          const alternate = {
            ...track,
            title: recording?.title || track.title,
            artist: recording?.["artist-credit"]?.map((artist) => artist.name).filter(Boolean).join(", ") || track.artist,
            album: track.album || recording?.releases?.[0]?.title || "",
          };
          if (generation !== this.generation) return;
          track.recordingSources = linked;
          const relationId = recording?.relations?.map((rel) => videoId(rel.url?.resource)).find(Boolean);
          const matches = relationId
            ? await this.inspectSource(track, relationId, controller.signal).then((match) => [match], () => {
              controller.signal.throwIfAborted();
              return this.candidates(alternate, controller.signal, { fast: true });
            })
            : await this.candidates(alternate, controller.signal, { fast: true });
          if (generation !== this.generation) return;
          this.state.matches[index] = matches.map((match) => s.assess(track, match.item, match.source));
          this.state.status = matches.length ? "Recording sources ready for review." :
            linked.length ? "Recording found. Check the linked services." : "No source found for this recording.";
          return;
        } finally {
          this.controllers.delete(controller);
        }
      }
      delete this.state.approved[index];
      delete this.state.matches[index];
      delete this.state.auto[index];
      this.autoDone.delete(index);
      const matches = await this.candidates(track);
      if (generation !== this.generation) return;
      this.state.matches[index] = matches;
      this.state.status = "Review a source before approving it. Match scores are only a guide.";
    });
  }
  async matchSelected() {
    return this.operation(async (generation) => {
      const selected = new Set(this.state.selected);
      const tracks = this.state.tracks.filter((track) =>
        selected.has(track.index) && !track.unavailable &&
        !this.state.approved[track.index] && !this.state.matches[track.index]?.length);
      if (!tracks.length) return;
      const controller = new AbortController();
      this.batchMatch = controller;
      this.controllers.add(controller);
      let found = 0;
      let missing = 0;
      let complete = 0;
      try {
        for (const track of tracks) {
          if (controller.signal.aborted || generation !== this.generation) break;
          this.state.sourceBatch = { complete, total: tracks.length, title: track.title };
          this.emit();
          try {
            const matches = await this.candidates(track, controller.signal, { music: false });
            if (controller.signal.aborted || generation !== this.generation) break;
            this.state.matches[track.index] = matches;
            if (matches.length) found++;
            else missing++;
          } catch {
            if (controller.signal.aborted || generation !== this.generation) break;
            this.state.matches[track.index] = [];
            missing++;
          }
          complete++;
        }
      } finally {
        this.controllers.delete(controller);
        if (this.batchMatch === controller) this.batchMatch = null;
        if (generation === this.generation) {
          this.state.sourceBatch = null;
          const prefix = controller.signal.aborted ? "Search stopped. " : "";
          this.state.status = `${prefix}Sources found for ${found} of ${complete} searched.${missing ? ` ${missing} need another search.` : ""}`;
        }
      }
    });
  }
  // Find a source for every ticked, unapproved song. A song is approved on its
  // own only when autoApproval says so; the rest keep their ranked candidates for review.
  async autoFindSelected({ force = false } = {}) {
    return this.operation(async (generation) => {
      const selected = new Set(this.state.selected);
      const tracks = this.state.tracks.filter(
        (t) => selected.has(t.index) && !t.unavailable && !this.state.approved[t.index] && (force || !this.autoDone.has(t.index)),
      );
      if (!tracks.length) {
        this.state.status = "Every ticked song already has a source or a search result.";
        return;
      }
      const controller = new AbortController();
      this.batchMatch = controller;
      this.controllers.add(controller);
      const tally = { found: 0, approved: 0, review: 0, none: 0, failed: 0 };
      const total = tracks.length, queue = [...tracks], active = new Map();
      const searches = new Map();
      let complete = 0, limited = false;
      let cooldown = null;
      const stale = () => controller.signal.aborted || generation !== this.generation;
      const publish = () => {
        const first = [...active.values()][0];
        this.state.sourceBatch = { mode: "auto", complete, total, title: first?.title || "", active: [...active.keys()] };
        this.emit();
      };
      const find = async (track) => {
        const existing = this.state.matches[track.index];
        if (!force && existing?.length && existing.every((match) => match.source === "YouTube Music")) return existing;

        const key = JSON.stringify([track.artist, track.title, track.album, track.duration]);
        let pending = searches.get(key);
        if (!pending) {
          pending = this.candidates(track, controller.signal, { fast: true }).catch((error) => {
            searches.delete(key);
            throw error;
          });
          searches.set(key, pending);
        }
        return pending;
      };
      const work = async () => {
        while (!stale() && !limited) {
          const track = queue.shift();
          if (!track) return;
          active.set(track.index, track);
          publish();
          let ranked = null;
          for (let attempt = 0; attempt < 2 && ranked === null; attempt++) {
            try {
              if (cooldown) await cooldown;
              if (stale() || limited) break;
              ranked = await find(track);
            } catch (e) {
              if (stale()) return;
              if (core.classifyError(e?.message).code !== "RATE_LIMIT") break;
              if (attempt === 1) {
                limited = true;
                break;
              }
              if (!cooldown) {
                this.state.status = "YouTube asked ClipDock to slow down. Waiting a minute before the next search.";
                this.emit();
                cooldown = this.pause(core.retryPlan("RATE_LIMIT").delayMs, controller.signal)
                  .finally(() => { cooldown = null; });
              }
            }
          }
          if (stale()) return;
          if (limited && ranked === null) {
            active.delete(track.index);
            return;
          }
          const list = ranked || [];
          this.state.matches[track.index] = list;
          if (list.length) this.autoDone.add(track.index);
          const id = s.autoApproval(list);
          if (list.length) tally.found++;
          else if (ranked === null) tally.failed++;
          else tally.none++;
          if (id) {
            this.state.approved[track.index] = id;
            this.state.auto[track.index] = true;
            tally.approved++;
          } else if (list.length) tally.review++;
          active.delete(track.index);
          complete++;
          publish();
        }
      };
      try {
        await Promise.all(Array.from({ length: Math.min(total, AUTO_FIND_CONCURRENCY) }, work));
      } finally {
        this.controllers.delete(controller);
        if (this.batchMatch === controller) this.batchMatch = null;
        if (generation === this.generation) {
          this.state.sourceBatch = null;
          this.state.status =
            s.autoSummary({ ...tally, stopped: controller.signal.aborted }) +
            (tally.failed ? ` · ${tally.failed} lookup failed (retry available)` : "") +
            (limited ? ". YouTube is limiting searches; wait a few minutes and run it again." : "");
        }
      }
    });
  }
  cancelSourceBatch() {
    this.batchMatch?.abort();
  }
  approve(index, candidateID) {
    const choices = this.state.matches[index];
    if (!choices?.some((c) => c.item.id === candidateID))
      throw Error("Review a current source first.");
    this.state.approved[index] = candidateID;
    delete this.state.auto[index]; // chosen by hand now
    this.emit();
  }
  enqueue(format) {
    const tracks = new Map(this.state.tracks.map((track) => [track.index, track]));
    const pairs = this.state.selected.map((index) => {
      const track = tracks.get(index),
        match = this.state.matches[index]?.find(
          (c) => c.item.id === this.state.approved[index],
        );
      if (!track || !match)
        throw Error("Every selected song needs an approved YouTube source.");
      return { track, item: match.item };
    });
    if (!pairs.length) throw Error("Select songs first.");
    const playlist = this.state.playlistTitle || "Spotify Playlist";
    const options = { ...this.service.state.options, playlistFolder: true };
    const entries = pairs.map((pair) =>
      s.queueEntry(
        pair,
        playlist,
        options,
        format,
      ),
    );
    return this.service.enqueueEntries(entries, PLAYLIST_LIMIT);
  }
  async disconnect() {
    this.generation++;
    this.auth?.cancel();
    for (const c of this.controllers) c.abort();
    this.token = null;
    this.autoDone = new Set();
    fs.rmSync(this.tokenFile, { force: true });
    this.state = {
      ...this.state,
      connected: false,
      busy: false,
      playlists: [],
      tracks: [],
      selected: [],
      matches: {},
      approved: {},
      auto: {},
      playlistTitle: "",
      sourceBatch: null,
      status: "Spotify disconnected.",
    };
    this.emit();
  }
  shutdown() {
    this.generation++;
    this.auth?.cancel();
    for (const c of this.controllers) c.abort();
  }
}
module.exports = { Spotify };
