// ── A fork's own exits (borst 2026-12-26, "fork a strategy on /proof") ───────────────────────────────────────────────
// A fork = a registered strategy's own entries, with the user's coins, size and exits, on PAPER, under its own record.
// The exits are written in R, not in % of price: one coin's ordinary 4h move is 1%, another's is 6%, so one flat % would be
// a different trade on every coin. `config.forkExit`:
//   stopAtr  the stop, in 4h ATRs (the house exit's ruler, atr.mjs)     targetR  where the last of it closes, in R
//   halfAtR  half comes off here (0 = never)                            beAtR    the stop moves to break-even here (0 = never)
//   trailR   the stop then follows the best price by this much (0 = off)
// exec turns them into % ONCE, at entry, from the coin's ATR that hour, and stamps them on the position (`exit_plan`): the
// trade is then managed by the engine every agent uses (logic.mjs evaluateExit). A later edit never moves an open trade.
// PAPER ONLY (forkExitRefusal; lab-api and exec both ask). House runs carry none of these fields, so nothing here touches them.
import { usesGradedExit, gradedContractOf } from "./gradedExit.mjs";

export const FORK_EXIT_LIMITS = Object.freeze({
  stopAtr: Object.freeze([0.5, 4]), targetR: Object.freeze([0.5, 10]), halfAtR: Object.freeze([0.25, 10]),
  beAtR: Object.freeze([0.25, 10]), trailR: Object.freeze([0.25, 5]), holdH: Object.freeze([1, 168]),
});
/** Break-even = the price that pays back both taker fees (2.5 bps a side), not the entry: at the entry it would close a small loss. */
export const FORK_BE_BUFFER_PCT = 0.05;

const plain = (v) => String(n2(v));
const n2 = (v) => Math.round(Number(v) * 100) / 100;
const inside = ([lo, hi], v) => Number.isFinite(v) && v >= lo && v <= hi;
const isDoc = (x) => !!x && typeof x === "object" && !Array.isArray(x);

export const usesForkExit = (config) => config?.forkExit != null;

/** The five numbers, rounded, 0 = off. null when it isn't an exit at all. Says nothing about whether they make sense. */
export function cleanForkExit(x) {
  if (!isDoc(x)) return null;
  const at = (k) => (x[k] == null || x[k] === "" ? 0 : n2(x[k]));
  return { stopAtr: at("stopAtr"), targetR: at("targetR"), halfAtR: at("halfAtR"), beAtR: at("beAtR"), trailR: at("trailR") };
}

/** What is wrong with these exits, in plain words, or null. The sheet shows it, the server and exec refuse on it. */
export function forkExitProblem(x, holdH) {
  const e = cleanForkExit(x), L = FORK_EXIT_LIMITS;
  if (!e) return "These exits can’t be read.";
  if (!inside(L.stopAtr, e.stopAtr)) return `The stop has to be ${L.stopAtr[0]} to ${L.stopAtr[1]} times the 4h ATR.`;
  if (!inside(L.targetR, e.targetR)) return `The last target has to be ${L.targetR[0]}R to ${L.targetR[1]}R.`;
  if (e.halfAtR !== 0 && !(inside(L.halfAtR, e.halfAtR) && e.halfAtR < e.targetR)) return `Half can come off from ${L.halfAtR[0]}R, and before the last target.`;
  if (e.beAtR !== 0 && !(inside(L.beAtR, e.beAtR) && e.beAtR < e.targetR)) return `The break-even stop can switch on from ${L.beAtR[0]}R, and before the last target.`;
  if (e.trailR !== 0 && !inside(L.trailR, e.trailR)) return `The trail has to be ${L.trailR[0]}R to ${L.trailR[1]}R.`;
  if (e.trailR !== 0 && !(trailFrom(e) < e.targetR)) return "The trail would only start at the last target. Move the target out, or tighten the trail.";
  if (!inside(L.holdH, Number(holdH)) || !Number.isInteger(Number(holdH))) return `The longest hold has to be ${L.holdH[0]} to ${L.holdH[1]} whole hours.`;
  return null;
}

/** Where the trail starts, in R: once half is off, else once it would sit at the entry or better. */
export const trailFrom = (e) => (e.halfAtR > 0 ? e.halfAtR : e.trailR);

/** The exits in a few plain sentences. */
export function exitWords(exit, hold) {
  const e = cleanForkExit(exit);
  if (!e) return "";
  const parts = [`Stop at ${plain(e.stopAtr)}× the 4h ATR (that is 1R).`];
  const be = e.beAtR > 0 && e.beAtR === e.halfAtR;
  if (e.halfAtR > 0) parts.push(`Half comes off at ${plain(e.halfAtR)}R${be ? " and the stop moves to break-even" : ""}.`);
  if (e.beAtR > 0 && !be) parts.push(`The stop moves to break-even at ${plain(e.beAtR)}R.`);
  const rest = e.halfAtR > 0 ? "The rest" : "It";
  if (e.trailR > 0) parts.push(`From ${plain(trailFrom(e))}R the stop follows ${plain(e.trailR)}R behind the best price, out at ${plain(e.targetR)}R at the latest.`);
  else parts.push(`${rest} closes at ${plain(e.targetR)}R.`);
  parts.push(`Closed after ${plain(hold)}h at the latest.`);
  return parts.join(" ");
}

// Two exit systems on one trade: which one, in plain words, or null.
function mixedExits(config) {
  if (usesGradedExit(config)) return "a fork trades its own exits or the original's, not both";
  if (config.dcaEnabled) return "DCA and a fork's own exits manage the same trade two different ways";
  if (config.volScaledStops) return "vol-scaled stops and a fork's own exits size the stop two different ways";
  if (Array.isArray(config.takeProfits) && config.takeProfits.length) return "a % take-profit ladder and a fork's own exits can't both be on";
  if (Number(config.trailingStopPct) > 0 || Number(config.breakevenTriggerPct) > 0) return "a % trail or break-even and a fork's own exits can't both be on";
  return null;
}
/** Why this config can't trade a fork's exits (null = it can, or it has none). `paper` = will the entry be simulated. */
export function forkExitRefusal(config, paper) {
  if (!usesForkExit(config)) return null;
  if (!paper && config.signalMode !== "REGISTERED_READ") return "a fork's own exits run on paper only";
  return mixedExits(config) || forkExitProblem(config.forkExit, config.maxHoldHours);
}

/** The stop and last target as a contract, for the one ATR ruler (gradedExit.mjs gradedExitLevels). null = no fork exits. */
export function forkContractOf(config) {
  const e = usesForkExit(config) ? cleanForkExit(config.forkExit) : null;
  return e ? { atrMult: e.stopAtr, rMultiple: e.targetR, maxHoldH: Number(config.maxHoldHours) } : null;
}

/** A frozen contract's exit, written the way a fork's is. */
export const exitOfContract = (c) => ({ stopAtr: c.atrMult, targetR: c.rMultiple, halfAtR: c.halfAtR || 0, beAtR: c.beAtR || 0, trailR: 0 });

/** At entry: the ladder and the per-trade plan, in % of price, from the stop % the ruler gave. null = no fork exits, and no
 *  contract that closes in two parts (the runner exit, rContract.mjs): every other trade has one stop and one target. */
export function forkPlanAt(config, levels) {
  const own = gradedContractOf(config);
  const e = usesForkExit(config) ? cleanForkExit(config.forkExit) : own?.halfAtR > 0 ? exitOfContract(own) : null;
  const sl = Number(levels?.slPercent);
  if (!e || !(sl > 0)) return null;
  const pct = (r) => Math.round(sl * r * 1000) / 1000;
  const last = Number(levels.tpPercent);
  return {
    takeProfits: e.halfAtR > 0 ? [{ pct: pct(e.halfAtR), sizePct: 50 }, { pct: last, sizePct: 50 }] : [{ pct: last, sizePct: 100 }],
    exit_plan: {
      maxHoldHours: Number(config.maxHoldHours),
      breakevenTriggerPct: e.beAtR > 0 ? pct(e.beAtR) : 0,
      breakevenBufferPct: e.beAtR > 0 ? Math.min(FORK_BE_BUFFER_PCT, pct(e.beAtR) / 2) : 0, // always under its own trigger
      trailingStopPct: e.trailR > 0 ? pct(e.trailR) : 0,
      trailActivatePct: e.trailR > 0 ? pct(trailFrom(e)) : 0,
      targetsFirst: true, // half comes off the minute its level trades, before the trail moves up (logic.mjs)
    },
  };
}

/** When an open position's longest hold is counted from: its entry, or the signal's own time on a strategy that is closed and opened
 *  again every 7 days (`hold_from`, slowTrend.mjs), so a few minutes' wait never adds up week after week. */
export const holdStartOf = (pos) => (Number(pos?.hold_from) > 0 ? Number(pos.hold_from) : Number(pos?.opened_at));
/** The exit settings an open position is managed with: its own plan where it has one, the agent's settings otherwise. */
export const exitConfigOf = (pos, config) => (isDoc(pos?.exit_plan) ? { ...config, ...pos.exit_plan } : config);

// ── Whose fork it is ────────────────────────────────────────────────────────────────────────────────────────────────
// `config.fork = { of, at }`: the strategy it was forked from and when this version of it started. The server owns `at`.

/** Is this config a fork of the strategy it runs, on the original's exit or its own? */
export const isFork = (config) => isDoc(config?.fork) && typeof config.fork.of === "string" && config.signalMode === "REGISTERED_READ"
  && config.fork.of === config.read && (usesForkExit(config) || usesGradedExit(config));
const noFork = ({ fork: _fork, forkExit: _exit, ...rest }) => rest;
/** The agent form after an edit: picking another strategy, or another way out of a trade, makes it the user's own agent, not a
 *  fork any more. Anything else comes back untouched. */
export const keepFork = (config) => ((config?.fork != null || usesForkExit(config)) && (!isFork(config) || (usesForkExit(config) && mixedExits(config))) ? noFork(config) : config);

/** What makes a fork's record ONE record: the strategy, its coins and its exits. Size isn't in it (results are read per
 *  dollar risked), nor the day's limits. */
export function forkRule(config) {
  if (!isFork(config)) return null;
  return JSON.stringify([config.fork.of, [...new Set(config.symbols || [])].sort(), config.exitContract || null, cleanForkExit(config.forkExit), Number(config.maxHoldHours)]);
}

/** A config about to be stored: a fork keeps its start while its rule is unchanged, and gets a new one (now) when it changes,
 *  whatever the request says. Anything that is no longer that fork loses its fork fields. The input is never changed. */
export function settleFork(next, stored, now = Date.now()) {
  if (!next || (next.fork == null && next.forkExit == null)) return next;
  if (!isFork(next)) return noFork(next);
  const out = { ...next, fork: { of: next.fork.of, at: now } };
  if (out.forkExit == null) delete out.forkExit; else out.forkExit = cleanForkExit(out.forkExit) ?? out.forkExit;
  const was = Number(stored?.fork?.at);
  if (Number.isFinite(was) && was > 0 && was <= now && forkRule(stored) === forkRule(out)) out.fork.at = was;
  return out;
}

/** What exec stamps on a trade the forked strategy itself opened (never a direct order, a webhook or a copy). */
export const forkStamp = (config, signalKey) => (isFork(config) && signalKey && Number(config.fork.at) > 0 ? { fork_of: config.fork.of, fork_at: Number(config.fork.at) } : {});
