// ── Explorer reads, batch 13 (candidate C) — DRAFT (2026-12-22) ────────────────────────────────────────────────────
// docs/research/batch13-oi-coil-break-okx-prereg.md (UNSIGNED). oi_coil_break_okx: oi_coil_break_v2's exact rule with ONE
// thing swapped, whose open interest decides that positions built up: OKX's USDT perp instead of Orderly's own book.
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades what it lists
// (explorerDrafts13.test.mjs fails if either happens). The only thing allowed to run it is the COUNT-ONLY power check
// (tools/explorers/powerCheck.mjs --batch=13 --hurdle --overlap). It moves unchanged into the registry only when borst signs.
//
// Inputs: cs.oiHist (its PRICE only), cs.candleHist, and cs.okxOiHist = the OKX recorder's rows { t, coin, usd, late? }.
//  - `t` is the bar's OPEN: the value belongs to t + 1h, the moment it is final. Read at t it would be a look-ahead.
//  - `coin`, never `usd`: open interest in dollars rises when the price does, with nobody opening anything.
//  - `late` = the recorder got the row more than OKX_OI_LATE_MS after the bar closed (a refused call, refilled later). The
//    brain didn't have it in time, so the grader doesn't get it either: read as missing. The recorder stamps it for bars
//    closing from its first run with the rule (its `lateSince`); older rows carry no stamp and count nowhere.
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { oiCoilBreakV2Events, OI_COIL_V2 } from "./explorerReads.mjs";

const H = 3600000;
export const OI_COIL_OKX = OI_COIL_V2; // the same frozen object: no setting of its own
// The earliest break stamp after a coil at hour h is h + 2h, so a value in hand by then was always in time.
export const OKX_OI_LATE_MS = 2 * H;

/** hour (when the value is final) → OKX open interest in coins. Late and malformed rows are left out, never read as 0. */
export function okxOiByHour(rows) {
  const m = new Map();
  for (const r of rows || []) if (r && !r.late && Number.isFinite(r.t) && r.coin > 0) m.set(hourBucket(r.t + H), r.coin);
  return m;
}

/** oi_coil_break_v2's own body on the coin's own prices and candles, with OKX's open interest in place of Orderly's. */
export function oiCoilBreakOkxEvents(cs, pmap, ctx, p = OI_COIL_OKX) {
  const okx = okxOiByHour(cs?.okxOiHist);
  if (!okx.size) return [];
  return oiCoilBreakV2Events({ ...cs, oiHist: (cs.oiHist || []).map((r) => ({ ...r, oi: okx.get(hourBucket(r.t)) ?? null })) }, pmap, ctx, p);
}

export const DRAFT_READS_13 = Object.freeze([
  Object.freeze({ name: "oi_coil_break_okx", label: "OKX positions build in a flat tape: follow the break", gen: oiCoilBreakOkxEvents }),
]);
export const DRAFT_GENS_13 = Object.freeze(Object.fromEntries(DRAFT_READS_13.map((r) => [r.name, r.gen])));
