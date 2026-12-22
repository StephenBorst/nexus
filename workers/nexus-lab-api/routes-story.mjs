// GET /signals/story — the market story line, the family radar and the agreement line (rules app/lib/marketStory.mjs,
// families app/lib/engineFamilies.mjs). Read-only, public. Reads each registered read's paper bot: exec's state plus, past
// its 50-row window, the permanent trade ledger (runLedger.mjs), then each traded market's recorded funding and the stored
// regime. A bot that can't be read is named in `unread` and counted out, never read as "no trades"; unread claims fail the
// build (a claimed read's house run would be counted as its run). Stored 3 min, served stale while it refreshes.
// Any site may read it (ACAO "*", like /calls/pulse): public numbers, and the landing page draws them.

import { swrServe } from "./swrCache.mjs";
import { readJsonStrict, readSeriesStrict } from "./strictRead.mjs";
import { withFullRecord } from "./runLedger.mjs";
import { readPaperClaims } from "./routes-paperclaim.mjs";
import { OVERLAP_PAIRS } from "./axisbt.mjs";
import { REGIME_KEY, REGIME_STALE_MS } from "./regime.mjs";
import { json } from "./shared.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";
import { rowsSinceStart } from "../../app/lib/runLedger.mjs";
import { fundingByHour } from "../../app/lib/funding.mjs";
import { paperFeeRate } from "../../app/lib/paperCosts.mjs";
import { marketStory } from "../../app/lib/marketStory.mjs";

export const STORY_CACHE_KEY = "signals:story:v1";
export const STORY_FRESH_MS = 3 * 60_000;
/** More unread bots than this and the build isn't stored: the last good one keeps serving. */
export const STORY_MAX_UNREAD = 2;

const isDoc = (v) => typeof v === "object" && !Array.isArray(v);

async function readBot(env, axis, claims) {
  const wallet = paperRun(axis, null, null, { wallet: claims[axis]?.wallet || null })?.wallet;
  if (!wallet) return { axis, unread: true };
  try {
    const stored = await readJsonStrict(env.NEXUS_AGENT || env.LAB_STORE, `agent:state:${wallet.toLowerCase()}`, { isShape: isDoc });
    if (!stored) return { axis, unread: true };
    const state = await withFullRecord(env, wallet, stored);
    const p = state.current_position;
    const open = p?.paper && p.symbol && (p.direction === "LONG" || p.direction === "SHORT") ? { coin: p.symbol, side: p.direction } : null;
    return { axis, rows: rowsSinceStart(state, state.paper_trades), open };
  } catch { return { axis, unread: true }; }
}

export async function composeStory(env, { now = Date.now() } = {}) {
  const claims = await readPaperClaims(env);
  const bots = await Promise.all(REGISTERED_READS.map((r) => readBot(env, r.axis, claims)));
  const symbols = [...new Set(bots.flatMap((b) => (b.rows || []).map((t) => t.symbol)))];
  // Unread funding = null: marketStory leaves those trades out and says how many.
  const funding = await Promise.all(symbols.map((s) => readSeriesStrict(env.NEXUS_AGENT || env.LAB_STORE, `oi:hist:${s}`).then(fundingByHour, () => null)));
  let regime = null;
  try { regime = await readJsonStrict(env.LAB_STORE, REGIME_KEY, { isShape: isDoc }); } catch { regime = null; }
  const btc4h = regime && now - Number(regime.builtAt) <= REGIME_STALE_MS ? regime.trend?.state ?? null : null;
  return marketStory({
    bots, fundingBySymbol: Object.fromEntries(symbols.map((s, i) => [s, funding[i]])),
    feeBps: paperFeeRate(env.PAPER_TAKER_FEE_BPS).feeBps, pairs: OVERLAP_PAIRS, btc4h, now,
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
