// ── LIVE-vs-GRADED PARITY — does the agent trade the read the scoreboard grades? ──
// The parity unit tests (basisStack.test.mjs) prove the live gate and the grader fire on the
// same hours on a SYNTHETIC tape. This checks it on REAL fills: every paper entry must line up
// with a graded event (same market, same side, the basis hour it acted on), and every graded
// event the agent was free to take must show up as an entry. Misses the agent's own rules
// explain (a position already open, cooldown, daily caps, the brain handing the wallet a
// different market) are listed with that reason, as is a second entry on one read from before exec
// took each read once (a fixed bug). What's left — an entry with no graded event,
// or a free event with no entry — is DRIFT: the live path and the grade disagree.
//
// The user's circuit breakers (a daily stop in R, a losing-streak pause; agentGuardrails.mjs) are explained by the same
// rule exec runs, replayed over the ledger (2026-12-13), so an opted-in breaker never reads as DRIFT.
//
// Pure: no fetch, no KV. Callers pass the paper ledger, the config and the axis events.
import { activeGuardrails, closeR, pauseWindows } from "./agentGuardrails.mjs";
import { usesTrendExit } from "./gradedExit.mjs";

// The brain only acts on the LATEST hourly basis reading, so an event is actionable until the
// next reading lands (~1h). basisFadeFromHistory still trades a reading up to 3h old when the
// flow cron stalls, so an entry may follow its event by up to 3h.
export const PARITY_ACT_WINDOW_MS = 3600000;
export const PARITY_MATCH_SLACK_MS = 3 * 3600000;
// Tolerance for clock skew between the flow cron's stamp and the exec's opened_at.
export const PARITY_EARLY_MS = 10 * 60000;
// An entry may pair with an event that fired up to PARITY_MATCH_SLACK_MS BEFORE the window starts
// (measurement change 2026-12-11, docs/research/read-pipeline.md). A run that starts at 01:17 takes
// an event that fired at 01:00 on its first tick (a read fires in the hour after its event); the
// window used to drop that event, so the run's first entry read as DRIFT (funding_basis_split,
// spot_absorb, bb_rsi_momentum, all opened 2026-11-20 01:21 UTC). Such an event only pairs: it is
// never counted, and never listed as a miss (it isn't the run's to have taken).
export const PARITY_PRESTART_MS = PARITY_MATCH_SLACK_MS;
// Events newer than this aren't judged yet (hourly flow + 5-min brain + 1-min exec).
export const PARITY_SETTLE_MS = 2 * 3600000;
// exec COOLDOWN_MS (brain signals only).
export const PARITY_COOLDOWN_MS = 15 * 60000;
// When exec started taking each read once (#199, merged 2026-10-30T17:07:46Z; its deploy run
// 41096092141 finished 2026-10-30T17:14:41Z). A second entry on one read before this is the bug
// that commit fixed, already explained (docs/research/price-spine-drift-2026-10-29.md), so it is
// listed as explained, not DRIFT. One after it is DRIFT: the fix didn't hold. borst, 2026-11-04.
export const ONE_ENTRY_PER_READ_LIVE_MS = Date.parse("2026-10-30T17:14:41Z");
const DAY_MS = 86400000;

// exec keeps the last 50 paper rows (it pops past 50); a full ledger has lost its older entries.
export const PAPER_LEDGER_ROWS = 50;

// Where a parity window starts when the caller gives no ?since. The record starts at the LATER of
// the wallet's start (`started_at`, stamped when activation creates its state, 2026-11-05) and its
// last paper reset: events from before the record began are not the agent's to have taken (a fresh
// wallet judged on the last 24h read DRIFT on 7 events from before it existed). Once the retained
// ledger is full, entries before its oldest row can't be checked, so the window starts there.
// No stamp at all (wallets older than the stamp) = the oldest retained entry, else the last 24h.
export function parityWindowStart(state = {}, now = Date.now()) {
  const trades = (state && state.paper_trades) || [];
  const oldest = trades.reduce((m, t) => { const o = Date.parse(t?.opened_at); return Number.isFinite(o) ? Math.min(m, o) : m; }, Infinity);
  const stamps = [[Number(state?.paper_reset_at), "paper_reset"], [Number(state?.started_at), "started"]]
    .filter(([t]) => Number.isFinite(t) && t > 0 && t <= now);
  if (stamps.length) {
    const [t, source] = stamps.reduce((a, b) => (b[0] > a[0] ? b : a));
    if (trades.length >= PAPER_LEDGER_ROWS && Number.isFinite(oldest) && oldest > t) return [oldest, "oldest_retained_entry"];
    return [t, source];
  }
  if (Number.isFinite(oldest)) return [oldest, "oldest_retained_entry"];
  return [now - DAY_MS, "last_24h"];
}

// Which scoreboard axis a config trades — the exact rule, or null when it trades none.
export function axisForConfig(config) {
  if (!config || config.invertSignal) return null; // an inverted read trades the mirror image of every axis
  // The registered level_reclaim read (STAGED in the brain, app/lib/levelReclaim.mjs): its own axis.
  if (config.signalMode === "LEVEL_RECLAIM") return "level_reclaim";
  // The registered oi_div_reversal_4h read (app/lib/oiDivReversal.mjs): its own axis.
  if (config.signalMode === "OI_DIV_4H") return "oi_div_reversal_4h";
  // Any registered read the brain runs by name (nexus-lab-api/registeredReadLive.mjs): the read it names.
  if (config.signalMode === "REGISTERED_READ") return typeof config.read === "string" && /^[a-z0-9_]{1,40}$/.test(config.read) ? config.read : null;
  if (config.signalMode !== "BASIS_FADE") return null;
  const c = config.basisConfirm;
  // basisAnchor "MEAN" = the two-sided read; only plain + CVD have scoreboard rows.
  if (config.basisAnchor === "MEAN") return !c ? "basis_dev" : c === "CVD" ? "basis_dev_x_cvd" : null;
  if (!c) return "basis_extreme";
  if (c === "CVD") return "basis_x_cvd";
  if (c === "SMART") return "basis_x_smart";
  if (c === "LIQ") return "basis_x_liqflush";
  return null;
}

// Filters the grader does not simulate AND that can suppress a BASIS_FADE entry. When any is
// on, a free miss may just be the filter doing its job, so parity says UNVERIFIABLE rather than
// calling it drift. Deliberately NOT listed: fundingPercentileMin (the brain applies it to
// FUNDING_ONLY / CONFLUENCE only — inert on BASIS_FADE) and maxSignalAgeSec (a latency guard;
// the brain re-stamps its signal every 5 min, so it only delays an entry by minutes).
export function unsimulatedFilters(config) {
  const c = config || {};
  const on = [];
  if (c.respectRegime) on.push("regime");
  if (c.respectSmartMoney) on.push("smart-money");
  if (Array.isArray(c.tradeSessions) && c.tradeSessions.length) on.push("session");
  if (c.minVolAtrPct || c.maxVolAtrPct) on.push("volatility");
  return on;
}

const bare = (sym) => String(sym || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
const ms = (v) => (typeof v === "number" ? v : Date.parse(v));

// Paper rows → entries. A position is (market, side, open time): exec stamps every row of one
// position with the position's opened_at — scale-out slices (TP_PARTIAL, which on PAPER rows carry
// NO parent_id) and the final close (which may) — so that key collapses them whatever ids they
// carry: first open, last close, summed P&L.
// `openPosition` = state.current_position. The ledger only holds CLOSED rows, so without it the
// trade the agent is in right now reads as a graded event it "missed" (the Sept-26 LINK false
// alarm). It joins as an entry with closedAt null (its closed slices, if any, merge into it).
export function entriesFromPaperTrades(trades, openPosition = null) {
  const by = new Map();
  const add = (sym, side, o, c, pnl, id, risk = null, reason = null) => {
    const coin = bare(sym), key = `${coin}:${side}:${o}`;
    const cur = by.get(key);
    // riskUsd: the dollars a fixed-risk position risked (paper rows carry risk_usd), so a close reads in R (circuit breakers).
    if (!cur) { by.set(key, { id: id || key, coin, side, openedAt: o, closedAt: Number.isFinite(c) ? c : null, pnl, riskUsd: risk, reason }); return by.get(key); }
    if (Number.isFinite(c)) cur.closedAt = Math.max(cur.closedAt ?? c, c);
    cur.pnl += pnl;
    if (cur.riskUsd == null && risk != null) cur.riskUsd = risk;
    return cur;
  };
  for (const t of trades || []) {
    if (!t) continue;
    const o = ms(t.opened_at);
    if (!Number.isFinite(o)) continue;
    add(t.symbol, t.direction, o, ms(t.closed_at), Number(t.pnl) || 0, t.parent_id || t.id, Number(t.risk_usd) > 0 ? Number(t.risk_usd) : null, t.reason ?? null);
  }
  const po = openPosition && ms(openPosition.opened_at);
  if (openPosition && Number.isFinite(po) && (openPosition.direction === "LONG" || openPosition.direction === "SHORT")) {
    const e = add(openPosition.symbol, openPosition.direction, po, NaN, 0, "open");
    e.closedAt = null; // still open: slices that already closed don't end it
    e.open = true;
  }
  return [...by.values()].sort((a, b) => a.openedAt - b.openedAt);
}

// Graded events → one per (market, hour, side), in time order.
function normEvents(events, coins) {
  const seen = new Set(), out = [];
  for (const e of events || []) {
    if (!e || (e.side !== "LONG" && e.side !== "SHORT")) continue;
    const t = ms(e.t), coin = bare(e.coin);
    if (!Number.isFinite(t) || (coins && !coins.has(coin))) continue;
    const k = `${coin}:${Math.round(t / 3600000)}:${e.side}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ coin, t, side: e.side });
  }
  return out.sort((a, b) => a.t - b.t);
}

// Why the agent could not take an event, per its own rules — or null (then it's drift).
function explainMiss(ev, entries, config, lastReset = null, guard = null) {
  const end = ev.t + PARITY_ACT_WINDOW_MS;
  // The brain hands each wallet ONE signal (its best market). An entry on another market
  // inside this window means that market won the tick.
  const other = entries.find((x) => x.openedAt >= ev.t - PARITY_EARLY_MS && x.openedAt < end && !(x.coin === ev.coin && x.side === ev.side));
  // Blocked for the WHOLE window? Walk it: each entry occupies [open, close + cooldown). A gap
  // anywhere means the agent was free with the reading still live — so it should have entered.
  let cursor = ev.t, first = null;
  for (;;) {
    const cover = entries.find((x) => x.openedAt <= cursor && (x.closedAt == null || cursor < x.closedAt + PARITY_COOLDOWN_MS));
    if (!cover) break;
    if (!first) first = { x: cover, cooldown: cover.closedAt != null && cursor >= cover.closedAt };
    if (cover.closedAt == null) { cursor = Infinity; break; }
    cursor = cover.closedAt + PARITY_COOLDOWN_MS;
    if (cursor >= end) break;
  }
  if (cursor >= end && first) {
    if (first.cooldown) return { code: "COOLDOWN", text: "inside the 15-min cooldown after a close" };
    const x = first.x;
    if (x.coin === ev.coin && x.side === ev.side) return { code: "HOLDING", text: `already in this ${ev.side} on ${ev.coin}` };
    return { code: "BUSY", text: `in a ${x.coin} ${x.side} (opened ${new Date(x.openedAt).toISOString().slice(5, 16)}Z) — one position at a time` };
  }
  // The trend exit (slowTrend.mjs): its stop is watched every minute here and hour by hour on the scoreboard, so the agent can be
  // stopped where the graded trade wasn't. It then leaves that side alone until the vote changes: its next trade is the other side.
  if (usesTrendExit(config)) {
    const last = entries.filter((x) => x.coin === ev.coin && x.closedAt != null && x.closedAt <= end).at(-1);
    if (last?.reason === "SL" && last.side === ev.side) return { code: "AFTER_STOP", text: `its ${ev.coin} ${ev.side} was stopped: that side waits until the daily trend has changed` };
  }
  if (other) return { code: "OTHER_MARKET", text: `the brain handed the wallet ${other.coin} ${other.side} that hour` };
  // The user's losing-streak pause (agentGuardrails.mjs): exec's own counters replayed over the ledger, + the pause exec
  // recorded. Like the caps, it explains the miss only if it still held when the action window closed.
  const pause = pauseWindows(entries, config, guard).find((w) => w.from <= ev.t && w.until >= end);
  if (pause) return { code: "LOSS_STREAK", text: `inside the user's pause after ${pause.losses ?? "N"} losing closes in a row (until ${new Date(pause.until).toISOString().slice(5, 16)}Z)` };
// Daily caps. The exec resets its counters on the first tick 24h after the last reset
  // (shouldResetDaily) and stamps state.last_reset. With that stamp, the day an event fell in is
  // [reset, reset + 24h), found by stepping back whole days from the stamp; each reset lands on a
  // tick up to a minute late, so older days drift by ~1 min/day (still "likely"). Without it, the
  // trailing 24h before the event stands in. A trailing window counted a win from before the
  // reset and missed a real daily-loss stop (0x325D…, Oct 22 2026).
  let from = ev.t - DAY_MS, lifts = Infinity;
  const anchor = Number(lastReset);
  if (Number.isFinite(anchor) && anchor > 0) {
    from = ev.t >= anchor ? anchor : anchor - Math.ceil((anchor - ev.t) / DAY_MS) * DAY_MS;
    lifts = from + DAY_MS; // the next reset clears the cap
  }
  // A cap that lifts inside the action window doesn't explain the miss: the agent was free after it.
  if (lifts < end) return null;
  const how = Number.isFinite(anchor) && anchor > 0 ? "since the day's reset" : "in the prior 24h";
  const day = entries.filter((x) => x.openedAt < ev.t && x.openedAt >= from);
  const maxT = Number(config?.maxTradesPerDay) || 0;
  if (maxT > 0 && day.length >= maxT) return { code: "DAILY_TRADES", text: `likely the ${maxT}-trades/day cap (${day.length} ${how})` };
  const maxL = Number(config?.maxDailyLossUsdc) || 0;
  const dayPnl = entries.filter((x) => x.closedAt != null && x.closedAt < ev.t && x.closedAt >= from).reduce((s, x) => s + x.pnl, 0);
  if (maxL > 0 && dayPnl <= -maxL) return { code: "DAILY_LOSS", text: `likely the $${maxL} daily-loss cap (${dayPnl.toFixed(2)} ${how})` };
  // The user's daily stop in R (agentGuardrails.mjs): the same closes, each in its own R (fixed-risk rows only).
  const maxR = activeGuardrails(config).dailyR;
  if (maxR !== null) {
    const dayR = entries.filter((x) => x.closedAt != null && x.closedAt < ev.t && x.closedAt >= from).reduce((s, x) => s + (closeR(x.pnl, x.riskUsd) ?? 0), 0);
    if (dayR <= -maxR) return { code: "DAILY_LOSS_R", text: `likely the user's −${maxR}R daily stop (${dayR.toFixed(2)}R ${how})` };
  }
  return null;
}

// The check. `events` = the axis's graded events [{coin, t, side}]; `trades` = paper ledger
// rows; judged over [since, until − settle]. Returns counts, the pairs, and every mismatch.
export function paperParity({ trades, events, config, since = 0, until = Date.now(), openPosition = null, lastReset = null, guard = null }) {
  const coins = new Set((config?.symbols || []).map(bare));
  const cutoff = until - PARITY_SETTLE_MS;
  const entries = entriesFromPaperTrades(trades, openPosition).filter((x) => coins.has(x.coin));
  const judgedEntries = entries.filter((x) => x.openedAt >= since && x.openedAt <= cutoff);
  const allEvs = normEvents(events, coins);
  const evs = allEvs.filter((e) => e.t >= since && e.t <= cutoff);
  // Events that fired just before the window: an entry may pair with one, nothing else reads them.
  const preEvs = allEvs.filter((e) => e.t < since && e.t >= since - PARITY_PRESTART_MS);

  const used = new Set(), usedPre = new Set(), matched = [], unmatchedTrades = [], explainedTrades = [];
  const sameRead = (e, x) => e.coin === x.coin && e.side === x.side;
  const inSlack = (e, x) => x.openedAt - e.t >= -PARITY_EARLY_MS && x.openedAt - e.t <= PARITY_MATCH_SLACK_MS;
  for (const x of judgedEntries) {
    // the latest unused same-market same-side event it could have acted on
    let hit = -1;
    for (let i = evs.length - 1; i >= 0; i--) {
      if (used.has(i) || !sameRead(evs[i], x)) continue;
      if (inSlack(evs[i], x)) { hit = i; break; }
    }
    if (hit >= 0) { used.add(hit); matched.push({ entry: x, event: evs[hit], lagMin: Math.round((x.openedAt - evs[hit].t) / 60000) }); continue; }
    // else one that fired just before the window began (PARITY_PRESTART_MS)
    let pre = -1;
    for (let i = preEvs.length - 1; i >= 0; i--) {
      if (usedPre.has(i) || !sameRead(preEvs[i], x)) continue;
      if (inSlack(preEvs[i], x)) { pre = i; break; }
    }
    if (pre >= 0) { usedPre.add(pre); matched.push({ entry: x, event: preEvs[pre], lagMin: Math.round((x.openedAt - preEvs[pre].t) / 60000), beforeStart: true }); continue; }
    const inReach = (e) => x.openedAt - e.t >= -PARITY_EARLY_MS && x.openedAt - e.t <= PARITY_MATCH_SLACK_MS;
    const opposite = evs.find((e) => e.coin === x.coin && e.side !== x.side && inReach(e));
    // The same read already paired with an earlier entry: a second entry on one read. Exec
    // takes each read once since ONE_ENTRY_PER_READ_LIVE_MS (brainSignalKey); before that it
    // could re-enter after a quick stop, a known, fixed bug: explained. After it: DRIFT.
    const reEntry = !opposite && evs.some((e, i) => used.has(i) && e.coin === x.coin && e.side === x.side && inReach(e));
    if (reEntry && x.openedAt < ONE_ENTRY_PER_READ_LIVE_MS) {
      explainedTrades.push({ entry: x, code: "PRE_FIX_REENTRY", reason: "a second entry on a read already traded, before exec took each read once (#199, live 2026-10-30T17:14:41Z)" });
      continue;
    }
    unmatchedTrades.push({ entry: x, reason: opposite ? `fired on the OTHER side (${opposite.side}) that hour`
      : reEntry ? "a second entry on a read already traded (one entry per read since 2026-10-30)"
      : "no recorded event in that market within 3h before entry" });
  }

  const explained = [], unexplained = [];
  evs.forEach((e, i) => {
    if (used.has(i)) return;
    const why = explainMiss(e, entries, config, lastReset, guard);
    if (why) explained.push({ event: e, ...why });
    else unexplained.push({ event: e });
  });

  const filters = unsimulatedFilters(config);
  const drift = unmatchedTrades.length + unexplained.length;
  let verdict = "CLEAN";
  if (!judgedEntries.length && !evs.length) verdict = "NO_DATA";
  else if (drift > 0) verdict = filters.length && !unmatchedTrades.length ? "UNVERIFIABLE" : "DRIFT";
  return {
    verdict,
    window: { since: new Date(since).toISOString(), until: new Date(cutoff).toISOString() },
    counts: { entries: judgedEntries.length, events: evs.length, matched: matched.length, matchedBeforeStart: usedPre.size, unmatchedTrades: unmatchedTrades.length, explainedTrades: explainedTrades.length, missedExplained: explained.length, missedUnexplained: unexplained.length },
    unsimulatedFilters: filters,
    matched, unmatchedTrades, explainedTrades, missed: { explained, unexplained },
  };
}
