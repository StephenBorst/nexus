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
import { buildTargetBook, diffBook, keepUnlessBetter, legFundingPnl, legPricePnl, sectorMap } from "./carryBasket.mjs";

/** What each paper fill costs, in bps of its size (fee + assumed slippage). wrangler.toml CARRY_MAKER_BPS says the same (test-pinned). */
export const PAPER_COST_BPS = 1.5;

const H = 3600000; // ms per hour

export function freshState(config = {}) {
  return {
    book: { legs: [] },            // [{symbol,sector,side,notional,funding,entryPx,entryTs,markPx,markTs,accruedTs}]
    lastRebalTs: 0,
    lastTickTs: 0,
    startedTs: 0,
    cumFunding: 0,
    cumRealizedPrice: 0,
    cumFees: 0,
    cumTurnover: 0,                // dollars filled: every open, close and resize
    rebalances: 0,
    trades: 0,
    equityCurve: [],               // [{t, equity, funding, price}]
    delisted: [],                  // legs closed because Orderly dropped the market: [{symbol,side,notional,entryPx,exitPx,pricedAt,t,pnl}]
    day: null,                     // the day being measured (openDay), closed into a permanent row at the next rebalance
    closedDays: [],                // finished rows not yet confirmed in the permanent ledger (carryLedger.mjs)
    config,
  };
}

/** The daily slot a time is in: it changes once a day, at `utcHour`. A tick up to 5 minutes early already counts as the hour. */
export const CLOCK_EARLY_MS = 5 * 60_000;
export const slotOf = (ms, utcHour) => Math.floor((ms + CLOCK_EARLY_MS - utcHour * H) / (24 * H));
const day10 = (ms) => new Date(ms).toISOString().slice(0, 10);

export const DELIST_CONFIRM_MS = 10 * 60_000; // exec's rule (nexus-agent-exec/delisted.mjs): one bad minute never closes a leg
const DELISTED_KEPT = 50;

/** The last price we saw for a leg. Its entry price only when it has never been priced since. */
const lastMark = (l) => (Number(l.markPx) > 0 ? Number(l.markPx) : l.entryPx);

/**
 * The state a step may write on, without touching the one it was given. Only what a step changes IN PLACE is copied: the record
 * itself, its legs and the curve's list. Everything older (curve points, finished days, closed legs, past fills) is never changed
 * once written, so both states share it. It was a deep copy of the whole history every step, 82% of the time a replay took
 * (2027-01-02). Writing in place on anything else in stepPaper means copying it here first: carryCopy.test.mjs freezes the input.
 */
const ownCopy = (prev) => ({ ...prev, book: { ...prev.book, legs: prev.book.legs.map((l) => ({ ...l })) }, equityCurve: [...prev.equityCurve] });

// stepPaper(state, snapshot, nowMs, config) → { state, tick }
//   snapshot : { funding:{ticker:rate per 8h}, mark:{ticker:price}, delisted?:[ticker] }
//     delisted = held markets Orderly itself says are gone (index.js heldDelisted), asked only for a leg with no mark
//   returns a NEW state (input not mutated) + a tick summary for logging.
export function stepPaper(prev, snapshot, nowMs, config = {}) {
  const cfg = {
    capital: 1000, perSide: 1, rebalanceHours: 24, makerFeeBps: PAPER_COST_BPS, // the name is older than the slippage in it
    minFundingSpread: 0, maxEquityCurve: 400,
    minSwitchBps: 0,          // keepUnlessBetter: 0 = always hold the target book
    rebalanceUtcHour: null,   // set: once a day at that UTC hour. null: `rebalanceHours` after the last one, which drifts
    ...(prev.config || {}), ...config,
  };
  const s = ownCopy(prev);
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
    if (since && nowMs > since) {
      const paid = legFundingPnl(l.side, l.funding, (nowMs - since) / H, l.notional);
      fundingAccrued += paid;
      l.dayFunding = (l.dayFunding || 0) + paid;
    }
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
    if (s.day) s.day = { ...s.day, gone: [...s.day.gone, legRow(l)] }; // the input's day keeps its own list
    closed.push({ symbol: l.symbol, side: l.side, notional: l.notional, entryPx: l.entryPx, exitPx: lastMark(l), pricedAt: l.markTs ?? null, t: nowMs, pnl: round2(pnl) });
    return false;
  });
  if (closed.length) s.delisted = [...(s.delisted || []), ...closed].slice(-DELISTED_KEPT);

  // 2) rebalance if due (or first run / empty book)
  //    On a fixed clock it is due once a day. "24h since the last one" slipped an hour whenever a timer came a few
  //    milliseconds early: from 15:00 to 12:00 the next day, around the clock, in the first record.
  const elapsed = cfg.rebalanceUtcHour == null ? (nowMs - s.lastRebalTs) >= cfg.rebalanceHours * H
    : slotOf(nowMs, cfg.rebalanceUtcHour) > slotOf(s.lastRebalTs, cfg.rebalanceUtcHour);
  const due = s.book.legs.length === 0 || !s.lastRebalTs || elapsed;
  let orders = [];
  const fills = [];
  let rebalanced = false;
  const feeRate = cfg.makerFeeBps / 10000;
  // One paper fill: its cost, its size in the turnover, and a line for the day's row. The quote fields are filled in by carryQuotes.mjs.
  const fill = (action, symbol, dir, notional, px) => {
    s.cumFees += feeRate * notional;
    s.cumTurnover = (s.cumTurnover || 0) + notional;
    fills.push({ t: nowMs, action, symbol, dir: dir > 0 ? "BUY" : "SELL", notional, px });
  };
  if (due) {
    const before = { fees: s.cumFees, turnover: s.cumTurnover || 0 }; // the day about to open pays for its own fills
    if (s.day) s.closedDays = [...(s.closedDays || []), closeDay(s, nowMs)];
    const target = buildTargetBook(funding, sectorMap(), cfg);
    target.legs = keepUnlessBetter(target, s.book.legs, funding, cfg.minSwitchBps);
    orders = diffBook(s.book.legs, target.legs);
    if (orders.length) {
      const cur = new Map(s.book.legs.map((l) => [l.symbol, l]));
      // realize price PnL + fee on legs being closed or flipped
      for (const o of orders) {
        if (o.action === "CLOSE" || o.action === "FLIP") {
          const held = cur.get(o.symbol);
          if (held) {
            s.cumRealizedPrice += legPricePnl(held.side, held.entryPx, lastMark(held), held.notional);
            fill("CLOSE", o.symbol, -held.side, held.notional, lastMark(held));
          }
        }
        if (o.action === "OPEN" || o.action === "FLIP") {
          const tl = target.legs.find((t) => t.symbol === o.symbol);
          if (tl) fill("OPEN", o.symbol, tl.side, tl.notional, markOf(o.symbol, 0));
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
          fill("RESIZE", t.symbol, held.side * Math.sign(t.notional - held.notional), Math.abs(t.notional - held.notional), px);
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
    s.day = openDay(s, nowMs, fills, before);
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
      nowMs, dtHours: round2(dtHours), rebalanced, orders, fills, delisted: closed,
      fundingAccrued: round2(fundingAccrued), unrealizedPrice: round2(unrealizedPrice),
      equity: round2(equity), legs: s.book.legs.length,
    },
  };
}

// ── The permanent daily row ───────────────────────────────────────────────────
// A day = from one rebalance to the next: what was filled at its start, what was held, and what funding, price and cost each came
// to. Built only from the counters the record itself runs on, so the rows add up to it (tested). Costs belong to the day they open.
const priceTotal = (s) => s.cumRealizedPrice + s.book.legs.reduce((a, l) => a + legPricePnl(l.side, l.entryPx, lastMark(l), l.notional), 0);
const legPrice = (l) => legPricePnl(l.side, l.entryPx, lastMark(l), l.notional) - legPricePnl(l.side, l.entryPx, l.dayPx ?? l.entryPx, l.notional);
const legRow = (l) => ({ symbol: l.symbol, sector: l.sector, side: l.side, notional: r6(l.notional), rate8h: l.funding, entryTs: l.entryTs, fromPx: l.dayPx ?? l.entryPx, toPx: lastMark(l), funding: r6(l.dayFunding || 0), price: r6(legPrice(l)) });

function openDay(s, nowMs, fills, before) {
  for (const l of s.book.legs) { l.dayPx = lastMark(l); l.dayFunding = 0; }
  return { from: nowMs, n: (s.day?.n || 0) + 1, base: { funding: s.cumFunding, price: priceTotal(s), ...before }, fills, gone: [] };
}
function closeDay(s, nowMs) {
  const { from, n, base, fills, gone } = s.day;
  const cum = { funding: s.cumFunding, price: priceTotal(s), fees: s.cumFees, turnover: s.cumTurnover || 0 };
  const d = Object.fromEntries(Object.keys(cum).map((k) => [k, r6(cum[k] - base[k])]));
  return {
    n, date: day10(from), from, to: nowMs, ...d, pureCarry: r6(d.funding - d.fees), net: r6(d.funding + d.price - d.fees),
    cum: Object.fromEntries(Object.entries(cum).map(([k, v]) => [k, r6(v)])),
    legs: s.book.legs.map(legRow), ...(gone.length ? { delisted: gone } : {}), fills,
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
    cumTurnover: round2(state.cumTurnover || 0), pureCarry: round2(carry - state.cumFees), // funding less costs, price left out
    carrySharePct: carryShare,
    rebalances: state.rebalances, trades: state.trades, legs: state.book.legs.length,
    sharpePerTick: round2(sd > 0 ? mean / sd : 0),
    startedTs: state.startedTs, lastTickTs: state.lastTickTs, points: eq.length,
  };
}

const round2 = (x) => Math.round(x * 100) / 100;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
