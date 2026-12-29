// Paper → live arming (borst 2026-12-19, "Paper-to-Live Hardening", PR 2). ONE set of rules for the Lab's
// confirm step, lab-api's PUT /agent + PUT /agent/config + Bankr routes, and exec's entry gate.
//
// What it decides:
// - `capsRefusal(config)`: the limits a live agent runs under (daily loss, trades a day, margin, leverage, stop, longest
//   hold) must all be real numbers in range. Missing, 0, negative, NaN or a string = refused. exec's old check compared against
//   whatever was there, so a missing cap meant NO cap (fail open).
// - `liveArmingRefusal(config, ctx)`: caps + no kill pending + the platform's live-entry pause readable and off.
//   Anything unread counts as a refusal.
// - `armingStamp(config)`: the risk numbers the person reviewed, as a short string. The server stores a live
//   config only with confirm "GO LIVE" + the stamp of exactly that config, so a summary that went stale (limits
//   changed after review) is refused instead of silently armed.
// - `liveRiskSummary(config)`: the plain-English lines the confirm step shows. No codenames, no snake_case.
// - `firstOrderLine(state, config)`: after arming, what the first live order is doing.
//
// Pure: no fetch, no storage. Tests: app/lib/liveArming.test.mjs.

import { usesGradedExit, gradedExitRefusal } from "./gradedExit.mjs";
import { usesForkExit } from "./forkExit.mjs";
import { usesRiskSizing } from "./riskSizing.mjs";
import { placesNoOrders } from "./dryRun.mjs";

export const LIVE_CONFIRM = "GO LIVE";

// What a live agent may run at. Leverage, stop and hold are the Lab's own input ranges (AgentView PARAM_FIELDS, pinned equal
// by agentEntryRules.test.mjs), so a config sent straight to the server gets no more than the screen offers (2026-12-26).
export const CAP_LIMITS = Object.freeze({
  maxDailyLossUsdc: { min: 1, max: 10000 },
  maxTradesPerDay: { min: 1, max: 50 },
  capitalPerTrade: { min: 1, max: 100000 },
  leverage: { min: 1, max: 20 },
  slPercent: { min: 0.25, max: 5 },
  maxHoldHours: { min: 1, max: 336 },
});

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Why these limits can't run live, in plain words; null when they can. */
export function capsRefusal(config) {
  if (!config || typeof config !== "object") return "No agent settings were found, so there are no limits to run under.";
  const loss = num(config.maxDailyLossUsdc);
  if (loss == null || loss < CAP_LIMITS.maxDailyLossUsdc.min || loss > CAP_LIMITS.maxDailyLossUsdc.max) {
    return `The daily loss limit is missing or out of range. Set it between $${CAP_LIMITS.maxDailyLossUsdc.min} and $${CAP_LIMITS.maxDailyLossUsdc.max.toLocaleString("en-US")}.`;
  }
  const trades = num(config.maxTradesPerDay);
  if (trades == null || !Number.isInteger(trades) || trades < CAP_LIMITS.maxTradesPerDay.min || trades > CAP_LIMITS.maxTradesPerDay.max) {
    return `The trades-per-day limit is missing or out of range. Set a whole number between ${CAP_LIMITS.maxTradesPerDay.min} and ${CAP_LIMITS.maxTradesPerDay.max}.`;
  }
  const margin = num(config.capitalPerTrade);
  if (margin == null || margin < CAP_LIMITS.capitalPerTrade.min || margin > CAP_LIMITS.capitalPerTrade.max) {
    return "The margin per trade is missing or out of range.";
  }
  const lev = num(config.leverage);
  if (lev == null || lev < CAP_LIMITS.leverage.min || lev > CAP_LIMITS.leverage.max) {
    return `The leverage is missing or out of range. Set it between ${CAP_LIMITS.leverage.min}× and ${CAP_LIMITS.leverage.max}×.`;
  }
  // The house exit and a fork's own exits set the stop from the market (gradedExit.mjs, forkExit.mjs): no stop % to read.
  const sl = num(config.slPercent);
  if (!usesGradedExit(config) && !usesForkExit(config) && (sl == null || sl < CAP_LIMITS.slPercent.min || sl > CAP_LIMITS.slPercent.max)) {
    return `The stop is missing or out of range. Set it between ${CAP_LIMITS.slPercent.min}% and ${CAP_LIMITS.slPercent.max}%.`;
  }
  const hold = num(config.maxHoldHours);
  if (hold == null || hold < CAP_LIMITS.maxHoldHours.min || hold > CAP_LIMITS.maxHoldHours.max) {
    return `The longest hold is missing or out of range. Set it between ${CAP_LIMITS.maxHoldHours.min} and ${CAP_LIMITS.maxHoldHours.max} hours.`;
  }
  return null;
}

/**
 * The /proof strategies (REGISTERED_READ, BASIS_FADE) are open for Assisted and Live (borst 2026-12-29). Still not open: they run on Paper and in Dry run, where nothing is ever sent (borst
 * 2026-12-27: every strategy is open in both). Asked by every lab-api route that stores a config, and by exec before the agent's
 * own signal opens anything. A direct order or a webhook isn't the strategy's trade, so it is never asked for those.
 * LEVEL_RECLAIM isn't listed because one wallet can be lifted for it (liveLift.mjs, disarmed): its own rule is levelReclaimRefusal.
 */
export const PAPER_ONLY_MODES = Object.freeze({ OI_DIV_4H: "This strategy" });
export function paperOnlyRefusal(config) {
  const name = Object.hasOwn(PAPER_ONLY_MODES, config?.signalMode ?? "") ? PAPER_ONLY_MODES[config.signalMode] : null;
  return name && !placesNoOrders(config.mode) ? `${name} runs on Paper and Dry run only. Live isn’t enabled for it yet.` : null;
}
/** The same, for a config being stored: a live agent may always step down to Assisted, the mode that only manages exits. */
export const paperOnlyStoreRefusal = (stored, next) =>
  (next?.mode === "ASSISTED" && stored?.mode && !placesNoOrders(stored.mode) ? null : paperOnlyRefusal(next));
/** Would this setup be refused live: its strategy, its exits or its sizing? For the quiet note on a pick; it stops nothing. */
export function paperAndDryOnly(config) {
  const live = { ...config, mode: "AUTONOMOUS" };
  return !!(paperOnlyRefusal(live) || live.signalMode === "LEVEL_RECLAIM" || gradedExitRefusal(live, false) || (usesForkExit(live) && live.signalMode !== "REGISTERED_READ") || usesRiskSizing(live));
}

/** A kill still closing this agent's trade (or one that couldn't be checked) stops any activation. */
export function killRefusal(ctx = {}) {
  if (ctx.killPending == null) return { code: "kill_unread", line: "Couldn’t check whether a stop is still in progress. Nothing was switched on: try again in a minute." };
  if (ctx.killPending) return { code: "kill_pending", line: "A kill is still closing this agent’s trade. Wait for it to finish (about a minute), then try again." };
  return null;
}

/**
 * Can this config go live right now?
 * @param {object} config
 * @param {{ killPending?: boolean|null, halt?: { on: boolean }|null, twapActive?: boolean|null }} ctx  null/undefined = unread = refused
 * @returns {{ code: string, line: string } | null}
 */
export function liveArmingRefusal(config, ctx = {}) {
  const caps = capsRefusal(config);
  if (caps) return { code: "caps_invalid", line: caps };
  const paper = paperOnlyRefusal(config);
  if (paper) return { code: "paper_only_strategy", line: paper };
  const kill = killRefusal(ctx);
  if (kill) return kill;
  if (!ctx.halt || typeof ctx.halt.on !== "boolean") return { code: "halt_unread", line: "Couldn’t check whether live trading is open right now. Nothing was switched on: try again in a minute." };
  if (ctx.halt.on) return { code: "live_paused", line: "Live trading is paused on Nexus right now. Your agent can keep running on paper." };
  return twapRefusal(ctx);
}

/** A running TWAP blocks going live (twapGate.mjs). null = unread = refused; undefined = the caller didn't ask (the server always does). */
export function twapRefusal(ctx = {}) {
  if (ctx.twapActive === null) return { code: "twap_unread", line: "Couldn’t check whether a TWAP is running on this wallet. Nothing was switched on: try again in a minute." };
  if (ctx.twapActive) return { code: "twap_active", line: "A TWAP is running on this wallet, and its orders skip the agent’s safety checks. Cancel it on the Trade page, then go live." };
  return null;
}

/** The risk numbers a person reviewed. Same numbers = same stamp; any change = a new stamp. */
export function armingStamp(config) {
  const c = config || {};
  const syms = Array.isArray(c.symbols) ? [...c.symbols].map(String).sort().join(",") : "";
  return ["v1", c.maxDailyLossUsdc, c.maxTradesPerDay, c.capitalPerTrade, c.leverage, syms].map((v) => String(v ?? "")).join("|");
}

/**
 * Does storing `next` need the confirm step? Going live from anything else does, and so does a live agent whose
 * risk numbers change. A live agent saved with the same numbers (follow a leader, rename) doesn't.
 */
export function needsLiveConfirm(stored, next) {
  if (!next || next.mode !== "AUTONOMOUS") return false;
  if (!stored || stored.mode !== "AUTONOMOUS") return true;
  return armingStamp(stored) !== armingStamp(next);
}

/**
 * The server's check of a body that would store a live config. Returns null when it may be stored.
 * @returns {{ status: number, error: string, hint: string } | null}
 */
export function liveConfirmRefusal(stored, next, body, ctx) {
  if (!next || next.mode !== "AUTONOMOUS") return null;
  // Every live config, confirmed or not, runs under real limits.
  const caps = capsRefusal(next);
  if (caps) return { status: 400, error: "caps_invalid", hint: caps };
  const paper = paperOnlyRefusal(next);
  if (paper) return { status: 409, error: "paper_only_strategy", hint: paper };
  if (!needsLiveConfirm(stored, next)) return null;
  if (body?.confirm !== LIVE_CONFIRM) {
    return { status: 409, error: "confirm_required", hint: "Going live needs your confirmation of its limits. Review them in the Lab and confirm." };
  }
  if (body?.armingStamp !== armingStamp(next)) {
    return { status: 409, error: "limits_changed", hint: "Your limits changed after you reviewed them. Review them again before going live." };
  }
  const why = liveArmingRefusal(next, ctx);
  if (why) return { status: 409, error: why.code, hint: why.line };
  return null;
}

const usd = (n) => {
  const v = Math.round(Number(n) * 100) / 100;
  return `$${Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const coinOf = (s) => String(s || "").replace(/^PERP_/, "").replace(/_USDC$/, "");

/** The confirm step's lines, in order. Every number comes from the config being confirmed. */
export function liveRiskSummary(config) {
  const c = config || {};
  const lines = [];
  lines.push({ key: "loss", label: "Most it can lose in a day", value: usd(c.maxDailyLossUsdc),
    note: "Once the day’s closed losses reach this, it opens no new trades until its 24-hour window resets. A trade that could lose more than what is left at its stop is made smaller, or skipped. One already open still runs to its own stop." });
  const t = c.maxTradesPerDay;
  lines.push({ key: "trades", label: "Trades a day", value: `Up to ${t}`, note: `${t === 1 ? "One new trade" : `${t} new trades`} at most in each 24-hour window.` });
  const notional = Number(c.capitalPerTrade) * Number(c.leverage);
  lines.push({ key: "size", label: "Size of each trade", value: `${usd(c.capitalPerTrade)} margin at ${c.leverage}×`,
    note: `About ${usd(notional)} of position per trade. One position at a time.` });
  const syms = Array.isArray(c.symbols) ? c.symbols.map(coinOf) : [];
  if (syms.length) lines.push({ key: "markets", label: "Markets it can trade", value: syms.length <= 6 ? syms.join(", ") : `${syms.slice(0, 6).join(", ")} and ${syms.length - 6} more`, note: "" });
  lines.push({ key: "stop", label: "How to stop it now", value: "KILL",
    note: "KILL on the Agent tab closes any open trade at market and switches the agent off. It takes about a minute." });
  lines.push({ key: "key", label: "What it can’t do", value: "Withdraw", note: "Its trading key can place and close orders. It can’t withdraw or move your funds." });
  return lines;
}

/**
 * After going live: what the first live order is doing. null when the agent isn't live or has already traded live.
 * Reads only exec's own record: a live position, or live fills exec recorded (state.live_slip).
 */
export function firstOrderLine(state, config, { nowMs = Date.now() } = {}) {
  if (!config || config.mode !== "AUTONOMOUS" || !state?.active) return null;
  const pos = state.current_position && !state.current_position.paper ? state.current_position : null;
  const fills = Array.isArray(state.live_slip) ? state.live_slip : [];
  if (pos) {
    const at = Number(pos.entry_price);
    return { tone: "done", line: `First live order filled: ${coinOf(pos.symbol)} ${String(pos.direction).toLowerCase()}${Number.isFinite(at) ? ` at ${at}` : ""}. Its exits are managed every minute.` };
  }
  if (fills.length) return null; // it has traded live before: nothing "first" to wait for
  const skip = state.last_skip;
  if (skip && Number.isFinite(skip.until) && skip.until > nowMs) {
    return { tone: "wait", line: `Live and waiting. New trades are on hold: ${String(skip.reason || "a limit was reached")}.` };
  }
  return { tone: "wait", line: "Live and waiting for a signal. The agent checks every minute and places its first live order when one fires. Nothing has traded yet." };
}

/**
 * The confirm step reads GET /agent/:a/preflight once before it opens (routes-preflight.mjs). Its rows → what blocks
 * going live, in plain words. A reply that didn't arrive or lacks a row = unread = blocked (fail closed). The worker
 * heartbeat matters here too: a live agent with the order worker down would trade nothing and stop nothing.
 * @returns {{ ctx: { killPending: boolean|null, halt: { on: boolean }|null }, line: string|null }}
 */
export function preflightBlock(reply, config) {
  const rows = Array.isArray(reply?.checks) ? reply.checks : null;
  const row = (id) => (rows ? rows.find((c) => c && c.id === id) : null);
  const status = (id) => { const r = row(id); return r && (r.status === "PASS" || r.status === "FAIL") ? r.status : null; };
  const kill = status("kill");
  const halt = status("halt");
  const ctx = {
    killPending: kill == null ? null : kill === "FAIL",
    halt: halt == null ? null : { on: halt === "FAIL" },
  };
  const why = liveArmingRefusal(config, ctx);
  if (why) return { ctx, line: why.line };
  const exec = status("exec");
  if (exec !== "PASS") return { ctx, line: exec == null
    ? "Couldn’t check that the order worker is running. Nothing was switched on: try again in a minute."
    : "The order worker isn’t running right now, so a live agent couldn’t open or close trades. Nothing was switched on: try again in a few minutes." };
  return { ctx, line: null };
}

// Going live: a strategy's flat daily loss default becomes min($1,000, 20% of free balance) (borst 2026-12-29). Any other
// value was chosen and stays; an unread balance changes nothing. The go-live box shows it and lets the owner edit it.
export const FLAT_DAILY_LOSS_USDC = 1000;
export function scaledDailyLoss(current, free) {
  if (Number(current) !== FLAT_DAILY_LOSS_USDC || typeof free !== "number" || !Number.isFinite(free)) return current;
  return Math.max(CAP_LIMITS.maxDailyLossUsdc.min, Math.min(FLAT_DAILY_LOSS_USDC, Math.floor(free * 0.2)));
}
