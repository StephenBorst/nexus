// ── GET /agent/:address/fork: a wallet's fork of a strategy beside the original (public, read-only) ──────────────────
// Rules: app/lib/forkRecord.mjs (the numbers), forkConfig.mjs (what it changed), forkExit.mjs (whose fork, since when).
// The original = its own paper wallet, a signed claim, else its house run (paperRun.mjs, as /proof/paper reads it). Reads both
// whole records and writes nothing. A record that can't be read = 503, never "no trades".
// settledFork: the one place a config being stored gets its fork start (the server's clock, never the request's).
import { isFork, settleFork } from "../../app/lib/forkExit.mjs";
import { forkChanges } from "../../app/lib/forkConfig.mjs";
import { sideRecord, forkRows, originalRows, compareLine, COMPARE_LINE } from "../../app/lib/forkRecord.mjs";
import { shortName } from "../../app/lib/strategyNames.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";
import { paperFeeRate } from "../../app/lib/paperCosts.mjs";
import { fundingByHour } from "../../app/lib/funding.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { withFullRecord } from "./runLedger.mjs";
import { fundingHistory } from "./paperCostsRead.mjs";
import { readPaperClaims } from "./routes-paperclaim.mjs";

export const FORK_UNREAD = Object.freeze({ error: "store_unread", hint: "Couldn’t read your saved agent, so nothing was changed. Try again in a minute." });
const isDoc = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The config to store. Only a config that names a fork reads anything. An unread stored config throws (SeriesUnread): guessing
 *  would restart the fork's record. */
export async function settledFork(kv, address, next, now = Date.now()) {
  if (next?.fork == null && next?.forkExit == null) return next;
  return settleFork(next, await readJsonStrict(kv, `agent:config:${address}`, { isShape: isDoc }), now);
}

/** @returns {Promise<{ status: number, body: object }>} */
export async function forkFor(address, env) {
  const kv = env.NEXUS_AGENT || env.LAB_STORE, addr = String(address || "").toLowerCase();
  const unread = (what) => ({ status: 503, body: { ok: false, error: "fork_unread", what } });
  const doc = (k) => readJsonStrict(kv, k, { isShape: isDoc });
  let config, state, original, wallet;
  try { [config, state] = await Promise.all([doc(`agent:config:${addr}`), doc(`agent:state:${addr}`)]); } catch { return unread("your agent"); }
  if (config?.mode !== "PAPER" || !isFork(config) || !(Number(config.fork.at) > 0)) return { status: 404, body: { ok: false, error: "no_fork" } };
  const { of, at } = config.fork;
  try {
    wallet = paperRun(of, null, null, { wallet: (await readPaperClaims(env))[of]?.wallet || null })?.wallet?.toLowerCase();
    if (!wallet) return { status: 404, body: { ok: false, error: "no_original_run", of } };
    original = await doc(`agent:state:${wallet}`);
  } catch { return unread("the original’s record"); }
  try { [state, original] = [await withFullRecord(env, addr, state), await withFullRecord(env, wallet, original)]; } catch { return unread("a trade record"); }
  const since = Math.max(Number(at), Number(state?.paper_reset_at) || Date.parse(state?.paper_reset_at) || 0);
  const mine = forkRows(state, config.fork), theirs = originalRows(original, since);
  const symbols = [...new Set([...mine, ...theirs].map((t) => t.symbol))];
  const history = fundingHistory(kv), hist = await Promise.all(symbols.map(history));
  const fmaps = new Map(symbols.map((s, i) => [s, fundingByHour(hist[i] || [], s)]));
  const how = { feeBps: paperFeeRate(env.PAPER_TAKER_FEE_BPS).feeBps, fmapOf: (s) => fmaps.get(s) };
  const a = sideRecord(mine, how), b = sideRecord(theirs, how), pos = state?.current_position;
  return {
    status: 200,
    body: {
      ok: true, of, name: shortName(of), since, changes: forkChanges(config), mine: a, original: b,
      open: pos?.fork_of === of && Number(pos.fork_at) === Number(at) ? 1 : 0, line: compareLine(a, b), basis: COMPARE_LINE,
    },
  };
}
