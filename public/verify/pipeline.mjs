#!/usr/bin/env node
// Nexus Trading Labs · verify the rules were applied to the published numbers. Don't trust: verify.
//
//   curl -sO https://trade.nexustradinglabs.com/verify/pipeline.mjs
//   node pipeline.mjs              every registered read      (Node 18+, no dependencies, nothing to install)
//   node pipeline.mjs btc_lead_lag  one read
//
// What it reads, all public:
//   - the scoreboard as served:   https://og.nexustradinglabs.com/intel/axis-backtest
//   - from the public repo (raw.githubusercontent.com/StephenBorst/nexus/main/):
//       docs/research/pipeline-bars-freeze.md   the signed page that freezes the stage bars
//       app/lib/pipelineHistory.mjs              the timeline's record (/proof/timeline), read as JSON, never run
//       app/lib/promotionLocks.mjs               the promotion locks in force, read as JSON, never run
//
// What it checks:
//   1. The bars. The freeze page's text above "## Results" hashes to the sha256 pinned below (the repo's own test pins
//      the same hash), the page states each bar, and the board serves exactly those bars.
//   2. The stage. It re-runs the stage rule (a copy of app/lib/readPipeline.mjs pipelineStage, kept equal by a test) on
//      each read's PUBLISHED out-of-sample rows, main coins and fresh coins, and compares the stage, what it still
//      needs, its gates and the failing label with what the board serves.
//   3. Locks and the failing label, against the public timeline. Every fall to a lower stage since the lock rule
//      (2026-11-15) opened a lock; each clean daily read counted at the lost stage or higher, 7+ days after the one
//      before; a lock cleared only after 2 clean reads and 15 new events; the locks still open equal the locks file;
//      a failing read is never above Lead.
//   4. CLEARED, against the public timeline and each read's recorded paper verdict
//      (https://og.nexustradinglabs.com/signals/paper-judge/<read>). Every "cleared" entry: served Tradeable or Paper
//      that day, no open lock, no failing label, and a recorded 30-trade PASS judged before it whose random-entry
//      check beat at least 90% of 300 replays (250 usable). Every "no longer cleared" entry follows a cleared one and
//      names something that broke that day; nothing broke while a read stayed cleared without one. The reads the board
//      would clear today (served stage + the locks file + the verdicts) are set beside the record's.
//
// What it does NOT check, plainly: the events behind the numbers. Each read's events come from our own hourly
// recordings (open interest, basis, CVD, smart money, candles), which are not published as history, so nobody outside
// can recount them from this script. It checks that the published numbers were run through the frozen bars correctly,
// not that the numbers themselves are right. The paper run and its 30-trade judgment have their own script
// (paper-run.mjs). It reads; it never signs, posts or stores anything. It exits 1 on any disagreement.

import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

export const API = "https://og.nexustradinglabs.com";
export const REPO_RAW = "https://raw.githubusercontent.com/StephenBorst/nexus/main/";
export const FREEZE_PAGE = "docs/research/pipeline-bars-freeze.md";
export const HISTORY_FILE = "app/lib/pipelineHistory.mjs";
export const LOCKS_FILE = "app/lib/promotionLocks.mjs";
/** sha256 of the freeze page above "## Results" (= app/lib/pipelineBarsFreeze.test.mjs PIPELINE_BARS_FREEZE_SHA256). */
export const FREEZE_SHA256 = "b2ce0bdf15cd0add3cdedcb951ea9a521d0d5cfd4b026af7a06d83b296c6367f";

// The bars, as the freeze page states them (= PIPELINE_RULES and LOCK_RULE in the app; a test keeps them equal).
export const BARS = Object.freeze({ minEvents: 30, edgePct: 95, holdoutMinEvents: 30, holdoutPct: 80, exitMinTrades: 30, failEvents: 100, sideMinEvents: 20, sidePct: 50 });
export const LOCK = Object.freeze({ passes: 2, minDaysApart: 7, newEvents: 15 });
/** The CLEARED badge (= isCleared in app/lib/signalCard.mjs and BADGE_BAR in app/lib/badgeBar.mjs; a test keeps them equal). */
export const CLEAR = Object.freeze({ stages: Object.freeze(["TRADEABLE", "PAPER"]), trades: 30, runs: 300, beatPct: 90, minUsable: 250 });
/** The lock rule's start (pipeline-if-then.md § "Backwards moves", borst 2026-11-15): earlier falls opened no lock. */
export const LOCK_RULE_FROM = "2026-11-15T00:00:00Z";
/** The lines a read is registered with when the served board doesn't say (boards served before 2026-12-08 carry no
 * holdout/gradedExit per read, and every read then had both lines). The live board serves each read's own lines,
 * and checkStages reads those — a read with no holdout line stays at Lead needing one, never Edge. */
export const REGISTRATION = Object.freeze({ holdout: true, gradedExit: true });
export const RANK = Object.freeze({ REGISTERED: 0, LEAD: 1, EDGE: 2, TRADEABLE: 3, PAPER: 4 });
export const NAME = Object.freeze({ REGISTERED: "Still testing", LEAD: "Lead", EDGE: "Edge", TRADEABLE: "Tradeable", PAPER: "Paper" });
const DAY = 86_400_000;
const rank = (s) => (Object.prototype.hasOwnProperty.call(RANK, s) ? RANK[s] : null);

/** Only these places are ever fetched. */
export const allowedUrl = (u) => typeof u === "string" && (u.startsWith(`${API}/`) || u.startsWith(REPO_RAW));

// ── 1. The bars ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** The sentences the freeze page must state, built from BARS and LOCK (so a number here that drifts from the page fails). */
export const barSentences = (b = BARS, l = LOCK) => [
  `${b.minEvents} out-of-sample events; mean R above 0`,
  `At least ${b.edgePct}% of 300 random entries finishing under its mean R`,
  `each side with ${b.sideMinEvents} or more events also has at least ${b.sidePct}% of its own side's random entries under it`,
  `Fresh coins: ${b.holdoutMinEvents} events, mean R above 0, and at least ${b.holdoutPct}% of random entries under it`,
  `A graded-exit line with ${b.exitMinTrades} trades, net above 0 bps after fees`,
  `At ${b.failEvents} or more out-of-sample events`,
  `${l.passes} clean daily watcher reads at the lost stage or higher, at least ${l.minDaysApart} days apart, plus ${l.newEvents} new out-of-sample events`,
];
const squash = (s) => String(s).replace(/\s+/g, " ");

export function checkBars(pageText, servedRules) {
  const out = [];
  const above = String(pageText).slice(0, String(pageText).indexOf("## Results"));
  const hash = createHash("sha256").update(above).digest("hex");
  out.push(hash === FREEZE_SHA256 && String(pageText).includes("## Results")
    ? { ok: true, text: `the freeze page above Results hashes to ${hash.slice(0, 12)}…, the pinned hash` }
    : { ok: false, text: `the freeze page above Results hashes to ${hash.slice(0, 12)}…, not the pinned ${FREEZE_SHA256.slice(0, 12)}…` });
  const flat = squash(above);
  const missing = barSentences().filter((s) => !flat.includes(squash(s)));
  out.push(missing.length ? { ok: false, text: `the page doesn't state: ${missing.join(" | ")}` } : { ok: true, text: `the page states each bar (${barSentences().length} sentences found)` });
  const diff = Object.keys(BARS).filter((k) => servedRules?.[k] !== BARS[k]);
  const extra = Object.keys(servedRules || {}).filter((k) => !(k in BARS));
  out.push(!servedRules ? { ok: false, text: "the board serves no bars (pipeline.rules missing)" }
    : diff.length || extra.length ? { ok: false, text: `the board serves different bars: ${[...diff.map((k) => `${k} ${servedRules[k]} (page ${BARS[k]})`), ...extra.map((k) => `${k} not on the page`)].join(", ")}` }
    : { ok: true, text: `the board serves the same bars: ${Object.entries(BARS).map(([k, v]) => `${k} ${v}`).join(", ")}` });
  return out;
}

// ── 2. The stage, re-run on the published numbers (a copy of app/lib/readPipeline.mjs pipelineStage) ──────────────
const sideOf = (random, side) => (side === "BOTH" ? random?.pooled : random?.bySide?.[side]) || null;
const sideWord = (side) => (side === "BOTH" ? "entries" : `${side.toLowerCase()}s`);
const pct = (b) => (b && Number.isFinite(b.pctBeaten) ? b.pctBeaten : null);
const gate = (key, label, now, bar, unit, met = false) => ({ key, label, now: now ?? null, bar: bar ?? null, unit, met });

export function stageOf(reg, oos, holdout, rules = BARS) {
  const side = reg.side;
  const r = oos?.r || { samples: 0, meanR: 0, stable: false };
  const rnd = sideOf(oos?.random, side);
  const hr = holdout?.r || { samples: 0, meanR: 0 };
  const hRnd = sideOf(holdout?.random, side);
  const ex = oos?.exitGraded || null;
  const numbers = {
    events: r.samples, meanR: r.meanR, stable: !!r.stable, beatsRandomPct: pct(rnd),
    holdoutEvents: hr.samples, holdoutMeanR: hr.meanR, holdoutBeatsRandomPct: pct(hRnd),
    exitTrades: ex ? ex.samples : 0, exitNetBps: ex ? ex.netBps : null,
  };
  const bad = (n, meanR, b) => n >= rules.failEvents && (meanR <= 0 || (b && b.verdict === "BELOW_RANDOM"));
  const failing = [];
  if (bad(r.samples, r.meanR, rnd)) failing.push(`main card: ${r.samples} events, mean R ${r.meanR}${rnd?.verdict === "BELOW_RANDOM" ? ", worse than random" : ""}`);
  if (reg.holdout && bad(hr.samples, hr.meanR, hRnd)) failing.push(`holdout: ${hr.samples} events, mean R ${hr.meanR}${hRnd?.verdict === "BELOW_RANDOM" ? ", worse than random" : ""}`);
  return { ...ladder(reg, r, rnd, hr, hRnd, ex, oos, numbers, rules), failing: failing.length ? failing : null };
}

function ladder(reg, r, rnd, hr, hRnd, ex, oos, numbers, rules) {
  const side = reg.side;
  const reasons = [];
  if (r.samples < rules.minEvents) {
    return { stage: "REGISTERED", reasons, next: `${rules.minEvents - r.samples} more out-of-sample events`, numbers,
      gates: [gate("events", "out-of-sample events", r.samples, rules.minEvents, "events")] };
  }
  if (!(r.meanR > 0 && r.stable)) {
    return { stage: "REGISTERED", reasons: [`mean R ${r.meanR}${r.stable ? "" : ", halves disagree"}`], next: "mean R > 0 with both halves agreeing", numbers,
      gates: [gate("mean_r", "mean R > 0", r.meanR, 0, "R", r.meanR > 0), gate("halves", "both halves agreeing", null, null, null, !!r.stable)] };
  }
  const trailing = side !== "BOTH" ? [] : ["LONG", "SHORT"].filter((sd) => {
    const b = oos?.random?.bySide?.[sd];
    return b && Number(b.n) >= rules.sideMinEvents && !(pct(b) != null && pct(b) >= rules.sidePct);
  });
  const mainOk = pct(rnd) != null && pct(rnd) >= rules.edgePct && !trailing.length;
  const holdOk = reg.holdout && hr.samples >= rules.holdoutMinEvents && hr.meanR > 0 && pct(hRnd) != null && pct(hRnd) >= rules.holdoutPct;
  if (!mainOk || !holdOk) {
    const need = [];
    const gates = [];
    if (!(pct(rnd) != null && pct(rnd) >= rules.edgePct)) {
      need.push(`beat ${rules.edgePct}% of random ${sideWord(side)} (now ${pct(rnd) ?? "—"}%)`);
      gates.push(gate("random", `beats random ${sideWord(side)}`, pct(rnd), rules.edgePct, "%"));
    }
    for (const sd of trailing) {
      need.push(`${sd.toLowerCase()}s beat ≥ ${rules.sidePct}% of random ${sd.toLowerCase()}s (now ${pct(oos.random.bySide[sd]) ?? "—"}%)`);
      gates.push(gate(`random_${sd.toLowerCase()}`, `${sd.toLowerCase()}s vs random ${sd.toLowerCase()}s`, pct(oos.random.bySide[sd]), rules.sidePct, "%"));
    }
    if (!reg.holdout) { need.push("a holdout line"); gates.push(gate("holdout_line", "a holdout line", null, null, null)); }
    else if (hr.samples < rules.holdoutMinEvents) {
      need.push(`${rules.holdoutMinEvents - hr.samples} more holdout events`);
      gates.push(gate("holdout_events", "holdout events", hr.samples, rules.holdoutMinEvents, "events"));
    } else if (!holdOk) {
      need.push(`holdout mean R > 0 and ≥ ${rules.holdoutPct}% vs random (now ${hr.meanR}R, ${pct(hRnd) ?? "—"}%)`);
      gates.push(gate("holdout_r", "holdout mean R > 0", hr.meanR, 0, "R", hr.meanR > 0));
      gates.push(gate("holdout_random", "holdout vs random", pct(hRnd), rules.holdoutPct, "%", pct(hRnd) != null && pct(hRnd) >= rules.holdoutPct));
    }
    return { stage: "LEAD", reasons, next: need.join(" · "), gates, numbers };
  }
  const exitOk = reg.gradedExit && ex && ex.samples >= rules.exitMinTrades && ex.netBps > 0;
  if (!exitOk) {
    const next = !reg.gradedExit ? "a graded-exit line" : !ex || ex.samples < rules.exitMinTrades ? `${rules.exitMinTrades - (ex?.samples || 0)} more graded-exit trades` : `graded exit net > 0 (now ${ex.netBps} bps)`;
    const gates = [!reg.gradedExit ? gate("exit_line", "a graded-exit line", null, null, null)
      : !ex || ex.samples < rules.exitMinTrades ? gate("exit_trades", "graded-exit trades", ex?.samples || 0, rules.exitMinTrades, "events")
      : gate("exit_net", "graded exit net", ex.netBps, 0, "bps")];
    return { stage: "EDGE", reasons, next, gates, numbers };
  }
  if (!reg.paperWallet) return { stage: "TRADEABLE", reasons, next: "a paper wallet (borst sets it up)", gates: [gate("paper_wallet", "a paper wallet", null, null, null)], numbers };
  return { stage: "PAPER", reasons, next: "its own paper record + parity CLEAN; live money is a separate review", gates: [gate("paper_record", "its own paper record + parity clean", null, null, null)], numbers };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Each served read re-run on its own published out-of-sample rows. */
export function checkStages(sc, only = null) {
  const out = [];
  const reads = Array.isArray(sc?.pipeline?.reads) ? sc.pipeline.reads : null;
  if (!reads) return [{ ok: false, read: null, text: "the board serves no reads (pipeline.reads missing)" }];
  const axes = new Map((sc.axes || []).map((a) => [a?.name, a]));
  const hold = new Map((sc.holdout?.axes || []).map((a) => [a?.name, a]));
  for (const served of reads) {
    if (only && served.axis !== only) continue;
    const reg = { side: served.side, paperWallet: served.paperWallet || null, holdout: served.holdout ?? REGISTRATION.holdout, gradedExit: served.gradedExit ?? REGISTRATION.gradedExit };
    const again = stageOf(reg, axes.get(served.axis)?.oos || null, hold.get(served.axis)?.oos || null, sc.pipeline.rules || BARS);
    const diffs = [];
    if (again.stage !== served.stage) diffs.push(`stage: served ${NAME[served.stage] || served.stage}, re-run ${NAME[again.stage]}`);
    if (!same(again.failing, served.failing)) diffs.push(`failing label: served ${served.failing ? served.failing.join("; ") : "none"}, re-run ${again.failing ? again.failing.join("; ") : "none"}`);
    if ((again.next ?? null) !== (served.next ?? null)) diffs.push(`what it needs: served "${served.next}", re-run "${again.next}"`);
    if (!same(again.gates, served.gates)) diffs.push("its gates differ from the re-run");
    if (!same(again.numbers, served.numbers)) diffs.push("its numbers differ from its own out-of-sample rows");
    if (served.failing && rank(served.stage) > RANK.LEAD) diffs.push(`a failing read served above Lead (${NAME[served.stage]})`);
    const label = served.failing ? " · failing" : "";
    out.push(diffs.length ? { ok: false, read: served.axis, text: `${served.axis}: ${diffs.join("; ")}` }
      : { ok: true, read: served.axis, text: `${served.axis}: ${NAME[served.stage]}${label} (re-run on ${again.numbers.events} out-of-sample events, ${again.numbers.holdoutEvents} on fresh coins: the same)` });
  }
  if (only && !out.length) out.push({ ok: false, read: only, text: `no registered read named "${only}" on the board` });
  return out;
}

// ── 3. Locks and the failing label against the public timeline ────────────────────────────────────────────────────
/** The JSON inside a generated module's `Object.freeze(…)`. The module is parsed, never run. */
export function frozenJson(text) {
  const s = String(text), a = s.indexOf("Object.freeze("), b = s.lastIndexOf(");");
  if (a < 0 || b < a) throw new Error("not a generated module");
  return JSON.parse(s.slice(a + "Object.freeze(".length, b));
}

// One daily read can record several events at one time: the stage it read comes first, then what that stage means.
const KIND_ORDER = Object.freeze({ first: 0, stage: 1, failing: 2, failing_off: 2, lock: 3, lock_reset: 4, lock_pass: 5, unlock: 6 });
const byTime = (x, y) => (Date.parse(x.at) - Date.parse(y.at)) || ((KIND_ORDER[x.kind] ?? 9) - (KIND_ORDER[y.kind] ?? 9));

/**
 * Replays the timeline's record and checks the lock rule on every lock event; then compares the locks still open with
 * the locks file, and each read's label now with the board.
 * @returns {{ ok: boolean|null, read: string|null, text: string }[]}  ok null = information, not a check
 */
export function checkLocks(history, locks, sc, only = null, now = Date.now()) {
  const out = [];
  const stage = {}; const open = {}; const lastFailing = {};
  const fail = (read, text) => out.push({ ok: false, read, text: `${read}: ${text}` });
  const pass = (read, text) => out.push({ ok: true, read, text: `${read}: ${text}` });
  const events = [...(history || [])].sort(byTime);
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    const r = e.read;
    if (e.kind === "first") { stage[r] = e.to; continue; }
    if (e.kind === "failing" || e.kind === "failing_off") { lastFailing[r] = e; continue; }
    if (e.kind === "stage") {
      const fell = rank(e.from) != null && rank(e.to) != null && rank(e.to) < rank(e.from);
      stage[r] = e.to;
      if (fell && Date.parse(e.at) >= Date.parse(LOCK_RULE_FROM)) {
        const lock = events.find((x) => x.read === r && x.kind === "lock" && x.at === e.at);
        const lost = open[r] && rank(open[r].lostStage) > rank(e.from) ? open[r].lostStage : e.from;
        if (!lock) { if (!only || only === r) fail(r, `fell ${NAME[e.from]} → ${NAME[e.to]} on ${e.at.slice(0, 10)} with no lock recorded`); }
        else if (lock.from !== lost || (lock.events ?? null) !== (e.events ?? null)) { if (!only || only === r) fail(r, `the lock on ${e.at.slice(0, 10)} records lost ${lock.from} at ${lock.events} events; the fall says ${lost} at ${e.events}`); }
        else if (!only || only === r) pass(r, `fell ${NAME[e.from]} → ${NAME[e.to]} on ${e.at.slice(0, 10)} at ${e.events} events: lock opened (lost ${NAME[lost]})`);
      }
      continue;
    }
    if (e.kind === "lock") {
      const prior = events.some((x) => x.read === r && x.kind === "stage" && x.at === e.at && rank(x.to) < rank(x.from));
      if (!prior && (!only || only === r)) fail(r, `a lock on ${e.at.slice(0, 10)} with no fall to a lower stage recorded that day`);
      open[r] = { lostStage: e.from, demotedAt: e.at, eventsAtDemotion: e.events ?? 0, cleanPasses: 0, lastPassAt: null };
      continue;
    }
    if (e.kind === "lock_pass" || e.kind === "lock_reset" || e.kind === "unlock") {
      const l = open[r];
      const mine = !only || only === r;
      if (!l) { if (mine) fail(r, `${e.kind} on ${e.at.slice(0, 10)} with no open lock`); continue; }
      const atLost = rank(stage[r]) != null && rank(stage[r]) >= rank(l.lostStage);
      const spaced = !l.cleanPasses || Date.parse(e.at) - Date.parse(l.lastPassAt) >= LOCK.minDaysApart * DAY;
      if (e.kind === "lock_reset") { l.cleanPasses = e.passes || 0; l.lastPassAt = null; continue; }
      if (e.kind === "lock_pass") {
        if (mine) {
          if (e.passes !== l.cleanPasses + 1) fail(r, `clean read ${e.passes} on ${e.at.slice(0, 10)} after ${l.cleanPasses}: a count skipped`);
          else if (!atLost) fail(r, `a clean read counted on ${e.at.slice(0, 10)} while served ${NAME[stage[r]] || stage[r]}, below the lost ${NAME[l.lostStage]}`);
          else if (!spaced) fail(r, `a clean read counted on ${e.at.slice(0, 10)}, under ${LOCK.minDaysApart} days after the last (${String(l.lastPassAt).slice(0, 10)})`);
          else pass(r, `clean daily read ${e.passes} of ${LOCK.passes} on ${e.at.slice(0, 10)} at ${NAME[stage[r]]}${l.cleanPasses ? `, ${((Date.parse(e.at) - Date.parse(l.lastPassAt)) / DAY).toFixed(1)} days after the last` : ""}`);
        }
        l.cleanPasses = e.passes; l.lastPassAt = e.at;
        continue;
      }
      // unlock: the clearing read may itself be the last clean read (the record then shows the unlock, not that pass)
      if (mine) {
        const passesThen = l.cleanPasses + (atLost && spaced && l.cleanPasses < LOCK.passes ? 1 : 0);
        const enough = e.events == null ? null : e.events >= (l.eventsAtDemotion || 0) + LOCK.newEvents;
        if (!atLost) fail(r, `cleared on ${e.at.slice(0, 10)} while served ${NAME[stage[r]] || stage[r]}, below the lost ${NAME[l.lostStage]}`);
        else if (passesThen < LOCK.passes) fail(r, `cleared on ${e.at.slice(0, 10)} after ${passesThen} clean reads, needs ${LOCK.passes} at least ${LOCK.minDaysApart} days apart`);
        else if (enough === false) fail(r, `cleared on ${e.at.slice(0, 10)} at ${e.events} events, needs ${(l.eventsAtDemotion || 0) + LOCK.newEvents} (${LOCK.newEvents} after the ${l.eventsAtDemotion} at the fall)`);
        else pass(r, `lock cleared on ${e.at.slice(0, 10)} after ${passesThen} clean reads${e.events != null ? ` and ${e.events - (l.eventsAtDemotion || 0)} new events` : " (event count not recorded on this older entry)"}`);
      }
      delete open[r];
    }
  }
  // The locks still open in the record = the locks file the board, the badge and plan signing read.
  const names = [...new Set([...Object.keys(open), ...Object.keys(locks || {})])].filter((r) => !only || r === only).sort();
  for (const r of names) {
    const a = open[r], b = locks?.[r];
    const keys = ["lostStage", "demotedAt", "eventsAtDemotion", "cleanPasses", "lastPassAt"];
    if (!a || !b || keys.some((k) => (a[k] ?? null) !== (b[k] ?? null))) fail(r, `the timeline's open lock ${a ? JSON.stringify(a) : "none"} ≠ the locks file ${b ? JSON.stringify(b) : "none"}`);
    else pass(r, `locked since ${a.demotedAt.slice(0, 10)} (lost ${NAME[a.lostStage]}): the timeline and the locks file agree`);
  }
  // Where each open lock stands on today's numbers: information, not a check (it clears only on a daily watcher read).
  const served = new Map((sc?.pipeline?.reads || []).map((x) => [x.axis, x]));
  for (const r of names) {
    const l = locks?.[r], s = served.get(r);
    if (!l || !s) continue;
    const need = (l.eventsAtDemotion || 0) + LOCK.newEvents;
    const nextAt = l.lastPassAt ? new Date(Date.parse(l.lastPassAt) + LOCK.minDaysApart * DAY).toISOString().slice(0, 16) + "Z" : null;
    out.push({ ok: null, read: r, text: `${r}: today served ${NAME[s.stage]} at ${s.numbers?.events ?? "?"} events (${need} needed to clear); ${l.cleanPasses} of ${LOCK.passes} clean daily reads${nextAt ? `, the next can count from ${nextAt}` : ""}` });
  }
  // The label now vs the record's last entry (the board re-checks it every build; the watcher records it once a day).
  for (const s of served.values()) {
    if (only && s.axis !== only) continue;
    const recorded = lastFailing[s.axis]?.kind === "failing";
    const now = Array.isArray(s.failing) && s.failing.length > 0;
    if (recorded !== now) out.push({ ok: null, read: s.axis, text: `${s.axis}: the board says ${now ? "failing" : "not failing"} now; the timeline's last daily record says ${recorded ? "failing" : "not failing"} (it changed since that read)` });
  }
  void now;
  return out;
}

// ── 4. CLEARED against the public timeline and the recorded verdicts ────────────────────────────────────────────
/** A recorded verdict that earns the badge: PASS on 30 trades, its random check BEAT at ≥ 90% of ≥ 250 usable replays. */
export function verdictClears(j) {
  const rc = j?.randomCheck || null;
  return j?.recorded === true && j.verdict === "PASS" && Number(j.target ?? CLEAR.trades) === CLEAR.trades && rc?.verdict === "BEAT"
    && Number.isFinite(rc.pctBeaten) && rc.pctBeaten >= CLEAR.beatPct && Number(rc.usable) >= CLEAR.minUsable;
}
const CLEAR_ORDER = Object.freeze({ ...KIND_ORDER, cleared: 7, cleared_off: 7 });
const byTimeC = (x, y) => (Date.parse(x.at) - Date.parse(y.at)) || ((CLEAR_ORDER[x.kind] ?? 9) - (CLEAR_ORDER[y.kind] ?? 9));

/**
 * Replays the record's CLEARED entries against what the same record says about that day, and against each read's
 * recorded verdict. `judgments` = { read: GET /signals/paper-judge/:read reply | null (no judgment) }; a missing key = unread.
 * @returns {{ ok: boolean|null, read: string|null, text: string }[]}
 */
export function checkCleared(history, locks, judgments, sc, only = null) {
  const out = [];
  const mine = (r) => !only || only === r;
  const fail = (r, t) => { if (mine(r)) out.push({ ok: false, read: r, text: `${r}: ${t}` }); };
  const pass = (r, t) => { if (mine(r)) out.push({ ok: true, read: r, text: `${r}: ${t}` }); };
  const stage = {}, locked = {}, failing = {}, cleared = {};
  const broke = (r) => [
    !CLEAR.stages.includes(stage[r]) && `served ${NAME[stage[r]] || stage[r] || "nothing recorded"}`,
    locked[r] && "a promotion lock", failing[r] && "the failing label",
  ].filter(Boolean);
  const events = [...(history || [])].sort(byTimeC);
  for (let i = 0; i < events.length; i++) {
    const e = events[i], r = e.read;
    if (e.kind === "first" || e.kind === "stage") stage[r] = e.to;
    else if (e.kind === "lock") locked[r] = true;
    else if (e.kind === "unlock") locked[r] = false;
    else if (e.kind === "failing") failing[r] = true;
    else if (e.kind === "failing_off") failing[r] = false;
    else if (e.kind === "cleared") {
      const day = e.at.slice(0, 10), j = judgments?.[r];
      const b = broke(r);
      if (cleared[r]) fail(r, `cleared on ${day} while already cleared`);
      else if (b.length) fail(r, `cleared on ${day} while the record shows ${b.join(", ")}`);
      else if (j === undefined) fail(r, `cleared on ${day}; its recorded verdict couldn't be read to check it`);
      else if (!verdictClears(j)) fail(r, `cleared on ${day}, but its recorded verdict is ${j ? `${j.verdict}${j.randomCheck ? `, random check ${j.randomCheck.verdict} ${j.randomCheck.pctBeaten ?? "—"}%` : ", no random check"}` : "missing"}`);
      else if (j.judgedAt && Date.parse(j.judgedAt) > Date.parse(e.at)) fail(r, `cleared on ${day}, before its verdict was recorded (${String(j.judgedAt).slice(0, 10)})`);
      else pass(r, `cleared on ${day}: served ${NAME[stage[r]]}, no lock, no failing label; PASS on ${CLEAR.trades} trades beat ${j.randomCheck.pctBeaten}% of ${CLEAR.runs} random entries`);
      cleared[r] = true;
      continue;
    } else if (e.kind === "cleared_off") {
      const day = e.at.slice(0, 10), b = broke(r);
      if (!cleared[r]) fail(r, `"no longer cleared" on ${day} with no CLEARED before it`);
      else if (!b.length) fail(r, `"no longer cleared" on ${day}, but the record shows nothing that broke that day`);
      else pass(r, `no longer cleared on ${day}: ${b.join(", ")}`);
      cleared[r] = false;
      continue;
    } else continue;
    // a stage / lock / label entry: a cleared read that it breaks must lose CLEARED the same day
    if (cleared[r] && broke(r).length && !events.some((x) => x.read === r && x.kind === "cleared_off" && x.at === e.at)) {
      fail(r, `${broke(r).join(", ")} on ${e.at.slice(0, 10)} while cleared, with no "no longer cleared" that day`);
    }
  }
  const any = Object.keys(cleared).filter(mine);
  if (!any.length) out.push({ ok: null, read: only, text: `no read has been recorded CLEARED${only ? ` (${only})` : ""}: nothing to replay` });
  // Today, as the board would compute it, beside the record (information: the watcher records once a day).
  for (const s of sc?.pipeline?.reads || []) {
    if (!mine(s.axis)) continue;
    const j = judgments?.[s.axis];
    const now = CLEAR.stages.includes(s.stage) && !(Array.isArray(s.failing) && s.failing.length) && !Object.prototype.hasOwnProperty.call(locks || {}, s.axis) && verdictClears(j);
    const unread = CLEAR.stages.includes(s.stage) && j === undefined;
    if (unread) out.push({ ok: null, read: s.axis, text: `${s.axis}: served ${NAME[s.stage]}; its recorded verdict couldn't be read, so today's badge isn't checked` });
    else if (!!cleared[s.axis] !== now) out.push({ ok: null, read: s.axis, text: `${s.axis}: the board would show ${now ? "CLEARED" : "not cleared"} now; the timeline's last daily record says ${cleared[s.axis] ? "CLEARED" : "not cleared"} (it changed since that read)` });
  }
  return out;
}

// ── The run ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `fetchText(url)` is injected (tests pass fixtures; the CLI passes fetch). Only allowedUrl() addresses are asked. */
export async function verifyPipeline({ only = null, fetchText }) {
  const get = async (u) => { if (!allowedUrl(u)) throw new Error(`refused to fetch ${u}`); return fetchText(u); };
  const lines = [], problems = [];
  const mark = (c) => (c.ok === true ? "✓" : c.ok === false ? "✕" : "·");
  const show = (title, checks) => {
    lines.push(title);
    for (const c of checks) { lines.push(`  ${mark(c)} ${c.text}`); if (c.ok === false) problems.push(c.text); }
  };
  lines.push("Nexus · verify the rules were applied to the published numbers");
  const [scText, page, hist, lockText] = await Promise.all([
    get(`${API}/intel/axis-backtest`), get(REPO_RAW + FREEZE_PAGE), get(REPO_RAW + HISTORY_FILE), get(REPO_RAW + LOCKS_FILE),
  ]);
  const sc = JSON.parse(scText);
  lines.push(`Board built ${sc.asOf || "(no date)"}${sc.stale ? " · served stale" : ""}.`);
  show("1. The frozen bars", checkBars(page, sc?.pipeline?.rules));
  show(`2. Each stage, re-run on its published out-of-sample numbers${only ? ` (${only})` : ""}`, checkStages(sc, only));
  const history = frozenJson(hist), locks = frozenJson(lockText);
  show("3. Locks and failing labels against the public timeline", checkLocks(history, locks, sc, only));
  // The verdicts CLEARED needs: each read recorded cleared + each read served Tradeable / Paper. 404 = no judgment.
  const jAxes = [...new Set([...history.filter((e) => e.kind === "cleared").map((e) => e.read),
    ...(sc?.pipeline?.reads || []).filter((x) => CLEAR.stages.includes(x.stage)).map((x) => x.axis)])].filter((r) => !only || r === only).sort();
  const judgments = {};
  await Promise.all(jAxes.map(async (a) => {
    try { judgments[a] = JSON.parse(await get(`${API}/signals/paper-judge/${encodeURIComponent(a)}`)); }
    catch (e) { if (/^404 /.test(String(e?.message))) judgments[a] = null; }
  }));
  show("4. CLEARED against the public timeline and the recorded paper verdicts", checkCleared(history, locks, judgments, sc, only));
  lines.push("Not checked here: the events behind the numbers. They come from our own hourly recordings, which are not published");
  lines.push("as history, so this checks that the published numbers went through the frozen bars, not that the numbers are right.");
  lines.push(problems.length ? `${problems.length} disagreement(s). Each ✕ line names one.` : "Nothing disagrees.");
  return { ok: problems.length === 0, lines, problems };
}

// CLI: node pipeline.mjs [read]
const isMain = typeof process !== "undefined" && process.argv?.[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const only = process.argv.slice(2).find((a) => !a.startsWith("--")) || null;
  const fetchText = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.text(); };
  verifyPipeline({ only, fetchText })
    .then((res) => { console.log(res.lines.join("\n")); process.exit(res.ok ? 0 : 1); })
    .catch((e) => { console.error(`couldn't finish: ${e?.message || e}`); process.exit(2); });
}
