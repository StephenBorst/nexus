// ── The Bracket Ticket on screen (borst 2026-12-11, proposal #4; PR 2 reads + preview, PR 3 the place button) ──────────
// What the ticket shows, as finished strings, from what it read. The rules (levels, size, book impact, readiness, the
// read's name) are bracketTicket.mjs; this file only reads Orderly's replies, says what's unread and words the result,
// so the component (app/components/BracketTicket.tsx) formats nothing. Tested by bracketView.test.mjs.
//
// Sources, each read on its own and each named when it doesn't read (never a 0, never a guess):
//   • the 4h ATR  = Orderly's public hourly bars (/tv/history, resolution 60, the last ATR_LOOKBACK_H hours);
//   • the mark    = the Lab's one live feed (useLivePrices: Orderly's futures, every 5 s);
//   • the rules   = Orderly's /v1/public/info/{symbol} (price step, size step, minimums, max leverage);
//   • the balance = your free collateral (the SDK, only once Orderly says trading is enabled AND holdings loaded);
//   • positions   = your open positions (the SDK's position stream, once loaded).
// The place button (PR 3) is on only when every source reads AND is fresh (bracketExec.mjs staleSources), a side is
// picked, nothing blocks and no run has started; the run itself and its words are bracketExec.mjs.

import {
  ticketLevels, ticketSize, bookImpact, ticketReadiness, unreadLine, ticketFrame, timeStopLine,
  TICKET_SOURCES, TIME_STOP_H, riskWarning,
} from "./bracketTicket.mjs";
import { h4Atr14Frac } from "./atr.mjs";
import { GRADED_EXIT_LOOKBACK_H } from "./gradedExit.mjs";
import { R_CONTRACT } from "./rContract.mjs";
import { usd } from "./riskDesk.mjs";
import { coinLabel } from "./ticker.mjs";
import { submitGate, staleLine, STALE_WORDS } from "./bracketExec.mjs";
import { macroLine } from "./ticketMacro.mjs";
import { bracketNetRR, feeLine } from "./bracketNetRR.mjs";
import { bracketLiqCheck } from "./bracketLiqCheck.mjs";

export const ORDERLY_API = "https://api-evm.orderly.org";
export const ATR_LOOKBACK_H = 120; // the ruler uses the last 81 hourly bars; 120 leaves room for a quiet market's gaps
export const TICKET_REFRESH_MS = 5 * 60_000;
export const RISK_CHOICES = Object.freeze([10, 25, 50, 100]);
export const DEFAULT_RISK_USD = 10; // the house rules' fixed risk a trade
export const LEVERAGE_CHOICES = Object.freeze([1, 2, 3, 5, 10]);
export const DEFAULT_LEVERAGE = 3; // the house rules' leverage
export const TRADING_ENABLED = 5; // Orderly's AccountStatusEnum.EnableTrading
export const LIVE_LINE = "Real orders on your Orderly account. Nothing is sent until you confirm the next step.";
export const SIDE_PROMPT = "Pick a side. The ticket never picks one for you.";

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const decimalsOf = (step) => {
  const s = String(step);
  if (/e-/i.test(s)) return Number(s.split(/e-/i)[1]) || 0;
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
};

export const atrUrl = (symbol, nowSec) =>
  `${ORDERLY_API}/tv/history?symbol=${encodeURIComponent(symbol)}&resolution=60&from=${Math.floor(nowSec) - ATR_LOOKBACK_H * 3600}&to=${Math.floor(nowSec)}`;
export const rulesUrl = (symbol) => `${ORDERLY_API}/v1/public/info/${encodeURIComponent(symbol)}`;

/** Hourly bars [{t (SECONDS, as the ATR ruler reads them), h, l, c}] from one /tv/history reply; null = not a usable reply. */
export function hourlyFromTv(body) {
  if (body && body.s === "no_data") return [];
  if (!body || body.s !== "ok" || !["t", "h", "l", "c"].every((k) => Array.isArray(body[k]))) return null;
  const out = [];
  for (let i = 0; i < body.t.length; i++) {
    const bar = { t: Number(body.t[i]), h: Number(body.h[i]), l: Number(body.l[i]), c: Number(body.c[i]) };
    if (Object.values(bar).every(Number.isFinite) && bar.c > 0) out.push(bar);
  }
  return out;
}

/** True when the bars give the ruler an ATR (enough 4h bars). A stop past 20% is a blocker, not an unread source. */
export const atrRead = (hourly) => Array.isArray(hourly) && h4Atr14Frac(hourly.slice(-(GRADED_EXIT_LOOKBACK_H + 1))) != null;

/** The market's order rules from /v1/public/info/{symbol}; null = unread (a step that isn't a positive number). */
export function rulesFromInfo(body) {
  const d = body?.data ?? body;
  if (!d || (body && body.success === false)) return null;
  const baseTick = num(d.base_tick), quoteTick = num(d.quote_tick);
  if (!(baseTick > 0) || !(quoteTick > 0)) return null;
  const imr = num(d.base_imr);
  return {
    base_tick: baseTick, quote_tick: quoteTick,
    base_min: num(d.base_min) ?? 0, min_notional: num(d.min_notional) ?? 0,
    maxLeverage: imr > 0 ? Math.floor(1 / imr + 1e-9) : null,
    // the margin rules the liquidation estimate needs (bracketLiqEst.mjs); null = Orderly's reply didn't carry it
    base_imr: imr > 0 ? imr : null, base_mmr: num(d.base_mmr) > 0 ? num(d.base_mmr) : null, imr_factor: num(d.imr_factor),
  };
}

/** The leverage chips this market allows (all when its maximum is unread: the size check still needs the rules). */
export const leverageChoices = (maxLeverage) => {
  const m = num(maxLeverage);
  return m > 0 ? LEVERAGE_CHOICES.filter((l) => l <= m) : [...LEVERAGE_CHOICES];
};

/** The mark of exactly this market from the live feed's rows; null = unread. */
export function markOf(rows, symbol) {
  const m = num(rows?.[symbol]?.mark_price);
  return m > 0 ? m : null;
}

/**
 * Is the account read? Orderly's SDK reports 0 for a balance it hasn't loaded, so a balance counts as read only once the
 * account can trade AND the holdings finished loading; positions only once the stream finished loading.
 * @returns {{ balance: boolean, positions: boolean, note: string|null, loading?: { balance: boolean, positions: boolean } }}
 */
export function accountReads({ status, holdingsLoading, holdings, positionsLoading, rows }) {
  const s = num(status);
  if (s == null || s < 1) return { balance: false, positions: false, note: "Connect a wallet so the ticket can read your balance and positions." };
  if (s < TRADING_ENABLED) return { balance: false, positions: false, note: "Sign in on Orderly (enable trading) so the ticket can read your balance and positions." };
  return {
    balance: holdingsLoading === false && Array.isArray(holdings),
    positions: positionsLoading === false && Array.isArray(rows),
    note: null,
    loading: { balance: holdingsLoading === true, positions: positionsLoading === true },
  };
}

/** Your current position size in this market (signed), 0 when flat. */
export function positionQty(rows, symbol) {
  const row = (Array.isArray(rows) ? rows : []).find((r) => r && r.symbol === symbol);
  return num(row?.position_qty) ?? 0;
}

/** A price at the market's own step, so a snapped level prints exactly as it will be sent. */
export function tickPrice(p, tick) {
  const v = num(p);
  if (v == null || !(v > 0)) return "—";
  const dp = num(tick) > 0 ? decimalsOf(tick) : v >= 1 ? 2 : 6;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}
const pctAway = (a, b) => `${(Math.abs(a - b) / a * 100).toFixed(2)}%`;

/**
 * What the read that flagged this coin contributes to the heading. `block` = useReadBlock's answer (undefined while it
 * loads), `labels` = the scoreboard's read names. A read whose stage can't be read is said so, never named.
 * @returns {{ label: string|null, stageWord: string|null, cleared: boolean, unread?: boolean } | null}
 */
export function frameRead(read, block, labels) {
  if (!read) return null;
  if (!block || block.kind === "unread") return { label: null, stageWord: null, cleared: false, unread: true };
  if (block.kind !== "read") return null;
  return { label: labels?.[read] ?? null, stageWord: block.stageWord ?? null, cleared: block.cleared === true };
}

/** The heading: ticketFrame's words, plus a plain line when the read's stage couldn't be read. */
export function ticketHeading(fr) {
  if (fr && fr.unread) {
    const base = ticketFrame(null);
    return { ...base, line: `${base.line} A registered read is on this coin. Its stage couldn’t be read right now, so the ticket doesn’t name it.` };
  }
  return ticketFrame(fr);
}

/**
 * Everything the ticket shows, as finished strings, and the plan the place button runs (bracketExec.runBracket).
 * @param {{ coin: string, symbol: string, side: "LONG"|"SHORT"|null, riskUsd: unknown, leverage: number|null,
 *   hourly: object[]|null|undefined, mark: number|null, rules: object|null|undefined, freeCollateral: unknown,
 *   rows: object[]|null|undefined, equity: unknown, funding?: object, periods?: object,
 *   account: { balance: boolean, positions: boolean, note: string|null, loading?: object }, read?: object|null,
 *   loading?: { atr?: boolean, rules?: boolean, mark?: boolean }, now?: number, regime?: object|null,
 *   stale?: string[], inFlight?: boolean, started?: boolean, confirming?: boolean, takerFeeBps?: number|null, liqFor?: (plan: any) => { price: number|null } }} o
 *   `takerFeeBps` = the account's taker rate in bps (bracketNetRR.accountTakerBps), null when unread; it feeds the after-fees line only.
 *   `liqFor(plan)` = the liquidation estimate for a plan (useBracketTicket, bracketLiqEst.mjs); here it feeds the liquidation note only.
 *   `loading` = sources still being read (said as "Reading …", not as unread). `regime` = GET /intel/regime (the macro line).
 */
export function ticketView(o) {
  const coin = coinLabel(o.coin);
  const heading = ticketHeading(o.read ?? null);
  const reads = {
    atr: atrRead(o.hourly), mark: num(o.mark) > 0, rules: !!o.rules,
    balance: o.account?.balance === true, positions: o.account?.positions === true,
  };
  const side = o.side === "LONG" || o.side === "SHORT" ? o.side : null;
  const tick = o.rules?.quote_tick ?? null;
  const levels = side && reads.mark && reads.atr ? ticketLevels({ hourly: o.hourly, mark: o.mark, side, quoteTick: tick }) : null;
  const size = levels?.ok && reads.rules && reads.balance
    ? ticketSize({ riskUsd: o.riskUsd, entry: levels.entry, stop: levels.stop, rules: o.rules, leverage: o.leverage, freeCollateral: o.freeCollateral })
    : null;
  const position = reads.positions ? positionQty(o.rows, o.symbol) : 0;
  const readiness = ticketReadiness({ reads, symbol: o.symbol, position, size, levels: levels ?? (side && reads.atr && reads.mark ? { ok: false } : null) });

  const levelRows = levels?.ok ? [
    { label: "Entry", value: tickPrice(levels.entry, tick), note: "market order at the mark" },
    { label: "Stop", value: tickPrice(levels.stop, tick), note: `${pctAway(levels.entry, levels.stop)} away · 1.2× the 4h ATR` },
    { label: "Target", value: tickPrice(levels.target, tick), note: `${pctAway(levels.entry, levels.target)} away · ${R_CONTRACT.rMultiple}R` },
    { label: "Time stop", value: `${TIME_STOP_H}h`, note: "graded then if neither level trades" },
  ] : [];
  const sizeRows = size?.ok ? [
    { label: "Size", value: `${size.qty} ${coin}` },
    { label: "Notional", value: usd(size.notional) },
    { label: `Margin at ${o.leverage}×`, value: usd(size.margin) },
    { label: "Loss at the stop", value: usd(size.riskUsd), note: "before fees and slippage" },
  ] : [];
  // Read-only math on the levels already shown (borst 2026-12-20): never an input to `ready`, `button` or `plan`.
  const fees = levels?.ok && side ? feeLine(bracketNetRR({ side, entry: levels.entry, stop: levels.stop, target: levels.target, feeBps: o.takerFeeBps ?? undefined })) : null;
  let impact = null;
  if (size?.ok && reads.positions) {
    const b = bookImpact({ rows: o.rows, equity: num(o.equity), funding: o.funding || {}, periods: o.periods || {} },
      { symbol: o.symbol, side, qty: size.qty, entry: levels.entry, stop: levels.stop });
    impact = { lines: b.lines, flags: b.newFlags.map((f) => f.text) };
  }
  const loading = { ...(o.loading || {}), ...(o.account?.loading || {}) };
  const loadingWords = Object.keys(TICKET_SOURCES).filter((k) => loading[k] === true && !reads[k]).map((k) => TICKET_SOURCES[k]);
  const unreadNow = readiness.unread.filter((w) => !loadingWords.includes(w));
  // a stale source counts only once it read at all (an unread one is said by the unread line)
  const stale = (Array.isArray(o.stale) ? o.stale : []).filter((k) => reads[k] && STALE_WORDS[k]);
  const ready = readiness.ready && stale.length === 0;
  const button = submitGate({ ready, side, stale, inFlight: !!o.inFlight, started: !!o.started, confirming: !!o.confirming });
  const previewPlan = levels?.ok && side ? {
    coin: o.coin, symbol: o.symbol, side, entry: levels.entry, stop: levels.stop, target: levels.target, leverage: o.leverage,
    entryText: tickPrice(levels.entry, tick), stopText: tickPrice(levels.stop, tick), targetText: tickPrice(levels.target, tick),
  } : null;
  const plan = ready ? {
    ...previewPlan,
    qty: size.qty,
  } : null;
  // Read-only words (borst 2026-12-20): Orderly's own estimate against the stop, only when the stop is past it or close. Never an input to `ready`, `button` or `plan`.
  const liqNote = plan && levels?.ok && side ? (bracketLiqCheck({ side, entry: levels.entry, stop: levels.stop, estLiq: o.liqFor?.(plan)?.price, format: (p) => tickPrice(p, tick) })?.text ?? null) : null;
  return {
    coin,
    heading,
    // borst 2026-12-11 (#5): a scheduled high-impact release 30 min or less away, one line; null = render nothing
    macro: o.started ? null : macroLine(o.regime, o.now ?? Date.now()),
    sidePrompt: side ? null : SIDE_PROMPT,
    levels: levelRows,
    size: sizeRows,
    fees,
    liqNote,
    impact,
    impactNote: size?.ok && !reads.positions ? "Your book after this trade shows once your positions read." : null,
    // borst 2026-12-20 (PR 4): no dollar cap; two warnings that never block (bracketTicket.riskWarning). A balance that isn't read gives no share, only the dollar line.
    riskWarn: riskWarning({ riskUsd: o.riskUsd, freeCollateral: reads.balance ? o.freeCollateral : null }),
    reading: loadingWords.length ? `Reading ${loadingWords.join(", ")}…` : null,
    unread: unreadLine(unreadNow),
    stale: staleLine(stale),
    accountNote: o.account?.note ?? null,
    blockers: readiness.blockers,
    timeStop: levels?.ok ? timeStopLine(o.now ?? Date.now()) : null,
    ready,
    button,
    plan,
    previewPlan,
    live: LIVE_LINE,
    sources: TICKET_SOURCES,
  };
}
