// GET /intel/flow — the Flow Map (borst 2026-12-11; rules app/lib/flowMap.mjs). Every market on the Lab's table, placed
// by its 4h price change vs its 4h open-interest change, from oi:hist (the brain's hourly recording). Reads, in-process:
// the market table (its rows, funding column and the reads holding paper trades) and the regime; then each table coin's
// oi:hist from NEXUS_AGENT through readSeriesStrict (absent = nothing recorded; a failed get = that coin unread, never
// an empty series). $0: no new source, no new recorder, no write but its own 60 s cache. Read-only.

import { swrServe } from "./swrCache.mjs";
import { readSeriesStrict } from "./strictRead.mjs";
import { readBoard } from "./routes-wire.mjs";
import { flowMap } from "../../app/lib/flowMap.mjs";
import { json } from "./shared.mjs";

export const FLOW_CACHE_KEY = "intel:flow:v1";
export const FLOW_TTL_MS = 60_000;
const SOURCE_TIMEOUT_MS = 8_000;

const bare = (c) => String(c || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

/** deps: dispatch (the worker's own handler), now, timeoutMs. */
export async function composeFlow(env, { dispatch, now = Date.now(), timeoutMs = SOURCE_TIMEOUT_MS } = {}) {
  const [table, regime] = await Promise.all([
    readBoard(dispatch, "/intel/table", timeoutMs),
    readBoard(dispatch, "/intel/regime", timeoutMs),
  ]);
  const coins = Array.isArray(table?.rows) ? [...new Set(table.rows.map((r) => bare(r?.coin)).filter(Boolean))] : [];
  const series = await Promise.all(coins.map((c) => readSeriesStrict(env.NEXUS_AGENT, `oi:hist:PERP_${c}_USDC`).catch(() => null)));
  const hists = Object.fromEntries(coins.map((c, i) => [c, series[i]]));
  return flowMap({ table, regime, hists, now });
}

export async function handleFlow(parts, request, env, deps = {}) {
  if (!(parts[0] === "intel" && parts[1] === "flow" && !parts[2] && request.method === "GET")) return null;
  const now = deps.now ?? Date.now();
  // A build with no table (markets unread) is never stored, so it never replaces a good map.
  const { body } = await swrServe({ kv: env.LAB_STORE, key: FLOW_CACHE_KEY, now, freshMs: FLOW_TTL_MS, waitUntil: deps.waitUntil || null,
    keep: (o) => Array.isArray(o?.points) && !(o.unread || []).includes("markets"), compose: () => composeFlow(env, { ...deps, now }) });
  return json(body, request);
}
