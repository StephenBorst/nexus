// /proof's read table (app/lib/readTable.mjs, ReadTable.tsx): the paper bot's whole record from the story, two hand-set
// switches, one plain number from the scoreboard. No stage, no bar, no verdict. Run: node --test app/lib/readTable.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TABLE_TITLE, TABLE_NOTE, COLUMNS, STATUS_FILTERS, DIRECTION_FILTERS, readRows, sortRows, filterRows, countByStatus, emptyLine, heroStats, footerLine, rankGroups, RANK_MIN_TRADES, RANK_KEY } from "./readTable.mjs";

const row = (axis, over = {}) => ({ axis, name: axis, direction: "BOTH", unread: false, rate: "60% won · needed 42%", closed: 40, status: "running", live: false, all: { usd: "+$120", tone: "pos" }, drawdown: { usd: "−$80", tone: "neg" }, days: "33d", sort: { all: 120, dd: -80, win: 18, closed: 40, days: 33 }, ...over });
const STORY = { board: { rows: [
  row("a_long", { direction: "LONG" }),
  row("b_loser", { all: { usd: "−$900", tone: "neg" }, sort: { all: -900, dd: -950, win: -9, closed: 90, days: 60 } }),
  row("c_stopped", { status: "stopped", live: true, direction: "SHORT" }),
  row("d_unread", { unread: true, all: null, drawdown: null, sort: null }),
] } };
const SC = { pipeline: { reads: [{ axis: "a_long", numbers: { beatsRandomPct: 100, bets: { days: 43, pct: 71.6 } } }, { axis: "b_loser", numbers: { beatsRandomPct: 100, bets: { days: 6, pct: null } } }, { axis: "c_stopped", numbers: { beatsRandomPct: 100 } }] } };
const by = (rows, a) => rows.find((r) => r.axis === a);

test("a row is the story's row, untouched, with the scoreboard's one number beside it", () => {
  const rows = readRows(STORY, SC);
  assert.equal(rows.length, 4, "every strategy, losers and unread ones included");
  for (const r of rows) { const s = by(STORY.board.rows, r.axis); for (const k of ["all", "drawdown", "rate", "closed", "days"]) assert.deepEqual(r[k], s[k], `${r.axis} ${k}`); }
  assert.deepEqual([by(rows, "a_long").random, by(rows, "a_long").randomUnder, by(rows, "a_long").randomLine], ["72%", "43 separate bets", "Vs random 72% · 43 separate bets"]);
  assert.match(by(rows, "a_long").notes[0], /^It beat 72% of random tries, counted as 43 separate bets\./);
  assert.deepEqual([by(rows, "b_loser").random, by(rows, "b_loser").randomUnder, by(rows, "b_loser").sort.random], ["Too few", "6 separate bets", null], "no percentage on a handful of bets, and it sorts last");
  assert.deepEqual([by(rows, "c_stopped").random, by(rows, "c_stopped").sort.random, by(rows, "c_stopped").notes], ["—", null, []], "a board from before the count = —, never the old score and never 0%");
  assert.doesNotMatch(JSON.stringify(rows), /100%/, "the old every-signal-is-a-bet score reaches no cell, line or note");
  assert.equal(by(readRows(STORY, null), "a_long").random, "—", "the table stands without the scoreboard");
  assert.equal(readRows({}, SC), null, "a story with no board = no table, never an empty one");
});

test("the three numbers that lead a card: win rate over needed, expectancy over the realized R:R, both from the served record", () => {
  // 40 trades, +$1,200 net at $100 a trade = +0.30R each; needed 40% = the average win is 1.5 times the average loss.
  const r = row("x", { rate: "52% won · needed 40%", closed: 40, sort: { all: 1200, win: 12, winPct: 52, need: 40 } });
  assert.deepEqual(heroStats(r), { win: "52%", needed: "needed 40%", winPct: 52, expR: 0.3, exp: "+0.30R", expTone: "pos", rr: "1.5:1 R:R" });
  assert.deepEqual([heroStats({ ...r, sort: { ...r.sort, all: -500 } }).exp, heroStats({ ...r, sort: { ...r.sort, all: -500 } }).expTone], ["−0.13R", "neg"]);
  assert.deepEqual([heroStats({ ...r, sort: { ...r.sort, all: 10 } }).exp, heroStats({ ...r, sort: { ...r.sort, all: 10 } }).expTone], ["0.00R", "flat"], "a rounded zero wears no sign and no colour");
  // an older lab-api serves no winPct / need: the same line, from its rounded rates
  assert.equal(heroStats({ ...r, sort: { all: 1200, win: 12 } }).rr, "1.5:1 R:R");
  // every trade won (or lost): no average on one side, so no ratio, and the contract's planned one is never passed off as realized
  for (const winPct of [0, 100]) assert.equal(heroStats({ ...r, rate: `${winPct}% won · needed 40%`, sort: { ...r.sort, winPct } }).rr, null);
  for (const [rate, unread, says] of [["too few to say", false, "too few to say"], ["none closed yet", false, "none closed yet"], [null, true, "unread right now"]]) {
    const h = heroStats({ ...r, rate, unread });
    assert.deepEqual([h.win, h.needed, h.exp, h.expTone, h.rr, h.winPct, h.expR], ["—", says, "—", "flat", null, null, null], says);
  }
});

test("the ratio is the record's own: average win ÷ average loss of the trades the story priced", async () => {
  const { tally } = await import("./marketStory.mjs");
  const trades = [140, 155, 120, -100, -108, -92, 160].map((usd) => ({ usd })), t = tally(trades);
  const h = heroStats({ rate: `${Math.round(t.winPct)}% won · needed ${Math.round(t.needPct)}%`, closed: t.n, sort: { all: t.usd, winPct: t.winPct, need: t.needPct } });
  assert.equal(h.rr, `${(((140 + 155 + 120 + 160) / 4) / 100).toFixed(1)}:1 R:R`);
  assert.equal(h.expR, t.usd / 7 / 100);
});

test("one footer line: trades, how long", () => {
  assert.equal(footerLine(22, "34 days"), "22 trades · running 34 days");
  assert.equal(footerLine(1, "1 day"), "1 trade · running 1 day");
  assert.equal(footerLine(null, null), "— trades · running —");
});

test("Running, Stopped, Live: the two switches; a stopped strategy is never live; an old server's row reads Running", () => {
  const rows = readRows(STORY, SC);
  assert.deepEqual(rows.map((r) => [r.statusWord, r.live]), [["Running", false], ["Running", false], ["Stopped", false], ["Running", false]]);
  assert.equal(readRows({ board: { rows: [row("x", { live: true })] } }, null)[0].live, true);
  const { status: _s, live: _l, ...old } = row("old");
  assert.deepEqual([readRows({ board: { rows: [old] } }, null)[0].statusWord, readRows({ board: { rows: [old] } }, null)[0].live], ["Running", false]);
});

test("sorting: by any column or by name, stopped runs last, nothing-to-rank last within group; filters only drop rows", () => {
  const rows = readRows(STORY, SC), ids = (x) => x.map((r) => r.axis);
  assert.deepEqual(ids(sortRows(rows, "all", "desc")), ["a_long", "b_loser", "d_unread", "c_stopped"]);
  assert.deepEqual(ids(sortRows(rows, "all", "asc")).slice(-2), ["d_unread", "c_stopped"]);
  assert.equal(ids(sortRows(rows, "random", "desc"))[0], "a_long");
  assert.equal(ids(sortRows(rows, "random", "desc")).at(-1), "c_stopped");
  assert.deepEqual(COLUMNS.slice(0, 2).map((c) => [c.key, c.label]), [["winPct", "Win rate"], ["exp", "Expectancy"]], "both in Sort by, first");
  const mixed = readRows({ board: { rows: [
    row("low", { rate: "35% won · needed 30%", closed: 10, sort: { all: 900 } }), row("high", { rate: "70% won · needed 68%", closed: 100, sort: { all: 500 } }), row("few", { rate: "too few to say", closed: 2, sort: { all: 999 } }),
  ] } }, null);
  assert.deepEqual(ids(sortRows(mixed, "winPct")), ["high", "low", "few"], "by the win rate printed; too few to say goes last");
  assert.deepEqual(ids(sortRows(mixed, "exp")), ["low", "high", "few"]);
  assert.deepEqual(ids(sortRows(rows, "name", "asc")), ["a_long", "b_loser", "d_unread", "c_stopped"]);
  assert.deepEqual(ids(filterRows(rows, { status: "running" })), ["a_long", "b_loser", "d_unread"]);
  assert.deepEqual(ids(filterRows(rows, { status: "stopped" })), ["c_stopped"]);
  assert.deepEqual(filterRows(rows, { status: "live" }), []);
  assert.deepEqual(ids(filterRows(rows, { direction: "LONG" })), ["a_long"]);
  assert.deepEqual(filterRows(rows, { status: "nope", direction: "nope" }), rows);
  assert.deepEqual(countByStatus(rows), { all: 4, running: 3, stopped: 1, live: 0 });
});

test("the words: no stage, bar, verdict or claim; an empty filter says so", () => {
  assert.equal(emptyLine("live"), "None is live. Every strategy trades on paper.");
  assert.equal(emptyLine("stopped"), "None is stopped.");
  const words = JSON.stringify([TABLE_TITLE, TABLE_NOTE, COLUMNS, STATUS_FILTERS, DIRECTION_FILTERS, readRows(STORY, SC), ["all", "live", "stopped", "running"].map((s) => emptyLine(s, "LONG"))]);
  const src = readFileSync(new URL("../pages/proof/ReadTable.tsx", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  for (const t of [words, src]) assert.doesNotMatch(t, /\b(LEAD|REGISTERED|TESTING|TRADEABLE|CLEARED|judged|verdict|failing|proven|edge)\b|[Ss]till testing|of 30\b/);
  assert.doesNotMatch(src, /toFixed|Math\.|toLocale/, "no number is worked out on the page");
  assert.match(TABLE_NOTE, /after fees and funding/);
});

test("on the page: the table leads, money is the only green or red", () => {
  const page = readFileSync(new URL("../pages/proof/index.tsx", import.meta.url), "utf8");
  assert.match(page, /<ReadTable scorecard=\{scorecard\}/);
  const src = readFileSync(new URL("../pages/proof/ReadTable.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /C\.pos|C\.neg|C\.up|C\.down/);
  assert.equal((src.match(/toneInk\(/g) || []).length, 4, "expectancy, net, net after slippage and drawdown");
});

const rk = (axis, closed, usd, random, over = {}) => ({ axis, name: axis, direction: "BOTH", closed, unread: false, stopped: false, sort: { all: usd, random, closed, exp: usd / 100 / (closed || 1) }, ...over });
const RANKED = [
  rk("lucky3", 3, 48000, null), rk("rich_weak", 36, 1173, 5), rk("close28", 28, 1432, 65), rk("loses_beats", 46, -1233, 94), rk("small_beats", 41, 152, 64),
  rk("unknown", 33, 9000, null), rk("toss", 30, 10, 50), rk("just_under", 30, 11, 49.9), rk("halted", 90, 99999, 99, { stopped: true }), rk("none", 0, null, null), rk("lost", null, null, null, { unread: true }),
];
const shape = (gs) => Object.fromEntries(gs.map((g) => [g.id, g.rows.map((r) => r.axis)]));

test("the ranking: 30 closed trades to be ranked, a record under a coin toss goes under the rest, a three-trade winner never leads", async () => {
  const { PAPER_MIN_TRADES } = await import("./readPipeline.mjs");
  assert.equal(RANK_MIN_TRADES, PAPER_MIN_TRADES, "one number for a big enough sample");
  const g = rankGroups(RANKED);
  assert.deepEqual(g.map((x) => x.title), ["Ranked", "Too early to rank", "Couldn’t read"]);
  assert.deepEqual(shape(g), {
    ranked: ["small_beats", "toss", "loses_beats", "unknown", "rich_weak", "just_under", "halted"],
    early: ["close28", "lucky3", "none"], // closest to 30 first, whatever they made
    unread: ["lost"],
  });
  assert.equal(g.reduce((n, x) => n + x.rows.length, 0), RANKED.length, "every strategy is on the page once, losers too");
});

test("sorting by a column orders inside each group and never lifts a thin record over a ranked one", () => {
  for (const key of ["name", ...COLUMNS.map((c) => c.key)]) for (const dir of ["asc", "desc"]) {
    const s = shape(rankGroups(RANKED, key, dir));
    assert.deepEqual([...s.early].sort(), ["close28", "lucky3", "none"], key);
    assert.equal(s.ranked.at(-1), "halted", "a stopped one stays last");
  }
  assert.deepEqual(shape(rankGroups(RANKED, "all", "desc")).ranked.slice(0, 2), ["unknown", "rich_weak"], "a column sort is that column alone");
  assert.doesNotMatch(rankGroups(RANKED, "all", "desc")[0].line, /Most net first/, "and the ranking's rule isn't claimed for it");
});

test("groups with nothing in them: no thin record = no second heading; nobody at 30 = the first one says so; no scoreboard = by net", () => {
  assert.deepEqual(rankGroups([RANKED[1]]).map((g) => [g.id, g.empty]), [["ranked", null]]);
  const thin = rankGroups([RANKED[0]]);
  assert.deepEqual(thin.map((g) => g.id), ["ranked", "early"]);
  assert.match(thin[0].empty, /^None here has 30 closed trades yet\.$/);
  const blind = RANKED.map((r) => ({ ...r, sort: { ...r.sort, random: null } }));
  assert.deepEqual(shape(rankGroups(blind)).ranked.slice(0, 2), ["unknown", "rich_weak"]);
});

test("the page opens on the ranking, waits for both reads, and never prints Live on a paper record", () => {
  const src = readFileSync(new URL("../pages/proof/ReadTable.tsx", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.equal(RANK_KEY, "rank");
  assert.match(src, /\{ key: RANK_KEY, dir: "desc" \}\);/);
  assert.match(src, /scorecard \? readRows\(story, scorecard\)/, "rows never change places when the second read lands");
  assert.doesNotMatch(src, /r\.live|"Live"|>Live</);
});
