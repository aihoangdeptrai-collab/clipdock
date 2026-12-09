// One source for every queue count on screen. Groups:
//   attention   = failed jobs
//   downloading = running or paused jobs (plus `linger`: finished cards still being sent off)
//   waiting     = queued jobs
//   done        = completed today, newest first; `doneShown` is what the Queue page renders
// tab count = downloading + waiting + attention. Group headings use the rendered rows.
const sameDay = (t) => new Date(t).toDateString() === new Date().toDateString();

export function queueGroups(jobs, { linger = new Set(), doneLimit = 6 } = {}) {
  const attention = jobs.filter((j) => j.status === "failed");
  const downloading = jobs.filter((j) => j.status === "running" || j.status === "paused" || linger.has(j.id));
  const waiting = jobs.filter((j) => j.status === "queued");
  const done = jobs
    .filter((j) => j.status === "completed" && !linger.has(j.id) && sameDay(j.createdAt))
    .sort((a, b) => b.createdAt - a.createdAt);
  const doneShown = done.slice(0, doneLimit);
  const running = jobs.filter((j) => j.status === "running");
  return {
    attention, downloading, waiting, done, doneShown,
    counts: {
      attention: attention.length,
      downloading: downloading.length,
      waiting: waiting.length,
      done: doneShown.length,
      running: running.length,
      tab: downloading.length + waiting.length + attention.length,
    },
    percent: running.length ? running.reduce((t, j) => t + (Number(j.progress) || 0), 0) / running.length : 0,
  };
}

export function queueLine(c) {
  return [
    c.downloading && `${c.downloading} downloading`,
    c.waiting && `${c.waiting} waiting`,
    c.attention && `${c.attention} need${c.attention === 1 ? "s" : ""} attention`,
  ].filter(Boolean).join(", ");
}
