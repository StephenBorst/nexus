// GET /signals/story — the market story line, the family radar, the agreement line and the open board (rules app/lib/marketStory.mjs,
// families app/lib/engineFamilies.mjs). Read-only, public. Reads each registered read's paper bot: exec's state plus, past
// its 50-row window, the permanent trade ledger (runLedger.mjs), then each traded market's recorded funding and the stored
// regime. A bot that can't be read is named in `unread` and counted out, never read as "no trades"; unread claims fail the
// build (a claimed read's house run would be counted as its run). Stored 3 min, served stale while it refreshes.
// Any site may read it (ACAO "*", like /calls/pulse): public numbers, and the landing page draws them.

import { swrServe } from "./swrCache.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { withFullRecord } from "./runLedger.mjs";
import { readPaperClaims } from "./routes-paperclaim.mjs";
import { fundingHistory } from "./paperCostsRead.mjs";
import { AXES, OVERLAP_PAIRS } from "./axisbt.mjs";
import { REGIME_KEY, REGIME_STALE_MS } from "./regime.mjs";
import { readBookCosts } from "./paperBooks.mjs";
import { json } from "./shared.mjs";
import { REGISTERED_READS, registrationFor } from "../../app/lib/readPipeline.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";
import { recordStart, rowsSinceStart } from "../../app/lib/runLedger.mjs";
import { YARDSTICK_IDS } from "../../app/lib/housePaper.mjs";
import { splitLabel } from "../../app/lib/signalCard.mjs";
import { fundingByHour } from "../../app/lib/funding.mjs";
import { paperFeeRate } from "../../app/lib/paperCosts.mjs";
import { marketStory } from "../../app/lib/marketStory.mjs";

export const STORY_CACHE_KEY = "signals:story:v3";
export const STORY_FRESH_MS = 3 * 60_000;
/** More unread bots than this and the build isn't stored: the last good one keeps serving. */
export const STORY_MAX_UNREAD = 2;

const isDoc = (v) => typeof v === "object" && !Array.isArray(v);

const LABELS = new Map(AXES.map((a) => [a.name, splitLabel(a.label).main]));

/** One bot's record: its closed rows since it started and its open trade. `absent: "fresh"` = no state yet means the hourly
 *  setup job hasn't created it, not that it couldn't be read. */
async function readBot(env, axis, wallet, { absent = "unread" } = {}) {
  if (!wallet) return { axis, unread: true };
  try {
    const stored = await readJsonStrict(env.NEXUS_AGENT || env.LAB_STORE, `agent:state:${wallet.toLowerCase()}`, { isShape: isDoc });
    if (!stored) return absent === "fresh" ? { axis, rows: [], open: null, since: null } : { axis, unread: true };
    const state = await withFullRecord(env, wallet, stored);
    // Dollars count from the signed start too: a pre-start fill stays in the ledger, out of every total.
    // The open trade and the record's start day read the same start (paperRun.mjs does): a position opened
    // before `registeredAt` is not counted as held, and "Since" is when counting starts, not when the
    // house run was created ahead of it (quiet_reclaim: created Dec 24, counts from Dec 25).
    const regMs = Date.parse(registrationFor(axis)?.registeredAt || "");
    const p = state.current_position;
    const pOpened = p ? (typeof p.opened_at === "number" ? p.opened_at : Date.parse(p.opened_at)) : NaN;
    const open = p?.paper && p.symbol && (p.direction === "LONG" || p.direction === "SHORT")
      && (!Number.isFinite(regMs) || !Number.isFinite(pOpened) || pOpened >= regMs)
      ? { coin: p.symbol, side: p.direction } : null;
    const rows = rowsSinceStart(state, state.paper_trades).filter((t) => !Number.isFinite(regMs) || (Date.parse(t.opened_at) || 0) >= regMs);
    const since = Math.max(recordStart(state) || 0, Number.isFinite(regMs) ? regMs : 0);
    return { axis, rows, open, since: since || null };
  } catch { return { axis, unread: true }; }
}

/** Every registered strategy's record, named and switched as the registry has it (also the coin drawer's history). */
export const readBots = (env, claims) => Promise.all(REGISTERED_READS.map(async (r) => ({
  ...await readBot(env, r.axis, paperRun(r.axis, null, null, { wallet: claims[r.axis]?.wallet || null })?.wallet), name: LABELS.get(r.axis), direction: r.side || "BOTH", status: r.status, live: r.live,
})));

/** The coin flip and family agreement: the same reading, in no total. */
export const readYardsticks = (env) => Promise.all(Object.entries(YARDSTICK_IDS).map(([name, id]) => readBot(env, name, id, { absent: "fresh" })));

/** Recorded funding by hour for every market these bots traded. Unread = null: a trade there is left out and counted. The
 *  kept history, not the 91-day window: an all-time total needs the funding of its oldest trade (histArchive.mjs). */
export async function readFunding(env, bots) {
  const symbols = [...new Set(bots.flatMap((b) => (b.rows || []).map((t) => t.symbol)))];
  const history = fundingHistory(env.NEXUS_AGENT || env.LAB_STORE);
  return Object.fromEntries(await Promise.all(symbols.map(async (s) => { const rows = await history(s); return [s, rows ? fundingByHour(rows, s) : null]; })));
}

export async function composeStory(env, { now = Date.now() } = {}) {
  const claims = await readPaperClaims(env);
  // The slippage column stands beside the record: unread, it says so, and the record is served as ever.
  const [bots, yardsticks, books] = await Promise.all([
    readBots(env, claims), readYardsticks(env),
    readBookCosts(env).catch((e) => { console.error("[story] slippage unread:", String(e?.message || e)); return null; }),
  ]);
  const fundingBySymbol = await readFunding(env, [...bots, ...yardsticks]);
  let regime = null;
  try { regime = await readJsonStrict(env.LAB_STORE, REGIME_KEY, { isShape: isDoc }); } catch { regime = null; }
  const btc4h = regime && now - Number(regime.builtAt) <= REGIME_STALE_MS ? regime.trend?.state ?? null : null;
  return marketStory({
    bots, fundingBySymbol,
    feeBps: paperFeeRate(env.PAPER_TAKER_FEE_BPS).feeBps, pairs: OVERLAP_PAIRS, btc4h, now, yardsticks, books,
  });
}

/** json() with the story's open CORS: the same answer for every origin, so no cache can hand one site another's header. */
const reply = (body, request, status = 200) => {
  const res = json(body, request, status);
  res.headers.set("Access-Control-Allow-Origin", "*");
  return res;
};

export async function handleStory(parts, request, env, deps = {}) {
  if (!(parts[0] === "signals" && parts[1] === "story" && parts.length === 2 && request.method === "GET")) return null;
  const now = deps.now ?? Date.now();
  try {
    const { body } = await swrServe({ kv: env.LAB_STORE, key: STORY_CACHE_KEY, now, freshMs: STORY_FRESH_MS, waitUntil: deps.waitUntil || null,
      keep: (o) => o.unread.length <= STORY_MAX_UNREAD, compose: () => composeStory(env, { now }) });
    return reply(body, request);
  } catch (e) {
    console.error("[story] unread:", String(e?.message || e));
    return reply({ ok: false, error: "story_unread" }, request, 503);
  }
}
