// ── oi_flush_snap: forced selling (or buying) is over, and price has started back (batch 15) ───────────────────────────
// docs/research/batch15-oi-flush-snap-prereg.md. PAPER ONLY, on its own quick exit (R_CONTRACT_SNAP, app/lib/rContract.mjs).
// Its fingerprint pins the events (app/lib/readFingerprints.mjs): a changed rule is a new name and a new registration.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }]. Inputs, all the coin's own: hourly candles, OKX's
// open interest in COINS (okxOiByHour: a value belongs to the END of its bar, late rows are missing), and recorded funding.
//
// Everything is read at a MARK, the top of an hour: price at mark m = the close of the candle that ended at m; OKX's open
// interest at mark m = its bar that ended at m. An OKX value counts as in time up to 2 hours after its bar closed
// (OKX_OI_LATE_MS), so the turn may come 2 hours after the flush at the earliest: the brain always had the value by then.
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { h4Atr14FracAt } from "../../app/lib/atr.mjs";
import { okxOiByHour } from "./explorerReads.mjs";

export const OI_FLUSH_SNAP = Object.freeze({
  flushH: 4,          // the flush: four hours
  moveAtr: 0.75,      // price moved at least three quarters of an H4 ATR-14 over them
  oiPct: 0.1,         // OKX open interest fell as hard as its own hardest tenth of four-hour changes
  lookbackH: 720,     // ranked in the coin's own prior 30 days
  minHistory: 360,
  turnFromH: 2,       // the turn comes 2 to 8 hours after the flush
  turnToH: 8,
  retrace: 0.382,     // and takes back 38.2% of it
  fundPct: 0.5,       // funding no longer leans the way of the crowd that got flushed
  cooldownH: 24,
});

const midRank = (at, h, lookbackH, x) => {
  let below = 0, equal = 0, seen = 0;
  for (let k = h - lookbackH; k < h; k++) { const v = at.get(k); if (v == null) continue; seen++; if (v < x) below++; else if (v === x) equal++; }
  return { seen, rank: seen ? (below + equal / 2) / seen : null };
};

export function oiFlushSnapEvents(cs, _pmap, _ctx, p = OI_FLUSH_SNAP) {
  const okx = okxOiByHour(cs?.okxOiHist), bar = new Map(), funding = new Map();
  if (!okx.size) return [];
  for (const c of cs.candleHist || []) if (c && [c.h, c.l, c.c].every(Number.isFinite) && c.c > 0) bar.set(hourBucket(c.t), c);
  for (const r of [...(cs.oiHist || [])].sort((a, b) => Number(a?.t) - Number(b?.t))) if (r && Number.isFinite(r.funding)) funding.set(hourBucket(r.t), r.funding);
  const oiMove = new Map(); // mark → OKX open interest's change over the flush window
  for (const [m, oi] of okx) { const b = okx.get(m - p.flushH); if (b > 0) oiMove.set(m, oi / b - 1); }

  const found = [];
  for (const [m, d] of oiMove) {
    if (!(d < 0)) continue;
    const a = bar.get(m - p.flushH - 1), z = bar.get(m - 1);
    if (!a || !z) continue;
    const atr = h4Atr14FracAt(bar, m - 1), move = z.c / a.c - 1;
    if (!(atr > 0) || !(Math.abs(move) >= p.moveAtr * atr)) continue;
    const oi = midRank(oiMove, m, p.lookbackH, d);
    if (oi.seen < p.minHistory || !(oi.rank <= p.oiPct)) continue;
    // the flush's far end, wicks included: every one of its bars must be there
    const down = move < 0;
    let ext = down ? Infinity : -Infinity, whole = true;
    for (let k = m - p.flushH; k < m; k++) { const c = bar.get(k); if (!c) { whole = false; break; } ext = down ? Math.min(ext, c.l) : Math.max(ext, c.h); }
    if (!whole) continue;
    const level = ext + p.retrace * (a.c - ext);
    for (let t = m + p.turnFromH; t <= m + p.turnToH; t++) {
      const c = bar.get(t - 1);
      if (!c) break;                                          // a hole: the turn can't be read
      if (down ? c.l < ext : c.h > ext) break;                // a new low (high): the flush wasn't over
      if (down ? c.c < level : c.c > level) continue;
      const f = funding.get(t - 1), fr = f == null ? null : midRank(funding, t - 1, p.lookbackH, f);
      if (fr && fr.seen >= p.minHistory && (down ? fr.rank <= p.fundPct : fr.rank >= 1 - p.fundPct)) found.push({ h: t, side: down ? "LONG" : "SHORT" });
      break;                                                  // the first close past the level decides
    }
  }
  // one event a coin a day, taken in the order the turns happen
  found.sort((x, y) => x.h - y.h || (x.side < y.side ? -1 : 1));
  const ev = [];
  let last = -Infinity;
  for (const e of found) { if (e.h - last < p.cooldownH) continue; ev.push({ t: e.h * 3600000, side: e.side }); last = e.h; }
  return ev;
}
