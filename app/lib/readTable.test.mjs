// /proof's read table (app/lib/readTable.mjs, ReadTable.tsx): one set of numbers (since registration), win rate first,
// the board's own order and stage words, the board's own counts. Columns: Read · Win rate · Net Record · Status.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  readTableRows, sortRows, statusLine, statusNote, winCell, avgRCell, avgRTip, netRecordOf, netRecordCell, netRecordTip, sideLines, pickedOnLine,
  TABLE_MIN_TRADES, TABLE_NOTE, TABLE_CLAIM_LINE, TABLE_TITLE, COLUMNS, BREAK_EVEN_PCT,
} from "./readTable.mjs";
import { boardGroups, boardReadOrder } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";
import { stageWordOf } from "./readPipeline.mjs";

const root = (p) => new URL(`../../${p}`, import.meta.url);
const reg = (axis, stage, numbers = {}, extra = {}) => ({ axis, stage, registeredAt: "2026-11-01T00:00:00Z", numbers: { events: 40, meanR: 0.1, beatsRandomPct: 70, ...numbers }, failing: extra.failing ?? null, paperWallet: extra.paperWallet ?? null });
// In-sample (`r`) numbers deliberately far from the out-of-sample (`oos.r`) ones: the table must never show them.
const axis = (name, oos, label = name) => ({ name, label, r: { samples: 999, hitRate: 99, meanR: 9.9 }, oos: { since: "2026-11-01T00:00:00Z", r: oos, random: { pooled: { pctBeaten: 70, randomMedianR: 0.05 }, bySide: { LONG: { pctBeaten: 60 }, SHORT: { pctBeaten: 40 } } }, sides: { LONG: { events: 20, r: { hitRate: 50, meanR: 0.2 } }, SHORT: { events: 3, r: { hitRate: 0, meanR: -1 } } } } });
const SC = {
  axes: [
    axis("paper_read", { samples: 152, hitRate: 57, meanR: 0.44 }, "BTC impulse, lagging alt follows"),
    axis("lead_read", { samples: 80, hitRate: 45, meanR: 0.15 }, "OI coil break (range)"),
    axis("testing_read", { samples: 3, hitRate: 100, meanR: 1.5 }),
    axis("failing_read", { samples: 140, hitRate: 36, meanR: -0.07 }),
  ],
  pipeline: { reads: [
    reg("failing_read", "REGISTERED", { events: 140, meanR: -0.07, beatsRandomPct: 82 }, { failing: ["main card: 140 events, mean R -0.07"] }),
    reg("testing_read", "REGISTERED", { events: 3, meanR: 1.5, beatsRandomPct: null }),
    reg("lead_read", "LEAD", { events: 80, meanR: 0.15, beatsRandomPct: 64 }),
    reg("paper_read", "PAPER", { events: 152, meanR: 0.44, beatsRandomPct: 99 }, { paperWallet: "0x1" }),
  ] },
};

test("one set of numbers: every column is the read's record since registration, never the history it was picked on", () => {
  const rows = readTableRows(SC);
  const p = rows.find((r) => r.axis === "paper_read");
  assert.deepEqual([p.winRate, p.trades, p.avgR, p.beatPct], [57, 152, 0.44, 99]);
  for (const r of rows) {
    assert.notEqual(r.winRate, 99, `${r.axis}: no in-sample win rate`);
    assert.notEqual(r.trades, 999, `${r.axis}: no in-sample count`);
    assert.notEqual(r.avgR, 9.9, `${r.axis}: no in-sample R`);
  }
  assert.equal(p.name, "BTC impulse, lagging alt follows");
  assert.deepEqual([rows.find((r) => r.axis === "lead_read").name, rows.find((r) => r.axis === "lead_read").aside], ["OI coil break", "(range)"]);
  assert.match(TABLE_NOTE, /since each read was registered/);
  assert.match(TABLE_NOTE, /1\.5R, a loss costs 1R, so about 40% wins is break-even/);
  assert.equal(BREAK_EVEN_PCT, Math.round(100 / (1 + 1.5)), "break-even = 1 / (1 + the target's R)");
  assert.equal(readTableRows({}), null, "unread board = no table, never an empty one");
});

test("too few trades: the win rate and the net record read —, never 100% on 3 trades", () => {
  const t = readTableRows(SC).find((r) => r.axis === "testing_read");
  assert.equal(t.trades, 3);
  assert.equal(winCell(t), "—");
  assert.equal(netRecordOf(t), null);
  assert.equal(netRecordCell(t), "—");
  assert.match(netRecordTip(t), /Fewer than 5 trades/);
  assert.equal(avgRCell(t), "—", "the row's average still reads — below the floor");
  assert.match(avgRTip(t), /Fewer than 5 trades/);
  assert.equal(statusNote(t), `3 of ${TABLE_MIN_TRADES} trades to compare`);
  const p = readTableRows(SC).find((r) => r.axis === "paper_read");
  assert.equal(winCell(p), "57%");
  assert.equal(avgRCell(p), "+0.44R");
  assert.match(avgRTip(p), /random entry on the same coins and hours: \+0\.05R/, "the random entry rides on the average");
  assert.equal(avgRCell({ avgR: -0.07 }), "−0.07R");
});

test("net record is avg R times trades, both already on the row: no new number, a sign, two decimals, — below the floor", () => {
  const rows = readTableRows(SC);
  const by = (a) => rows.find((r) => r.axis === a);
  for (const r of rows) assert.equal(netRecordOf(r), r.avgR == null ? null : r.avgR * r.trades, r.axis);
  assert.equal(netRecordCell(by("paper_read")), "+66.88R", "0.44 x 152");
  assert.equal(netRecordCell(by("lead_read")), "+12.00R", "0.15 x 80");
  assert.equal(netRecordCell(by("failing_read")), "−9.80R", "-0.07 x 140, a real minus sign");
  assert.equal(netRecordCell(by("testing_read")), "—", "3 trades: too few to total, never +4.50R");
  assert.equal(netRecordCell({ avgR: null, trades: 50 }), "—", "no average, no total");
  assert.match(netRecordTip(by("paper_read")), /average R per trade times the number of trades/);
});

test("the board's order, stage words and counts: the table can't tell a different story from /proof", () => {
  const judgments = { paper_read: { recorded: true, verdict: "PASS", random: "BEAT", randomPct: 93 } };
  for (const j of [{}, judgments]) {
    const rows = readTableRows(SC, { judgments: j });
    assert.deepEqual(rows.map((r) => r.axis), boardReadOrder(SC.pipeline.reads, { judgments: j }).map((r) => r.axis));
    for (const r of rows) {
      const served = SC.pipeline.reads.find((x) => x.axis === r.axis);
      assert.equal(r.statusWord, stageWordOf(served, r.cleared), r.axis);
    }
    const counts = statusCounts(boardGroups(SC.axes, SC.pipeline.reads, [], { judgments: j }));
    const tableCounts = { cleared: rows.filter((r) => r.group === "cleared").length, lead: rows.filter((r) => r.group === "lead").length, testing: rows.filter((r) => r.group === "testing").length };
    assert.deepEqual(tableCounts, counts);
  }
  const rows = readTableRows(SC);
  assert.deepEqual(rows.map((r) => r.axis), ["paper_read", "lead_read", "testing_read", "failing_read"], "failing sits last; losses stay on");
  assert.equal(rows.at(-1).statusWord, "Still testing · failing");
  assert.equal(readTableRows(SC, { judgments }).find((r) => r.axis === "paper_read").statusWord, "CLEARED");
  const locked = readTableRows(SC, { locks: { lead_read: { lostStage: "EDGE" } } }).find((r) => r.axis === "lead_read");
  assert.equal(statusNote(locked), "locked after falling back · beat 64% of random");
  assert.equal(statusLine({ cleared: 0, lead: 2, testing: 15 }), "0 cleared · 2 leads · 15 still testing");
  assert.equal(statusLine({ cleared: 1, lead: 1, testing: 0 }), "1 cleared · 1 lead · 0 still testing");
  assert.equal(statusLine({ cleared: 0, lead: 6, testing: 20, failed: 1 }), "0 cleared · 6 leads · 20 still testing · 1 judged FAIL", "a recorded FAIL is counted plainly, and the four sum");
  assert.equal(statusLine({ cleared: 0, lead: 6, testing: 21, failed: 0 }), "0 cleared · 6 leads · 21 still testing", "no FAIL, no extra words");
  assert.match(statusLine(null), /unread/);
});

test("a header tap re-sorts; the default never ranks by win rate; no number sorts last; nothing mutates", () => {
  const rows = readTableRows(SC);
  const copy = rows.map((r) => r.axis);
  assert.deepEqual(sortRows(rows).map((r) => r.axis), copy, "status = /proof's order");
  assert.deepEqual(sortRows(rows, "winRate").map((r) => r.axis), ["paper_read", "lead_read", "failing_read", "testing_read"], "— last");
  assert.deepEqual(sortRows(rows, "winRate", "asc").map((r) => r.axis), ["failing_read", "lead_read", "paper_read", "testing_read"], "— last either way");
  assert.deepEqual(sortRows(rows, "netRecord").map((r) => r.axis), ["paper_read", "lead_read", "failing_read", "testing_read"], "net record, best first, — last");
  assert.deepEqual(sortRows(rows, "netRecord", "asc").map((r) => r.axis), ["failing_read", "lead_read", "paper_read", "testing_read"], "— last either way");
  // The old keys are gone: they fall back to /proof's own order, never to a hidden sort.
  assert.deepEqual(sortRows(rows, "trades").map((r) => r.axis), copy, "trades is no longer a sort key");
  assert.deepEqual(sortRows(rows, "avgR").map((r) => r.axis), copy, "avgR is no longer a sort key");
  assert.deepEqual(sortRows(rows, "read", "asc").map((r) => r.name)[0], "BTC impulse, lagging alt follows");
  assert.deepEqual(rows.map((r) => r.axis), copy, "the input is untouched");
  assert.deepEqual(COLUMNS.map((c) => c.label), ["Read", "Win rate", "Net Record", "Status"]);
  assert.deepEqual(COLUMNS.map((c) => c.key), ["read", "winRate", "netRecord", "status"], "Status is the stage column; there is no second one");
});

test("the detail: each side on its own (too few says so), and the picked-on history labelled not counted", () => {
  const a = SC.axes[0];
  const sides = sideLines(a);
  assert.equal(sides[0].text, "Longs: 20 trades, 50% win rate, +0.20R · beat 60% of random longs");
  assert.equal(sides[1].text, "Shorts: 3 trades · too few to compare");
  assert.equal(pickedOnLine(a), "On the history it was picked on (before registration, not counted): 999 trades, 99% win rate, +9.90R.");
  assert.equal(pickedOnLine({}), null);
});

test("win rate and hit rate are never confused: the table says win rate in full and never says hit rate as its own number (2026-12-02)", () => {
  // The table's tip names the difference once, so it is the only place the words meet.
  assert.match(COLUMNS[1].tip, /^Win rate:/);
  assert.match(COLUMNS[1].tip, /Not a hit rate/);
  const a = SC.axes[0];
  for (const s of [...sideLines(a).map((x) => x.text), pickedOnLine(a)]) {
    assert.doesNotMatch(s, /hit rate/i, s);
    assert.doesNotMatch(s, /\d%\s+win(?!\s+rate)/i, `a bare "% win" is back: ${s}`);
  }
  const ui = readFileSync(root("app/pages/proof/ReadTable.tsx"), "utf8");
  assert.doesNotMatch(ui, />win<\/span>/, "the mobile cell says win rate in full");
  assert.match(ui, />win rate<\/span>/);
});

test("the component shows Net Record and no Trades or Avg R column", () => {
  const ui = readFileSync(root("app/pages/proof/ReadTable.tsx"), "utf8");
  assert.match(ui, /netRecordCell\(r\)/, "the net record cell is rendered");
  assert.doesNotMatch(ui, /avgRCell|avgRTip/, "no Avg R cell in the table");
  assert.doesNotMatch(ui, /\{r\.trades\}/, "no Trades cell in the table");
  assert.match(ui, /type SortKey = "status" \| "read" \| "winRate" \| "netRecord"/, "the sort keys follow the columns");
  assert.match(ui, /minmax\(0, 1fr\) 76px 150px 150px 92px/, "five columns: read, win rate, net record (+ its sample, 2026-12-04), status, the Paper → action (2026-12-06)");
  assert.match(ui, /Paper →/, "each row that can run on paper carries the action");
  assert.match(ui, /e\.stopPropagation\(\)/, "a tap on the action never toggles the row");
});

test("words: no claim beyond the rows, and the page puts the table first with the rest behind a tap", () => {
  for (const s of [TABLE_NOTE, TABLE_CLAIM_LINE, TABLE_TITLE, ...COLUMNS.map((c) => c.tip || "")]) {
    assert.doesNotMatch(s, /\bproven\b|\bedge\b|guaranteed|\+EV|nothing has cleared/i, s);
  }
  const idx = readFileSync(root("app/pages/proof/index.tsx"), "utf8");
  const order = ["<FeaturedLead", "<ReadTable", "title=\"Behind the table\"", "<LeadCards", "<SideChart", "<PaperWallets", "<SignalBoard"].map((t) => idx.indexOf(t));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), "verdict → table → (behind the table: leads, chart, paper, board)");
  assert.doesNotMatch(idx, /<ProofStatus/, "the status line lives in the table now");
  const ui = readFileSync(root("app/pages/proof/ReadTable.tsx"), "utf8");
  assert.match(ui, /readTableRows\(scorecard, \{ judgments, locks: PROMOTION_LOCKS \}\)/, "the board's verdicts and locks");
  assert.match(ui, /statusLine\(counts\)/);
  assert.doesNotMatch(ui, /\.r\.hitRate|a\.r\b|axis\.r\b/, "no in-sample number in the table component");
  for (const link of ["/proof/timeline", "/proof/graveyard", "public/verify/pipeline.mjs"]) assert.ok(ui.includes(link), link);
});

// borst 2026-12-04: the row printed the record since registration (+63.36R, 198 signals) beside the paper count (11 of
// 30) and the two read as one number. Each sample now says what it is, on the row; the paper run stays counts only.
import { recordSample } from "./readTable.mjs";
test("the record names its sample; the paper run is its own line, counts only", () => {
  assert.equal(recordSample({ trades: 198, registeredAt: "2026-11-08T00:00:00Z" }), "198 signals since Nov 8");
  assert.equal(recordSample({ trades: 1, registeredAt: null }), "1 signal since registration");
  const ui = readFileSync(new URL("../pages/proof/ReadTable.tsx", import.meta.url), "utf8");
  assert.equal((ui.match(/recordSample\(r\)/g) || []).length, 2, "phone + desktop rows");
  assert.equal((ui.match(/<Keep text=\{rowPaper\} \/>/g) || []).length, 2, "the paper line on both rows, kept in pieces");
  assert.match(ui, /const rowPaper = paperCounts\[r\.axis\] \? paperCountLine\(paperCounts\[r\.axis\]\) : null;/);
});

test("phone row can't outgrow the card: one shrinkable track, a pill that never shrinks, long pieces wrap (phone QA 2026-12-15)", () => {
  const ui = readFileSync(new URL("../pages/proof/ReadTable.tsx", import.meta.url), "utf8");
  assert.match(ui, /display: "grid", gridTemplateColumns: "minmax\(0, 1fr\)", gap: 6/, "the mobile row's track can shrink below its widest word");
  assert.match(ui, /flexShrink: 0, fontFamily: MONO, fontSize: 10, letterSpacing: "0\.08em"/, "the stage pill keeps its size");
  assert.match(ui, /piece\.length <= KEEP_MAX \? \{ whiteSpace: "nowrap" \} : undefined/, "only short pieces are unbreakable");
});
