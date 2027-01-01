// The Thesis Engine's "Read" from ONE server answer (borst 2026-12-11, PR A of the Lab synthesis audit). The panel used
// to fire ~10 requests of its own (beta, liqmap, flow, liquidations, positioning, persistence, then the mispriced board,
// the smart board and the callers' consensus) while the coin panel read most of the same boards through
// GET /intel/market/:coin. Now the route composes this block when asked (`?with=read`), in-process, and the Read keeps
// only the two reads that can't move: the advice POST (it needs your levels) and Deribit (it blocks the worker's IP).
// Each part is trimmed to the fields the panel shows. A board that couldn't be read is NAMED in `unread` (plain words),
// never shown as "nothing on it". Pure, tested (thesisRead.test.mjs).

import { fusePositioning } from "./positioning.mjs";
import { countedWallets } from "./smartMakers.mjs";
import { marketCoin } from "./marketRead.mjs";

/** The boards the Read needs, beyond the coin panel's own (routes-market.mjs adds these on `?with=read`). */
export const READ_SOURCES = (coin) => ({
  smartBoard: "/smart/board",
  beta: `/intel/beta/${coin}`,
  liqmap: `/intel/liqmap/${coin}`,
  flow: `/intel/flow/${coin}`,
  liquidations: `/intel/liquidations/${coin}`,
  positioning: `/intel/positioning/${coin}`,
  persistence: `/intel/persistence/${coin}`,
});

/** Each source's name on screen, when it couldn't be read. */
export const READ_SOURCE_WORDS = Object.freeze({
  mispriced: "funding board",
  smartBoard: "tracked wallets",
  callers: "callers",
  beta: "BTC beta",
  liqmap: "liquidation map",
  flow: "spot and perp flow",
  liquidations: "liquidation feed",
  positioning: "fade history",
  persistence: "setup momentum",
});

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const side = (s) => (s === "LONG" || s === "SHORT" ? s : null);

/** The tape the single-name read is posted into: how many markets' crowds lean long vs short (|funding| ≥ 1%/yr). */
export function fundingBreadth(markets) {
  let crowdLong = 0, crowdShort = 0;
  for (const m of markets || []) {
    const f = Number(m?.fundingAnnualPct);
    if (!Number.isFinite(f) || Math.abs(f) < 1) continue; // near-flat funding is noise
    if (f > 0) crowdLong++; else crowdShort++;            // + funding = the crowd pays to be long
  }
  const total = crowdLong + crowdShort;
  if (total < 8) return null; // too few markets to call a backdrop
  const share = Math.max(crowdLong, crowdShort) / total;
  const lean = share >= 0.65 ? (crowdLong > crowdShort ? "SHORT" : "LONG") : null; // the market-wide fade side
  return { crowdLong, crowdShort, total, lean, sharePct: Math.round(share * 100) };
}

/**
 * @param {object} b  each board's payload as served, or null when it couldn't be read
 * @returns the Read's inputs; every part null when absent or unread, `unread` = plain words for the failed boards
 */
export function composeThesisRead({ coin, mispriced, smartBoard, callers, beta, liqmap, flow, liquidations, positioning, persistence } = {}) {
  const c = marketCoin(coin);
  const wallets = countedWallets(smartBoard); // no market makers; null = they couldn't be told apart, so unread
  const boards = { mispriced, smartBoard: wallets, callers, beta, liqmap, flow, liquidations, positioning, persistence };
  const unread = Object.keys(boards).filter((k) => boards[k] == null).map((k) => READ_SOURCE_WORDS[k]);

  // Positioning = the funding fade fused with the smart wallets: only when BOTH boards read (half of it would mislead).
  let fused = null;
  if (mispriced && wallets) {
    const row = fusePositioning(mispriced.markets ?? [], wallets).find((r) => r.coin === c) ?? null;
    if (row) fused = { verdict: row.verdict, crowdFade: row.crowdFade, smartSide: row.smartSide, fundingAnnualPct: row.fundingAnnualPct, smartTraders: row.smartTraders };
  }
  const cl = callers?.consensus?.[c];
  const callersLean = cl && side(cl.side) ? { side: cl.side, participants: Number(cl.participants) || 0 } : null;
  const breadth = mispriced ? fundingBreadth(mispriced.markets ?? []) : null;

  const betaOut = beta && beta.available && c !== "BTC"
    ? { beta: num(beta.beta), correlation: num(beta.correlation), drivenPct: num(beta.drivenPct), verdict: beta.verdict ?? null }
    : null;
  const magnets = liqmap && liqmap.available
    ? { below: (liqmap.below ?? []).slice(0, 3), above: (liqmap.above ?? []).slice(0, 3), currentPrice: num(Number(liqmap.currentPrice)) ?? 0 }
    : null;
  const pick = (s) => (s && side(s.side) ? s : null);
  const basis = flow ? pick(flow.basisSignal) : null;
  const ob = flow ? pick(flow.obSignal) : null;
  const cvd = flow ? pick(flow.cvdSignal) : null;
  const rawBasis = flow ? num(flow.basis?.basisPct) : null;
  const f = liquidations?.flush;
  const flush = f && (f.side === "UP" || f.side === "DOWN") ? { side: f.side, ratio: f.ratio } : null;
  const rv = positioning?.reversion;
  const reversion = rv && rv.samples ? { revertedPct: rv.revertedPct, samples: rv.samples, tier: positioning.edgeQuality?.tier || "" } : null;
  const momentum = persistence && persistence.available
    ? { state: persistence.state, windowHours: persistence.windowHours, fundingChangePct: persistence.fundingChangePct, oiChangePct: persistence.oiChangePct, headline: persistence.headline }
    : null;

  return {
    coin: c, fused, callers: callersLean, breadth, beta: betaOut, magnets,
    basis: basis ? { side: basis.side, basisPct: basis.basisPct } : null,
    ob: ob ? { side: ob.side, imbalance: ob.imbalance } : null,
    cvd: cvd ? { side: cvd.side, kind: cvd.kind } : null,
    rawBasis, flush, reversion, momentum, unread,
  };
}

/** "Couldn’t read: liquidation map, BTC beta." ; nothing unread = null. */
export function readUnreadLine(unread) {
  const u = (unread ?? []).filter(Boolean);
  return u.length ? `Couldn’t read: ${u.join(", ")}.` : null;
}
