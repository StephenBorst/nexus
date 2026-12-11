// strategyShelf: every row loads on paper at its exact rule, whatever its stage (borst 2026-11-22); grades stay shown.
// The main action reads "Clone to Paper" (borst 2026-12-02): copy only, the config each row loads is unchanged.
// Run: node --test app/lib/strategyShelf.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shelfRows, etaAtPace, countNeeded, shelfConfig, shelfButtonLabel, BASIS_CVD_GRADED_PAPER, shelfWinRate, WIN_RATE_MIN_TRADES, WIN_RATE_WHY, SIGNALS_FIRED_CAP, SIGNALS_FIRED_WHY } from "./strategyShelf.mjs";
import { readPaperConfig, housePaperConfig, HOUSE_PAPER_IDS } from "./housePaper.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { gradedExitRefusal } from "./gradedExit.mjs";
import { BRAIN_READS, registeredReadRefusal } from "../../workers/nexus-lab-api/registeredReadLive.mjs";

const NOW = Date.parse("2026-10-26T00:00:00Z"); // 9 days after the Oct 17 registrations
const reg = (axis, stage, next, numbers = {}) => ({ axis, stage, next, registeredAt: "2026-10-17T00:00:00Z", numbers: { events: 10, ...numbers } });
const ex = (o = {}) => ({ name: "basis_x_cvd", label: "Basis extreme × CVD divergence", verdict: "PREDICTIVE", exitGraded: { oos: { samples: 4, netBps: 44.9 } }, random: { bySide: { LONG: { pctBeaten: 96, verdict: "BEATS_RANDOM" } } }, ...o });
const sc = (reads, axes = [ex()]) => ({ pipeline: { reads, rules: { killEvents: 100 } }, axes });

test("pace + count parsing", () => {
  assert.equal(etaAtPace(9, 9, NOW - 9 * 86400000, NOW), NOW + 9 * 86400000);
  assert.equal(etaAtPace(0, 5, NOW - 9 * 86400000, NOW), null);
  assert.equal(etaAtPace(5, 5, NOW - 3600000, NOW), null, "under a day of data: no date");
  assert.deepEqual(countNeeded("20 more out-of-sample events"), { more: 20, counter: "events" });
  assert.deepEqual(countNeeded("beat 95% of random entries (now 70%) · 21 more holdout events"), { more: 21, counter: "holdoutEvents" });
  assert.deepEqual(countNeeded("26 more graded-exit trades"), { more: 26, counter: "exitTrades" });
  assert.equal(countNeeded("mean R > 0 with both halves agreeing"), null);
});

test("every stage clones to paper; in /proof's order (furthest stage first)", () => {
  const rows = shelfRows(sc([
    reg("rsi_reset_deep", "REGISTERED", "20 more out-of-sample events"),
    reg("session_fade", "LEAD", "21 more holdout events", { holdoutEvents: 9 }),
    reg("spot_absorb", "EDGE", "26 more graded-exit trades", { exitTrades: 4 }),
    reg("btc_lead_lag", "TRADEABLE", "a paper wallet (borst sets it up)"),
    reg("level_reclaim", "PAPER", ""),
    { ...reg("session_momentum", "REGISTERED", "mean R > 0 with both halves agreeing", { events: 140 }), failing: ["main card: 140 events, mean R −0.1"] },
  ]), NOW);
  for (const r of rows) {
    assert.equal(r.canLoad, true, r.id);
    assert.equal(shelfButtonLabel(r), "Clone to Paper");
    const c = shelfConfig(r);
    assert.equal(c.mode, "PAPER", r.id);
    assert.equal(c.invertSignal, false, r.id);
    assert.equal(gradedExitRefusal(c, true), null, `${r.id}: the graded exit, nothing on top`);
    assert.notEqual(gradedExitRefusal({ ...c, mode: "AUTONOMOUS" }, false), null, `${r.id}: never live by an edit`);
    assert.match(r.reason, /on paper/);
  }
  assert.deepEqual(rows.map((r) => r.id).slice(0, 5), ["level_reclaim", "btc_lead_lag", "spot_absorb", "session_fade", "rsi_reset_deep"]);
  assert.match(rows.find((r) => r.id === "rsi_reset_deep").eta, /^~Nov 13 at today's pace$/); // 10 in 9d → 20 more ≈ 18d
  assert.equal(rows.find((r) => r.id === "session_momentum").stageWord, "Still testing · failing", "a labelled read loads, labelled");
  assert.equal(rows.find((r) => r.id === "rsi_reset_deep").stageWord, "Still testing");
});

test("a read loads at its exact rule: the house run's config, which the brain runs on paper only", () => {
  for (const { axis } of REGISTERED_READS) {
    assert.ok(BRAIN_READS.includes(axis), `${axis}: the brain runs every registered read`);
    const c = shelfConfig({ kind: "read", id: axis });
    assert.deepEqual(c, { ...readPaperConfig(axis), mode: "PAPER", invertSignal: false });
    assert.equal(c.signalMode, "REGISTERED_READ");
    assert.equal(c.read, axis);
    assert.equal(registeredReadRefusal(c), null);
    assert.match(registeredReadRefusal({ ...c, mode: "AUTONOMOUS" }), /paper only/);
    if (HOUSE_PAPER_IDS[axis]) assert.deepEqual(readPaperConfig(axis), housePaperConfig(axis), "a user's run = the house run's config");
  }
  assert.equal(shelfConfig({ kind: "read", id: "not_a_read" }), null, "an unknown axis loads nothing");
});

test("the Basis × CVD rows load the basis fade with CVD confirm on the graded exit", () => {
  const rows = shelfRows(sc([]), NOW).filter((r) => r.kind !== "read");
  assert.equal(rows.length, 2);
  for (const r of rows) {
    const c = shelfConfig(r);
    assert.equal(c.signalMode, "BASIS_FADE");
    assert.equal(c.basisConfirm, "CVD");
    assert.equal(c.exitContract, "R_CONTRACT");
    assert.deepEqual(c.symbols, [...BASIS_CVD_GRADED_PAPER.symbols]);
    assert.equal(r.canLoad, true);
  }
});

test("each read row carries its new-data trade count, and nothing about random (2026-12-04)", () => {
  const [a] = shelfRows(sc([reg("session_fade", "LEAD", "", { events: 40, beatsRandomPct: 61 })], []), NOW);
  assert.deepEqual(a.grade, { events: 40, line: "40 new-data trades." });
  const [b] = shelfRows(sc([reg("session_fade", "REGISTERED", "", { events: 1 })], []), NOW);
  assert.equal(b.grade.line, "1 new-data trade.");
});

test("the card leads with the paper run's win rate: wins ÷ closed, over the trades the N of 30 line counts (borst 2026-12-04)", () => {
  const w = shelfWinRate({ count: 10, wins: 4, target: 30, open: true });
  assert.deepEqual([w.big, w.cap, w.pct, w.closed], ["40%", "WIN RATE", 40, 10]);
  assert.equal(w.line, "40% win rate · 4 of 10 closed paper trades in profit. About 40% breaks even.");
  assert.equal(shelfWinRate({ count: 12, wins: 7 }).big, "58%", "rounded");
  assert.equal(shelfWinRate({ count: 30, wins: 0 }).big, "0%", "zero wins is a number, not unread");
  // under 5 closed: no percent
  assert.equal(WIN_RATE_MIN_TRADES, 5);
  for (const n of [0, 1, 4]) {
    const t = shelfWinRate({ count: n, wins: n });
    assert.equal(t.pct, null);
    assert.equal(t.big, "Too few");
    assert.equal(t.line, `Too few to grade yet · ${n} of 30 paper trades closed.`);
    assert.doesNotMatch(`${t.big} ${t.line}`, /%/);
  }
  assert.equal(shelfWinRate({ count: 5, wins: 2 }).big, "40%", "5 closed = graded");
  // unread / missing never reads as 0%
  assert.equal(shelfWinRate(null).line, "No paper run yet.");
  assert.equal(shelfWinRate({ unread: true }).line, "Paper record unread right now.");
  assert.equal(shelfWinRate({ count: 10 }).big, "—", "no wins served (an old cached copy) = unread");
  assert.equal(shelfWinRate({ count: 10, wins: 11 }).big, "—", "more wins than trades = unread, never >100%");
});

test("no card face mentions random: the comparison is the CLEARED gate's, in the read block (borst 2026-12-04)", () => {
  const faces = [null, { unread: true }, { count: 2, wins: 1 }, { count: 10, wins: 4 }, { count: 10 }].map(shelfWinRate);
  for (const f of faces) assert.doesNotMatch(`${f.big} ${f.cap} ${f.line}`, /random/i);
  assert.doesNotMatch(WIN_RATE_WHY, /random/i);
  const rows = shelfRows(sc([reg("session_fade", "LEAD", "", { events: 40, beatsRandomPct: 96 })]), NOW);
  for (const r of rows) assert.doesNotMatch(JSON.stringify(r.grade ?? {}), /random/i);
  const ui = readFileSync(new URL("../pages/lab/StrategyShelf.tsx", import.meta.url), "utf8");
  const code = ui.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /random/i, "no random word, tile or chip on the card");
  assert.doesNotMatch(code, /WordChip|BEAT RANDOM|beatsRandom|WHY\.beat/);
  assert.match(code, /const run = runs === null \? \{ unread: true \} : runs\[r\.id\];/, "unread counts = an unread row, never \"no paper run\" (Spine S3)");
  assert.match(code, /shelfWinRate\(run\)/, "the headline reads the same paper-counts row as the N of 30 line");
  assert.match(code, /paperCountLine\(run\)/);
  assert.match(code, /key: "win"[^\n]*\n\s*\{ key: "n", big: r\.grade\.events, cap: SIGNALS_FIRED_CAP/, "win rate first, then the signal count");
  assert.doesNotMatch(code, /NEW TRADES/, "renamed SIGNALS FIRED (2026-12-04): not a second trade count");
});

test("only the served label says failing; a read past its count says what it needs; the labelled one sorts last, as on /proof", () => {
  const lab = { ...reg("l", "REGISTERED", "mean R > 0 with both halves agreeing", { events: 118 }), failing: ["main card: 118 events, mean R 0"] };
  const rows = shelfRows(sc([reg("f", "REGISTERED", "mean R > 0 with both halves agreeing", { events: 40 }), lab, reg("a", "REGISTERED", "5 more out-of-sample events")], []), NOW);
  const f = rows.find((x) => x.id === "f");
  assert.equal(f.stageWord, "Still testing");
  assert.equal(f.failing, false);
  assert.equal(f.need, "mean R > 0 with both halves agreeing");
  assert.doesNotMatch(`${f.stageWord} ${f.need} ${f.eta ?? ""}`, /fail/i, "no label, no \"failing\"");
  const l = rows.find((x) => x.id === "l");
  assert.equal(l.stageWord, "Still testing · failing");
  assert.equal(l.failing, true);
  assert.doesNotMatch(l.need, /Retired/);
  const reads = rows.filter((x) => x.kind === "read");
  assert.deepEqual(reads.map((x) => x.id), ["f", "a", "l"], "the board's order: events, then the labelled read last");
  assert.equal(rows.at(-1).stage, "RETIRED", "the retired graded exit (its own bar, unchanged) sorts last");
});

test("the retired graded exit stays Retired even if the read grades PREDICTIVE again", () => {
  for (const verdict of ["PREDICTIVE", "PROMISING"]) {
    const row = shelfRows(sc([], [ex({ verdict })]), NOW).find((r) => r.kind === "exit");
    assert.equal(row.stage, "RETIRED");
    assert.equal(row.stageWord, "Retired");
    assert.equal(row.canLoad, true, "retired still loads on paper (2026-11-22)");
    assert.match(row.note, /^Retired Oct 26, 2026: the read fell to PROMISING, below PREDICTIVE\./);
  }
});

test("unreadable scorecard → empty shelf, never invented rows", () => {
  assert.deepEqual(shelfRows(null), []);
  assert.deepEqual(shelfRows({ axes: [] }), []);
});

test("names come from the scoreboard's labels", () => {
  const [r] = shelfRows(sc([reg("rsi_reset_deep", "REGISTERED", "20 more out-of-sample events")], [{ name: "rsi_reset_deep", label: "RSI reset <45 (uptrend)" }]), NOW);
  assert.equal(r.name, "RSI reset <45 (uptrend)");
});

test("the copy never calls a shelf row an edge or proven before it is", () => {
  const src = readFileSync(new URL("./strategyShelf.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ""), /\b(proven|validated|guaranteed)\b/i);
});

import { regimeFromMs as rwFrom, regimeLimitMs as rwLimit } from "./regimeWindow.mjs";

const rwSc = ({ trades = 6, net = 10, counts = { UP: 4, DOWN: 1, FLAT: 2 } } = {}) => ({
  pipeline: { reads: [], rules: { killEvents: 100 } },
  axes: [{ name: "basis_x_cvd", verdict: "PROMISING", regimeWindow: { exitGraded: { samples: trades, netBps: net }, r: { samples: 40, meanR: 0.2, stable: true }, random: { bySide: { LONG: { pctBeaten: 96 } } } } }],
  holdout: { axes: [{ name: "basis_x_cvd", regimeWindow: { r: { samples: 30, meanR: 0.1 }, random: { bySide: { LONG: { pctBeaten: 85 } } } } }] },
  regimeWindow: { regime: { counts, missing: 0 } },
});
const rwRow = (sc, now) => shelfRows(sc, now).find((r) => r.kind === "test");

test("regime window row: counts from its date, then trades + regime days; loads on paper like the graded exit", () => {
  const pre = rwRow(rwSc({ trades: 0 }), rwFrom() - 3600e3);
  assert.equal(pre.stageWord, "Still testing");
  assert.equal(pre.note, "Counts from Oct 27.");
  assert.equal(pre.canLoad, true);
  const mid = rwRow(rwSc(), rwFrom() + 12 * 86_400_000);
  assert.match(mid.need, /^24 more counted trades and the regime condition/);
  assert.match(mid.note, /UP 4 · DOWN 1 · FLAT 2 days/);
  assert.match(mid.eta, /^30 trades ~/);
});

test("regime window row: a judgment on today's numbers is shown, final only once recorded; an unread board says so", () => {
  const judged = rwRow(rwSc({ trades: 31, net: -2 }), rwLimit());
  assert.equal(judged.stageWord, "Failed its bar");
  assert.match(judged.note, /Final once recorded/);
  const unread = rwRow({ ...rwSc(), regimeWindow: { regime: { error: "x" } } }, rwFrom() + 86_400_000);
  assert.match(unread.note, /couldn't be read/);
  assert.equal(unread.canLoad, true, "an unread board doesn't block the paper load: the rule is the same");
});

test("the shelf copy: Clone to Paper, on paper, stage beside it, no old gate words (2026-11-22, 2026-12-02)", () => {
  assert.equal(shelfButtonLabel(null), "Can’t clone");
  const src = readFileSync(new URL("./strategyShelf.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /Loads only at Paper|loads once the strategy itself reaches Paper|never loads/);
  const ui = readFileSync(new URL("../pages/lab/StrategyShelf.tsx", import.meta.url), "utf8");
  assert.match(ui, /every strategy loads on paper/);
  assert.match(ui, /CLEARED/, "the one thing still gated is named");
  const agent = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
  assert.match(agent, /hasPosition && config\.mode !== "PAPER"/, "never loaded over a live position");
  assert.match(agent, /mode: "PAPER", invertSignal: false \} as AgentConfig;/, "Load forces paper, as registered");
  // One tap (2026-12-04): Clone loads AND starts on paper, one signature; never over an open position, never live/inverted.
  assert.match(agent, /void startPaper\(merged, name, hasPosition\)/);
  assert.match(agent, /if \(cfg\.mode !== "PAPER" \|\| cfg\.invertSignal\) return;/, "startPaper starts paper only, never inverted");
  assert.match(agent, /if \(openPosition\) \{[^]*?wasn’t switched/, "an open trade is never switched under");
  assert.match(agent, /onClick=\{\(\) => activateAgent\(\)\}/, "the Activate button never passes its click event as a config");
});

test("the shelf as cards: the preset look, the rule, the numbers, no mean R alone (visual pass 2026-11-26)", () => {
  const ui = readFileSync(new URL("../pages/lab/StrategyShelf.tsx", import.meta.url), "utf8");
  assert.match(ui, /from "@\/components\/ReadCard"/, "one card language with /proof's lead cards");
  assert.match(ui, /<CardHead title=\{r\.name\} stage=\{stageWord\}/, "the chip: the read block's stage for a read, the row's own word otherwise");
  assert.match(ui, /r\.rule/);
  assert.doesNotMatch(ui, /meanR/, "the shelf prints no mean R, so none stands without random beside it");
  assert.match(ui, /Needs \{r\.need\}/, "what it still needs stays");
  const sc = { axes: [{ name: "level_reclaim", label: "Prior-day high/low swept and reclaimed" }],
    pipeline: { reads: [{ axis: "level_reclaim", stage: "LEAD", registeredAt: "2026-10-17T00:00:00Z", next: "", numbers: { events: 40, beatsRandomPct: 61 } }] } };
  const [row] = shelfRows(sc, Date.parse("2026-11-26T00:00:00Z")).filter((r) => r.id === "level_reclaim");
  assert.equal(row.grade.events, 40);
  assert.match(row.rule, /sweeps the prior day/);
});

test("the count tile is SIGNALS FIRED, said apart from paper trades (borst 2026-12-04)", () => {
  assert.equal(SIGNALS_FIRED_CAP, "SIGNALS FIRED");
  assert.match(SIGNALS_FIRED_WHY, /Not paper trades/);
  assert.doesNotMatch(SIGNALS_FIRED_WHY, /random/i);
});

test("sort + filters (borst 2026-12-11): /proof order by default, Win rate one tap away, Direction + Stage", async () => {
  const { shelfView, shelfDirection, shelfGroup, SHELF_SORTS, DIRECTION_FILTERS, STAGE_FILTERS, SORT_WIN_NOTE, SHELF_EMPTY } = await import("./strategyShelf.mjs");
  const { REGISTERED_READS } = await import("./readPipeline.mjs");
  assert.deepEqual(SHELF_SORTS.map((x) => x.label), ["Proof order", "Win rate"]);
  assert.deepEqual(DIRECTION_FILTERS.map((x) => x.label), ["All", "Long", "Short", "Both"]);
  assert.deepEqual(STAGE_FILTERS.map((x) => x.label), ["All", "Leads", "Still testing"]);
  // Direction is each read's REGISTERED side, one source; every read has one
  for (const r of REGISTERED_READS) assert.equal(shelfDirection({ kind: "read", id: r.axis }), r.side, r.axis);
  assert.equal(shelfDirection({ kind: "read", id: "shelf_breakdown_short" }), "SHORT");
  assert.equal(shelfDirection({ kind: "read", id: "disbelief_squeeze_long" }), "LONG");
  assert.equal(shelfDirection({ kind: "exit", id: "x" }), "LONG", "Basis × CVD is long-only (its signed page)");
  assert.equal(shelfGroup({ kind: "test", stage: "RETIRED" }), null);

  const rows = [
    { id: "btc_lead_lag", kind: "read", group: "lead" },          // Both, Lead
    { id: "shelf_breakdown_short", kind: "read", group: "testing" }, // Short
    { id: "level_reclaim", kind: "read", group: "testing" },       // Both
    { id: "disbelief_squeeze_long", kind: "read", group: "cleared" }, // Long, Cleared
    { id: "oi_coil_break", kind: "read", group: "testing" },
  ];
  const runs = {
    btc_lead_lag: { count: 12, wins: 4 },        // 33%
    shelf_breakdown_short: { count: 3, wins: 3 }, // too few: bottom, never "100%" on top
    level_reclaim: { count: 10, wins: 6 },       // 60%
    disbelief_squeeze_long: { unread: true },    // unread: bottom
    oi_coil_break: { count: 20, wins: 12 },      // 60%, more closed than level_reclaim
  };
  const ids = (v) => v.rows.map((r) => r.id);
  const def = shelfView(rows, runs);
  assert.deepEqual(ids(def), rows.map((r) => r.id), "the default keeps /proof's order exactly");
  assert.equal(def.note, null);
  assert.equal(def.line, "5 strategies");
  const win = shelfView(rows, runs, { sort: "win" });
  assert.deepEqual(ids(win), ["oi_coil_break", "level_reclaim", "btc_lead_lag", "shelf_breakdown_short", "disbelief_squeeze_long"],
    "highest win rate first, ties by more closed trades, under-5 and unread at the bottom in /proof's order");
  assert.equal(win.note, SORT_WIN_NOTE);
  assert.match(SORT_WIN_NOTE, /closed trades shown on each card/);
  assert.match(SORT_WIN_NOTE, /breaks even/);
  assert.deepEqual(ids(shelfView(rows, null, { sort: "win" })), rows.map((r) => r.id), "unread counts = no ranking, /proof's order");
  assert.deepEqual(ids(shelfView(rows, runs, { direction: "SHORT" })), ["shelf_breakdown_short"]);
  assert.deepEqual(ids(shelfView(rows, runs, { direction: "LONG" })), ["disbelief_squeeze_long"]);
  assert.deepEqual(ids(shelfView(rows, runs, { direction: "BOTH" })), ["btc_lead_lag", "level_reclaim", "oi_coil_break"]);
  assert.deepEqual(ids(shelfView(rows, runs, { stage: "leads" })), ["btc_lead_lag", "disbelief_squeeze_long"], "Leads includes a CLEARED read");
  assert.deepEqual(ids(shelfView(rows, runs, { stage: "testing" })), ["shelf_breakdown_short", "level_reclaim", "oi_coil_break"]);
  const none = shelfView(rows, runs, { direction: "SHORT", stage: "leads" });
  assert.equal(none.empty, SHELF_EMPTY);
  assert.equal(none.line, "0 of 5 strategies");
});

test("the Shelf screen: two-line intro + How it works fold, the filter bar, the rows from shelfView", () => {
  const ui = readFileSync(new URL("../pages/lab/StrategyShelf.tsx", import.meta.url), "utf8");
  assert.match(ui, /const \[sort, setSort\] = useState\("board"\)/, "/proof's order by default");
  assert.match(ui, /const \[howOpen, setHowOpen\] = useState\(false\)/, "How it works starts folded");
  assert.match(ui, /How it works \{howOpen \? "▴" : "▾"\}/);
  for (const k of ["SHELF_SORTS", "DIRECTION_FILTERS", "STAGE_FILTERS"]) assert.match(ui, new RegExp(`items=\\{${k}\\}`), k);
  assert.match(ui, /view\.rows\.map\(\(r\) => <ShelfCard/);
  assert.doesNotMatch(ui, /\.sort\(/, "the screen never sorts: shelfView does");
  assert.doesNotMatch(ui, /Intraday|Swing|All markets/, "no Style / Market filter while every strategy shares one exit and one coin list");
});
