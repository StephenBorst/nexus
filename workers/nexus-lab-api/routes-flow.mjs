// GET /intel/flow — the Flow Map (borst 2026-12-11; rules app/lib/flowMap.mjs). Every market on the Lab's table, placed
// by its 4h price change vs its 4h open-interest change, from oi:hist (the brain's hourly recording). Reads, in-process:
// the market table (its rows, funding column and the reads holding paper trades) and the regime; then each table coin's
// oi:hist from NEXUS_AGENT through readSeriesStrict (absent = nothing recorded; a failed get = that coin unread, never
// an empty series), and OKX's recorded open interest (okxoi:hist, in coins) for the 19 coins it is kept for, shown beside ours on a tap. $0: no new source, no new recorder, no write but its own 60 s cache. Read-only.

import { swrServe } from "./swrCache.mjs";
import { readSeriesStrict } from "./strictRead.mjs";
import { readBoard } from "./routes-wire.mjs";
import { flowMap, flowWindow, flowReplay, FLOW_DEFAULT_WINDOW } from "../../app/lib/flowMap.mjs";
import { okxOiKey, OKX_OI_COINS } from "./okxOi.mjs";
import { json } from "./shared.mjs";

export const FLOW_CACHE_KEY = "intel:flow:v1"; // the default map (4h, no replay) lives here, as before the windows existed
export const FLOW_TTL_MS = 60_000;
// The table is the map: with it unread there is nothing to draw. Its own stored copy lasts an hour, so after a quiet hour the first
// visitor waits for a whole build (8.9 s on 2026-12-31). At 8 s that visitor got "0 of 0 markets".
const SOURCE_TIMEOUT_MS = 14_000; // the page stops waiting at 15 s (labFeed FETCH_TIMEOUT_MS)

const bare = (c) => String(c || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

/**
 * One cache slot per (window, replay): the default is FLOW_CACHE_KEY itself; every other pair is that key plus a suffix built only from
 * the allowlisted window id and the replay flag, so six slots exist in all and no query string can mint another.
 * @param {unknown} [windowId] normalised here; anything but "1h" | "4h" | "24h" is the default
 * @param {unknown} [replay] only `true` counts (callers normalise the query value with flowReplay)
 * @returns {string}
 */
export function flowCacheKey(windowId = FLOW_DEFAULT_WINDOW, replay = false) {
  const w = flowWindow(windowId);
  const r = replay === true;
  return w === FLOW_DEFAULT_WINDOW && !r ? FLOW_CACHE_KEY : `${FLOW_CACHE_KEY}:${w}${r ? ":replay" : ""}`;
}

/**
 * deps: dispatch (the worker's own handler), now, timeoutMs, window ("1h" | "4h" | "24h"), replay (boolean).
 * @param {any} env
 * @param {{ dispatch?: any, now?: number, timeoutMs?: number, window?: unknown, replay?: boolean }} [deps]
 * @returns {Promise<Record<string, any>>}
 */
export async function composeFlow(env, { dispatch, now = Date.now(), timeoutMs = SOURCE_TIMEOUT_MS, window: win = FLOW_DEFAULT_WINDOW, replay = false } = {}) {
  const [table, regime] = await Promise.all([
    readBoard(dispatch, "/intel/table", timeoutMs),
    readBoard(dispatch, "/intel/regime", timeoutMs),
  ]);
  const coins = Array.isArray(table?.rows) ? [...new Set(table.rows.map((r) => bare(r?.coin)).filter(Boolean))] : [];
  const readAll = (list, key) => Promise.all(list.map((c) => readSeriesStrict(env.NEXUS_AGENT, key(c)).catch(() => null)));
  const okxCoins = coins.filter((c) => OKX_OI_COINS.includes(c));
  const [series, okxSeries] = await Promise.all([readAll(coins, (c) => `oi:hist:PERP_${c}_USDC`), readAll(okxCoins, okxOiKey)]);
  const hists = Object.fromEntries(coins.map((c, i) => [c, series[i]]));
  const okx = Object.fromEntries(okxCoins.map((c, i) => [c, okxSeries[i]]));
  return flowMap({ table, regime, hists, okx, now, window: win, replay });
}

/**
 * GET /intel/flow[?window=1h|4h|24h][&replay=1]. Unknown values fall back to the default (4h, no replay) and its cache slot.
 * @param {string[]} parts
 * @param {Request} request
 * @param {any} env
 * @param {any} [deps]
 * @returns {Promise<Response|null>}
 */
export async function handleFlow(parts, request, env, deps = {}) {
  if (!(parts[0] === "intel" && parts[1] === "flow" && !parts[2] && request.method === "GET")) return null;
  const now = deps.now ?? Date.now();
  let q;
  try { q = new URL(request.url).searchParams; } catch { q = new URLSearchParams(); }
  const windowId = flowWindow(q.get("window"));
  const replay = flowReplay(q.get("replay"));
  // A build with no table (markets unread) is never stored, so it never replaces a good map.
  const { body } = await swrServe({ kv: env.LAB_STORE, key: flowCacheKey(windowId, replay), now, freshMs: FLOW_TTL_MS, waitUntil: deps.waitUntil || null,
    keep: (o) => Array.isArray(o?.points) && !(o.unread || []).includes("markets"), compose: () => composeFlow(env, { ...deps, now, window: windowId, replay }) });
  return json(body, request);
}
