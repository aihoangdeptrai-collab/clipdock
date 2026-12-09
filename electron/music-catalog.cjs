"use strict";

const { AsyncLocalStorage } = require("node:async_hooks");

const requests = new AsyncLocalStorage();
let session;

function client() {
  if (!session) {
    session = import("youtubei.js").then(({ Innertube }) =>
      Innertube.create({
        retrieve_player: false,
        generate_session_locally: true,
        fetch: async (input, options) => {
          const timeout = AbortSignal.timeout(6000);
          const signals = [timeout, requests.getStore(), options?.signal].filter(Boolean);
          const response = await fetch(input, { ...options, signal: AbortSignal.any(signals) });
          if (response.status === 429) throw Error("HTTP Error 429: Too Many Requests");
          return response;
        },
      }),
    ).catch((error) => {
      session = undefined;
      throw error;
    });
  }
  return session;
}

async function searchMusicCatalog(query, signal) {
  const yt = await client();
  signal?.throwIfAborted();
  return requests.run(signal, async () => {
    const results = await yt.music.search(query, { type: "song" });
    return (results.songs?.contents ?? []).slice(0, 12).flatMap((song) => {
      if (!/^[\w-]{11}$/.test(song.id || "") || !song.title) return [];
      const artists = song.artists?.map(({ name }) => name).filter(Boolean) || [];
      return [{
        id: song.id,
        url: "https://www.youtube.com/watch?v=" + song.id,
        title: song.title,
        artist: artists[0],
        artists,
        uploader: artists.join(", "),
        album: song.album?.name,
        duration: song.duration?.seconds,
        thumbnail: song.thumbnails?.[0]?.url,
      }];
    });
  });
}

module.exports = { searchMusicCatalog };
