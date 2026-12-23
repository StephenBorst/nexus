// The strategies' status line, server side: routes-wire.mjs serves it as `pipeline` on /intel/wire. Two facts per read,
// both set by hand in the registry (readPipeline.mjs): is it running, is it live. Pure, tested (wirePipeline.test.mjs).

/** "34 running · 0 live" (+ " · 1 stopped" only when there is one). */
export function statusLine(counts) {
  if (!counts) return "The strategies’ status is unread right now.";
  return `${counts.running} running · ${counts.live} live${counts.stopped ? ` · ${counts.stopped} stopped` : ""}`;
}

/** The counts and their line. null = the scoreboard is unread. */
export function pipelineStatus(sc) {
  if (!Array.isArray(sc?.pipeline?.reads)) return null;
  const counts = { running: 0, stopped: 0, live: 0 };
  for (const r of sc.pipeline.reads) {
    if (r?.status === "stopped") counts.stopped++; else counts.running++;
    if (r?.status !== "stopped" && r?.live === true) counts.live++;
  }
  return { counts, line: statusLine(counts) };
}
