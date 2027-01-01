// ── Strategy backtest engine (canonical) ─────────────────────────────────────
// Replays a config over historical candles using the REAL deployed logic —
// deriveSignal (brain) for entries, evaluateExit (exec) for exits — so a backtest
// reflects how the live agent would actually behave. Imported by lab-api (the
// "Test my strategy" endpoint) AND the dev runner in tools/backtest, so there is
// ONE engine and it can't drift from production.
//
// Data reality (Orderly): price OHLC + funding-rate history exist; there is NO OI-history
// ENDPOINT. So the OI series is fed from the brain's own recorded oi:hist:{symbol} (via
// makeOiChangeAt / oiHistBySymbol) once it has matured past the coverage gate — which is
// what makes CONFLUENCE / OI_ONLY testable. Until a bar has a recorded OI delta, oiChange
// is null → CONFLUENCE / OI_ONLY simply don't fire there (no fabricated divergence).
// MOMENTUM / MEAN_REVERSION / FUNDING_ONLY + the full exit toolkit are always backtestable.
import { deriveSignal } from "../nexus-agent-brain/logic.mjs";
import { computePnl, evaluateExit, breakevenArmed, normTakeProfits, volScaledLevels, dailyCapBlocked, shouldResetDaily } from "../nexus-agent-exec/logic.mjs";
import { percentileRank } from "./logic.mjs";
import { usesGradedExit, gradedContractOf, gradedExitRefusal, gradedExitLevelsFromHourly, GRADED_EXIT_LOOKBACK_H } from "../../app/lib/gradedExit.mjs";
import { forkPlanAt, exitConfigOf } from "../../app/lib/forkExit.mjs";
import { tradeNotional } from "../../app/lib/riskSizing.mjs";
import { basisFadeFromHistory, basisDeviationFromHistory } from "../../app/lib/basisFade.mjs";
import { basisCvdConfirm, basisSmartConfirm, basisLiqConfirm } from "../../app/lib/basisStack.mjs";

// Rolling ATR% at candle index i, from the `periods` candles BEFORE i (no lookahead).
// Mirrors the exec's live fetchAtrPct (ATR as a % of price) so a vol-scaled-stops
// backtest matches how the agent actually sets its stop at entry. Returns null when
// there isn't enough history yet → caller falls back to the fixed config stop.
export function atrPctAt(candles, i, periods = 14) {
  const start = Math.max(1, i - periods);
  if (i - start < 3) return null;
  let trSum = 0, cnt = 0;
  for (let k = start; k < i; k++) {
    const tr = Math.max(candles[k].h - candles[k].l, Math.abs(candles[k].h - candles[k - 1].c), Math.abs(candles[k].l - candles[k - 1].c));
    if (Number.isFinite(tr)) { trSum += tr; cnt++; }
  }
  const lastClose = candles[i - 1].c;
  return cnt && lastClose > 0 ? (trSum / cnt / lastClose) * 100 : null;
}

// Build a NO-LOOKAHEAD funding-percentile lookup from raw funding rows
// ([{ts(ms), rate}]). At candle time t it ranks the current rate against only the
// funding history that existed at/before t — so a backtest can test the adaptive
// funding-percentile filter honestly (no peeking at the future).
export function makeFundingPctAt(rows) {
  const sorted = [...(rows || [])].sort((a, b) => a.ts - b.ts);
  return (tsSec, rate) => {
    const cutoff = tsSec * 1000;
    const past = [];
    for (const r of sorted) { if (r.ts <= cutoff) past.push(r.rate); else break; }
    return percentileRank(past, rate);
  };
}

// Build a NO-LOOKAHEAD OI-change lookup from the brain's recorded oi:hist series
// ([{ t(ms), price, oi, funding }], hourly). At candle time t it returns the
// FRACTIONAL OI change (decimal, e.g. 0.02 = +2%) from the previous recorded
// sample to the sample at/before t — the hourly OI delta, matching the hourly
// priceChange the engine already uses (both over the same bar). Returns null when
// fewer than two samples exist at/before t (→ engine treats OI as absent, so
// CONFLUENCE/OI_ONLY simply don't fire there — honest, no fabricated divergence).
// This is what unlocks CONFLUENCE/OI_ONLY backtests once oi:hist has matured.
export function makeOiChangeAt(rows) {
  const sorted = [...(rows || [])].filter((r) => Number.isFinite(r?.oi) && r.oi > 0).sort((a, b) => a.t - b.t);
  return (tsSec) => {
    const cutoff = tsSec * 1000;
    let prev = null, cur = null;
    for (const r of sorted) {
      if (r.t <= cutoff) { prev = cur; cur = r; } else break;
    }
    if (!cur || !prev || !(prev.oi > 0)) return null;
    return (cur.oi - prev.oi) / prev.oi;
  };
}

// Coverage summary of an oi:hist series — how many samples and how many days it
// spans. The backtest maturity-gate uses this to decide whether CONFLUENCE/OI_ONLY
// are testable yet (they need enough recorded OI history; funding+price come from
// Orderly and are always rich).
export function oiSeriesInfo(rows) {
  const s = (rows || []).filter((r) => Number.isFinite(r?.oi) && r.oi > 0).sort((a, b) => a.t - b.t);
  if (s.length < 2) return { samples: s.length, days: 0 };
  return { samples: s.length, days: Math.round((s[s.length - 1].t - s[0].t) / 86400000) };
}

// ── BASIS replay: the basis stack, evaluated exactly as the live brain would ──────
// Recorded series (lab-api's hourly flow crons + the brain's oi:hist): basisHist
// [{t, basisPct}], cvdHist [{t, cvd, buy, sell}], smHist [{t, side}], oiHist [{t, price}].
// At time `nowMs` the brain can only see rows ALREADY WRITTEN (t <= nowMs) — so each lookup
// filters every series to that prefix before calling the SAME shared functions the brain
// calls (basisFadeFromHistory → basisCvdConfirm / basisSmartConfirm). No row from after the
// decision can reach it: no lookahead, and no second implementation to drift.
// Returns the raw fields deriveSignal reads (basisSide/basisReason + the confirm fields).
function prefixByTime(rows) {
  const sorted = (Array.isArray(rows) ? rows : []).filter((r) => r && Number.isFinite(r.t)).sort((a, b) => a.t - b.t);
  return (nowMs) => {
    let lo = 0, hi = sorted.length; // first index with t > nowMs
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid].t <= nowMs) lo = mid + 1; else hi = mid; }
    return sorted.slice(0, lo);
  };
}
export function makeBasisAt({ basisHist, cvdHist, smHist, oiHist, liqHist } = {}, { needCvd = false, needSmart = false, needLiq = false, twoSided = false } = {}) {
  const basisUpTo = prefixByTime(basisHist);
  const cvdUpTo = needCvd ? prefixByTime(cvdHist) : null;
  const oiUpTo = needCvd ? prefixByTime(oiHist) : null;
  const smUpTo = needSmart ? prefixByTime(smHist) : null;
  const liqUpTo = needLiq ? prefixByTime(liqHist) : null;
  // Memoized per bar: the verdict at a given close doesn't depend on exits/sizing, so a
  // sweep or walk-forward reusing this lookup computes each bar once, not once per config.
  const memo = new Map();
  return (nowMs) => {
    if (memo.has(nowMs)) return memo.get(nowMs);
    if (twoSided) {
      // basisAnchor "MEAN": the two-sided read, into the basisDev* fields deriveSignal reads for
      // it — the brain's exact construction (only the CVD confirm is graded for this read).
      const d = basisDeviationFromHistory(basisUpTo(nowMs), { now: nowMs });
      const out = { basisDevSide: d.side, basisDevPct: d.basisPct, basisDevThr: d.thr, basisDevReason: d.reason };
      if (d.side && cvdUpTo) {
        const c = basisCvdConfirm({ basisT: d.t, side: d.side, cvdHist: cvdUpTo(nowMs), oiHist: oiUpTo(nowMs) });
        Object.assign(out, { basisDevCvdConfirmed: c.confirmed, basisDevCvdSide: c.cvdSide, basisDevCvdReason: c.reason });
      }
      memo.set(nowMs, out);
      return out;
    }
    const b = basisFadeFromHistory(basisUpTo(nowMs), { now: nowMs });
    const out = { basisSide: b.side, basisPct: b.basisPct, basisThr: b.thr, basisReason: b.reason };
    if (b.side && cvdUpTo) {
      const c = basisCvdConfirm({ basisT: b.t, side: b.side, cvdHist: cvdUpTo(nowMs), oiHist: oiUpTo(nowMs) });
      Object.assign(out, { basisCvdConfirmed: c.confirmed, basisCvdSide: c.cvdSide, basisCvdReason: c.reason });
    }
    if (b.side && smUpTo) {
      const m = basisSmartConfirm({ basisT: b.t, side: b.side, smHist: smUpTo(nowMs) });
      Object.assign(out, { basisSmartConfirmed: m.confirmed, basisSmartSide: m.smartSide, basisSmartReason: m.reason });
    }
    if (b.side && liqUpTo) {
      const l = basisLiqConfirm({ basisT: b.t, side: b.side, liqHist: liqUpTo(nowMs) });
      Object.assign(out, { basisLiqConfirmed: l.confirmed, basisLiqSide: l.liqSide, basisLiqReason: l.reason });
    }
    memo.set(nowMs, out);
    return out;
  };
}

// Coverage of a recorded hourly series ([{t,…}]) — samples + days spanned.
export function histSeriesInfo(rows) {
  const s = (Array.isArray(rows) ? rows : []).filter((r) => r && Number.isFinite(r.t)).sort((a, b) => a.t - b.t);
  if (s.length < 2) return { samples: s.length, days: 0, firstT: s[0]?.t ?? null };
  return { samples: s.length, days: Math.round((s[s.length - 1].t - s[0].t) / 86400000), firstT: s[0].t };
}

// Build the per-symbol basis lookup a BASIS_FADE config needs (null for any other mode).
export function basisAtForConfig(config, flow) {
  if (config?.signalMode !== "BASIS_FADE" || !flow) return null;
  return makeBasisAt(flow, { needCvd: config.basisConfirm === "CVD", needSmart: config.basisConfirm === "SMART", needLiq: config.basisConfirm === "LIQ", twoSided: config.basisAnchor === "MEAN" });
}

// ── The exit path, ONE implementation ─────────────────────────────────────────
// A held position walked bar by bar through the exec's own evaluateExit. Exported so the
// scoreboard's exit-matched grade (axisbt gradeEventExit) replays a preset's TP/SL/timeout
// with the SAME code the backtest uses — so a graded read and a backtested preset can't
// disagree about how a trade ends.
// Vol-scaled stops (opt-in) override the single tp/sl per-position; an explicit
// takeProfits ladder still takes over TP — exactly matching the live exec, which
// vol-scales the SL + single-TP fallback but passes config.takeProfits through.
// A contract that closes in two parts (the runner exit) brings its ladder and break-even with it, as exec stamps them at entry.
export function openPosition(config, direction, price, t, lvl = null) {
  const plan = lvl ? forkPlanAt(config, lvl) : null;
  return {
    direction, entry: price, entryT: t, remaining: 1, realized: 0, ...(plan ? { exit_plan: plan.exit_plan } : {}),
    state: {
      tpPercent: lvl ? lvl.tpPercent : config.tpPercent,
      slPercent: lvl ? lvl.slPercent : config.slPercent,
      takeProfits: plan ? plan.takeProfits : config.takeProfits, tp_hits: [], peak_pnl_pct: 0,
    },
  };
}
// Realized % of a position closed at `exitPrice` (scale-out slices included).
export function closedPnlPct(pos, exitPrice) {
  const { pnlPct } = computePnl(pos.direction, pos.entry, exitPrice, 1);
  return pos.realized + pnlPct * pos.remaining;
}
// The price-move % an exit's own level sits at (the threshold evaluateExit just crossed), or null
// for an exit with no level (TIMEOUT closes at the market).
function exitLevelPct(pos, action, pnlPct, config) {
  const st = pos.state;
  if (action.type === "PARTIAL_TP") return normTakeProfits(st, config)[action.level]?.pct ?? null;
  switch (action.reason) {
    case "SL": return -(st.slPercent ?? config.slPercent);
    case "BE": return Number(config.breakevenBufferPct) || 0;
    case "TRAIL": return (st.peak_pnl_pct ?? pnlPct) - (Number(config.trailingStopPct) || 0);
    case "TP": {
      const hits = st.tp_hits || [];
      return normTakeProfits(st, config).find((t, i) => !hits.includes(i) && pnlPct >= t.pct)?.pct ?? null;
    }
    default: return null;
  }
}
const pxAtPct = (pos, pct) => (pos.direction === "LONG" ? pos.entry * (1 + pct / 100) : pos.entry * (1 - pct / 100));

// One bar of exit management. The bar is walked open → ADVERSE extreme → favourable extreme →
// close (conservative: a bar that touches both stop and target stops out). Mutates pos (trail /
// scale-out state); returns { px, reason } when the position is fully closed on this bar, else null.
//
// FILL PRICE (measurement change 2026-10-31, docs/research/level-reclaim-exit-gap.md): an exit
// fills at its own level (stop, target, trail, breakeven), the way the live exec closes at the
// market within a minute of the mark crossing it. A bar that OPENS past the level fills at the
// open (a gap). TIMEOUT closes at the first price of its bar, the open. Before this, the fill was
// the probe price itself: a stop filled at the hour's worst price and a target at its best.
export function stepExit(pos, c, holdMs, settings) {
  const config = exitConfigOf(pos, settings);
  const adv = pos.direction === "LONG" ? c.l : c.h;
  const fav = pos.direction === "LONG" ? c.h : c.l;
  const path = Number.isFinite(c.o) && c.o > 0 ? [c.o, adv, fav, c.c] : [adv, fav, c.c];
  let prev = null;
  for (const px of path) {
    const { pnlPct } = computePnl(pos.direction, pos.entry, px, 1);
    pos.state.be_armed = breakevenArmed(pos.state, pnlPct, config.breakevenTriggerPct);
    const action = evaluateExit(pos.state, pnlPct, holdMs, config);
    if (action && action.type !== "TRAIL_UPDATE") {
      // The fill: the level, kept between the previous probe and this one; the probe itself when
      // the bar opened past the level (no previous probe) or the exit has no level.
      const lvl = prev == null ? null : exitLevelPct(pos, action, pnlPct, config);
      const fillPx = lvl == null ? px : Math.min(Math.max(pxAtPct(pos, lvl), Math.min(prev, px)), Math.max(prev, px));
      const fillPct = computePnl(pos.direction, pos.entry, fillPx, 1).pnlPct;
      if (action.type === "PARTIAL_TP") {
        pos.realized += fillPct * (action.sizePct / 100);
        pos.remaining -= action.sizePct / 100;
        pos.state.tp_hits = [...pos.state.tp_hits, action.level];
        if (pos.remaining <= 1e-9) return { px: fillPx, reason: "TP" };
      } else if (action.type === "FULL_CLOSE") {
        return { px: fillPx, reason: action.reason };
      }
    } else if (action) {
      pos.state.peak_pnl_pct = action.peak; pos.state.trail_stop = action.trailStop;
    }
    prev = px;
  }
  return null;
}

// Per-trade exit levels at bar i: the graded exit (H4 ATR-14 off the candles up to and including
// bar i — what exec reads at entry) or vol-scaled stops, else null (the config's flat %).
// `skip` = the agent would sit this entry out (graded exit with no ATR, or a config the exec
// refuses for the graded exit). Shared by entryAt and the random-entry baseline.
export function exitLevelsAt(candles, i, config) {
  if (usesGradedExit(config)) {
    if (gradedExitRefusal(config, true)) return { skip: true, lvl: null };
    const lvl = gradedExitLevelsFromHourly(candles.slice(Math.max(0, i - GRADED_EXIT_LOOKBACK_H), i + 1), gradedContractOf(config));
    return lvl ? { skip: false, lvl } : { skip: true, lvl: null };
  }
  if (config.volScaledStops) {
    const atr = atrPctAt(candles, i);
    if (Number.isFinite(atr) && atr > 0) return { skip: false, lvl: volScaledLevels(atr, config) };
  }
  return { skip: false, lvl: null };
}

// ── The entry decision at bar i, ONE implementation ────────────────────────────
// What the brain would have decided when bar i closed: the raw inputs (price/OI/funding deltas,
// session hour, ATR, basis stack) → deriveSignal → optional research entryFilter → vol-scaled
// levels. Shared by runBacktest (one market) and runPortfolioBacktest (the agent's whole
// watchlist), so the two replays cannot disagree about WHEN a signal fires — only about which
// signals the agent is free to take. Returns { direction, confidence, lvl } or null.
export function entryAt(candles, i, { fundingAt, fundingPctAt = null, oiChangeAt = null, entryFilter = null, basisAt = null }, config) {
  const c = candles[i], prev = candles[i - 1];
  if (!c || !prev) return null;
  const priceChange = (c.c - prev.c) / prev.c;
  // OI change from the recorded series when available (null → 0, so the OI
  // rule / CONFLUENCE stays inert exactly where we have no history).
  const oiChange = oiChangeAt ? (oiChangeAt(c.t) ?? 0) : 0;
  const raw = { priceChange, oiChange, fundingRate: fundingAt(c.t) || 0, hasPrev: true };
  if (fundingPctAt && (config.fundingPercentileMin || 0) > 0) raw.fundingPct = fundingPctAt(c.t, raw.fundingRate);
  // Regime-conditioning inputs (opt-in gates in deriveSignal read these) — computed
  // with NO lookahead so sim matches the live brain: session from the bar's UTC hour,
  // ATR% from bars strictly before i.
  raw.hourUtc = new Date(c.t * 1000).getUTCHours();
  const atr = atrPctAt(candles, i);
  if (Number.isFinite(atr)) raw.atrPct = atr;
  // Basis stack: what the brain would have seen when this bar closed (the entry fills
  // at c.c). Candles are hourly; the close is the next bar's open (or +1h on the last).
  if (basisAt) Object.assign(raw, basisAt(((candles[i + 1]?.t) ?? (c.t + 3600)) * 1000));
  const sig = deriveSignal(raw, config);
  if (!sig.direction || sig.direction === "NONE" || (sig.confidence ?? 0) < 50) return null;
  if (entryFilter && !entryFilter(candles, i, sig, config)) return null;
  // Vol-scaled stops: size the stop to recent ATR at entry (no lookahead), preserving the
  // configured reward:risk; falls back to fixed when ATR is unavailable. The graded exit sizes it
  // from H4 ATR-14 and sits the entry out when it can't (exitLevelsAt).
  const { skip, lvl } = exitLevelsAt(candles, i, config);
  if (skip) return null;
  return { direction: sig.direction, confidence: sig.confidence ?? 0, lvl };
}

// candles: [{ t(sec), o, h, l, c }] ascending. fundingAt(tsSec) → funding rate
// (decimal) at/before ts. oiChangeAt(tsSec) → fractional OI change (or null) —
// pass it to make CONFLUENCE/OI_ONLY testable; omit for funding/price-only modes.
// config: an agent config. Returns aggregate + trade list.
// entryFilter (optional): (candles, i, sig, config) => boolean. A no-lookahead gate
// applied AFTER deriveSignal fires — returns false to SUPPRESS an otherwise-valid
// entry. This is the conditioning hook: it lets research test "the signal only works
// in <regime/session/vol>" without changing the signal itself. Default null = no gate,
// so every existing caller (lab-api endpoints) is byte-for-byte unchanged.
// basisAt (optional): (nowMs) → basis raw fields (see makeBasisAt). Evaluated at the bar's
// CLOSE — the moment the entry fills at c.c — so the brain's view and the fill price line up.
export function runBacktest(candles, fundingAt, config, fundingPctAt = null, oiChangeAt = null, entryFilter = null, basisAt = null) {
  const trades = [];
  let pos = null;
  let lastExitIdx = -Infinity;
  const cooldownBars = Number.isFinite(config.cooldownBars) ? config.cooldownBars : 1;

  const openTrade = (direction, price, t, lvl = null) => openPosition(config, direction, price, t, lvl);
  const record = (p, exitPrice, reason, exitT) => {
    trades.push({ direction: p.direction, entry: p.entry, exit: exitPrice, reason, pnlPct: closedPnlPct(p, exitPrice), holdH: (exitT - p.entryT) / 3600, entryT: p.entryT, notional: tradeNotional(config, p.state.slPercent) });
  };

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    if (pos) {
      const hit = stepExit(pos, c, (c.t - pos.entryT) * 1000, config);
      if (hit) { record(pos, hit.px, hit.reason, c.t); pos = null; lastExitIdx = i; }
      continue;
    }
    if (!pos && (i - lastExitIdx) > cooldownBars) {
      const e = entryAt(candles, i, { fundingAt, fundingPctAt, oiChangeAt, entryFilter, basisAt }, config);
      if (e) pos = openTrade(e.direction, c.c, c.t, e.lvl);
    }
  }
  // Attach the per-trade detail (entryT + %) so a walk-forward validator can bucket
  // REAL trades by entry time — no fold-boundary artifacts. Additive; existing callers
  // read the summary fields and ignore _trades.
  return { ...aggregate(trades, config), _trades: trades };
}

// ── PORTFOLIO replay — the backtest of what the AGENT actually does ─────────────
// runBacktest replays each market on its own, as if the agent could hold BTC, ETH and SOL at
// once. It can't: the exec holds ONE position at a time across the whole watchlist, the brain
// hands each wallet only its single best signal per tick (highest confidence; ties go to the
// first symbol in config.symbols), and the daily trade/loss caps gate every entry. This walks
// every market on ONE merged hourly timeline under exactly those rules — entries from the
// shared entryAt, exits from the shared stepExit, caps from the exec's own dailyCapBlocked /
// shouldResetDaily — so the number printed is the number the agent could have made.
// markets: [{ symbol, candles, feeds }] (feeds as entryAt takes them). Returns aggregate() +
// perSymbol + `blocked` (signals the per-market replay would take that the agent can't).
export function runPortfolioBacktest(markets, config) {
  const order = (config.symbols && config.symbols.length ? config.symbols : markets.map((m) => m.symbol));
  const mk = markets
    .filter((m) => Array.isArray(m.candles) && m.candles.length > 1)
    .map((m) => ({ ...m, idx: new Map(m.candles.map((c, i) => [c.t, i])), rank: order.indexOf(m.symbol) < 0 ? 999 : order.indexOf(m.symbol) }))
    .sort((a, b) => a.rank - b.rank);
  const times = [...new Set(mk.flatMap((m) => m.candles.map((c) => c.t)))].sort((a, b) => a - b);
  const cooldownBars = Number.isFinite(config.cooldownBars) ? config.cooldownBars : 1;
  const feePct = ((config.feeBps || 0) / 100) * 2;
  const trades = [];
  const blocked = { busy: 0, otherMarket: 0, dailyCap: 0, cooldown: 0 };
  let pos = null, lastExitT = -Infinity;
  const day = { trades_today: 0, daily_pnl: 0, last_reset: times.length ? times[0] * 1000 : 0 };

  for (const t of times) {
    if (shouldResetDaily(day.last_reset, t * 1000)) { day.trades_today = 0; day.daily_pnl = 0; day.last_reset = t * 1000; }
    if (pos) {
      const i = pos.m.idx.get(t);
      if (i != null) {
        const hit = stepExit(pos, pos.m.candles[i], (t - pos.entryT) * 1000, config);
        if (hit) {
          const pnlPct = closedPnlPct(pos, hit.px);
          const tn = tradeNotional(config, pos.state.slPercent);
          trades.push({ symbol: pos.m.symbol, direction: pos.direction, entry: pos.entry, exit: hit.px, reason: hit.reason, pnlPct, holdH: (t - pos.entryT) / 3600, entryT: pos.entryT, notional: tn });
          day.daily_pnl += ((pnlPct - feePct) / 100) * tn;
          pos = null; lastExitT = t;
          continue; // no re-entry on the exit bar (same as runBacktest)
        }
      }
    }
    // Every market's signal at this bar, in watchlist order.
    const sigs = [];
    for (const m of mk) {
      const i = m.idx.get(t);
      if (i == null || i < 1) continue;
      const e = entryAt(m.candles, i, m.feeds || {}, config);
      if (e) sigs.push({ m, i, e });
    }
    if (!sigs.length) continue;
    if (pos) { blocked.busy += sigs.length; continue; }
    if ((t - lastExitT) <= cooldownBars * 3600) { blocked.cooldown += sigs.length; continue; }
    if (dailyCapBlocked(day, config).blocked) { blocked.dailyCap += sigs.length; continue; }
    // The brain's pick: highest confidence, first-listed wins a tie.
    let best = sigs[0];
    for (const x of sigs) if (x.e.confidence > best.e.confidence) best = x;
    blocked.otherMarket += sigs.length - 1;
    const c = best.m.candles[best.i];
    pos = openPosition(config, best.e.direction, c.c, c.t, best.e.lvl);
    pos.m = best.m;
    day.trades_today += 1;
  }

  const perSymbol = mk.map((m) => {
    const ts = trades.filter((x) => x.symbol === m.symbol);
    return { symbol: m.symbol, ...aggregate(ts, config) };
  });
  return { ...aggregate(trades, config), perSymbol, blocked, _trades: trades };
}

// ── RANDOM-ENTRY BASELINE — did the SIGNAL pick good moments, or did the exits + drift? ──
// A strategy's trades are compared with replays that keep EVERYTHING except the entry timing:
// the same markets, the same number of trades per market, the same long/short split per
// market, the same exit code (openPosition + stepExit), the same fees. Only WHEN they enter is
// random. If the real strategy doesn't beat most of those replays, its entries carried no
// information this window — a fade with these exits would have won (or lost) anyway.
// Seeded (mulberry32) so a result is reproducible. Pure: no fetch.
export const BASELINE_RUNS = 300;
export const BASELINE_MIN_TRADES = 5;
// The ONE verdict ladder for a random-entry baseline. Shared with the scoreboard's per-signal
// baseline (axisbt.mjs) so "BEATS_RANDOM" can never mean two different thresholds on two
// surfaces that both claim to answer "does the signal pick good moments?".
// SYMMETRIC at both tails. BELOW_RANDOM (≤5% of replays beaten) = the real result lost to at
// least 95% of random entries on the same markets, sides and exits: its timing is reliably
// WORSE than random, not merely unproven. Before this rung existed such a result read
// NOT_DISTINGUISHABLE, which told the reader the opposite of what the data showed (the live
// funding fade beat 0.3% of replays on BOTH sides and was labelled "not distinguishable").
// ⚠️ BELOW_RANDOM is NOT a licence to invert the rule. The inverse is a DIFFERENT rule and has
// to be graded as its own read before anyone trades it (Regime-Gated Invert: NOT ROBUST).
export function baselineVerdict(pctBeaten) {
  if (pctBeaten >= 95) return "BEATS_RANDOM";
  if (pctBeaten >= 80) return "LEANS_ABOVE";
  if (pctBeaten <= 5) return "BELOW_RANDOM";
  return "NOT_DISTINGUISHABLE";
}
// Seeded PRNG, exported so the scoreboard's replays are reproducible the same way.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// One trade from bar i through the shared exit path. Right-censored → null (never credited).
// Returns { pnlPct, notional }: the notional the real trades book too (tradeNotional), so a fixed-risk
// config is compared with random entries sized the same way at THEIR own stops.
function simulateFrom(candles, i, direction, config) {
  const c = candles[i];
  const { skip, lvl } = exitLevelsAt(candles, i, config);
  if (skip) return null;
  const pos = openPosition(config, direction, c.c, c.t, lvl);
  for (let k = i + 1; k < candles.length; k++) {
    const hit = stepExit(pos, candles[k], (candles[k].t - c.t) * 1000, config);
    if (hit) return { pnlPct: closedPnlPct(pos, hit.px), notional: tradeNotional(config, pos.state.slPercent) };
  }
  return null;
}
export function randomEntryBaseline(markets, config, realTrades, { runs = BASELINE_RUNS, seed = 7 } = {}) {
  const trades = Array.isArray(realTrades) ? realTrades : [];
  const real = aggregate(trades, config);
  if (trades.length < BASELINE_MIN_TRADES) {
    return { verdict: "TOO_FEW_TRADES", trades: trades.length, minTrades: BASELINE_MIN_TRADES, runs: 0 };
  }
  const bySym = new Map(markets.map((m) => [m.symbol, m.candles]));
  // What to reproduce: per market, how many longs and shorts.
  const plan = [];
  for (const t of trades) {
    const candles = bySym.get(t.symbol);
    if (!candles || candles.length < 3) continue;
    plan.push({ candles, direction: t.direction });
  }
  // Entries only where a trade has room to reach its time exit before the data ends.
  const room = Math.max(1, Number(config.maxHoldHours) || 0) + 1;
  const rnd = mulberry32(seed);
  const nets = [];
  for (let r = 0; r < runs; r++) {
    const sim = [];
    for (const p of plan) {
      const hi = p.candles.length - 1 - room;
      if (hi < 1) continue;
      for (let tries = 0; tries < 8; tries++) {
        const i = 1 + Math.floor(rnd() * hi);
        const one = simulateFrom(p.candles, i, p.direction, config);
        if (one != null) { sim.push(one); break; }
      }
    }
    nets.push(aggregate(sim, config).netUsd);
  }
  nets.sort((a, b) => a - b);
  const below = nets.filter((n) => n < real.netUsd).length, ties = nets.filter((n) => n === real.netUsd).length;
  const pctBeaten = Math.round(((below + ties / 2) / nets.length) * 1000) / 10;
  const need = tradesToSeparate(pctBeaten, plan.length);
  const q = (f) => nets[Math.min(nets.length - 1, Math.max(0, Math.floor(f * (nets.length - 1))))];
  return {
    verdict: baselineVerdict(pctBeaten),
    runs, seed, trades: plan.length, realNetUsd: real.netUsd, pctBeaten,
    randomMedianUsd: q(0.5), randomP5Usd: q(0.05), randomP95Usd: q(0.95),
    tradesNeeded: need, moreTradesNeeded: need == null ? null : Math.max(0, need - plan.length),
  };
}

// Inverse standard-normal CDF (Acklam's rational approximation, |err| < 1.2e-9).
export function probit(p) {
  if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771720, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425, hi = 1 - lo;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > hi) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// Roughly how many trades the SAME per-trade edge needs to clear the 95% line: separation grows
// with √n, so n95 ≈ n·(z95/z)². A ROUGH guide — it assumes the edge holds and trades are
// independent — and null when the reading is at or below random (no edge to scale).
export function tradesToSeparate(pctBeaten, n) {
  if (!(n > 0) || !(pctBeaten > 50)) return null;
  const z = probit(Math.min(pctBeaten, 99.9) / 100);
  return Math.ceil(n * (probit(0.95) / z) ** 2);
}

// ── EVIDENCE across every recorded market — more trades per day for the entry question ──
// The agent trades 3 markets; the scoreboard records ~12. To test whether the SIGNAL carries
// information, replay it on every recorded market ON ITS OWN (runBacktest per market — the
// question here is the entry, not what one agent could book), pool the trades, and run the
// random-entry baseline on the pool. ⚠️ Markets move together, so the pool is an honest
// aggregate but NOT n independent tests — say so wherever it's shown.
export function evidenceAcrossMarkets(markets, config, { runs = BASELINE_RUNS, seed = 7 } = {}) {
  const cfg = { feeBps: DEFAULT_FEE_BPS, ...config };
  const perMarket = [], pooled = [];
  for (const m of markets) {
    const r = runBacktest(m.candles, m.feeds?.fundingAt || (() => 0), cfg, m.feeds?.fundingPctAt || null, m.feeds?.oiChangeAt || null, null, m.feeds?.basisAt || null);
    for (const t of r._trades || []) pooled.push({ ...t, symbol: m.symbol });
    perMarket.push({ symbol: m.symbol, trades: r.trades, netUsd: r.netUsd, winRate: r.winRate, diag: marketDiag(m.candles, r._trades || [], cfg) });
  }
  const agg = aggregate(pooled, cfg);
  return {
    markets: markets.length, marketsTraded: perMarket.filter((x) => x.trades > 0).length,
    marketsGreen: perMarket.filter((x) => x.netUsd > 0).length,
    trades: agg.trades, winRate: agg.winRate, netUsd: agg.netUsd, profitFactor: agg.profitFactor,
    baseline: randomEntryBaseline(markets, cfg, pooled, { runs, seed }),
    perMarket: perMarket.sort((a, b) => b.netUsd - a.netUsd),
    caveat: "Markets move together — the pooled result is an honest aggregate, not independent tests.",
  };
}

// Why a market wins or loses, in parts: how its trades ENDED, which side they took, and how
// wide the stop sits against the market's own typical hourly range. A stop ≈ 1–2 hourly
// ranges away gets taken by ordinary noise — an exit-sizing fact about the market, not a
// verdict on the signal. Median range = median of (high − low) / close over the window.
export function marketDiag(candles, trades, config = {}) {
  const ranges = (candles || []).filter((c) => c && c.c > 0).map((c) => ((c.h - c.l) / c.c) * 100).sort((a, b) => a - b);
  const medRangePct = ranges.length ? ranges[Math.floor(ranges.length / 2)] : null;
  const exits = {};
  let longs = 0, shorts = 0, hold = 0;
  for (const t of trades) {
    exits[t.reason] = (exits[t.reason] || 0) + 1;
    if (t.direction === "LONG") longs++; else shorts++;
    hold += t.holdH || 0;
  }
  const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
  return {
    exits, longs, shorts,
    avgHoldH: trades.length ? r2(hold / trades.length) : null,
    medHourlyRangePct: r2(medRangePct),
    // how many typical hourly ranges the stop sits from entry (config.slPercent is a price %)
    stopInRanges: medRangePct && config.slPercent ? r2(config.slPercent / medRangePct) : null,
  };
}

export function aggregate(trades, config = {}) {
  const n = trades.length;
  const notional = (config.capitalPerTrade || 50) * (config.leverage || 1);
  // Optional cost model: a taker fee per side (config.feeBps, e.g. 3 = 0.03%).
  // A round trip = entry + exit ≈ 2× → deducted from each trade's % return so the
  // net reflects real trading costs. (Conservative: ignores funding RECEIVED while
  // fading, which is a tailwind for this strategy — so real edge ≥ this.)
  const feePct = ((config.feeBps || 0) / 100) * 2;
  let net = 0, grossWin = 0, grossLoss = 0, wins = 0;
  for (const t of trades) {
    const usd = ((t.pnlPct - feePct) / 100) * (t.notional ?? notional); // per-trade under fixed-risk sizing
    net += usd;
    if (usd > 0) { grossWin += usd; wins++; } else { grossLoss += Math.abs(usd); }
  }
  return {
    trades: n,
    winRate: n ? Math.round((wins / n) * 1000) / 10 : 0,
    netUsd: Math.round(net * 100) / 100,
    profitFactor: grossLoss > 0 ? Math.round(Math.min(grossWin / grossLoss, 99) * 100) / 100 : (grossWin > 0 ? 99 : 0),
    avgPnlPct: n ? Math.round((trades.reduce((s, t) => s + t.pnlPct, 0) / n) * 1000) / 1000 : 0,
  };
}

// ── Data loading (Cloudflare-Worker + node compatible via global fetch) ──────
const ORDERLY = "https://api-evm.orderly.org";
// Orderly's edge intermittently answers header-light Worker fetches (and bursts) with an HTML
// challenge page. A backtest fetches a dozen pages in one go, and ONE such page used to fail the
// whole run with "Unexpected token '<'". Send browser-like headers (same as fetchAllFutures), retry
// a non-JSON answer after a short wait, then fail with a message a person can act on. Never skip a
// failed page: a silent gap in the candles would change the result.
const ORDERLY_HEADERS = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36", "Accept": "application/json, text/plain, */*" };
export async function orderlyJson(url, { retries = 2, waitMs = 600 } = {}) {
  let last = "";
  for (let i = 0; i <= retries; i++) {
    if (i) await new Promise((r) => setTimeout(r, waitMs * i));
    let r;
    try { r = await fetch(url, { headers: ORDERLY_HEADERS }); }
    catch (e) { last = String((e && e.message) || e); continue; }
    try { return await r.json(); } catch { last = `HTTP ${r.status}, not JSON`; }
  }
  throw new Error(`Orderly didn't return market data (${last}). Try again in a minute.`);
}

export async function fetchCandles(symbol, days) {
  const now = Math.floor(Date.now() / 1000);
  const from = now - days * 86400;
  const out = [];
  let cursor = from;
  const step = 20 * 86400;
  while (cursor < now) {
    const to = Math.min(cursor + step, now);
    const d = await orderlyJson(`${ORDERLY}/tv/history?symbol=${symbol}&resolution=60&from=${cursor}&to=${to}`);
    if (d && d.s === "ok" && Array.isArray(d.t)) for (let i = 0; i < d.t.length; i++) out.push({ t: d.t[i], o: d.o[i], h: d.h[i], l: d.l[i], c: d.c[i] });
    cursor = to;
  }
  const seen = new Set();
  return out.filter((c) => (seen.has(c.t) ? false : seen.add(c.t))).sort((a, b) => a.t - b.t);
}

export async function fetchFundingAt(symbol) {
  const rows = [];
  for (let page = 1; page <= 3; page++) {
    const d = await orderlyJson(`${ORDERLY}/v1/public/funding_rate_history?symbol=${symbol}&page=${page}&size=100`);
    const rs = d?.data?.rows || [];
    rows.push(...rs.map((x) => ({ ts: x.funding_rate_timestamp, rate: x.funding_rate })));
    if (rs.length < 100) break;
  }
  rows.sort((a, b) => a.ts - b.ts);
  const at = (tsSec) => { const ms = tsSec * 1000; let rate = 0; for (const row of rows) { if (row.ts <= ms) rate = row.rate; else break; } return rate; };
  return { at, rows };
}

// Realistic taker fee (bps/side) applied to every user-facing backtest so results
// are honest by default. Verified the Proven-Edge config survives it with margin.
export const DEFAULT_FEE_BPS = 3;

// Sweep: fetch each symbol's data ONCE, then run a grid of backtestable configs
// (mode × threshold × exit style) reusing that data, ranked by net P&L. This is the
// terminal sweep, in-app. Bounded (~36 configs) to stay within a request's budget.
// The agent's daily risk caps, carried from the user's config into every replay variant so a
// sweep row is graded under the same caps the agent would run with.
function agentCaps(base) {
  const out = {};
  if (Number(base?.maxTradesPerDay) > 0) out.maxTradesPerDay = Number(base.maxTradesPerDay);
  if (Number(base?.maxDailyLossUsdc) > 0) out.maxDailyLossUsdc = Number(base.maxDailyLossUsdc);
  return out;
}

// Bucket a portfolio's trades into `folds` equal time windows over [t0, tN] by ENTRY time.
export function portfolioFolds(trades, t0, tN, config, folds) {
  const span = (tN - t0) / folds || 1;
  const notional = (config.capitalPerTrade || 50) * (config.leverage || 1);
  const feePct = ((config.feeBps || 0) / 100) * 2;
  const net = new Array(folds).fill(0), cnt = new Array(folds).fill(0);
  for (const t of trades || []) {
    const k = Math.min(folds - 1, Math.max(0, Math.floor((t.entryT - t0) / span)));
    net[k] += ((t.pnlPct - feePct) / 100) * (t.notional ?? notional); cnt[k]++;
  }
  return { net: net.map((n) => Math.round(n * 100) / 100), cnt };
}

export async function runSweep(base, { symbols, days }, oiHistBySymbol = {}) {
  const data = {};
  for (const s of symbols) {
    const [candles, funding] = await Promise.all([fetchCandles(s, days), fetchFundingAt(s)]);
    const oiRows = oiHistBySymbol[s];
    data[s] = {
      candles, fundingAt: funding.at, fundingPctAt: makeFundingPctAt(funding.rows),
      oiChangeAt: oiRows && oiRows.length >= 2 ? makeOiChangeAt(oiRows) : null,
    };
  }
  const EXITS = {
    "fixed tp1.5/sl0.75": { tpPercent: 1.5, slPercent: 0.75 },
    "scale-out 1/2.5": { tpPercent: 1, slPercent: 1, takeProfits: [{ pct: 1, sizePct: 50 }, { pct: 2.5, sizePct: 50 }] },
    "trail 0.5": { tpPercent: 1.5, slPercent: 0.75, trailingStopPct: 0.5 },
  };
  const common = { leverage: base.leverage || 5, capitalPerTrade: base.capitalPerTrade || 50, maxHoldHours: base.maxHoldHours || 4, oiChangeThreshold: 0, feeBps: DEFAULT_FEE_BPS, ...agentCaps(base) };
  const markets = symbols.map((s) => ({ symbol: s, candles: data[s].candles, feeds: { fundingAt: data[s].fundingAt, fundingPctAt: data[s].fundingPctAt, oiChangeAt: data[s].oiChangeAt } }));
  // Only fold the OI-driven modes (CONFLUENCE / OI_ONLY) into the grid when EVERY
  // symbol has usable recorded OI — otherwise they'd contribute empty rows. The
  // endpoint only passes oiHistBySymbol once it's judged mature, so this lights up
  // the flagship CONFLUENCE in discovery exactly when the data can back it.
  const oiReady = symbols.length > 0 && symbols.every((s) => data[s].oiChangeAt);
  const configs = [];
  for (const [exName, ex] of Object.entries(EXITS)) {
    for (const p of [0.3, 0.5, 0.8]) for (const mode of ["MOMENTUM", "MEAN_REVERSION"]) configs.push({ name: `${mode} · p${p} · ${exName}`, config: { ...common, ...ex, signalMode: mode, priceChangeThreshold: p } });
    for (const f of [0.005, 0.01, 0.02]) configs.push({ name: `FUNDING_ONLY · f${f} · ${exName}`, config: { ...common, ...ex, signalMode: "FUNDING_ONLY", fundingThreshold: f } });
    // The adaptive funding-PERCENTILE filter — the only net-positive family found.
    for (const pctMin of [90, 95]) configs.push({ name: `FUNDING · f0.01 · pct${pctMin} · ${exName}`, config: { ...common, ...ex, signalMode: "FUNDING_ONLY", fundingThreshold: 0.01, fundingPercentileMin: pctMin } });
    if (oiReady) {
      configs.push({ name: `CONFLUENCE · f0.01 · ${exName}`, config: { ...common, ...ex, signalMode: "CONFLUENCE", fundingThreshold: 0.01 } });
      configs.push({ name: `OI_ONLY · ${exName}`, config: { ...common, ...ex, signalMode: "OI_ONLY" } });
    }
  }
  const results = configs.map(({ name, config }) => {
    // Ranked AS THE AGENT TRADES IT (one position across the watchlist, best signal per tick,
    // daily caps). Ranking by the per-market sum rewarded overlap — long holds on several
    // markets at once that the agent can never take — so it biased the grid toward them.
    let indepNet = 0, indepTrades = 0;
    for (const s of symbols) {
      const r = runBacktest(data[s].candles, data[s].fundingAt, config, data[s].fundingPctAt, data[s].oiChangeAt);
      indepNet += r.netUsd; indepTrades += r.trades;
    }
    const pf = runPortfolioBacktest(markets, { ...config, symbols });
    // Include the strategy-defining params so the UI can one-click APPLY a winner.
    const applied = {
      signalMode: config.signalMode, priceChangeThreshold: config.priceChangeThreshold,
      fundingThreshold: config.fundingThreshold, fundingPercentileMin: config.fundingPercentileMin || 0,
      oiChangeThreshold: config.oiChangeThreshold || 0,
      tpPercent: config.tpPercent, slPercent: config.slPercent,
      takeProfits: config.takeProfits || null, trailingStopPct: config.trailingStopPct || 0,
    };
    return { name, trades: pf.trades, winRate: pf.winRate, netUsd: pf.netUsd, indepNetUsd: Math.round(indepNet * 100) / 100, indepTrades, config: applied };
  }).sort((a, b) => b.netUsd - a.netUsd);
  return { days, symbols, notional: common.capitalPerTrade * common.leverage, rankedBy: "portfolio", results };
}

// ── BASIS sweep: the exits × confirm grid for the basis stack ─────────────────
// The scoreboard grades the READ (forward move after an extreme). This grades the
// STRATEGY around it: which confirm (none / CVD / smart money) and which exits survive
// fees across markets. Each (symbol × confirm) basis lookup is built ONCE and shared by
// every exit variant (memoized per bar). A confirm whose series isn't recorded for every
// symbol is left out of the grid rather than run as a silent zero.
export const BASIS_SWEEP_EXITS = {
  "tp1.5/sl1": { tpPercent: 1.5, slPercent: 1 },
  "tp2.5/sl2": { tpPercent: 2.5, slPercent: 2 },
  "tp3/sl1.5": { tpPercent: 3, slPercent: 1.5 },
  "scale-out 1.5/3 · sl1.5": { tpPercent: 1.5, slPercent: 1.5, takeProfits: [{ pct: 1.5, sizePct: 50 }, { pct: 3, sizePct: 50 }] },
};
export const BASIS_SWEEP_HOLDS = [4, 12, 24]; // the scoreboard's graded horizons
export async function runBasisSweep(base, { symbols, days }, flowBySymbol = {}, { confirms = [null, "CVD", "SMART"] } = {}) {
  const data = {};
  for (const s of symbols) {
    const [candles, funding] = await Promise.all([fetchCandles(s, days), fetchFundingAt(s)]);
    data[s] = { candles, fundingAt: funding.at, basisAt: {} };
    for (const cf of confirms) {
      const f = flowBySymbol[s];
      if (!f) continue;
      if (cf === "CVD" && !(f.cvdHist?.length && f.oiHist?.length)) continue;
      if (cf === "SMART" && !f.smHist?.length) continue;
      data[s].basisAt[String(cf)] = makeBasisAt(f, { needCvd: cf === "CVD", needSmart: cf === "SMART" });
    }
  }
  const liveConfirms = confirms.filter((cf) => symbols.every((s) => data[s].basisAt[String(cf)]));
  const common = { signalMode: "BASIS_FADE", leverage: base.leverage || 5, capitalPerTrade: base.capitalPerTrade || 50, feeBps: DEFAULT_FEE_BPS, ...agentCaps(base) };
  const label = (cf) => (cf === "CVD" ? "Basis × CVD" : cf === "SMART" ? "Basis × Smart" : "Basis Extreme");
  const results = [];
  for (const cf of liveConfirms) {
    for (const [exName, ex] of Object.entries(BASIS_SWEEP_EXITS)) {
      for (const hold of BASIS_SWEEP_HOLDS) {
        const config = { ...common, ...ex, maxHoldHours: hold, ...(cf ? { basisConfirm: cf } : {}) };
        // Breadth stays per-market (does the edge exist on each market on its own?); the P&L,
        // trades and win rate — and the RANK — are the portfolio stream the agent can take.
        let indepNet = 0, indepTrades = 0, posSymbols = 0;
        for (const s of symbols) {
          const r = runBacktest(data[s].candles, data[s].fundingAt, config, null, null, null, data[s].basisAt[String(cf)]);
          indepNet += r.netUsd; indepTrades += r.trades;
          if (r.netUsd > 0) posSymbols++;
        }
        const pf = runPortfolioBacktest(symbols.map((s) => ({ symbol: s, candles: data[s].candles, feeds: { fundingAt: data[s].fundingAt, basisAt: data[s].basisAt[String(cf)] } })), { ...config, symbols });
        results.push({
          name: `${label(cf)} · ${exName} · ${hold}h`, trades: pf.trades, posSymbols, totalSymbols: symbols.length,
          winRate: pf.winRate, netUsd: pf.netUsd, indepNetUsd: Math.round(indepNet * 100) / 100, indepTrades,
          config: {
            signalMode: "BASIS_FADE", basisConfirm: cf || null, tpPercent: ex.tpPercent, slPercent: ex.slPercent,
            takeProfits: ex.takeProfits || null, trailingStopPct: 0, maxHoldHours: hold,
          },
        });
      }
    }
  }
  results.sort((a, b) => b.netUsd - a.netUsd);
  return { days, symbols, notional: common.capitalPerTrade * common.leverage, rankedBy: "portfolio", results, confirmsTested: liveConfirms.map((c) => c || "NONE") };
}

// Orchestrator: run one config across symbols, return per-symbol + combined stats.
// oiHistBySymbol (optional) = { symbol: [{t(ms),price,oi,funding}] } from the brain's
// recorded oi:hist — pass it to make CONFLUENCE/OI_ONLY testable (the endpoint reads
// it from KV and gates on maturity first).
export async function backtestConfig(config, { symbols, days }, oiHistBySymbol = {}, flowBySymbol = {}) {
  const perSymbol = [], markets = [];
  let net = 0, trades = 0, wins = 0;
  const cfg = { feeBps: DEFAULT_FEE_BPS, ...config };
  for (const symbol of symbols) {
    const [candles, funding] = await Promise.all([fetchCandles(symbol, days), fetchFundingAt(symbol)]);
    const oiRows = oiHistBySymbol[symbol];
    const oiChangeAt = oiRows && oiRows.length >= 2 ? makeOiChangeAt(oiRows) : null;
    const fundingPctAt = makeFundingPctAt(funding.rows);
    const basisAt = basisAtForConfig(config, flowBySymbol[symbol]);
    const r = runBacktest(candles, funding.at, cfg, fundingPctAt, oiChangeAt, null, basisAt);
    const { _trades, ...summary } = r; // don't leak the full trade list into the API response
    perSymbol.push({ symbol, candles: candles.length, ...summary });
    net += r.netUsd; trades += r.trades; wins += Math.round((r.winRate / 100) * r.trades);
    markets.push({ symbol, candles, feeds: { fundingAt: funding.at, fundingPctAt, oiChangeAt, basisAt } });
  }
  // The same markets under the agent's real constraints (one position, best signal per tick,
  // daily caps) — `combined` above is each market replayed on its own.
  const { _trades: pTrades, ...portfolio } = runPortfolioBacktest(markets, { ...cfg, symbols });
  // Would random entries with the same exits have done as well? (see randomEntryBaseline)
  portfolio.baseline = randomEntryBaseline(markets, cfg, pTrades);
  return {
    days, symbols,
    combined: { trades, winRate: trades ? Math.round((wins / trades) * 1000) / 10 : 0, netUsd: Math.round(net * 100) / 100 },
    portfolio,
    perSymbol,
  };
}

// Bucket a backtest's REAL closed trades into `folds` sequential windows by ENTRY time
// (no boundary artifacts) and return per-fold net$ + counts. Fees applied here.
export function foldsByEntry(res, candles, config, folds) {
  const t0 = candles[0]?.t ?? 0, tN = candles[candles.length - 1]?.t ?? 0, span = (tN - t0) / folds || 1;
  const notional = (config.capitalPerTrade || 50) * (config.leverage || 1);
  const feePct = ((config.feeBps || 0) / 100) * 2;
  const net = new Array(folds).fill(0), cnt = new Array(folds).fill(0);
  for (const t of res._trades || []) {
    const k = Math.min(folds - 1, Math.max(0, Math.floor((t.entryT - t0) / span)));
    net[k] += ((t.pnlPct - feePct) / 100) * (t.notional ?? notional); cnt[k]++;
  }
  return { net: net.map((n) => Math.round(n * 100) / 100), cnt };
}

// Assign a robustness verdict from cross-market + cross-time consistency. An edge is
// only ROBUST if it's net-positive on a majority of symbols AND in a majority of folds
// — that's what separates a real edge from a single-window overfit.
export function robustnessVerdict(posSymbols, totalSymbols, foldConsistencyPct) {
  if (posSymbols >= Math.ceil(totalSymbols / 2) && foldConsistencyPct >= 55) return "ROBUST";
  if (posSymbols >= 2 && foldConsistencyPct >= 45) return "FRAGILE";
  return "NOT_ROBUST";
}

// Walk-forward validator (the honest layer over backtestConfig): runs ONE backtest per
// symbol over `days`, buckets real trades into `folds`, and returns a cross-market +
// cross-time verdict. oiHistBySymbol makes CONFLUENCE/OI_ONLY testable (endpoint gates
// maturity). Kept lean on symbol count so it fits a Worker's subrequest budget.
export async function walkForwardValidate(config, { symbols, days, folds = 4 }, oiHistBySymbol = {}, flowBySymbol = {}) {
  const cfg = { feeBps: DEFAULT_FEE_BPS, ...config };
  const perSymbol = [];
  let posSymbols = 0, foldPos = 0, foldTotal = 0, totNet = 0, totTrades = 0;
  const markets = [];
  for (const symbol of symbols) {
    const [candles, funding] = await Promise.all([fetchCandles(symbol, days), fetchFundingAt(symbol)]);
    const oiRows = oiHistBySymbol[symbol];
    const oiChangeAt = oiRows && oiRows.length >= 2 ? makeOiChangeAt(oiRows) : null;
    const fundingPctAt = makeFundingPctAt(funding.rows);
    const basisAt = basisAtForConfig(cfg, flowBySymbol[symbol]);
    const res = runBacktest(candles, funding.at, cfg, fundingPctAt, oiChangeAt, null, basisAt);
    markets.push({ symbol, candles, feeds: { fundingAt: funding.at, fundingPctAt, oiChangeAt, basisAt } });
    const { net, cnt } = foldsByEntry(res, candles, cfg, folds);
    const symNet = Math.round(net.reduce((a, b) => a + b, 0) * 100) / 100;
    const symTrades = cnt.reduce((a, b) => a + b, 0);
    const foldsPos = net.filter((n) => n > 0).length;
    if (symNet > 0) posSymbols++;
    for (const n of net) { foldTotal++; if (n > 0) foldPos++; }
    totNet += symNet; totTrades += symTrades;
    perSymbol.push({ symbol, net: symNet, trades: symTrades, foldsPositive: foldsPos, folds: net });
  }
  const foldConsistency = foldTotal ? Math.round((foldPos / foldTotal) * 100) : 0;
  // The verdict stays PER-MARKET breadth × time (unchanged, comparable with earlier baselines):
  // "does the edge exist on each market on its own" is a per-market question. What the agent can
  // actually book is a different number — its own watchlist, one position at a time, daily caps —
  // so that stream is replayed too and bucketed into the same time folds.
  const own = (Array.isArray(config.symbols) ? config.symbols : []).filter((s) => markets.some((m) => m.symbol === s));
  const watch = own.length ? own : symbols;
  const wm = markets.filter((m) => watch.includes(m.symbol));
  const pf = runPortfolioBacktest(wm, { ...cfg, symbols: watch });
  const t0 = Math.min(...wm.map((m) => m.candles[0]?.t ?? Infinity));
  const tN = Math.max(...wm.map((m) => m.candles[m.candles.length - 1]?.t ?? -Infinity));
  const pfFolds = portfolioFolds(pf._trades, t0, tN, cfg, folds);
  return {
    days, folds, symbols,
    verdict: robustnessVerdict(posSymbols, symbols.length, foldConsistency),
    posSymbols, totalSymbols: symbols.length, foldConsistency,
    totalNet: Math.round(totNet * 100) / 100, totalTrades: totTrades,
    perSymbol,
    portfolio: {
      watchlist: watch, netUsd: pf.netUsd, trades: pf.trades, winRate: pf.winRate, profitFactor: pf.profitFactor,
      folds: pfFolds.net, foldTrades: pfFolds.cnt, foldsPositive: pfFolds.net.filter((n) => n > 0).length, blocked: pf.blocked,
    },
  };
}
