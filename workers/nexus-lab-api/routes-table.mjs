// GET /intel/table — the market table (rules app/lib/marketTable.mjs, borst 2026-11-20): one row per Orderly perp with
// ≥ $30k open interest, each input in its own column. Reads Orderly's all-markets list once (the same reader as the
// mispriced board), then, in-process: the venues board, smart-money consensus, the forecasts board, the news wire and
// every registered read's paper run. Read-only, 60 s cache. A failed source leaves its column unread and named.
// v2 (borst 2026-12-06, the Lab synthesis pass): + `hero` (the Hero Table: 5 columns, every cell a finished string,
// rows already in order) + `inspect` (per coin: raw numbers, the reads on it, its recent paper fills), built by
// app/lib/heroTable.mjs from the same inputs plus the scoreboard's served stages and the recorded paper verdicts (read
// the way the Wire reads them). The v1 fields stay until no page reads them.

import { swrServe } from "./swrCache.mjs";
import { marketTable } from "../../app/lib/marketTable.mjs";
import { heroTable } from "../../app/lib/heroTable.mjs";
import { withConfluence } from "../../app/lib/heroConfluence.mjs";
import { withCloseWraps } from "../../app/lib/paperCloseWrap.mjs";
import { readVolAt } from "./closeWrapVol.mjs";
import { OVERLAP_PAIRS } from "./axisbt.mjs";
import { PROMOTION_LOCKS } from "../../app/lib/promotionLocks.mjs";
import { readNews } from "./routes-news.mjs";
import { readBoard, readPaperRuns } from "./routes-wire.mjs";
import { json } from "./shared.mjs";

export const TABLE_CACHE_KEY = "intel:table:v2"; // v2 (2026-12-06): + hero + inspect
export const TABLE_TTL_MS = 60_000;
const SOURCE_TIMEOUT_MS = 8_000;

/** deps: futures() → Orderly rows (index.js fetchAllFutures), dispatch, news, now, timeoutMs. */
export async function composeTable(env, { futures, dispatch, news = (e) => readNews(e), now = Date.now(), timeoutMs = SOURCE_TIMEOUT_MS } = {}) {
  const [rows, venues, smart, forecasts, wire, paperRuns, sc, pv, regime, volAt] = await Promise.all([
    Promise.resolve().then(() => futures()).then((r) => (Array.isArray(r) && r.length ? r : null)).catch(() => null),
    readBoard(dispatch, "/intel/funding-venues", timeoutMs),
    readBoard(dispatch, "/smart/consensus", timeoutMs),
    readBoard(dispatch, "/intel/forecasts", timeoutMs),
    Promise.resolve().then(() => news(env)).catch(() => null),
    readPaperRuns(dispatch, timeoutMs).catch(() => null),
    readBoard(dispatch, "/intel/axis-backtest", timeoutMs),
    readBoard(dispatch, "/signals/paper-verdicts", timeoutMs),
    readBoard(dispatch, "/intel/regime", timeoutMs), // the 4h regime (regime.mjs): named on a confluence line, never counted as a read
    readVolAt(env), // BTC's vol word at a close's own time (closeWrapVol.mjs): the regime's own helper over the recorded tape
  ]);
  const t = marketTable({ futures: rows, venues, smart, forecasts, news: wire, paperRuns, now });
  // A verdict counts only as the Wire and /proof read it; an unread verdict list = no read is CLEARED (isCleared needs a
  // recorded PASS), so the stage word can never claim more than the board does.
  const judgments = pv?.ok && pv.verdicts && typeof pv.verdicts === "object" ? pv.verdicts : {};
  const built = heroTable({ table: t, sc, paperRuns, judgments, locks: PROMOTION_LOCKS, now });
  // Plain-fact confluence (borst 2026-12-07, synthesis pass step 3): one finished string on a coin's first row + its inspect
  // entry when 2+ independent reads hold the same side; no line = no key (app/lib/heroConfluence.mjs).
  const { hero, inspect } = withConfluence(built, { sc, paperRuns, regime, pairs: OVERLAP_PAIRS, now });
  // Close post-mortem wraps (borst 2026-12-07, synthesis pass step 4): one finished string on each close fill in
  // inspect[COIN].fills; no wrap = no key (app/lib/paperCloseWrap.mjs).
  const closes = withCloseWraps({ hero, inspect }, { paperRuns, volAt });
  const unread = [...t.unread, ...(sc ? [] : ["scoreboard"]), ...(!sc || pv?.ok ? [] : ["paper verdicts"]), ...(regime ? [] : ["regime"]), ...closes.unread];
  return { v: 2, builtAt: now, ...t, unread, hero: closes.hero, inspect: closes.inspect };
}

export async function handleTable(parts, request, env, deps = {}) {
  if (!(parts[0] === "intel" && parts[1] === "table" && !parts[2] && request.method === "GET")) return null;
  const now = deps.now ?? Date.now();
  // A visitor never waits on a build while a copy exists (swrCache.mjs); a build with no markets is never stored, so
  // it never replaces a good table and the next request tries again.
  const { body } = await swrServe({ kv: env.LAB_STORE, key: TABLE_CACHE_KEY, now, freshMs: TABLE_TTL_MS, waitUntil: deps.waitUntil || null,
    keep: (o) => Array.isArray(o?.rows) && o.rows.length > 0, compose: () => composeTable(env, { ...deps, now }) });
  return json(body, request);
}
