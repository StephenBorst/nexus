// Ask Nexus, grounded in the live terminal (borst 2026-12-05, Lab upgrade Phase 3). Pure shapers for the copilot's
// read-only tools, tested (copilotLive.test.mjs). Every shaper:
//   - picks its fields by name (never spreads a stored record, so nothing private rides along: no key, signature,
//     session or config secret reaches a prompt);
//   - prints a market by its label (coinLabel: PERP_NATGAS_USDC_mythos → NATGAS), the key stays in `market`;
//   - says "unread" when a source wasn't read and "none yet" when it was read and is empty, never a guess or a 0;
//   - carries its own `as_of` so the answer can cite when each number was read.
// The tools run in the browser, so BYOK and hosted PRO answer from the same shapers.
import { verdictWords } from "./paperVerdicts.mjs";
import { coinLabel } from "./ticker.mjs";
import { regimeLine, REGIME_NOTE, REGIME_RULES } from "./regimeLine.mjs";
import { dayWindowText, EXIT_WORDS, agoText } from "./agentStory.mjs";
import { quietLine } from "./quietLine.mjs";
import { PAPER_MIN_TRADES } from "./readPipeline.mjs";

const iso = (ms) => (Number.isFinite(Number(ms)) && Number(ms) > 0 ? new Date(Number(ms)).toISOString() : null);
const ms = (x) => { if (x == null) return null; const n = typeof x === "number" ? x : Date.parse(x); return Number.isFinite(n) ? n : null; };
const ageMin = (at, now) => (at == null ? null : Math.max(0, Math.round((now - at) / 60000)));
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

// ── Regime ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * GET /intel/regime → the copilot's view. `reply` null = unread. The tags ledger's count is reported as it stands; zero
 * = "no tagged sample yet", never a split.
 */
export function regimeForCopilot(reply, now = Date.now()) {
  if (!reply || reply.ok === false || !reply.trend) {
    return { unread: true, say: "The live regime couldn't be read right now. Say so; don't describe the regime from memory." };
  }
  const t = reply.stamps?.counts || {};
  const total = Number(t.total) || 0;
  return {
    line: regimeLine(reply),
    as_of: iso(reply.builtAt), age_min: ageMin(ms(reply.builtAt), now), stale: !!reply.stale,
    rule_version: reply.rv ?? null,
    trend: { state: reply.trend.state ?? "unread", from_4h_bar_closed: iso(reply.trend.barClose),
      rule: "BTC's last complete UTC 4h close above (UP) or below (DOWN) the EMA-20 of complete 4h closes" },
    volatility: { state: reply.vol?.state ?? "unread", percentile_of_own_30d: num(reply.vol?.pct), atr14_pct_of_price: reply.vol?.atrPct != null ? Math.round(reply.vol.atrPct * 10000) / 100 : null,
      rule: `BTC 4h ATR-14 ranked in its own last 30 days: ≤ ${REGIME_RULES.lowPct}th LOW, ≥ ${REGIME_RULES.extremePct}th EXTREME, else NORMAL` },
    macro: { state: reply.macro?.state ?? "unread", release: reply.macro?.event ? { title: reply.macro.event.title, at: iso(reply.macro.event.at) } : null,
      rule: `ACTIVE from ${REGIME_RULES.macroBeforeMin} min before to ${REGIME_RULES.macroAfterMin} min after a high-impact US release` },
    next_high_impact_release: reply.nextMacro ? { title: reply.nextMacro.title, at: iso(reply.nextMacro.at) } : null,
    unread: Array.isArray(reply.unread) ? reply.unread : [],
    tags: {
      started: iso(reply.stamps?.start), month: reply.stamps?.month ?? null, this_month: total,
      paper_entries: Number(t.paper) || 0, signals: Number(t.signal) || 0,
      ...(total === 0 ? { say: "No trade or signal has been tagged with a regime yet this month. There is no tagged sample to compare regimes on." } : {}),
    },
    note: `${REGIME_NOTE} Never turn it into a direction or a prediction.`,
  };
}

// ── Paper runs ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** A read named by the user: its id, or words from its public label ("btc lead lag", "NY open"). null = no match. */
export function resolveRead(q, axes = []) {
  const s = String(q || "").trim().toLowerCase();
  if (!s) return null;
  const norm = (x) => String(x || "").toLowerCase().replace(/[_\-()]/g, " ").replace(/\s+/g, " ").trim();
  const exact = axes.find((a) => a.name === s || norm(a.name) === norm(s));
  if (exact) return exact.name;
  const hit = axes.filter((a) => norm(a.label).includes(norm(s)) || norm(a.name).includes(norm(s)));
  return hit.length === 1 ? hit[0].name : null;
}

function tradeRow(t, stampsById, axis) {
  const at = ms(t.openedAt);
  const stamp = stampsById?.get(`p:${axis}:${coinLabel(t.coin)}:${t.side}:${at}`) || null;
  return {
    coin: coinLabel(t.coin), side: t.side, entry: num(t.entry), opened_at: iso(at),
    ...(t.closedAt ? { exit: num(t.exit), closed_at: t.closedAt, hold_h: num(t.holdH), outcome: t.outcome || null, exit_reason: EXIT_WORDS[t.reason] || t.reason || null, r: num(t.r) } : {}),
    ...(stamp ? { regime_at_entry: { trend: stamp.trend ?? "unread", vol: stamp.vol ?? "unread", macro: stamp.macro ?? "unread" } } : {}),
  };
}

/**
 * GET /signals/paper-run/:axis (+ the read's scoreboard row, + this month's regime stamps when read) → the copilot's view.
 * Each trade's R stands alone: no sum or average before the 30-trade judgment (the paper run page's rule).
 * @param {any} run
 * @param {{ axis?: string, label?: string|null, pipelineRow?: any, stamps?: any[]|null, verdict?: any, now?: number }} [opts]
 */
export function paperRunForCopilot(run, { axis, label = null, pipelineRow = null, stamps = null, verdict = undefined, now = Date.now() } = {}) {
  if (!run || run.ok === false) {
    return { read: axis, label, unread: run?.error === "no_paper_wallet" ? false : true,
      say: run?.error === "no_paper_wallet" ? `${label || axis} has no paper run of its own. Say so.` : "This paper run couldn't be read right now. Say so; don't guess its trades." };
  }
  const byId = Array.isArray(stamps) ? new Map(stamps.map((s) => [s.id, s])) : null;
  const closed = Array.isArray(run.trades) ? run.trades.slice(-6).reverse() : [];
  return {
    read: axis, label, as_of: run.asOf || null,
    rule_in_words: label, rule_page: run.doc ? `https://github.com/StephenBorst/nexus/blob/main/${run.doc}` : null,
    stage: pipelineRow?.stage ?? "unread",
    record_since_registration: pipelineRow?.numbers ? { signals: pipelineRow.numbers.events ?? 0, mean_r: num(pipelineRow.numbers.meanR), beat_pct_of_random_runs: num(pipelineRow.numbers.beatsRandomPct) } : "unread",
    paper_run: {
      trades: run.count ?? 0, of: run.target ?? PAPER_MIN_TRADES, wins: run.wins ?? null,
      exits: run.exits || null, started: run.startedAt || null, house_run: !!run.house,
      open_trade: run.open ? tradeRow(run.open, byId, axis) : null,
      last_closed: closed.map((t) => tradeRow(t, byId, axis)),
      sitting_out: !run.open && run.quiet?.text ? { reason: run.quiet.text, checked_min_ago: run.quiet.ageMin ?? null } : null,
    },
    regime_tags: byId ? "read" : "unread",
    // The recorded 30-trade verdict (FAIL-day drill 2026-12-05): its words from paperVerdicts.mjs, else "not judged yet".
    judgment: verdict === undefined ? "unread" : verdict?.recorded ? { verdict: verdict.verdict, judged_at: verdict.judgedAt ?? null, in_words: verdictWords(verdict) } : "not judged yet",
    note: `Why a trade opened: the read's rule fired on that coin (rule_in_words; the full rule is on rule_page). The run records no more than that: don't invent a reason. Each trade's R stands alone; never sum or average R before the ${PAPER_MIN_TRADES}-trade judgment. The paper run and the record since registration are two samples: name them apart.`,
  };
}

/** GET /signals/paper-counts → every run as a count (a "how are the paper runs doing" answer). */
export function paperCountsForCopilot(reply, labels = {}) {
  if (!reply || !reply.runs) return { unread: true, say: "The paper runs couldn't be read right now. Say so." };
  const rows = Object.entries(reply.runs).map(([axis, r]) => (r?.unread
    ? { read: axis, label: labels[axis] || null, unread: true }
    : { read: axis, label: labels[axis] || null, trades: r?.count ?? 0, of: r?.target ?? PAPER_MIN_TRADES, wins: r?.wins ?? null, trade_open: !!r?.open }))
    .sort((a, b) => (b.trades ?? -1) - (a.trades ?? -1));
  return { runs: rows, note: `Counts only: a run is judged at ${PAPER_MIN_TRADES} trades, after fees. Ask get_paper_run for one read's trades.` };
}

// ── The connected user's agent ──────────────────────────────────────────────────────────────────────────────────────
/** GET /agent/:wallet → status + guardrails in the Agent tab's own words. Picked fields only (no key, no secret). */
export function agentForCopilot(reply, now = Date.now()) {
  if (!reply || typeof reply !== "object") return { unread: true, say: "The agent couldn't be read right now. Say so." };
  const c = reply.config || {}, s = reply.state || {};
  if (!reply.config && !reply.state) return { set_up: false, say: "This wallet has no agent set up." };
  const p = s.current_position || null;
  const signal = reply.signal || s.last_signal || null;
  const q = quietLine(signal, now);
  const trades = Array.isArray(s.paper_trades) ? s.paper_trades.slice(0, 5) : [];
  return {
    mode: c.mode || null, active: !!s.active,
    strategy: c.signalMode === "REGISTERED_READ" && c.read ? `registered read: ${c.read}` : c.signalMode || null,
    markets_watched: Array.isArray(c.symbols) ? c.symbols.map(coinLabel) : [],
    position: p ? { coin: coinLabel(p.symbol), side: p.direction || null, entry: num(Number(p.entry_price)), opened_at: iso(ms(p.opened_at)), paper: !!p.paper } : null,
    sitting_out: !p && q ? { reason: q.text, checked_min_ago: q.ageMin, stale: q.stale } : null,
    guardrails: {
      trades_today: Number(s.trades_today) || 0, max_trades_per_day: num(Number(c.maxTradesPerDay)),
      pnl_today_usdc: num(Number(s.daily_pnl)), max_daily_loss_usdc: num(Number(c.maxDailyLossUsdc)),
      day_window: dayWindowText(s, now) || (s.active ? "unread" : "paused: the day counts while it runs"),
    },
    recent_paper_closes: trades.map((t) => ({ coin: coinLabel(t.symbol), side: t.direction || null, exit_reason: EXIT_WORDS[t.reason] || t.reason || null, closed: t.closed_at ? `${agoText(now - ms(t.closed_at))} ago` : null })),
    note: "Paper P&L is before fees and funding. Facts about the user's own agent, not advice.",
  };
}

// ── Forecast Divergence, market-wide ────────────────────────────────────────────────────────────────────────────────
/**
 * GET /intel/forecasts → each price-target market: the crowd's YES vs the coin's own history (a base rate, not a fair value).
 * @param {any} reply
 * @param {{ coin?: string|null, max?: number }} [opts]
 */
export function forecastsForCopilot(reply, { coin = null, max = 10 } = {}) {
  // `error` = Polymarket didn't answer (the board is empty because it is unread, not because nothing is listed).
  if (!reply || !Array.isArray(reply.markets) || reply.error) return { unread: true, say: "The forecast markets couldn't be read right now. Say so." };
  const want = coin ? coinLabel(coin) : null;
  const rows = reply.markets
    .filter((m) => m && m.target != null && (!want || coinLabel(m.symbol || m.coin) === want))
    .map((m) => ({
      coin: coinLabel(m.symbol || m.coin), question: m.question, ends: m.endDate || null,
      crowd_yes_pct: num(m.forecastProbPct), history_pct: m.history ? num(m.history.pct) : null,
      history: m.history ? `${m.history.pct}% of ${m.history.windows} start days in its last ${m.history.lookbackDays}d ${m.history.kind === "close" ? "closed past" : "touched"} the target in the time left` : "unread",
      gap_pts: num(m.crowdGapPts), crowd_more_sure_of: m.forecastLean || null, funding_lean: m.fundingLean || null,
      crowd_vs_funding: m.divergence ? "against" : m.alignment === "ALIGNED" ? "same way" : null,
    }))
    .sort((a, b) => Math.abs(b.gap_pts ?? 0) - Math.abs(a.gap_pts ?? 0))
    .slice(0, max);
  return {
    as_of: reply.asOf || null, scanned: reply.scanned ?? rows.length, markets: rows,
    ...(reply.stale ? { stale: "Polymarket didn't answer this time: this is the last board read, as of as_of. Say so." } : {}),
    ...(rows.length ? {} : { say: want ? `No price-target market on ${want} right now.` : "No price-target market right now." }),
    note: "History = how often the coin itself made that move in the time left, a base rate, not a fair value. The crowd leans only past a 10-point gap. Inputs, not graded: never a prediction.",
  };
}

/** The regime as one line for the context block every question carries (cheap: one shared 30 s request). */
export function regimeContextLine(reply, now = Date.now()) {
  if (!reply || reply.ok === false || !reply.trend) return "unread right now (say so if asked)";
  const age = ageMin(ms(reply.builtAt), now);
  return `${regimeLine(reply)} (read ${age == null ? "at an unknown time" : `${age} min ago`}${reply.stale ? ", stale" : ""}; a label, not graded)`;
}
