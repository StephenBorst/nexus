// ── The owner's Telegram digest + instant alerts (borst, 2026-11-14) ───────────────────────────────────────
// "Stops you from having to open four different pages to know what needs attention." lab-api gathers the facts
// once an hour (workers/nexus-lab-api/opsDigest.mjs, :49 on the minute cron) and:
//   • sends an ALERT the hour something changes that needs the owner: a paper wallet's parity turning DRIFT /
//     UNVERIFIABLE (the bot and the grader disagree) or clearing, a strategy stopped or switched live, a background job
//     or engine going quiet, a market our strategies trade unread for 12h or delisted (unreadMarkets.mjs), hours the OKX
//     liquidation recorder lost or is about to lose. A late job and lost hours repeat every 3h while they last;
//   • sends the DIGEST once a day (the first run at or after DIGEST_HOUR_UTC): what needs the owner, each paper run
//     (count, trades closed in the last 24h in R with their tape checks, the open trade or why it's quiet, parity),
//     how many strategies run and are live, and what the revenue receivers hold that hasn't been swept to the Safe.
// Read-only: it trades, signs and moves nothing. No paper dollars: trades in R, as the paper run page shows them.
// Pure: no fetch, no KV. Tested in opsDigest.test.mjs.

export const DIGEST_HOUR_UTC = 15;   // 15:49 UTC = 8:49 in Denver (MST): after the 7:45 watcher run
export const DIGEST_RUN_MINUTE = 49; // lab-api's minute cron, after the :41 tape check
export const DIGEST_STATE_KEY = "ops:digest:state:v1"; // LAB_STORE: what the last successful run saw
export const DIGEST_DAY_KEY = (day) => `ops:digest:sent:${day}`;
export const SWEEP_NUDGE_USDC = 100;
export const REPEAT_MS = 3 * 3600_000; // a problem that lasts is said again this often, as the ops monitor does (REALERT_MS, test-pinned)
const SLACK_MS = 5 * 60_000;           // the hourly run drifts by seconds: without this, "3h" would often be 4
export const LIQ_WARN_MS = 18 * 3600_000; // an OKX liquidation hour this old is hours from gone: OKX keeps 24

import { tradesText } from "./paperRun.mjs";
import { statusLine } from "./wireStatus.mjs";
import { engineAlerts, enginesLines, quietWallets } from "./engineBeat.mjs";
import { unreadAlerts, unreadLine, unreadState } from "./unreadMarkets.mjs";

const BLOCKING_PARITY = new Set(["DRIFT", "UNVERIFIABLE"]);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmtR = (r) => (r == null ? "R unread" : `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R`);
const TAPE = { ON_TAPE: "✓", NEAR: "≈", OFF: "✗", NO_TRADES: "–", NO_DATA: "?", AVERAGED: "avg", PENDING: "…" };
const EXIT = { TP: "target", SL: "stop", TIMEOUT: "time stop", TURN: "trend turned" };

/** Was this last said long enough ago to say it again? Never said = yes. */
const sayAgain = (at, now) => !(now - at < REPEAT_MS - SLACK_MS);

/**
 * The late jobs the last run left: { job id: when the owner was last told }. null = nothing to compare with.
 * Until 2027-01 this was a plain list of ids. Those were announced already, so they count as told NOW: nothing is repeated on
 * the first run after the change, and the 3h clock starts there.
 */
function lateBefore(saved, now) {
  if (Array.isArray(saved)) return Object.fromEntries(saved.map((id) => [id, now]));
  return saved && typeof saved === "object" ? saved : null;
}

/** The late jobs this run leaves for the next. A job whose stamp couldn't be read keeps what the last run knew. */
function lateNow(saved, jobs, now) {
  const was = lateBefore(saved, now);
  if (!Array.isArray(jobs)) return was;
  const out = {};
  for (const j of jobs) {
    const told = was?.[j.id];
    if (j.late) out[j.id] = told != null && !sayAgain(told, now) ? told : now;
    else if (!j.stamped && told != null) out[j.id] = told;
  }
  return out;
}

/** The state a run leaves for the next one to compare against. `prev` = the state it compared with itself. */
export function digestState(facts, prev = null) {
  return {
    at: facts.asOf,
    // What couldn't be read this run keeps what the last run knew, so the next good read isn't announced as news.
    statuses: facts.statuses || prev?.statuses || {},
    parity: facts.paper ? Object.fromEntries(facts.paper.map((p) => [p.axis, p.parity || prev?.parity?.[p.axis] || null])) : prev?.parity || {},
    pending: [...new Set([...(facts.statuses ? [] : prev?.pending || []), ...(facts.pending || []).map((x) => x.key)])], // some come from the board
    // Engines quiet on this run (engineBeat.mjs). null = never read: the next run then alerts nothing about engines.
    quietEngines: facts.engines ? quietWallets(facts.engines) : prev?.quietEngines ?? null,
    // Alerting jobs late on this run (jobBeats.mjs `alert`) and when each was last said.
    lateJobs: lateNow(prev?.lateJobs, facts.watchedJobs, facts.asOf),
    // Hours the OKX liquidation recorder lost or is about to, as last said.
    liq: liqStep(prev?.liq, facts.liq, facts.asOf).state,
    // Markets our strategies trade that are unread (unreadMarkets.mjs). A failed check keeps what the last run knew.
    unreadMarkets: unreadState(prev?.unreadMarkets, facts.unread),
  };
}

/**
 * The alerts for what changed since the last run. A first run (no prev) alerts only on what blocks right now
 * (parity drift and pending items are listed by the digest instead): never a burst of "new" news.
 * An unread board (facts.statuses null) alerts nothing about strategies: never on a guess.
 */
export function alertsFor(prev, facts) {
  const out = [];
  const p = prev || null;
  if (facts.statuses && p?.statuses && Object.keys(p.statuses).length) {
    for (const [axis, st] of Object.entries(facts.statuses)) {
      const was = p.statuses[axis];
      if (!was) out.push({ key: `status:${axis}:${st}`, text: `${axis} is on the board: ${st}.` });
      else if (was !== st) out.push({ key: `status:${axis}:${st}`, text: `${axis}: ${was} → ${st}.` });
    }
  }
  for (const r of facts.paper || []) {
    const was = p?.parity?.[r.axis] ?? null;
    if (BLOCKING_PARITY.has(r.parity) && was !== r.parity) {
      out.push({ key: `parity:${r.axis}:${r.parity}`, text: `${r.axis} paper parity reads ${r.parity}: ${r.parityNote || "a recorded event and the paper wallet disagree"}. Explain it before trusting this run's numbers.` });
    } else if (r.parity === "CLEAN" && BLOCKING_PARITY.has(was)) {
      out.push({ key: `parity:${r.axis}:CLEAN`, text: `${r.axis} paper parity is CLEAN again.` });
    }
  }
  if (p) {
    const had = new Set(p.pending || []);
    for (const x of facts.pending || []) if (!had.has(x.key)) out.push({ key: `pending:${x.key}`, text: x.text });
    out.push(...engineAlerts(p.quietEngines, facts.engines));
    out.push(...jobAlerts(p.lateJobs, facts.watchedJobs, facts.asOf));
    out.push(...liqStep(p.liq, facts.liq, facts.asOf).alerts);
  }
  // A state from before this check existed knows no unread market: {}, so one already unread is said once.
  out.push(...unreadAlerts(p ? p.unreadMarkets || {} : null, facts.unread, facts.asOf));
  return out;
}

/**
 * Alerts for an alerting background job (jobBeats.mjs `alert`) that went late, is still late 3h after it was last said, or ran
 * again. No previous state (or unread stamps) = no alert, never a burst; a job never stamped isn't late.
 */
export function jobAlerts(prevLate, jobs, now = Date.now()) {
  const was = lateBefore(prevLate, now), out = [];
  if (!was || !Array.isArray(jobs)) return out;
  const ago = (m) => (m < 90 ? `${m} min` : `${Math.round(m / 60)}h`);
  for (const j of jobs) {
    const told = was[j.id];
    if (j.late && (told == null || sayAgain(told, now))) out.push({ key: `job:${j.id}:LATE`, text: `The ${j.label} ${told == null ? "" : "still "}hasn't finished a run in ${ago(j.ageMin)}. ${j.why || ""} Check the lab-api logs.`.replace(/ {2,}/g, " ") });
    if (!j.late && j.stamped && told != null) out.push({ key: `job:${j.id}:OK`, text: `The ${j.label} is running again.` });
  }
  return out;
}

/**
 * Hours missing from the OKX liquidation recorder (okxLiq.mjs liqGaps, { COIN: { lost, oldest } }): an alert when a coin's `lost`
 * GREW (it is a running total, so above 0 means nothing), and a warning while a missing hour can still be fetched. Each at most
 * every 3h; what grew in between is in the next message. The first run only notes where the totals stand.
 * state = { lost: { COIN: total last said }, lostAt, risk: { COIN: when last warned } }. Unread (`gaps` null) changes nothing.
 */
function liqStep(was, gaps, now) {
  if (!gaps) return { alerts: [], state: was ?? null };
  const rows = Object.entries(gaps), names = (list) => list.map(([c, n]) => `${c} ${n}h`).join(", ");
  if (!was) return { alerts: [], state: { lost: Object.fromEntries(rows.map(([c, g]) => [c, g.lost])), lostAt: null, risk: {} } };
  const alerts = [], lost = { ...was.lost }, risk = {};
  const grew = rows.map(([c, g]) => [c, g.lost - (lost[c] ?? 0)]).filter(([, n]) => n > 0);
  const say = grew.length > 0 && (was.lostAt == null || sayAgain(was.lostAt, now));
  if (say) alerts.push({ key: "okxliq:lost", text: `The OKX liquidation recorder lost hours for good: ${names(grew)}. OKX no longer serves them. No strategy trades on this series. What failed: /intel/okx-liq.` });
  for (const [c, g] of rows) if (say || g.lost < (lost[c] ?? 0)) lost[c] = g.lost;
  const old = rows.filter(([, g]) => g.oldest != null && now - g.oldest >= LIQ_WARN_MS);
  const warn = old.filter(([c]) => was.risk?.[c] == null || sayAgain(was.risk[c], now)).map(([c, g]) => [c, Math.floor((now - g.oldest) / 3600_000)]);
  for (const [c] of old) risk[c] = warn.some(([x]) => x === c) ? now : was.risk[c];
  if (warn.length) alerts.push({ key: "okxliq:risk", text: `The OKX liquidation recorder is about to lose hours. Oldest hour still missing: ${names(warn)} old. OKX keeps 24h, so it can still be recovered if the recorder catches up now. Check the lab-api logs and /intel/okx-liq.` });
  return { alerts, state: { lost, lostAt: say ? now : was.lostAt ?? null, risk } };
}

/** The first run's message: proves the bot reaches the owner's chat the day it ships, not at the next digest. */
export const HELLO_TEXT = "<b>Nexus · digest is on</b>\n"
  + "Alerts come within the hour when something needs you: paper parity drifting, a strategy stopped or "
  + "switched live, a background job going quiet, a market unread for 12h. The daily digest comes at 15:49 UTC (8:49 in Denver). Read-only: nothing moves.";

/** One alert message (Telegram HTML). */
export function alertText(alerts) {
  if (!alerts.length) return null;
  return `<b>Nexus · heads up</b>\n${alerts.map((a) => `· ${esc(a.text)}`).join("\n")}`;
}

/** The daily digest (Telegram HTML). */
export function digestText(facts) {
  const day = new Date(facts.asOf).toISOString().slice(0, 10);
  const L = [`<b>Nexus · daily digest</b> · ${day}`, ""];
  L.push("<b>Needs you</b>");
  if (facts.pending?.length) for (const x of facts.pending) L.push(`· ${esc(x.text)}`);
  const drift = (facts.paper || []).filter((p) => BLOCKING_PARITY.has(p.parity));
  for (const p of drift) L.push(`· ${esc(p.axis)} parity reads ${esc(p.parity)}: explain it before trusting this run's numbers.`);
  const stuck = (facts.unread?.rows || []).filter((r) => r.stuck.length);
  for (const r of stuck) L.push(`· ${esc(unreadLine(r, facts.asOf))}`);
  if (facts.paper === null) L.push("· The paper runs couldn't be read, so their parity wasn't checked.");
  if (!facts.pending?.length && !drift.length && !stuck.length && facts.paper !== null) L.push("Nothing waiting on you.");

  if (facts.paper?.length) {
    L.push("", "<b>Paper runs</b>");
    for (const p of facts.paper) {
      if (p.unread) { L.push(`${esc(p.axis)} · record unread right now`); continue; }
      L.push(`${esc(p.axis)} · ${tradesText(p.count)} · parity ${esc(p.parity || "unread")}`);
      for (const t of p.closed24h || []) {
        const tape = t.tape ? ` · tape ${TAPE[t.tape.entry] || "?"}/${TAPE[t.tape.exit] || "?"}` : "";
        L.push(`  #${t.n} ${esc(t.coin)} ${esc(t.side)} · ${esc(EXIT[t.reason] || t.reason || "closed")} · ${fmtR(t.r)}${t.rBasis === "contract" ? " (by the contract)" : ""}${tape}`);
      }
      if (!(p.closed24h || []).length) L.push("  no trade closed in the last 24h");
      if (p.open) L.push(`  open: ${esc(p.open.coin)} ${esc(p.open.side)} since ${esc(String(p.open.openedAt || "").slice(0, 16).replace("T", " "))} UTC`);
      else if (p.quiet) L.push(`  waiting: ${esc(p.quiet.text)}${p.quiet.stale ? " (stale: the brain may be down)" : ""}`);
    }
  }

  L.push("", "<b>Strategies</b>", esc(statusLine(facts.counts)));
  if ("unread" in facts) {
    const quiet = (facts.unread?.rows || []).filter((r) => !r.stuck.length), failed = facts.unread?.failed || [];
    if (!facts.unread) L.push("Their markets couldn't be checked right now.");
    for (const r of quiet) L.push(esc(unreadLine(r, facts.asOf)));
    if (failed.length) L.push(esc(`Couldn't check: ${failed.join(", ")}.`));
  }

  if (facts.receivers) {
    const r = facts.receivers;
    const parts = [];
    if (r.usdc > 0) parts.push(`${r.usdc.toFixed(2)} USDC`);
    if (r.nexus > 0) parts.push(`${r.nexus >= 1e6 ? `${(r.nexus / 1e6).toFixed(2)}M` : Math.round(r.nexus).toLocaleString("en-US")} $NEXUS`);
    if (r.eth > 0) parts.push(`${r.eth.toFixed(4)} ETH`);
    L.push("", "<b>Receivers, not swept</b>");
    if (parts.length) L.push(`${parts.join(" · ")}.`);
    else if (!r.unread) L.push("Nothing waiting.");
    // Name what couldn't be read (a failed read is never a zero), so a broken source shows which one it is.
    if (r.unread) L.push(`Unread: ${esc(unreadList(r))}.`);
    if (r.usdc >= SWEEP_NUDGE_USDC) L.push("Worth a sweep to the treasury Safe when you're ready. Nothing moves on its own.");
  }
  if ("engines" in facts) {
    L.push("", "<b>Engine callers</b>", ...enginesLines(facts.engines).map(esc));
    for (const r of facts.ruleChecks || []) L.push(esc(`${r.caller}: ${r.line}`));
  }
  if (facts.watchdog) L.push("", "<b>On-chain → Lab watchdog</b>", esc(facts.watchdog));
  if (facts.jobs) L.push("", "<b>Background jobs</b>", esc(facts.jobs));
  if (facts.funnel) L.push("", "<b>Funnel (yesterday)</b>", esc(facts.funnel));
  if (facts.crashes) L.push("", "<b>Crash screens (yesterday)</b>", esc(facts.crashes));
  if (facts.boardAsOf) L.push("", `Scoreboard as of ${esc(String(facts.boardAsOf).slice(11, 16))} UTC.`);
  return L.join("\n");
}

/** Is the daily digest due on this run? (the first run at or after DIGEST_HOUR_UTC each UTC day) */
export function digestDue(nowMs, sentToday) {
  return !sentToday && new Date(nowMs).getUTCHours() >= DIGEST_HOUR_UTC;
}

const RECEIVER_NAMES = { subs: "subs receiver", x402: "Bankr wallet", fees: "borst.eth", near: "NEAR Intents" };
const CHAIN_NAMES = { arb: "Arbitrum", base: "Base", eth: "Ethereum", sol: "Solana", btc: "Bitcoin" };

/**
 * Receivers' unswept holdings from a readRevenue() result (revenue.mjs): tokens only, summed across every group
 * but the treasury Safe. Stablecoins are exact; $NEXUS and ETH are shown in tokens, never priced here.
 */
function unreadList(r) {
  const rows = r.unreadRows || [];
  if (!rows.length) return `${r.unread} balance(s)`;
  if (rows.length > 6) return `${rows.slice(0, 6).join(", ")} and ${rows.length - 6} more`;
  return rows.join(", ");
}

export function receiversFrom(rev) {
  if (!rev?.groups) return null;
  const out = { usdc: 0, nexus: 0, eth: 0, unread: 0, unreadRows: [] };
  for (const g of rev.groups) {
    if (g.id === "treasury") continue;
    for (const row of g.rows || []) {
      if (row.amount == null) { out.unread++; out.unreadRows.push(`${RECEIVER_NAMES[g.id] || g.id} ${row.sym} on ${CHAIN_NAMES[row.chain] || row.chain}`); continue; }
      if (row.sym === "USDC") out.usdc += row.amount;
      else if (row.sym === "NEXUS" || row.sym === "$NEXUS") out.nexus += row.amount;
      else if (row.sym === "ETH" || row.sym === "WETH") out.eth += row.amount;
    }
  }
  return out;
}
