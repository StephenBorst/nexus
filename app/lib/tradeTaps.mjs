// ── Tap controls on the agent's open trade (borst 2026-12-26) ───────────────────────────────────────────────────────────
// Move to BE · Scale out half. (Finish then pause is DEACTIVATE's own request, agentStop.mjs: one way to stop, not two.)
// lab-api only writes the ask, `agent:tap:{kind}:{addr}`; exec, the one writer of the agent's record, acts on it on its next
// check and keeps the answer on the position (`pos.taps[kind]`), so it is done once however often KV hands the ask back.
//   · An ask names one trade (market, side, open time): it can never touch the next one.
//   · Older than TAP_TTL_MS = dropped, and its owner is told: a price from ten minutes ago isn't what they tapped on.
//   · Break-even = the move that pays back both taker fees, never the entry. It only ever tightens the stop, and is refused
//     while the price hasn't got there (it would close the trade on the spot).
//   · Half = half of what is still open, at market, reduce only. The targets left keep their shares of the rest.
// House paper runs are never asked: exec doesn't read these keys for them. Pure; shared by exec, lab-api and the Lab.
import { ASSUMED_TAKER_BPS } from "./paperCosts.mjs";

export const TAP_KINDS = Object.freeze(["breakeven", "half"]);
export const TAP_TTL_MS = 10 * 60_000;
export const HALF_REASON = "HALF";
export const tapKey = (kind, address) => `agent:tap:${kind}:${address}`;

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
/** Which trade: the market, the side and when it opened. */
export const tradeIdOf = (pos) => (pos?.symbol && Number(pos.opened_at) > 0 ? `${pos.symbol}|${pos.direction === "SHORT" ? "SHORT" : "LONG"}|${Number(pos.opened_at)}` : null);

/**
 * The ask as exec finds it. null = nothing to do (none, another trade's, or done already).
 * @param {string|null|undefined} raw @param {any} pos @param {string} kind
 * @returns {{ at: number, late: boolean } | null}
 */
export function tapAsked(raw, pos, kind, now = Date.now()) {
  if (!raw) return null;
  let t = null;
  try { t = JSON.parse(raw); } catch { return null; }
  const at = num(t?.at);
  if (!(at > 0) || t.trade !== tradeIdOf(pos)) return null;
  if (Number(pos.taps?.[kind]?.at) >= at) return null;
  return { at, late: now - at > TAP_TTL_MS };
}

/** The move from the entry, in %, that pays back a taker fee on the way in and out. */
export function breakevenPct(direction, takerBps = ASSUMED_TAKER_BPS) {
  const f = (num(takerBps) ?? ASSUMED_TAKER_BPS) / 10_000;
  const pct = direction === "SHORT" ? (1 - (1 - f) / (1 + f)) * 100 : ((1 + f) / (1 - f) - 1) * 100;
  return Math.ceil(pct * 10_000) / 10_000;
}

/**
 * The break-even stop as it stands this minute: the agent's own (latched past its trigger, logic.mjs breakevenArmed) and the
 * tapped one, whichever sits higher. `own` is kept apart: a tap must never switch on a buffer the price hasn't reached.
 * @returns {{ armed: boolean, own: boolean, bufferPct: number }}
 */
export function breakevenNow(pos, pnlPct, exits) {
  const trigger = num(exits?.breakevenTriggerPct) ?? 0, buffer = num(exits?.breakevenBufferPct) ?? 0, tap = num(pos?.be_tap?.pct);
  const latched = tap === null ? pos?.be_armed === true : pos.be_tap.own === true;
  const own = trigger > 0 && (latched || pnlPct >= trigger);
  if (tap === null) return { armed: own, own, bufferPct: buffer };
  return { armed: true, own, bufferPct: own ? Math.max(buffer, tap) : tap };
}

/** Where the agent's own stop sits now, in % of price from the entry (null = none). */
export function stopPctNow(pos, pnlPct, exits) {
  const sl = num(pos?.slPercent ?? exits?.slPercent), be = breakevenNow(pos, pnlPct, exits);
  const at = [...(sl > 0 && !pos.dca ? [-sl] : []), ...(be.armed ? [be.bufferPct] : []), ...(!pos.dca && num(exits?.trailingStopPct) > 0 && num(pos?.trail_stop) !== null ? [num(pos.trail_stop)] : [])];
  return at.length ? Math.max(...at) : null;
}

/** Can the stop go to break-even at this price? null = yes; else why not. */
export function breakevenProblem(pos, pnlPct, exits, bePct) {
  const now = stopPctNow(pos, pnlPct, exits);
  if (now !== null && now >= bePct) return "better";
  return pnlPct > bePct ? null : "not_yet";
}

/** Half of what is open, on the market's step: { qty, left } or null when either part would be too small to trade. */
export function halfOf({ open, step, min, minNotional, price }) {
  const s = num(step) > 0 ? num(step) : 0.001, decimals = Math.max(0, Math.round(-Math.log10(s)));
  const snap = (q) => parseFloat(q.toFixed(decimals));
  const qty = snap(Math.floor(open / 2 / s + 1e-9) * s), left = snap(open - qty), least = Math.max(num(min) ?? 0, s);
  const ok = (q) => q >= least && !(num(minNotional) > 0 && q * price < num(minNotional));
  return ok(qty) && ok(left) ? { qty, left } : null;
}

/** After half came off, each target's share is of the rest: the ladder's base size shrinks with the position. */
export const ladderBase = (pos) => num(pos.ladder_qty) ?? num(pos.qty);

const coin = (symbol) => String(symbol || "").replace(/^PERP_/, "").replace(/_USDC$/, "");
const what = (pos) => `${coin(pos.symbol)} ${pos.direction === "SHORT" ? "SHORT" : "LONG"}`;

/** What no price can change: why this ask can't be taken at all, or null. lab-api refuses on it; the Lab greys the button. */
export function tapBlocked(pos, kind) {
  if (!tradeIdOf(pos)) return { error: "no_open_trade", line: "The agent has no trade open." };
  if (pos.close_progress?.reason || pos.gone) return { error: "closing", line: "This trade is already closing." };
  if (kind === "half" && pos.dca) return { error: "dca", line: "This trade is a DCA ladder. Taking half off would break its plan." };
  return null;
}

const FAIL = {
  better: "The stop already sits at break-even or better.",
  not_yet: "The price isn’t past break-even after fees yet.",
  small: "Half of it is under this market’s smallest order.",
  late: "The agent didn’t get to it within ten minutes, so it was dropped.",
};
/** Why the button is off right now, or null. The price here is up to a minute old: exec decides on its own. */
export function tapHint(pos, kind, exits) {
  const b = tapBlocked(pos, kind);
  if (b) return b.line;
  if (kind === "breakeven") {
    const why = breakevenProblem(pos, num(pos.pnl_percent) ?? 0, exits, breakevenPct(pos.direction));
    return why ? FAIL[why] : null;
  }
  const open = num(pos.remaining_qty) ?? num(pos.qty) ?? 0;
  return halfOf({ open, step: pos.base_tick, min: pos.base_min, minNotional: pos.min_notional, price: num(pos.current_price) ?? num(pos.entry_price) ?? 0 }) ? null : FAIL.small;
}

/** What the server says once the ask is stored. */
export const tapSent = (kind) => (kind === "breakeven" ? "Asked. The agent moves the stop on its next check, within a minute or two." : "Asked. The agent takes half off on its next check, within a minute or two.");

const px = (v) => `$${parseFloat(Number(v).toPrecision(6)).toLocaleString("en-US", { maximumFractionDigits: 10 })}`;
/** The result, for the card: { kind, at, ok, text }, newest first. */
export function tapResults(pos) {
  return TAP_KINDS.flatMap((kind) => {
    const t = pos?.taps?.[kind];
    if (!t) return [];
    const text = kind === "breakeven"
      ? t.ok ? `Stop moved to break-even after fees, ${px(t.price)}.` : `Stop not moved. ${FAIL[t.why] ?? ""}`.trim()
      : t.ok ? `Half is off at ${px(t.price)}.` : `Half not taken off. ${FAIL[t.why] ?? ""}`.trim();
    return [{ kind, at: Number(t.at), ok: !!t.ok, text }];
  }).sort((a, b) => b.at - a.at);
}

/** An ask that couldn't be done, for the owner's Telegram: they may have put the phone away. */
export function tapFailedText(pos, kind, why) {
  return `ℹ️ <b>${kind === "breakeven" ? "Stop not moved to break-even" : "Half not taken off"}: ${pos.paper ? "paper " : ""}${what(pos)}</b>\n${FAIL[why] ?? ""}${why === "better" ? "" : " The trade carries on as it was."}`;
}
