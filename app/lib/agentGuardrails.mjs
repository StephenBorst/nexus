// ── Agent circuit breakers (borst 2026-12-13, PR 1 of the guardrails plan) ─────────────────────────────────────────────
// Two risk breakers on a USER's agent, both opt-in, both off unless the config sets them:
//   1. Daily stop in R (`maxDailyLossR`): once the closed trades of the agent's day add up to −N R, it opens nothing
//      new until the day resets. The day is exec's ROLLING 24h from `state.last_reset` (the same day as
//      `maxDailyLossUsdc`), never UTC midnight. R needs a known risk per trade, so this needs fixed-risk sizing
//      (`riskPerTradeUsd`, graded exit, paper only today).
//   2. Losing-streak pause (`maxConsecutiveLosses` + `cooldownHours`): after N losing closes in a row it opens nothing new
//      for H hours. The streak then starts again from 0.
// Breakers stop NEW entries only. Open positions keep their exits, kill and webhook CLOSE still work (exec tick order).
// They are risk limits, not market reads: nothing here looks at price, funding, regime or time of day. Market filters
// wait for their own pre-registered study (PR 2).
//
// One rule, three users: exec (counters at close + the entry gate), the parity check (it replays the same counters over
// the paper rows to explain a miss), and the Agent tab (the same verdict, in words). Pure; tested (agentGuardrails.test.mjs).

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Bounds for the three fields. 0 / unset = off. */
export const GUARDRAIL_LIMITS = Object.freeze({
  maxDailyLossR: Object.freeze({ min: 0.5, max: 20, step: 0.5, int: false }),
  maxConsecutiveLosses: Object.freeze({ min: 1, max: 20, step: 1, int: true }),
  cooldownHours: Object.freeze({ min: 1, max: 168, step: 1, int: true }),
});
/** What the Agent tab writes when a breaker is switched on. */
export const GUARDRAIL_DEFAULTS = Object.freeze({ maxDailyLossR: 3, maxConsecutiveLosses: 3, cooldownHours: 12 });
/** Every field a breaker owns. Switching a breaker off unsets its fields. */
export const GUARDRAIL_FIELDS = Object.freeze(["maxDailyLossR", "maxConsecutiveLosses", "cooldownHours"]);

const num = (x) => {
  if (x === undefined || x === null || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
const isOff = (v) => v === undefined || v === null || v === "" || v === 0 || v === false;
const r2 = (x) => Math.round(x * 100) / 100;
const r4 = (x) => Math.round(x * 10_000) / 10_000;
/** 3 → "3", 2.5 → "2.5". */
const plain = (x) => String(r2(x));
const usd = (x) => `${x < 0 ? "−" : ""}$${Math.abs(r2(x)).toFixed(2)}`;
const rText = (x) => `${x < 0 ? "−" : x > 0 ? "+" : ""}${Math.abs(x).toFixed(1)}R`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14:05 UTC", or "Dec 14, 14:05 UTC" when it isn't inside the next 24h. */
export function utcClock(ms, now = Date.now()) {
  const d = new Date(ms);
  const hm = d.toISOString().slice(11, 16);
  return ms - now <= DAY_MS && ms >= now - DAY_MS ? `${hm} UTC` : `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${hm} UTC`;
}

/** "8h 20m", "45m", "under 1m". Rounded down. */
export function durationText(ms) {
  if (!(ms > 0)) return "under 1m";
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "under 1m";
  const h = Math.floor(m / 60), mm = m % 60;
  return h ? `${h}h${mm ? ` ${mm}m` : ""}` : `${mm}m`;
}

/**
 * The breakers this config switches on, read defensively (a stored config may predate validation: anything out of
 * bounds or malformed is OFF, never a block). `dailyR` = the R limit as a positive number; `streak` = { losses, hours }.
 */
export function activeGuardrails(config) {
  const cfg = config ?? {};
  const L = GUARDRAIL_LIMITS;
  const inRange = (v, lim) => v !== null && v >= lim.min && v <= lim.max && (!lim.int || Number.isInteger(v));
  const dr = num(cfg.maxDailyLossR), risk = num(cfg.riskPerTradeUsd);
  const n = num(cfg.maxConsecutiveLosses), h = num(cfg.cooldownHours);
  return {
    dailyR: inRange(dr, L.maxDailyLossR) && risk > 0 ? dr : null,
    streak: inRange(n, L.maxConsecutiveLosses) && inRange(h, L.cooldownHours) ? { losses: n, hours: h } : null,
  };
}

/**
 * Why lab-api refuses to store these fields, or null. Each field is off when unset or 0; set, it must sit in its bounds.
 * The daily R stop needs fixed-risk sizing (no other trade has a known R). The streak pause needs both of its numbers.
 */
export function guardrailConfigRefusal(config) {
  const cfg = config ?? {};
  for (const k of GUARDRAIL_FIELDS) {
    const v = cfg[k];
    if (isOff(v)) continue;
    const n = typeof v === "number" ? v : NaN;
    const lim = GUARDRAIL_LIMITS[k];
    if (!Number.isFinite(n)) return `${k} must be a number (0 or unset = off).`;
    if (n < lim.min || n > lim.max) return `${k} must be between ${lim.min} and ${lim.max} (0 or unset = off).`;
    if (lim.int && !Number.isInteger(n)) return `${k} must be a whole number.`;
  }
  if (!isOff(cfg.maxDailyLossR) && !(num(cfg.riskPerTradeUsd) > 0)) {
    return "maxDailyLossR needs fixed-risk sizing (riskPerTradeUsd): without a known risk per trade there is no R to count.";
  }
  if (!isOff(cfg.maxConsecutiveLosses) && isOff(cfg.cooldownHours)) {
    return "maxConsecutiveLosses needs cooldownHours: how long the pause lasts.";
  }
  return null;
}

/** A closed trade's R = its P&L ÷ the dollars it risked; null when it risked an unknown amount. */
export function closeR(pnl, riskUsd) {
  const p = num(pnl), r = num(riskUsd);
  return p !== null && r > 0 ? p / r : null;
}

/**
 * The counters after one CLOSED position (the whole position: slices included). Returns a patch for exec's state:
 *   daily_r      – the day's closed R so far (trades with no known risk add nothing); exec zeroes it at the day reset.
 *   loss_streak  – losing closes in a row (P&L < 0); any other close resets it to 0.
 *   cooldown_*   – set when the streak reaches the configured count: the pause runs from the close for `hours`, and the
 *                  streak restarts from 0. Counted always, paused only when the breaker is on.
 * Pure.
 */
export function guardAfterClose(state, config, { pnl, riskUsd, at }) {
  const s = state ?? {};
  const r = closeR(pnl, riskUsd);
  const patch = {
    daily_r: r4((num(s.daily_r) || 0) + (r ?? 0)),
    loss_streak: num(pnl) < 0 ? (num(s.loss_streak) || 0) + 1 : 0,
  };
  const { streak } = activeGuardrails(config);
  if (streak && patch.loss_streak >= streak.losses && Number.isFinite(at)) {
    patch.cooldown_from = at;
    patch.cooldown_until = at + streak.hours * HOUR_MS;
    patch.cooldown_losses = patch.loss_streak;
    patch.loss_streak = 0;
  }
  return patch;
}

const ALLOWED = Object.freeze({ allowed: true, blockedBy: null, reason: null, until: null });

/** When exec's rolling day resets: 24h after `last_reset` (exec shouldResetDaily). Null when the day hasn't started. */
export function dayResetsAt(state) {
  const t = num(state?.last_reset);
  return t > 0 ? t + DAY_MS : null;
}

/**
 * The entry gate. Daily R stop first, then the streak pause. Returns
 *   { allowed, blockedBy: "daily_loss_r" | "loss_streak" | null, reason, until }.
 * `reason` carries no countdown (it stays the same tick after tick, so a stored copy is written once); `until` is the
 * time the block lifts, for a countdown on screen. Pure: no clock read, no I/O.
 */
export function evaluateAgentGuardrails(config, state, now) {
  const g = activeGuardrails(config);
  const s = state ?? {};
  if (g.dailyR !== null) {
    const dayR = num(s.daily_r) || 0;
    if (dayR <= -g.dailyR) {
      const until = dayResetsAt(s);
      const pnl = num(s.daily_pnl);
      return {
        allowed: false, blockedBy: "daily_loss_r",
        reason: `Daily stop reached: ${rText(dayR)}${pnl !== null && pnl < 0 ? ` (${usd(pnl)})` : ""} against a −${plain(g.dailyR)}R limit · resets ${until ? utcClock(until, now) : "24h after the day began"}`,
        until,
      };
    }
  }
  const until = num(s.cooldown_until);
  if (g.streak && until > now) {
    const n = num(s.cooldown_losses) || g.streak.losses;
    return {
      allowed: false, blockedBy: "loss_streak",
      reason: `Pause: ${n} losing closes in a row · resumes ${utcClock(until, now)}`,
      until,
    };
  }
  return ALLOWED;
}

/** The existing daily caps (exec dailyCapBlocked) said the same way, so one hold record covers both. */
export function capHold(cap, state, config, now) {
  if (!cap?.blocked) return ALLOWED;
  const s = state ?? {};
  const until = dayResetsAt(s);
  const resets = `resets ${until ? utcClock(until, now) : "24h after the day began"}`;
  if (cap.reason === "limits invalid") {
    // liveArming.mjs capsRefusal: a live agent without real limits opens nothing until they're fixed.
    return { allowed: false, blockedBy: "limits_invalid", reason: cap.detail || "The agent’s risk limits are missing or invalid", until: null };
  }
  if (cap.reason === "max trades reached") {
    return { allowed: false, blockedBy: "daily_trades", reason: `Daily trade cap reached: ${num(s.trades_today) || 0} of ${plain(num(config?.maxTradesPerDay) || 0)} · ${resets}`, until };
  }
  return { allowed: false, blockedBy: "daily_loss_usd", reason: `Daily stop reached: ${usd(num(s.daily_pnl) || 0)} against a −$${plain(num(config?.maxDailyLossUsdc) || 0)} limit · ${resets}`, until };
}

/**
 * The record exec keeps of why it held back new entries (`state.last_skip`). Returns the new record, or null when the
 * stored one already says this (same breaker, same lift time), so a hold costs one state write, not one a tick.
 */
export function holdUpdate(prev, verdict, now) {
  if (!verdict || verdict.allowed) return null;
  if (prev && prev.by === verdict.blockedBy && (prev.until ?? null) === (verdict.until ?? null)) return null;
  return { by: verdict.blockedBy, reason: verdict.reason, at: now, until: verdict.until ?? null };
}

/** One line for the Agent tab: the hold in force now (with a countdown), else the last one if it was in the last day. */
export function holdLine(config, state, now) {
  const live = evaluateAgentGuardrails(config, state, now);
  if (!live.allowed) {
    return { k: "hold", tone: "watch", text: `Holding new entries. ${live.reason}${live.until > now ? ` (in ${durationText(live.until - now)})` : ""}. Open positions keep their exits.` };
  }
  const rec = state?.last_skip;
  const at = num(rec?.at);
  if (rec?.reason && at > 0 && now - at < DAY_MS) {
    const over = num(rec.until) > 0 && rec.until <= now;
    if (!over && rec.until) return null; // the breaker that held is off now (config changed): don't say it still holds
    return { k: "hold", text: `Last hold: ${rec.reason}, from ${durationText(now - at)} ago.` };
  }
  return null;
}

/** The breakers in words, one short piece each. */
export function guardrailParts(config) {
  const g = activeGuardrails(config);
  const parts = [];
  if (g.dailyR !== null) parts.push(`−${plain(g.dailyR)}R daily stop`);
  if (g.streak) parts.push(`${plain(g.streak.hours)}h pause after ${plain(g.streak.losses)} loss${g.streak.losses === 1 ? "" : "es"} in a row`);
  return parts;
}

/** The accordion header: "2 on · −3R daily stop · 12h pause after 3 losses in a row", or "None on". */
export function guardrailSummary(config) {
  const parts = guardrailParts(config);
  return parts.length ? `${parts.length} on · ${parts.join(" · ")}` : "None on";
}

/** The blueprint's line: "Breakers: −3R daily stop, 12h pause after 3 losses in a row." or "Breakers: none on." */
export function guardrailBlueprintLine(config) {
  const parts = guardrailParts(config);
  return `Breakers: ${parts.length ? parts.join(", ") : "none on"}.`;
}

/**
 * The pause windows a paper ledger implies: the same counters exec keeps, replayed over closed entries in close order
 * ([{ closedAt, pnl, riskUsd }]), + the pause exec recorded (`recorded` = { from, until }), which covers trades older
 * than the 50-row window. Returns [{ from, until, losses }]. Pure; for the parity check.
 */
export function pauseWindows(entries, config, recorded = null) {
  const out = [];
  if (activeGuardrails(config).streak) {
    let s = {};
    const closed = (entries || []).filter((x) => x && Number.isFinite(x.closedAt)).sort((a, b) => a.closedAt - b.closedAt);
    for (const x of closed) {
      const p = guardAfterClose(s, config, { pnl: x.pnl, riskUsd: x.riskUsd, at: x.closedAt });
      if (p.cooldown_until) out.push({ from: p.cooldown_from, until: p.cooldown_until, losses: p.cooldown_losses });
      s = { ...s, ...p };
    }
  }
  const rf = num(recorded?.from), ru = num(recorded?.until);
  if (rf > 0 && ru > rf && !out.some((w) => w.from === rf)) out.push({ from: rf, until: ru, losses: num(recorded?.losses) || null });
  return out;
}

/** What the parity check reads from exec's state: the last pause it recorded. */
export function recordedPause(state) {
  const until = num(state?.cooldown_until), from = num(state?.cooldown_from);
  return until > 0 && from > 0 ? { from, until, losses: num(state?.cooldown_losses) } : null;
}
