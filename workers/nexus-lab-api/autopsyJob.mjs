// ── Autopsies and shadow candidates, read side (rules docs/research/autopsy-rules.md, engine app/lib/autopsy.mjs) ─────
// The recorded autopsies (LAB_STORE `autopsy:{read}`, each written once) and the shadow candidates they named
// (`shadow:candidates:v1`) stay public. No new one is written: an autopsy started from a recorded 30-trade verdict, and
// nothing computes those since 2026-12-23 (docs/research/open-testing-2026-12-23.md). The candidates already named keep
// being counted forward (shadowCount.mjs), by the context rules below. Moves nothing, grades nothing.

import { AUTOPSY_RULES, AUTOPSY_SIGNATURE } from "../../app/lib/autopsy.mjs";
import { FUNDING_CARRY_H } from "../../app/lib/funding.mjs";
import { regimeInputs, regimeAt } from "./regime.mjs";
import { readJsonStrict } from "./strictRead.mjs";

export const AUTOPSY_KEY = (axis) => `autopsy:${axis}`;
export const CANDIDATES_KEY = "shadow:candidates:v1";

const H = 3600000;

/** The funding rate the entry hour carried: that hour's row, else the latest in the FUNDING_CARRY_H before it. */
export function fundingAtEntry(fmap, openedMs) {
  if (!fmap || !fmap.size || openedMs == null) return null;
  const h0 = Math.round(openedMs / H);
  for (let k = 0; k <= FUNDING_CARRY_H; k++) if (fmap.has(h0 - k)) return fmap.get(h0 - k);
  return null;
}

/** BTC's regime inputs from its hourly tape, or null when the tape is empty / unread. Read by the
 *  shadow counter (shadowCount.mjs), so a forward event is labelled by the rule the autopsies used. */
export function contextInputs(btcCandles) {
  return Array.isArray(btcCandles) && btcCandles.length ? regimeInputs(btcCandles) : null;
}

/** The context at one entry time: BTC's 4h trend and volatility rank (regime rules), the funding rate the hour carried. */
export function contextAt(openedMs, inputs, fmap) {
  let trend = null, volPct = null;
  if (inputs && openedMs != null) {
    const rg = regimeAt(openedMs, inputs, null);
    trend = rg.trend.state ?? null;
    volPct = Number.isFinite(rg.vol.pct) ? rg.vol.pct : null;
  }
  return { trend, volPct, fundingRate: fundingAtEntry(fmap, openedMs) };
}

const isList = (v) => Array.isArray(v);

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=60" },
});

/**
 * GET /autopsy/:read → the recorded autopsy (404 none yet) · GET /shadow/candidates → every shadow candidate.
 * Public, read-only. A store that can't be read = 503, never an empty answer.
 */
export async function handleAutopsy(parts, request, env) {
  const isAutopsy = parts[0] === "autopsy" && parts.length === 2;
  const isShadow = parts[0] === "shadow" && parts[1] === "candidates" && parts.length === 2;
  if (!isAutopsy && !isShadow) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method not allowed" }, 405);
  const status = { signature: AUTOPSY_SIGNATURE, doc: AUTOPSY_RULES.doc };
  try {
    if (isShadow) {
      const list = await readJsonStrict(env.LAB_STORE, CANDIDATES_KEY, { empty: [], isShape: isList });
      return json({ ...status, line: "Counted forward only. Not live, not traded, not graded.", candidates: list });
    }
    const axis = String(parts[1] || "").toLowerCase();
    if (!/^[a-z0-9_]{1,64}$/.test(axis)) return json({ ...status, error: "bad_read" }, 400);
    const a = await readJsonStrict(env.LAB_STORE, AUTOPSY_KEY(axis), { empty: null });
    if (!a) return json({ ...status, error: "no_autopsy" }, 404);
    return json({ ...status, autopsy: a });
  } catch {
    return json({ ...status, error: "store_unread" }, 503);
  }
}
