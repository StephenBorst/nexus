// /proof's read table (app/lib/readTable.mjs, ReadTable.tsx): the paper bot's whole record from the story, two hand-set
// switches, one plain number from the scoreboard. No stage, no bar, no verdict. Run: node --test app/lib/readTable.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TABLE_TITLE, TABLE_NOTE, COLUMNS, STATUS_FILTERS, DIRECTION_FILTERS, readRows, sortRows, filterRows, countByStatus, emptyLine } from "./readTable.mjs";

const row = (axis, over = {}) => ({ axis, name: axis, direction: "BOTH", unread: false, rate: "60% won · needed 42%", closed: 40, status: "running", live: false, all: { usd: "+$120", tone: "pos" }, drawdown: { usd: "−$80", tone: "neg" }, days: "33d", sort: { all: 120, dd: -80, win: 18, closed: 40, days: 33 }, ...over });
const STORY = { board: { rows: [
  row("a_long", { direction: "LONG" }),
  row("b_loser", { all: { usd: "−$900", tone: "neg" }, sort: { all: -900, dd: -950, win: -9, closed: 90, days: 60 } }),
  row("c_stopped", { status: "stopped", live: true, direction: "SHORT" }),
  row("d_unread", { unread: true, all: null, drawdown: null, sort: null }),
] } };
const SC = { pipeline: { reads: [{ axis: "a_long", numbers: { beatsRandomPct: 71.6 } }, { axis: "b_loser", numbers: { beatsRandomPct: null } }] } };
const by = (rows, a) => rows.find((r) => r.axis === a);

test("a row is the story's row, untouched, with the scoreboard's one number beside it", () => {
  const rows = readRows(STORY, SC);
  assert.equal(rows.length, 4, "every strategy, losers and unread ones included");
  for (const r of rows) { const s = by(STORY.board.rows, r.axis); for (const k of ["all", "drawdown", "rate", "closed", "days"]) assert.deepEqual(r[k], s[k], `${r.axis} ${k}`); }
  assert.deepEqual([by(rows, "a_long").random, by(rows, "a_long").notes[0]], ["72%", "Its signals beat 72% of random entries on the same coins and side."]);
  assert.deepEqual([by(rows, "b_loser").random, by(rows, "b_loser").sort.random, by(rows, "b_loser").notes], ["—", null, []], "unread is —, never 0%");
  assert.equal(by(readRows(STORY, null), "a_long").random, "—", "the table stands without the scoreboard");
  assert.equal(readRows({}, SC), null, "a story with no board = no table, never an empty one");
});

test("Running, Stopped, Live: the two switches; a stopped strategy is never live; an old server's row reads Running", () => {
  const rows = readRows(STORY, SC);
  assert.deepEqual(rows.map((r) => [r.statusWord, r.live]), [["Running", false], ["Running", false], ["Stopped", false], ["Running", false]]);
  assert.equal(readRows({ board: { rows: [row("x", { live: true })] } }, null)[0].live, true);
  const { status: _s, live: _l, ...old } = row("old");
  assert.deepEqual([readRows({ board: { rows: [old] } }, null)[0].statusWord, readRows({ board: { rows: [old] } }, null)[0].live], ["Running", false]);
});

test("sorting: by any column or by name, nothing-to-rank last either way; filters only drop rows", () => {
  const rows = readRows(STORY, SC), ids = (x) => x.map((r) => r.axis);
  assert.deepEqual(ids(sortRows(rows, "all", "desc")), ["a_long", "c_stopped", "b_loser", "d_unread"]);
  assert.equal(ids(sortRows(rows, "all", "asc")).at(-1), "d_unread");
  assert.equal(ids(sortRows(rows, "random", "desc"))[0], "a_long");
  assert.deepEqual(ids(sortRows(rows, "name", "asc")), ["a_long", "b_loser", "c_stopped", "d_unread"]);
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
  assert.equal((src.match(/toneInk\(/g) || []).length, 2, "net and drawdown");
});
