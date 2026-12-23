// ── GET /signals/wide-stop/:read — the wide stop, one read (docs/research/exit-wide-stop-prereg.md, signed 2026-12-11) ──
// What /proof shows beside a read's own run, in one request: its Part 1 row (the same events on both stops, from the
// stored scoreboard's `wideStop` block, as built) and its wide-stop paper run as a count of closed trades. Public,
// read-only, writes nothing. Each half reads on its own: an unread one is named (`part1Error` / `runError`), never blank
// and never a zero.
import { WIDE_STOP_READS } from "../../app/lib/wideStop.mjs";
import { HOUSE_PAPER_WIDE_IDS } from "../../app/lib/housePaper.mjs";
import { registrationFor } from "../../app/lib/readPipeline.mjs";
import { countedPaperTrades } from "../../app/lib/paperRun.mjs";
import { storedScoreboard } from "./routes-readsignals.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { withFullRecord } from "./runLedger.mjs";

const reply = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": status === 200 ? "public, max-age=60" : "no-store", "Access-Control-Allow-Origin": "*" },
});

/** The wide run as a count: { wallet, count }, or count null when exec hasn't started it yet. */
async function wideRun(env, read) {
  const wallet = HOUSE_PAPER_WIDE_IDS[read];
  const state = await readJsonStrict(env.NEXUS_AGENT || env.LAB_STORE, `agent:state:${wallet.toLowerCase()}`, { empty: null });
  if (!state) return { wallet, count: null };
  return { wallet, count: countedPaperTrades(await withFullRecord(env, wallet, state), registrationFor(read)?.registeredAt) };
}

export async function handleWideStop(parts, request, env, { scorecardKey, nowMs = Date.now() } = {}) {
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
  try { run = await wideRun(env, read); } catch { runError = "unread"; }

  return reply({ ok: true, asOf: new Date(nowMs).toISOString(), read, part1, ...(part1Error ? { part1Error } : {}), run, ...(runError ? { runError } : {}) });
}
