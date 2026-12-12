// ── GET /signals/wide-stop/:read — the wide stop, one read (docs/research/exit-wide-stop-prereg.md, signed 2026-12-11) ──
// What /proof shows beside a read's house verdict, in one request: its Part 1 row (the same events on both stops, from the
// stored scoreboard's `wideStop` block, as built) and its wide-stop paper run (the recorded verdict under its own key,
// else the live judgment: a count before 30). Public, read-only, writes nothing. Each half reads on its own: an unread one
// is named (`part1Error` / `runError`), never blank and never a zero.
import { WIDE_STOP_READS } from "../../app/lib/wideStop.mjs";
import { WIDE_JUDGMENTS, judgmentLine } from "../../app/lib/paperJudge.mjs";
import { badgeLine } from "../../app/lib/badgeBar.mjs";
import { storedScoreboard } from "./routes-readsignals.mjs";
import { readRecordedJudgment, liveJudgment, PJUDGE_WIDE_KEY, FUNDWAIT_WIDE_KEY } from "./paperJudge.mjs";
import { parityEvents } from "./parityEvents.mjs";

const reply = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": status === 200 ? "public, max-age=60" : "no-store", "Access-Control-Allow-Origin": "*" },
});

/** The run, slim: what the words need (app/lib/wideStopView.mjs), never the 30 trades as judged. */
export function slimRun(j, recorded) {
  if (!j) return null;
  return {
    verdict: j.verdict, recorded: !!recorded, target: j.target ?? null, count: j.count ?? null, remaining: j.remaining ?? null,
    meanNetBps: j.meanNetBps ?? null, judgedAt: j.judgedAt ?? null, signedAt: j.signedAt ?? null, wallet: j.wallet ?? null,
    line: judgmentLine(j), badgeLine: recorded && j.verdict === "PASS" ? badgeLine(j) : null,
  };
}

export async function handleWideStop(parts, request, env, { scorecardKey, nowMs = Date.now(), eventsFor = parityEvents } = {}) {
  if (!(parts[0] === "signals" && parts[1] === "wide-stop" && parts.length === 3)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return reply({ error: "method not allowed" }, 405);
  const read = String(parts[2] || "").slice(0, 64);
  if (!WIDE_STOP_READS.includes(read)) return reply({ ok: false, error: "not_in_the_test", read }, 404);

  let part1 = null, part1Error = null;
  try {
    const sc = await storedScoreboard(env, scorecardKey);
    const w = sc?.wideStop;
    if (!sc) part1Error = "scoreboard_unread";
    else if (!w) part1Error = "not_built_yet";
    else if (w.error || !Array.isArray(w.reads)) part1Error = w.error || "unread";
    else {
      const row = w.reads.find((r) => r?.axis === read);
      if (!row || row.error) part1Error = row?.error || "unread";
      else part1 = { ...row, line: w.line, contracts: w.contracts, feeBps: w.feeBps, randomRuns: w.randomRuns, randomMetric: w.randomMetric, builtAt: sc.asOf ?? null };
    }
  } catch { part1Error = "scoreboard_unread"; }

  let run = null, runError = null;
  try {
    const recorded = await readRecordedJudgment(env, read, PJUDGE_WIDE_KEY);
    const j = recorded || (await liveJudgment(env, read, { nowMs, eventsFor, judgments: WIDE_JUDGMENTS, fundKey: FUNDWAIT_WIDE_KEY }));
    run = slimRun(j, !!recorded);
    if (!run) runError = "unread";
  } catch { runError = "unread"; }

  return reply({ ok: true, asOf: new Date(nowMs).toISOString(), read, part1, ...(part1Error ? { part1Error } : {}), run, ...(runError ? { runError } : {}) });
}
