// The hourly settling job, and whether it is really settling (2026-12-27). Order matters:
//   1. every public call against the hourly bars (grading.mjs runGradePass), then every open minute-checked call with no trigger
//      (minuteGrader.mjs, full): each on its own, so one failing doesn't stop the other. A market confirmed gone closes its calls void;
//   2. are the open calls' markets still on Orderly? (marketGone.mjs; what it learns counts from the next run);
//   3. what couldn't be checked, kept in LAB_STORE `ops:settle:last` for the owner's digest: a coin with no prices for STUCK_MS, a
//      wallet whose record doesn't read;
//   4. the job's heartbeat (jobBeats.mjs `settle`), ONLY when both passes ran to the end and most wallets were read. It going late is
//      the alert that settling has stopped. One stuck coin doesn't hold it back, so it can't hide a real stop.
import { runGradePass } from "./grading.mjs";
import { runMinuteGrades } from "./minuteGrader.mjs";
import { GONE_KEY, marketStates, nextGone, confirmedGone } from "./marketGone.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { stampJob } from "./jobBeats.mjs";

export const SETTLE_LAST_KEY = "ops:settle:last";
export const STUCK_MS = 6 * 3600_000;
export const UNREAD_RUNS = 3;
const NAMED_MAX = 5;

const isDoc = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const say = (e) => String(e?.message || e).slice(0, 160);

export async function runSettlement(env, { get, now = Date.now, sleep, mapOpts } = {}) {
  const kv = env.LAB_STORE, at = now();
  let state = null; // null = unread: nothing is voided this run and nothing is written over it
  try { state = await readJsonStrict(kv, GONE_KEY, { empty: {}, isShape: isDoc }); } catch (e) { console.error("[settle]", say(e)); }
  const gone = state ? confirmedGone(state) : null;

  let pass, sweep;
  try { pass = await runGradePass(env, { gone, now, sleep }); } catch (e) { pass = { error: say(e) }; console.error("[settle] hourly pass failed:", say(e)); }
  try { sweep = await runMinuteGrades(env, { full: true, gone, nowMs: now, sleep, mapOpts }); } catch (e) { sweep = { error: say(e) }; console.error("[settle] minute sweep failed:", say(e)); }

  if (state && pass.openSymbols) {
    try {
      const next = nextGone(state, await marketStates(pass.openSymbols, { ...(get ? { get } : {}), mapOpts }), at);
      if (JSON.stringify(next) !== JSON.stringify(state)) await kv.put(GONE_KEY, JSON.stringify(next));
    } catch (e) { console.error("[settle] market check failed:", say(e)); }
  }

  const finished = !pass.error && !pass.skipped && !sweep.error && !sweep.skipped;
  const unread = [...new Set([...(pass.unread || []), ...(sweep.unread || [])])];
  const ok = finished && pass.wallets > 0 && unread.length <= pass.wallets / 2;
  let prev = null;
  try { prev = await readJsonStrict(kv, SETTLE_LAST_KEY, { isShape: isDoc }); } catch { /* the counts below start again */ }
  if (finished) {
    const noPrices = {};
    for (const [s, n] of [...Object.entries(pass.noPrices), ...Object.entries(sweep.noPrices)]) if (!gone?.has(s)) noPrices[s] = { n: (noPrices[s]?.n || 0) + n, since: prev?.noPrices?.[s]?.since ?? at };
    const wallets = Object.fromEntries(unread.map((w) => [w, { runs: (prev?.wallets?.[w]?.runs || 0) + 1 }]));
    try { await kv.put(SETTLE_LAST_KEY, JSON.stringify({ at, ok, settled: pass.graded + sweep.graded, voided: pass.voided + sweep.voided, wallets, noPrices })); }
    catch (e) { console.error("[settle] note not saved:", say(e)); }
  }
  if (ok) await stampJob(env, "settle", at);
  return { ok, pass, sweep, unread: unread.length };
}

/** "Needs you" items for the owner's digest, each alerted once. Nothing while the job itself is failing: its late heartbeat says that. */
export function settleItems(last) {
  if (!last?.ok) return [];
  const out = Object.entries(last.noPrices || {}).filter(([, s]) => last.at - s.since >= STUCK_MS).slice(0, NAMED_MAX).map(([sym, s]) => ({
    key: `settle:${sym}`,
    text: `${s.n} open call${s.n === 1 ? "" : "s"} on ${sym.replace(/^PERP_|_USDC$/g, "")} can't be checked: Orderly's prices for it haven't loaded since ${new Date(s.since).toISOString().slice(0, 16).replace("T", " ")} UTC, and Orderly hasn't said the market is gone. Every other call settles as usual.`,
  }));
  for (const [w, x] of Object.entries(last.wallets || {}).filter(([, v]) => v.runs >= UNREAD_RUNS).slice(0, NAMED_MAX)) {
    out.push({ key: `settle:wallet:${w}`, text: `The saved calls of ${w.slice(0, 6)}…${w.slice(-4)} haven't been readable for ${x.runs} hourly runs, so none of them settle. The other wallets read fine.` });
  }
  return out;
}
