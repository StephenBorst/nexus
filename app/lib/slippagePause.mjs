// ── A live agent whose fills go bad stops opening trades (borst 2026-12-27, Agent Tier 2) ─────────────────────────────────
// exec already keeps each live fill beside the price it was decided on (slippage.mjs). Two things in that list pause the agent:
//   one fill SLIP_FILL_BPS (1%) or more worse than its price, or
//   SLIP_HITS (3) of its last SLIP_OF (5) fills SLIP_HIGH_BPS (0.3%) or more worse. 0.3% is the most the entry checks let a trade cost
//   (entryQuality.mjs), so a fill past it cost more than the agent was told it would.
// Paused = nothing new opens, a safety order included. The open trade keeps its stop, targets and time limit, and KILL and every close
// work as always. Once flat the agent switches off, like after two forced closes (autoPause.mjs), and only its owner turns it back on.
// Switching on starts the count again: the fills from before are not held against it twice.
//
// What never counts: a fill whose price was already old when the order went out (`late`: a close retried on a later minute, KILL), because
// then the gap is the market moving and not the fill. And anything but a real order: Paper, Dry run and house runs have no live fill.
// Pure; exec applies it, the skip log, the Agent tab and lab-api read the words. Tests: slippagePause.test.mjs, liveExecution.test.mjs 1l.
import { coinLabel } from "./ticker.mjs";
import { placesNoOrders } from "./dryRun.mjs";

export const SLIP_FILL_BPS = 100;
export const SLIP_HIGH_BPS = 30;
export const SLIP_HITS = 3;
export const SLIP_OF = 5;
export const SLIP_RECENT_MS = 7 * 86_400_000;

/** Does this agent open real trades by itself? Only those can be paused. */
export const opensLive = (config) => !!config && !placesNoOrders(config.mode) && config.mode !== "ASSISTED";

/**
 * The pause the newest fill calls for, or null. `fills` = state.live_slip, newest first; `since` = when the agent was last switched on.
 * @returns {{ at: number, kind: "fill"|"repeat", symbol: string, bps: number, hits?: number, of?: number }|null}
 */
export function slipBreach(fills, { since = 0, now = Date.now() } = {}) {
  const from = Math.max(Number(since) || 0, now - SLIP_RECENT_MS);
  const last = (Array.isArray(fills) ? fills : []).filter((f) => f && !f.late && Number.isFinite(f.bps) && f.t > from).slice(0, SLIP_OF);
  const f = last[0];
  if (!f || f !== fills[0]) return null; // only a fill that just came in can pause
  const base = { at: now, symbol: f.symbol, bps: f.bps };
  if (f.bps >= SLIP_FILL_BPS) return { ...base, kind: "fill" };
  const hits = last.filter((x) => x.bps >= SLIP_HIGH_BPS).length;
  return f.bps >= SLIP_HIGH_BPS && hits >= SLIP_HITS ? { ...base, kind: "repeat", hits, of: last.length } : null;
}

/** The pause in force, or null: one from before the agent was last switched on is over. */
export function slipPauseOf(state) {
  const p = state?.slip_pause;
  return Number(p?.at) > 0 && !(Number(state.activated_at) > p.at) ? p : null;
}

// ── Words ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const pct = (bps) => `${Number((Number(bps) / 100).toFixed(2))}%`;
/** Why, on its own: "it filled 1.32% worse than the price it was decided on (limit 1%)". Reads without its numbers too. */
export function slipWhy(p) {
  if (p?.kind === "repeat") {
    const some = Number(p.hits) > 0 && Number(p.of) > 0 ? `${Number(p.hits)} of the last ${Number(p.of)}` : "too many of the last";
    return `${some} live fills were ${pct(SLIP_HIGH_BPS)} or more worse than the price they were decided on`;
  }
  return `it filled ${Number(p?.bps) > 0 ? pct(p.bps) : "too far"} worse than the price it was decided on (limit ${pct(SLIP_FILL_BPS)})`;
}
/** The same as a sentence that names the coin. */
export function slipSentence(p) {
  if (p?.kind === "repeat") { const s = slipWhy(p); return `${s[0].toUpperCase()}${s.slice(1)}.`; }
  return `${coinLabel(p?.symbol) || "A live order"} ${slipWhy(p).slice(3)}.`;
}
const holding = (pos) => (pos && !pos.paper ? `${pos.direction === "SHORT" ? "short" : "long"} ${coinLabel(pos.symbol)}` : null);

/** What its owner is told, once, when it happens. */
export function slipAlert(p, position) {
  const h = holding(position);
  return `⏸ <b>The agent paused itself</b>\n${slipSentence(p)} ${h ? `It still manages your ${h} to its exit, then switches off.` : "It holds nothing now."} Nothing new opens until you activate it again in the Lab.`;
}
/** The Agent tab's status line while a pause is in force, else null. */
export function slipPauseLine(state, config = null) {
  const p = slipPauseOf(state);
  if (!p || (state.active && !opensLive(config))) return null;
  const h = holding(state.current_position);
  if (state.active) return `Paused: it opens nothing new${h ? `, and manages your ${h} until it closes` : ""}. ${slipSentence(p)}`;
  const when = new Date(p.at).toISOString();
  return `Paused itself ${when.slice(0, 10)} at ${when.slice(11, 16)} UTC. ${slipSentence(p)} Nothing opens until you activate it again.`;
}
/** For GET /agent/:a/slippage. */
export const SLIP_RULE = `One live fill ${pct(SLIP_FILL_BPS)} or more worse than the price it was decided on, or ${SLIP_HITS} of the last ${SLIP_OF} at ${pct(SLIP_HIGH_BPS)} or more, pauses new live trades until the owner activates the agent again. Open trades keep their exits. A close sent later than the price it was decided on is marked late and doesn't count.`;
