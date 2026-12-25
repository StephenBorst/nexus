// ── nexus-carry-engine · PAPER EXECUTION STEPPER (pure) ───────────────────────
// Faithful simulation of running the sector-neutral carry basket so it accrues a
// forward, verifiable track record BEFORE a single real maker order (Phase 2 of the
// executor build). No I/O: the worker feeds it a live market snapshot + KV state and
// persists what it returns. The live maker executor (Phase 3) will drive the SAME
// buildTargetBook/diffBook, so the paper record and live behavior share one engine.
//
// Accounting per tick:
//   1. accrue funding on every held leg over the elapsed time (this is the edge)
//   2. if a rebalance is due (>= rebalanceHours since the last one, or the book is empty),
//      close/flip dropped legs (realize price PnL + cost), open new legs at mark
//   3. mark the held book to market; equity = capital + funding + realized-price
//      + unrealized-price − costs. Every fill is booked at the mark, which a real order rarely gets, so each one is charged
//      PAPER_COST_BPS of its size: Orderly's 0 maker fee + 1.5 bps ASSUMED slippage. Until 2026-12-24 it earned a 0.1 bps rebate.
//
// A market that drops off Orderly (WLD, 2026-12-23): its leg keeps the LAST PRICE WE SAW (`markPx`), earns no funding
// while it is gone, and is closed at that price. It used to fall back to its own entry price, which wiped the leg's P&L:
// the likely cause of equity's $9.22 jump in the hour after WLD left. Tested: carryDelisted.test.mjs.
import { buildTargetBook, diffBook, legFundingPnl, legPricePnl, sectorMap } from "./carryBasket.mjs";

/** What each paper fill costs, in bps of its size (fee + assumed slippage). wrangler.toml CARRY_MAKER_BPS says the same (test-pinned). */
export const PAPER_COST_BPS = 1.5;

export function freshState(config = {}) {
  return {
    book: { legs: [] },            // [{symbol,sector,side,notional,funding,entryPx,entryTs,markPx,markTs,accruedTs}]
    lastRebalTs: 0,
    lastTickTs: 0,
    startedTs: 0,
    cumFunding: 0,
    cumRealizedPrice: 0,
    cumFees: 0,
    rebalances: 0,
    trades: 0,
    equityCurve: [],               // [{t, equity, funding, price}]
    delisted: [],                  // legs closed because Orderly dropped the market: [{symbol,side,notional,entryPx,exitPx,pricedAt,t,pnl}]
    config,
  };
}

const H = 3600000; // ms per hour
export const DELIST_CONFIRM_MS = 10 * 60_000; // exec's rule (nexus-agent-exec/delisted.mjs): one bad minute never closes a leg
const DELISTED_KEPT = 50;

/** The last price we saw for a leg. Its entry price only when it has never been priced since. */
const lastMark = (l) => (Number(l.markPx) > 0 ? Number(l.markPx) : l.entryPx);

// stepPaper(state, snapshot, nowMs, config) → { state, tick }
//   snapshot : { funding:{ticker:rate per 8h}, mark:{ticker:price}, delisted?:[ticker] }
//     delisted = held markets Orderly itself says are gone (index.js heldDelisted), asked only for a leg with no mark
//   returns a NEW state (input not mutated) + a tick summary for logging.
export function stepPaper(prev, snapshot, nowMs, config = {}) {
  const cfg = {
    capital: 1000, perSide: 1, rebalanceHours: 24, makerFeeBps: PAPER_COST_BPS, // the name is older than the slippage in it
    minFundingSpread: 0, maxEquityCurve: 400,
    ...(prev.config || {}), ...config,
  };
  const s = structuredClone(prev);
  s.config = cfg;
  const funding = snapshot.funding || {};
  const mark = snapshot.mark || {};
  const markOf = (sym, fallback) => (Number(mark[sym]) > 0 ? Number(mark[sym]) : fallback);

  if (!s.startedTs) s.startedTs = nowMs;

  // 1) price each held leg and accrue its funding since it last did (at its current live rate). A market missing from
  //    this snapshot does neither: if it comes back, the next tick covers the gap; if it is gone, it stops here.
  const dtHours = s.lastTickTs ? Math.max(0, (nowMs - s.lastTickTs) / H) : 0;
  let fundingAccrued = 0;
  for (const l of s.book.legs) {
    const px = markOf(l.symbol, null);
    if (px == null) continue;
    l.markPx = px; l.markTs = nowMs; delete l.goneTs;
    if (funding[l.symbol] != null) l.funding = Number(funding[l.symbol]);
    const since = l.accruedTs ?? s.lastTickTs;
    if (since && nowMs > since) fundingAccrued += legFundingPnl(l.side, l.funding, (nowMs - since) / H, l.notional);
    l.accruedTs = nowMs;
  }
  s.cumFunding += fundingAccrued;

  // 1b) a delisted market: close its leg at the last price we saw. No fee: it isn't a fill of ours.
  const gone = new Set(snapshot.delisted || []);
  const closed = [];
  s.book.legs = s.book.legs.filter((l) => {
    if (markOf(l.symbol, null) != null) return true;
    if (!gone.has(l.symbol)) { delete l.goneTs; return true; }
    l.goneTs ??= nowMs;
    if (nowMs - l.goneTs < DELIST_CONFIRM_MS) return true;
    const pnl = legPricePnl(l.side, l.entryPx, lastMark(l), l.notional);
    s.cumRealizedPrice += pnl;
    s.trades += 1;
    closed.push({ symbol: l.symbol, side: l.side, notional: l.notional, entryPx: l.entryPx, exitPx: lastMark(l), pricedAt: l.markTs ?? null, t: nowMs, pnl: round2(pnl) });
    return false;
  });
  if (closed.length) s.delisted = [...(s.delisted || []), ...closed].slice(-DELISTED_KEPT);

  // 2) rebalance if due (or first run / empty book)
  const due = s.book.legs.length === 0 || !s.lastRebalTs || (nowMs - s.lastRebalTs) >= cfg.rebalanceHours * H;
  let orders = [];
  let rebalanced = false;
  const feeRate = cfg.makerFeeBps / 10000;
  if (due) {
    const target = buildTargetBook(funding, sectorMap(), cfg);
    orders = diffBook(s.book.legs, target.legs);
    if (orders.length) {
      const cur = new Map(s.book.legs.map((l) => [l.symbol, l]));
      // realize price PnL + fee on legs being closed or flipped
      for (const o of orders) {
        if (o.action === "CLOSE" || o.action === "FLIP") {
          const held = cur.get(o.symbol);
          if (held) {
            s.cumRealizedPrice += legPricePnl(held.side, held.entryPx, lastMark(held), held.notional);
            s.cumFees += feeRate * held.notional; // exit fill
          }
        }
        if (o.action === "OPEN" || o.action === "FLIP") {
          const tl = target.legs.find((t) => t.symbol === o.symbol);
          if (tl) s.cumFees += feeRate * tl.notional; // entry fill
        }
      }
      // adopt the new book, stamping entry px/ts (carry forward entries for unchanged legs)
      s.book.legs = target.legs.map((t) => {
        const held = cur.get(t.symbol);
        const unchanged = held && held.side === t.side;
        const px = markOf(t.symbol, 0);
        // A sector that dropped out changes every leg's size. Bank the kept leg's P&L at its old size and carry on from
        // this price: the old entry price at a new size would rescale P&L it never made. The difference is a fill.
        const resized = unchanged && Math.abs(held.notional - t.notional) > 1e-9;
        if (resized) {
          s.cumRealizedPrice += legPricePnl(held.side, held.entryPx, px, held.notional);
          s.cumFees += feeRate * Math.abs(t.notional - held.notional);
        }
        return {
          symbol: t.symbol, sector: t.sector, side: t.side, notional: t.notional, funding: t.funding,
          entryPx: unchanged && !resized ? held.entryPx : px,
          entryTs: unchanged ? held.entryTs : nowMs,
          markPx: px, markTs: nowMs, accruedTs: nowMs,
        };
      });
      s.trades += orders.length;
      s.rebalances += 1;
    }
    s.lastRebalTs = nowMs;
    rebalanced = true; // the rebalance cycle ran (orders may be empty if nothing changed)
  }

  // 3) mark to market
  let unrealizedPrice = 0;
  for (const l of s.book.legs) {
    unrealizedPrice += legPricePnl(l.side, l.entryPx, lastMark(l), l.notional);
  }
  const equity = cfg.capital + s.cumFunding + s.cumRealizedPrice + unrealizedPrice - s.cumFees;

  s.lastTickTs = nowMs;
  s.equityCurve.push({ t: nowMs, equity: round2(equity), funding: round2(s.cumFunding), price: round2(s.cumRealizedPrice + unrealizedPrice) });
  if (s.equityCurve.length > cfg.maxEquityCurve) s.equityCurve = s.equityCurve.slice(-cfg.maxEquityCurve);

  return {
    state: s,
    tick: {
      nowMs, dtHours: round2(dtHours), rebalanced, orders, delisted: closed,
      fundingAccrued: round2(fundingAccrued), unrealizedPrice: round2(unrealizedPrice),
      equity: round2(equity), legs: s.book.legs.length,
    },
  };
}

// summarize(state) → track-record stats for the status endpoint (pure, from equityCurve).
export function summarize(state) {
  const cap = state.config?.capital || 1000;
  const eq = state.equityCurve;
  const equity = eq.length ? eq[eq.length - 1].equity : cap;
  const netPnl = round2(equity - cap);
  // per-tick returns for a rough annualized Sharpe (paper cadence-agnostic display)
  const rets = [];
  for (let i = 1; i < eq.length; i++) rets.push((eq[i].equity - eq[i - 1].equity) / cap);
  const n = rets.length;
  const mean = n ? rets.reduce((a, b) => a + b, 0) / n : 0;
  const sd = n ? Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / n) : 0;
  const carry = state.cumFunding;
  const priceComp = (equity - cap) - carry + state.cumFees; // funding vs price attribution
  const carryShare = (Math.abs(carry) + Math.abs(priceComp)) > 0
    ? Math.round((Math.abs(carry) / (Math.abs(carry) + Math.abs(priceComp))) * 100) : 0;
  return {
    equity, netPnl,
    cumFunding: round2(carry), cumPrice: round2(priceComp), cumFees: round2(state.cumFees),
    carrySharePct: carryShare,
    rebalances: state.rebalances, trades: state.trades, legs: state.book.legs.length,
    sharpePerTick: round2(sd > 0 ? mean / sd : 0),
    startedTs: state.startedTs, lastTickTs: state.lastTickTs, points: eq.length,
  };
}

const round2 = (x) => Math.round(x * 100) / 100;
