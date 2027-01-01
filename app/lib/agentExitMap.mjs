// The agent's exit map (borst 2026-12-18): where an open agent position will close, in prices, R and clock time.
// The Agent tab used to show entry, mark, P&L % and "HELD FOR 2d 4h / 168h max", never the stop, the target, where
// price sits between them, when the time stop fires, whether a trail / break-even has armed, or (LIVE) whether the
// exchange backstop rests on Orderly. Everything here is derived from what exec already stores on
// `state.current_position` plus the live config exec itself reads each tick: no new field, no exec change.
//
// ONE RULE: the levels are exec's own thresholds. exec closes when the price-move P&L % (computePnl) crosses
// -slPercent, a take-profit pct, the break-even buffer or the trailing stop (evaluateExit, nexus-agent-exec/logic.mjs),
// and at opened_at + config.maxHoldHours. agentExitMap.test.mjs walks prices across every level printed here and checks
// evaluateExit fires at that level and not before. Display only: nothing trades on it.
//
// Every string is finished here; the component formats nothing. Ink only: green / red stay on the P&L.
import { exitConfigOf, holdStartOf } from "./forkExit.mjs";
import { fmtPrice, holdText } from "./tradeLog.mjs";
import { restingStop } from "./agentControls.mjs";
import { breakevenNow } from "./tradeTaps.mjs";

// Copies of exec's backstop constants (nexus-agent-exec/backstop.mjs), pinned equal by the test.
export const BACKSTOP_MULT = 1.5;

const H = 3_600_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
const pos0 = (v) => { const n = num(v); return Number.isFinite(n) && n > 0 ? n : null; };
const pad = (n) => String(n).padStart(2, "0");

/** "Dec 20, 14:00 UTC" */
export function utcClock(ms) {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** "+0.42R" / "−1.00R" / "0.00R" */
export function rText(r) {
  if (!Number.isFinite(r)) return null;
  const v = Math.round(r * 100) / 100;
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}R`;
}

/** The price at a price-move % from the entry, on the position's side (exec's computePnl, inverted). */
export function priceAtPct(direction, entry, pct) {
  return direction === "SHORT" ? entry * (1 - pct / 100) : entry * (1 + pct / 100);
}

// exec's take-profit ladder (normTakeProfits): the position's own ladder, else one level at its tpPercent.
function ladder(pos, config) {
  if (pos.no_target === true) return []; // the trend exit (rContract.mjs)
  const tps = pos.takeProfits || config.takeProfits;
  if (Array.isArray(tps) && tps.length) {
    return tps.map((t) => ({ pct: num(t.pct), sizePct: num(t.sizePct) }))
      .filter((t) => t.pct > 0 && t.sizePct > 0)
      .sort((a, b) => a.pct - b.pct);
  }
  const tp = num(pos.tpPercent ?? config.tpPercent);
  return tp > 0 ? [{ pct: tp, sizePct: 100 }] : [];
}

// The reduce-only stop on Orderly, as exec recorded it. A live position whose stop can't be confirmed is closed (exec protectOrClose).
function liveStop(pos, where) {
  const rs = restingStop(pos);
  if (rs?.own) return { state: "foreign", text: `Your own position stop rests on Orderly at ${fmtPrice(rs.price)}. Orderly allows one per market, so the agent placed no backstop. Its own stop still runs every minute.` };
  if (rs) return { state: "resting", text: `Exchange backstop resting on Orderly at ${fmtPrice(rs.price)} (${where}). It only catches a stalled agent; the agent’s own stop closes first.` };
  if (pos.close_progress?.reason) return { state: "closing", tone: "watch", text: "The agent is closing this position and Orderly hasn’t confirmed it yet. It tries again every minute." };
  return { state: "none", tone: "watch", text: "No stop confirmed on Orderly yet. On its next check the agent sets one, or closes the position." };
}

/**
 * The exit map of the agent's open position, or null with none.
 * @param {{ position?: object | null, config?: object, now?: number }} args
 */
export function agentExitMap({ position, config: agent = {}, now = Date.now() } = {}) {
  const pos = position, config = exitConfigOf(position, agent); // a fork's trade carries its own exits (forkExit.mjs)
  if (!pos || !pos.symbol) return null;
  const dir = pos.direction === "SHORT" ? "SHORT" : pos.direction === "LONG" ? "LONG" : null;
  const entry = pos0(pos.entry_price);
  if (!dir || !entry) return null;
  const live = pos.paper !== true;

  // A DCA position runs its own monitor (blended average, a final stop only after the ladder): no single level to map.
  if (pos.dca) {
    return {
      dca: true,
      rows: [{ k: "exits", text: "A DCA position: its exits run on the blended average, so there is no single stop or target to map." }],
      summary: "A DCA position: exits run on the blended average.",
      backstop: live ? liveStop(pos, "below the whole ladder for a long, above it for a short") : null,
    };
  }

  const sl = pos0(pos.slPercent ?? config.slPercent);
  const pnl = Number.isFinite(num(pos.pnl_percent)) ? num(pos.pnl_percent) : 0;
  const nowR = sl ? pnl / sl : null;
  const R = (pct) => (sl ? rText(pct / sl) : null);
  const at = (pct) => priceAtPct(dir, entry, pct);
  const withR = (pct) => (R(pct) ? ` (${R(pct)})` : "");

  // Take-profit ladder, each level filled or not (tp_hits holds the filled indexes).
  const hits = Array.isArray(pos.tp_hits) ? pos.tp_hits : [];
  const targets = ladder(pos, config).map((t, i) => ({ ...t, price: at(t.pct), hit: hits.includes(i) }));

  // Break-even (breakevenArmed): latched once the move reached the trigger, or by its owner's tap; the stop sits at the buffer.
  const bePct = num(config.breakevenTriggerPct) || 0;
  const beBuffer = num(config.breakevenBufferPct) || 0;
  const held = breakevenNow(pos, pnl, config); // the agent's own, or the one its owner tapped (tradeTaps.mjs)
  const be = bePct > 0 || held.armed
    ? held.armed
      ? { state: "armed", pct: held.bufferPct, price: at(held.bufferPct), text: `Break-even stop armed at ${fmtPrice(at(held.bufferPct))}.` }
      : { state: "waiting", pct: beBuffer, price: at(beBuffer), text: `Break-even stop arms at ${fmtPrice(at(bePct))}${withR(bePct)}, then sits at ${fmtPrice(at(beBuffer))}.` }
    : null;

  // Trailing stop: arms once the best move reaches the activation pct (default the first target), then sits trailPct
  // behind that best move and never loosens.
  const trailPct = num(config.trailingStopPct) || 0;
  let trail = null;
  if (trailPct > 0) {
    const activate = Number.isFinite(num(config.trailActivatePct)) ? num(config.trailActivatePct) : (targets[0]?.pct ?? 0);
    const peak = Math.max(Number.isFinite(num(pos.peak_pnl_pct)) ? num(pos.peak_pnl_pct) : -Infinity, pnl);
    trail = peak >= activate
      ? { state: "armed", pct: peak - trailPct, price: at(peak - trailPct), text: `Trailing stop armed at ${fmtPrice(at(peak - trailPct))}${withR(peak - trailPct)}, ${trailPct}% behind the best price so far.` }
      : { state: "waiting", pct: null, price: null, text: `Trailing stop arms at ${fmtPrice(at(activate))}${withR(activate)}, then follows ${trailPct}% behind.` };
  }

  // The stop that closes first: the tightest of the hard stop, an armed break-even and an armed trail.
  const stops = [];
  if (sl) stops.push({ kind: "stop", pct: -sl });
  if (be?.state === "armed") stops.push({ kind: "break-even stop", pct: be.pct });
  if (trail?.state === "armed") stops.push({ kind: "trailing stop", pct: trail.pct });
  const active = stops.length ? stops.reduce((a, b) => (b.pct > a.pct ? b : a)) : null;

  // The time stop (exec: opened_at + config.maxHoldHours, read live each tick).
  const holdH = pos0(config.maxHoldHours);
  const opened = pos0(pos.opened_at), from = pos0(holdStartOf(pos));
  let time = null;
  if (holdH && opened) {
    const due = from + holdH * H;
    const held = holdText(opened, now);
    const left = due > now ? holdText(now, due) : null;
    time = {
      due,
      text: left
        ? `Held ${held} of ${holdH}h. Closes by time ${utcClock(due)} (in ${left}).`
        : `Held ${held} of ${holdH}h. Time stop due now: it closes on the agent’s next check.`,
    };
  }

  // The track: stop (left end) → last target (right end), entry, every target, an armed tighter stop and the price now.
  const lo = sl ? -sl : Math.min(pnl, 0, ...targets.map((t) => t.pct)) - 1;
  const hi = targets.length ? targets[targets.length - 1].pct : Math.max(pnl, 0, sl || 0) + 1;
  const x = (pct) => Math.min(1, Math.max(0, (pct - lo) / (hi - lo)));
  const beyond = pnl < lo ? "below" : pnl > hi ? "above" : null;
  const left = (v) => `${(v * 100).toFixed(2)}%`; // CSS left for a mark, so the component does no arithmetic
  const track = {
    now: x(pnl),
    nowAt: left(x(pnl)),
    beyond,
    entry: x(0),
    ticks: [
      { kind: "entry", x: x(0), at: left(x(0)) },
      ...targets.map((t) => ({ kind: t.hit ? "target-hit" : "target", x: x(t.pct), at: left(x(t.pct)) })),
      ...(active && active.kind !== "stop" ? [{ kind: "active-stop", x: x(active.pct), at: left(x(active.pct)) }] : []),
    ],
    left: sl ? `Stop ${fmtPrice(at(-sl))}` : "No stop",
    right: targets.length ? `${targets.length > 1 ? "Last target" : "Target"} ${fmtPrice(targets[targets.length - 1].price)}` : "No target",
    nowLabel: `Now ${fmtPrice(pos.current_price ?? entry)}${nowR !== null ? ` · ${rText(nowR)}` : ""}`,
    aria: `Price now ${fmtPrice(pos.current_price ?? entry)} between the stop and the ${targets.length > 1 ? "last target" : "target"}`,
  };

  // Rows, in the order a trader asks them.
  const rows = [];
  rows.push({ k: "stop", text: sl ? `${fmtPrice(at(-sl))} (−1.00R, ${sl.toFixed(2)}% from entry).` : "No stop set on this position." });
  if (targets.length === 1) {
    rows.push({ k: "target", text: `${fmtPrice(targets[0].price)}${withR(targets[0].pct)}${targets[0].hit ? ", filled" : ""}.` });
  } else if (targets.length > 1) {
    rows.push({ k: "targets", text: targets.map((t) => `${fmtPrice(t.price)}${withR(t.pct)} for ${t.sizePct}%${t.hit ? ", filled" : ""}`).join(" · ") + "." });
  } else {
    rows.push({ k: "target", text: pos.turn === true ? "None: it closes when the daily trend turns (checked at 00:00 UTC), on the stop, or at the time limit." : "No target set: it closes on the stop or the time limit." });
  }
  if (be) rows.push({ k: "break-even", text: be.text });
  if (trail) rows.push({ k: "trail", text: trail.text });
  if (time) rows.push({ k: "time", text: time.text });

  // LIVE only: the reduce-only stop exec rests on Orderly (backstop.mjs), as exec recorded it.
  let backstop = null;
  if (live) {
    backstop = liveStop(pos, `${BACKSTOP_MULT}× the stop distance`);
    rows.push({ k: "backstop", text: backstop.text, tone: backstop.tone });
  }

  // One sentence for "What your agent is doing".
  const parts = [];
  if (active) parts.push(active.kind === "stop" ? `Stop ${fmtPrice(at(active.pct))} (−1.00R)` : `${active.kind[0].toUpperCase()}${active.kind.slice(1)} ${fmtPrice(at(active.pct))}${withR(active.pct)}`);
  const open = targets.filter((t) => !t.hit);
  if (open.length) parts.push(`${open.length < targets.length ? "next target" : "target"} ${fmtPrice(open[0].price)}${withR(open[0].pct)}`);
  if (nowR !== null) parts.push(`now ${rText(nowR)}`);
  if (time) parts.push(time.due > now ? `closes by time ${utcClock(time.due)}` : "time stop due now");
  const summary = parts.length ? `${parts.join(" · ")}.` : null;

  return { dca: false, live, nowR, rNow: rText(nowR), active, targets, be, trail, time, track, rows, summary, backstop };
}
