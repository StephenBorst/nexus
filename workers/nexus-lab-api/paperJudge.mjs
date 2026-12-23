// ── The 30-trade paper judgment, run and recorded (rules: app/lib/paperJudge.mjs) ────────────────────────
// borst, 2026-11-13: lock the pass/fail rules before trade 30. Signed page:
// docs/research/paper-judgment-level-reclaim.md.
//
// Hourly at :47 (after the :41 tape check) on lab-api's minute cron. For each judged run it READS the paper
// wallet's state + config (NEXUS_AGENT), its tape checks (LAB_STORE ptape:*), the recorded hourly funding
// (oi:hist) and the graded events (parityEvents.mjs, the same ones GET /agent/:a/parity uses). It writes ONE key,
// `pjudge:{axis}` in LAB_STORE, once, when the verdict is FINAL (PASS / FAIL / RESET): the 30 trades as judged,
// the parity report and the rule numbers. Never rewritten, so the answer outlives exec's 50-row window.
//
// GET /signals/paper-judge/:axis serves the recorded verdict, else the live one (ACCRUING / PENDING / HELD).
import { PAPER_JUDGMENTS, WIDE_JUDGMENTS, judgmentsFor, FINAL_VERDICTS, judgePaperRun, judgeWindow, judgmentLine, runRows } from "../../app/lib/paperJudge.mjs";
import { PAPER_CLAIMS_KEY, parseClaims } from "../../app/lib/paperClaim.mjs";
import { paperParity } from "../../app/lib/paperParity.mjs";
import { recordedPause } from "../../app/lib/agentGuardrails.mjs";
import { readTape } from "./paperTape.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { randomEntryCheck } from "./badgeReplays.mjs";
import { badgeLine } from "../../app/lib/badgeBar.mjs";
import { slimVerdict } from "../../app/lib/paperVerdicts.mjs";
import { listAllKeys } from "./kvList.mjs";
import { housePaperWideConfig, readPaperConfig } from "../../app/lib/housePaper.mjs";
import { hasOwnExit } from "../../app/lib/readExit.mjs";
import { readJsonStrict, SeriesUnread } from "./strictRead.mjs";
import { historyReader } from "./histArchive.mjs";
import { withFullRecord } from "./runLedger.mjs";

export const PJUDGE_KEY = (axis) => `pjudge:${axis}`;
// When a run first waited on unread funding (borst's ruling 2026-12-06, app/lib/paperJudge.mjs FUNDING_RETRY_MS):
// { since, until, trades, heldAt? }. Its own prefix, so `recordedVerdicts` (every `pjudge:*`) never reads it as a read.
export const FUNDWAIT_KEY = (axis) => `pfundwait:${axis}`;
// The wide-stop runs (exit-wide-stop-prereg.md Part 2 rule 7): recorded under their OWN keys, never `pjudge:<read>`.
// Neither starts with "pjudge:" / "pfundwait:", so `recordedVerdicts` and every house-verdict reader never see them.
export const PJUDGE_WIDE_KEY = (axis) => `pjudgewide:${axis}`;
export const FUNDWAIT_WIDE_KEY = (axis) => `pfundwaitwide:${axis}`;
// A PASS held because its random-entry check couldn't READ the hourly candle tape (2026-12-17): { since, heldAt?, error }.
// Its own prefix (never "pjudge:"), house runs only: the wide-stop runs reach no digest (exit-wide-stop-prereg.md).
// Written the first held run, stamped `heldAt` once it has lasted BADGE_HOLD_ALERT_MS (two hourly runs, so a one-off
// KV blip never pages borst); the owner digest lists a stamped one under "Needs you" until the PASS is recorded.
export const BADGEWAIT_KEY = (axis) => `pbadgewait:${axis}`;
export const BADGE_HOLD_ALERT_MS = 60 * 60 * 1000;
// What each set of runs is judged with: its entries, its keys, the exit its PASS's random check replays (rule 8).
const HOUSE_SET = Object.freeze({ key: PJUDGE_KEY, fundKey: FUNDWAIT_KEY, holdKey: BADGEWAIT_KEY, badgeConfig: (axis) => (hasOwnExit(axis) ? readPaperConfig(axis) : undefined) });
const WIDE_SET = Object.freeze({ key: PJUDGE_WIDE_KEY, fundKey: FUNDWAIT_WIDE_KEY, holdKey: null, badgeConfig: (axis) => housePaperWideConfig(axis) });

/** Note a PASS held on an unreadable candle tape (BADGEWAIT_KEY). A hold record that can't be read is left alone. */
async function noteBadgeHold(env, key, error, nowMs) {
  const stored = await readDoc(env.LAB_STORE, key);
  if (!stored) return env.LAB_STORE.put(key, JSON.stringify({ since: new Date(nowMs).toISOString(), error }));
  const since = Date.parse(stored.since);
  if (stored.heldAt || !Number.isFinite(since) || nowMs - since < BADGE_HOLD_ALERT_MS) return;
  return env.LAB_STORE.put(key, JSON.stringify({ ...stored, heldAt: new Date(nowMs).toISOString(), error }));
}

/** Which run each read's judgment reads: the code's entries + the stored paper-wallet claims (a claimed wallet replaces
 *  the read's house run, app/lib/paperJudge.mjs `judgmentsFor`). A store that won't answer = null (the hourly job then
 *  records nothing, so a house run is never judged in place of a claimed wallet on a failed read). */
export async function currentJudgments(env) {
  try { return judgmentsFor(parseClaims(await env.LAB_STORE.get(PAPER_CLAIMS_KEY))); } catch { return null; }
}

// Strict reads (audit 2026-12-17, the silent-error sweep's rule): a key that isn't there reads as null / [], but a get
// that fails (retried once) or a value that isn't JSON / the right shape THROWS (SeriesUnread). This file used to read
// every key with `catch { return null; }`, so a KV hiccup on `pjudge:{axis}` read as "not recorded yet": the job
// re-judged and wrote over a frozen verdict with a new judgedAt, and one on `pfundwait:{axis}` restarted the 6h
// funding clock. Now a throw skips that read for the hour (runPaperJudge) and the routes answer 503.
const isDoc = (v) => typeof v === "object" && !Array.isArray(v);
const readDoc = (kv, key) => readJsonStrict(kv, key, { empty: null, isShape: isDoc });

/** The recorded verdict: null when none is stored; THROWS (SeriesUnread) when the store can't be read. */
export async function readRecordedJudgment(env, axis, key = PJUDGE_KEY) {
  return readDoc(env.LAB_STORE, key(axis));
}

/** The judgment as of now, from the live inputs (never the recorded copy). */
export async function liveJudgment(env, axis, { nowMs = Date.now(), eventsFor = parityEvents, judgments = null, fundKey = FUNDWAIT_KEY } = {}) {
  judgments = judgments || (await currentJudgments(env)) || PAPER_JUDGMENTS;
  const rule = judgments[axis];
  if (!rule) return null;
  const wallet = rule.wallet.toLowerCase();
  const agentKv = env.NEXUS_AGENT || env.LAB_STORE;
  // Past 50 trades the first 30 are read from the permanent ledger (runLedger.mjs), so a run held for weeks never loses
  // them. A ledger that can't be read throws, like every other input here.
  const state = await withFullRecord(env, wallet, await readDoc(agentKv, `agent:state:${wallet}`));
  const win = judgeWindow(axis, state, { judgments });
  // Before 30 closed trades the answer is a count: nothing else is read.
  if (!win) return judgePaperRun(axis, { state, nowMs, judgments });

  let tape = null;
  try { tape = await readTape(env.LAB_STORE, wallet); } catch { tape = null; }
  const judged = runRows(state).slice(0, rule.trades);
  const oiHistBySymbol = {}, readHistory = historyReader(agentKv);
  for (const sym of [...new Set(judged.map((t) => String(t.symbol || "")))].filter((s) => /^PERP_[A-Z0-9]+_USDC$/.test(s))) {
    // A funding series that can't be read is UNREAD funding (null), never an empty one: borst's ruling 2026-12-06 sends
    // it through the 6h funding wait (PENDING → HELD + the owner alert), so it isn't a skip here. Absent = [].
    try { oiHistBySymbol[sym] = await readHistory(`oi:hist:${sym}`); }
    catch (e) { if (!(e instanceof SeriesUnread)) throw e; oiHistBySymbol[sym] = null; }
  }
  let parity = null;
  if (nowMs >= win.readableAt) {
    const config = await readDoc(agentKv, `agent:config:${wallet}`);
    if (config) {
      const events = await eventsFor(agentKv, config, axis);
      const openPosition = state.current_position?.paper ? state.current_position : null;
      parity = paperParity({ trades: state.paper_trades || [], events, config, since: win.since, until: win.parityUntil, openPosition, lastReset: state.last_reset ?? null, guard: recordedPause(state) });
    }
  }
  const wait = await readDoc(env.LAB_STORE, fundKey(axis));
  const waitSince = Date.parse(wait?.since);
  const j0 = judgePaperRun(axis, { state, tape, oiHistBySymbol, parity, nowMs, judgments, fundingWaitSince: Number.isFinite(waitSince) ? waitSince : null });
  const j = j0?.fundingWait ? { ...j0, fundingWaitStored: wait || null } : j0;
  return parity ? { ...j, parityReport: { verdict: parity.verdict, window: parity.window, counts: parity.counts, unmatchedTrades: parity.unmatchedTrades, missedUnexplained: parity.missed?.unexplained || [] } } : j;
}

/** The v2 badge check for a PASS: the judged trades' coins' hourly tapes (candle:hist), replayed 300 times. */
export async function badgeCheckFor(env, j, { config } = {}) {
  const agentKv = env.NEXUS_AGENT || env.LAB_STORE;
  const trades = j.trades || [];
  const candlesByCoin = {}, readHistory = historyReader(agentKv);
  for (const coin of [...new Set(trades.map((t) => String(t.symbol || "").replace(/^PERP_/, "").replace(/_USDC$/, "")))].filter(Boolean)) {
    candlesByCoin[coin] = await readHistory(`candle:hist:PERP_${coin}_USDC`);
  }
  const since = Date.parse(j.parityWindow?.since);
  const until = Date.parse(trades[trades.length - 1]?.closedAt);
  return randomEntryCheck({ trades, candlesByCoin, since, until, ...(config ? { config } : {}) });
}

/** The hourly job: record each FINAL verdict once. */
export async function runPaperJudge(env, { nowMs = () => Date.now(), eventsFor = parityEvents, wide = false } = {}) {
  const out = {};
  // `wide` = the wide-stop runs (their own entries and keys); they never depend on the paper-wallet claims.
  const set = wide ? WIDE_SET : HOUSE_SET;
  const judgments = wide ? WIDE_JUDGMENTS : await currentJudgments(env);
  if (!judgments) throw new Error("claims_unread: no verdict recorded this run"); // never judge a house run in place of an unread claim
  for (const axis of Object.keys(judgments)) {
    // One read's inputs unread (its recorded verdict, state, funding, parity events, …) records nothing for it this run
    // and never stops the others. An unreadable RECORDED verdict is never taken for "not recorded": re-judging then
    // would write over a frozen record.
    let j;
    try {
      const recorded = await readRecordedJudgment(env, axis, set.key);
      if (recorded) { out[axis] = { verdict: recorded.verdict, recorded: true }; continue; }
      j = await liveJudgment(env, axis, { nowMs: nowMs(), eventsFor, judgments, fundKey: set.fundKey });
    } catch (e) { out[axis] = { verdict: null, error: String(e?.message || e).slice(0, 160) }; console.error("[pjudge]", axis, out[axis].error); continue; }
    if (j && FINAL_VERDICTS.includes(j.verdict)) {
      // Badge bar v2 (docs/research/badge-bar-v2.md, signed): a PASS carries its 300 matched random replays, computed
      // here once and stored with the verdict, never redrawn. A FAIL / RESET can't clear, so it carries none.
      // A candle series that can't be READ holds the PASS for the next hour (stored as UNREAD it would be final);
      // any other failure is stored as UNREAD, as before.
      let randomCheck;
      try {
        randomCheck = j.verdict === "PASS" ? await badgeCheckFor(env, j, { config: set.badgeConfig(axis) }).catch((e) => {
          if (e instanceof SeriesUnread) throw e;
          return { verdict: "UNREAD", error: String(e?.message || e).slice(0, 120), usable: 0 };
        }) : undefined;
      } catch (e) {
        out[axis] = { verdict: null, error: String(e?.message || e).slice(0, 160), badgeHold: true };
        console.error("[pjudge]", axis, out[axis].error);
        if (set.holdKey) {
          try { await noteBadgeHold(env, set.holdKey(axis), out[axis].error, nowMs()); }
          catch (err) { console.error("[pjudge] hold note", axis, String(err?.message || err).slice(0, 120)); }
        }
        continue;
      }
      const { fundingWaitStored: _fw, ...rec } = j;
      await env.LAB_STORE.put(set.key(axis), JSON.stringify({ ...rec, ...(randomCheck ? { randomCheck } : {}), judgedAt: new Date(nowMs()).toISOString() }));
      out[axis] = { verdict: j.verdict, recorded: true, now: true };
    } else {
      out[axis] = { verdict: j?.verdict ?? null, count: j?.count ?? null };
      // Unread funding: the wait's start is stored the first run it's seen, and the hour it turns HELD once more
      // (the owner digest lists a HELD one under "Needs you" and alerts it once).
      if (j?.fundingWait) {
        const stored = j.fundingWaitStored;
        const heldNow = j.verdict === "HELD" && j.heldFor === "funding_missing";
        if (!stored || (heldNow && !stored.heldAt)) {
          await env.LAB_STORE.put(set.fundKey(axis), JSON.stringify({ ...j.fundingWait, ...(stored?.since ? { since: stored.since } : {}), ...(heldNow ? { heldAt: new Date(nowMs()).toISOString() } : {}) }));
        }
        out[axis].fundingWait = j.fundingWait;
      }
    }
  }
  return out;
}

const reply = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json",
    "Cache-Control": status === 200 ? "public, max-age=60" : "no-store",
    "Access-Control-Allow-Origin": "*",
  },
});

/**
 * Every recorded verdict, whatever the read's served stage (borst 2026-12-05, the FAIL-day drill): one read of the
 * `pjudge:*` keys, slimmed (app/lib/paperVerdicts.mjs). The Wire, the bell, the watcher and /proof read verdicts here
 * instead of one /signals/paper-judge call per Tradeable / Paper read, so a FAIL on a demoted or house-run read shows
 * too. A key that won't read is named in `unread`, never dropped silently; a store that won't list = null.
 */
export async function recordedVerdicts(env) {
  let keys;
  try { keys = await listAllKeys(env.LAB_STORE, "pjudge:"); } catch { return null; }
  const verdicts = {};
  const unread = [];
  await Promise.all(keys.map(async ({ name }) => {
    const axis = name.slice("pjudge:".length);
    let raw;
    try { raw = await env.LAB_STORE.get(name); } catch { unread.push(axis); return; }
    let j = null;
    try { j = raw ? JSON.parse(raw) : null; } catch { unread.push(axis); return; }
    const v = slimVerdict(j);
    if (v) verdicts[axis] = v;
  }));
  return { verdicts: Object.fromEntries(Object.keys(verdicts).sort().map((k) => [k, verdicts[k]])), unread: unread.sort() };
}

/** GET /signals/paper-verdicts — public, read-only: every recorded 30-trade verdict, slim. */
export async function handlePaperVerdicts(parts, request, env, { nowMs = Date.now() } = {}) {
  if (!(parts[0] === "signals" && parts[1] === "paper-verdicts" && parts.length === 2)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return reply({ error: "method not allowed" }, 405);
  const r = await recordedVerdicts(env);
  if (!r) return reply({ ok: false, error: "verdicts_unread" }, 503);
  return reply({ ok: true, asOf: new Date(nowMs).toISOString(), ...r });
}

/** GET /signals/paper-judge/:axis — public, read-only. */
export async function handlePaperJudge(parts, request, env, { nowMs = Date.now(), eventsFor = parityEvents } = {}) {
  if (!(parts[0] === "signals" && parts[1] === "paper-judge" && parts.length === 3)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return reply({ error: "method not allowed" }, 405);
  const axis = String(parts[2] || "").slice(0, 64);
  const judgments = (await currentJudgments(env)) || PAPER_JUDGMENTS;
  if (!judgments[axis]) return reply({ ok: false, error: "no_judgment", axis }, 404);
  let recorded, j;
  try {
    recorded = await readRecordedJudgment(env, axis);
    j = recorded || (await liveJudgment(env, axis, { nowMs, eventsFor, judgments }));
  } catch (e) {
    // Never a live answer in place of a record that couldn't be read (it could show ACCRUING over a recorded FAIL).
    if (e instanceof SeriesUnread) return reply({ ok: false, error: "judgment_unread", axis }, 503);
    throw e;
  }
  return reply({ ok: true, asOf: new Date(nowMs).toISOString(), recorded: !!recorded, ...j, line: judgmentLine(j), badgeLine: recorded ? badgeLine(j) : null });
}

/** GET /signals/paper-judge-wide/:axis — public, read-only: a wide-stop run's judgment (exit-wide-stop-prereg.md Part 2),
 *  the recorded verdict under its own key, else the live one. The house contract's judgment stays at /signals/paper-judge. */
export async function handlePaperJudgeWide(parts, request, env, { nowMs = Date.now(), eventsFor = parityEvents } = {}) {
  if (!(parts[0] === "signals" && parts[1] === "paper-judge-wide" && parts.length === 3)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return reply({ error: "method not allowed" }, 405);
  const axis = String(parts[2] || "").slice(0, 64);
  if (!WIDE_JUDGMENTS[axis]) return reply({ ok: false, error: "no_judgment", axis }, 404);
  let recorded, j;
  try {
    recorded = await readRecordedJudgment(env, axis, PJUDGE_WIDE_KEY);
    j = recorded || (await liveJudgment(env, axis, { nowMs, eventsFor, judgments: WIDE_JUDGMENTS, fundKey: FUNDWAIT_WIDE_KEY }));
  } catch (e) {
    if (e instanceof SeriesUnread) return reply({ ok: false, error: "judgment_unread", axis }, 503);
    throw e;
  }
  return reply({ ok: true, asOf: new Date(nowMs).toISOString(), recorded: !!recorded, contract: "R_CONTRACT_WIDE", ...j, line: judgmentLine(j), badgeLine: recorded ? badgeLine(j) : null });
}
