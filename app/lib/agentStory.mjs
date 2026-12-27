// "What your agent is doing", in plain words (Agent tab, 2026-11-14, borst: "read like a log, clean on phone").
// One card at the top of the Agent tab answers the four questions a trader opens it with: is it on and in what mode,
// what is it holding (or why is it sitting out, from the brain's last check), what did it do last, and where it
// stands against today's caps. Built from the state GET /agent/:a already returns. Display only; pure, tested.
import { quietLine, quietAgeText } from "./quietLine.mjs";
import { holdLine } from "./agentGuardrails.mjs";
import { agentExitMap } from "./agentExitMap.mjs";
import { autoPauseLine } from "./autoPause.mjs";
import { slipPauseLine } from "./slippagePause.mjs";
import { directOrderLine } from "./agentEntryRules.mjs";
import { stoppingLine } from "./agentStop.mjs";
import { EXIT_WORDS } from "./exitWords.mjs";
import { latestDecision, latestSkip } from "./skipLog.mjs";
import { troubleLine } from "./agentTrouble.mjs";
import { DRY_RUN_LINE, isDryRunMode, modeLabel } from "./dryRun.mjs";

const bare = (s) => String(s ?? "").replace(/^PERP_/, "").replace(/_USDC$/, "");
const side = (d) => (d === "LONG" ? "long" : d === "SHORT" ? "short" : String(d ?? "").toLowerCase());
const usd = (v) => `${v < 0 ? "−" : v > 0 ? "+" : ""}$${Math.abs(v).toFixed(2)}`;
const px = (v) => `$${Number(v).toLocaleString("en-US", { maximumFractionDigits: Number(v) >= 100 ? 2 : 4 })}`;
export function agoText(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

export { EXIT_WORDS };

// The agent's "day" (exec `shouldResetDaily`): a ROLLING 24h from its own last reset, not midnight. The caps and the day's
// P&L count inside it; exec resets both on its first tick past 24h. borst 2026-12-04 saw "day's P&L $0.00" two hours after
// a +$6.31 paper win: the win closed before the window restarted. Display only; exec's rule is unchanged.
export const DAY_MS = 86_400_000;
/** @returns {{ start: number, resetsAt: number } | null} null when the state carries no reset time */
export function dayWindow(state, now = Date.now()) {
  const start = Number(state?.last_reset);
  if (!(start > 0) || start > now + 60_000) return null;
  return { start, resetsAt: start + DAY_MS };
}
function inText(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${Math.max(1, m)} min`;
  return `${Math.round(m / 60)}h`;
}
/** "Its day started 1h ago and resets in 23h (a rolling 24 hours, not midnight)." */
export function dayWindowText(state, now = Date.now()) {
  const w = dayWindow(state, now);
  if (!w) return null;
  const resets = w.resetsAt <= now ? "resets at its next check" : `resets in ${inText(w.resetsAt - now)}`;
  return `Its day started ${agoText(now - w.start)} and ${resets} (a rolling 24 hours, not midnight).`;
}

/**
 * The caption under the status card's DAILY P&L, said in every state (borst 2026-12-04: an INACTIVE agent showed none).
 * exec resets the day only while the agent runs (processUser returns before the reset when inactive), so an inactive
 * agent's day is paused, not rolling. `fmt` formats a time in the viewer's zone (the component passes it).
 */
export function dayWindowCaption(state, now = Date.now(), fmt = (ms) => new Date(ms).toISOString().slice(11, 16)) {
  const w = dayWindow(state, now);
  // One sentence for every inactive agent (borst 2026-12-04); the last day's start only when it is known.
  if (!state?.active) return `paused · the day counts while it runs${w ? ` · last day began ${fmt(w.start)}` : ""}`;
  if (!w) return "rolling 24h · starts with its first check";
  return w.resetsAt <= now ? `since ${fmt(w.start)} · resets at its next check` : `since ${fmt(w.start)} · rolling 24h`;
}

const MODE_LINE = {
  PAPER: "Running on paper: simulated fills, no money moves.",
  ASSISTED: "Assisted: it opens nothing new; it still manages what's open.",
  AUTONOMOUS: "Live: it places real orders on your account, inside your caps.",
};

/**
 * @param {{ config: object, state: object|null, trades?: object[], now?: number }} p
 *   trades = the LIVE history rows (paper rows come from state.paper_trades)
 * @returns {{ status: "OFF"|"ON", lines: {k: string, text: string, tone?: string}[] }}
 */
export function agentStory({ config = {}, state = null, trades = [], now = Date.now() } = {}) {
  const lines = [];
  const mode = config.mode || "PAPER", dry = isDryRunMode(mode);
  if (!state?.active) {
    const paused = autoPauseLine(state) ?? slipPauseLine(state) ?? directOrderLine(state); // off after two forced closes in a day, after bad live fills, or when its direct order ended
    lines.push(paused ? { k: "status", text: paused, tone: "watch" } : { k: "status", text: "Off. Nothing runs until you activate it." });
  } else {
    const off = stoppingLine(state) ?? slipPauseLine(state, config); // DEACTIVATE or KILL still at work, or paused on bad live fills
    lines.push(off ? { k: "status", text: off, tone: "watch" } : { k: "status", text: dry ? DRY_RUN_LINE : MODE_LINE[mode] ?? `Running (${modeLabel(mode)}).` });
  }

  // A key that stopped working, Orderly not answering, or margin running down (agentTrouble.mjs).
  // Off, with a real trade it could no longer close: still said.
  const trouble = state?.active || state?.current_position?.key_gone ? troubleLine(state, now) : null;
  if (trouble) lines.push({ k: "trouble", text: trouble, tone: "watch" });

  const coins = (config.symbols || []).map(bare).filter(Boolean);
  lines.push({ k: "watching", text: coins.length ? `Watching ${coins.join(", ")}.` : "No markets picked: it evaluates nothing until you add one.", tone: coins.length ? undefined : "watch" });

  const pos = state?.current_position;
  if (pos && pos.symbol) {
    const opened = Number(pos.opened_at);
    const move = Number(pos.pnl_percent);
    lines.push({
      k: "now",
      text: `Holding a ${pos.dry ? "dry run " : pos.paper ? "paper " : ""}${side(pos.direction)} on ${bare(pos.symbol)}${opened > 0 ? ` since ${agoText(now - opened)}` : ""}, entered at ${px(pos.entry_price)}${Number.isFinite(move) ? ` (${move >= 0 ? "+" : "−"}${Math.abs(move).toFixed(2)}% so far)` : ""}.`,
      tone: Number.isFinite(move) ? (move >= 0 ? "pos" : "neg") : undefined,
    });
    if (pos.cut?.line) lines.push({ k: "size", text: String(pos.cut.line) }); // made smaller to fit the day's loss limit (exec dailyBudget.mjs)
    if (pos.gone) lines.push({ k: "closing", text: "Orderly shows it closed. The agent is reading at what price, and opens nothing until it has counted it.", tone: "watch" });
    // Where it closes (app/lib/agentExitMap.mjs: exec's own thresholds, in prices, R and UTC clock time). Ink.
    const map = agentExitMap({ position: pos, config, now });
    if (map?.summary) lines.push({ k: "exits", text: map.summary });
  } else if (state?.active) {
    const q = quietLine(state?.last_signal ?? null, now);
    if (q) lines.push({ k: "now", text: `Flat. ${q.text[0].toUpperCase()}${q.text.slice(1)} (${quietAgeText(q)}).`, tone: q.stale ? "watch" : undefined });
    else if (state?.last_signal?.symbol) {
      const s = state.last_signal;
      lines.push({ k: "now", text: `Flat. Last signal: ${side(s.direction)} ${bare(s.symbol)}, ${agoText(now - Number(s.timestamp))}.` });
    } else lines.push({ k: "now", text: "Flat. No check from the brain yet." });
  }

  // Why exec is holding back new entries now (a circuit breaker, agentGuardrails.mjs: the same verdict exec runs), else
  // the last skip in the past day (an older record: the last hold in state.last_skip). Says nothing while nothing held.
  if (state?.active) {
    // Nothing holding right now: the last thing it passed up, from the skip log (skipLog.mjs).
    const hold = holdLine(config, state, now), skip = latestSkip(state, now);
    if (hold && (hold.tone === "watch" || !skip)) lines.push(hold);
    else if (skip && !slipPauseLine(state, config)) lines.push({ k: "hold", text: `${skip.text}, ${agoText(now - skip.at)}.` });
  }

  const rows = dry ? [] : mode === "PAPER" ? (state?.paper_trades ?? []) : (trades ?? []); // a dry run books no trades
  const last = [...rows].filter((t) => t && t.closed_at).sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at))[0];
  if (last) {
    const pnl = Number(last.pnl);
    const w = dayWindow(state, now);
    const before = w && Date.parse(last.closed_at) < w.start ? " It closed before this day started, so today's P&L doesn't count it." : "";
    lines.push({
      k: "last",
      text: `Last: closed a ${mode === "PAPER" ? "paper " : ""}${side(last.direction)} on ${bare(last.symbol)} ${agoText(now - Date.parse(last.closed_at))} at ${EXIT_WORDS[last.reason] ?? String(last.reason || "close").toLowerCase()}${Number.isFinite(pnl) ? `, ${usd(pnl)}` : ""}.${before}`,
      tone: Number.isFinite(pnl) ? (pnl >= 0 ? "pos" : "neg") : undefined,
    });
  }

  const would = dry && !pos ? latestDecision(state, now) : null;
  if (would) lines.push({ k: "last", text: `Last: ${would.text[0].toLowerCase()}${would.text.slice(1)}, ${agoText(now - would.at)}.` });

  if (state?.active) {
    const n = Number(state.trades_today) || 0, max = Number(config.maxTradesPerDay) || null;
    const pnl = Number(state.daily_pnl) || 0, cap = Number(config.maxDailyLossUsdc) || null;
    const parts = [max ? `${n} of ${max} trades today` : `${n} trades today`];
    parts.push(cap ? `day's P&L ${usd(pnl)} against a −$${cap} stop` : `day's P&L ${usd(pnl)}`);
    const capped = (max && n >= max) || (cap && pnl <= -cap);
    const day = dayWindowText(state, now);
    lines.push({ k: "today", text: `${parts.join(" · ")}${capped ? ". Capped: no new entries until the day resets." : "."}${day ? ` ${day}` : ""}`, tone: capped ? "watch" : undefined });
  }

  return { status: state?.active ? "ON" : "OFF", lines };
}
