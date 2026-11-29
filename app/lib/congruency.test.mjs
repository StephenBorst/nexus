// The congruency test (borst 2026-11-29): the same served board through every surface that talks about a registered
// read: /proof's board (boardGroups + its row line pipelineLine), /proof's lead cards (leadCards), the Agent tab's
// Strategy Shelf (shelfRows), the read block (readBlock, on Shelf cards, paper pages and the Agent tab) and its one-liner
// (blockLine). They must agree on the stage word, the group, "failing" (the served 100-event label, nothing else) and
// the order. One hand-built board with every case, then 300 seeded random boards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { boardGroups, boardReadOrder } from "./signalCard.mjs";
import { pipelineLine } from "./proofCopy.mjs";
import { leadCards } from "./proofLayout.mjs";
import { shelfRows } from "./strategyShelf.mjs";
import { readTableRows } from "./readTable.mjs";
import { readBlock, blockLine } from "./readBlock.mjs";
import { STAGE_NAME, STAGES, hasFailingLabel, stageWordOf } from "./readPipeline.mjs";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const WORDS = new Set([...Object.values(STAGE_NAME), ...Object.values(STAGE_NAME).map((w) => `${w} · failing`), "CLEARED"]);
const FAIL = /fail/i;

// A recorded 30-trade PASS that beat 93% of random entries: the raw reply (the block reads it) and the slim shape
// usePaperJudgments hands the board (app/hooks/usePaperJudgments.ts `slim`).
const PASS_RAW = { ok: true, recorded: true, verdict: "PASS", target: 30, trades: 30, meanNetBps: 4.2, randomCheck: { verdict: "BEAT", pctBeaten: 93, usable: 300 } };
const slim = (j) => ({ recorded: j.recorded === true, verdict: j.verdict, random: j.randomCheck?.verdict, randomPct: j.randomCheck?.pctBeaten ?? null, randomUsable: j.randomCheck?.usable ?? null, target: j.target });

const reg = (axis, stage, numbers = {}, extra = {}) => ({
  axis, stage, registeredAt: "2026-11-01T00:00:00Z", next: extra.next ?? "mean R > 0 with both halves agreeing",
  numbers: { events: 10, meanR: -0.1, ...numbers }, gates: extra.gates ?? [{ key: "mean_r", now: -0.1, bar: 0, met: false }],
  failing: extra.failing ?? [], ...(extra.paperWallet ? { paperWallet: extra.paperWallet } : {}),
});
const axisOf = (r) => ({ name: r.axis, label: r.axis, verdict: "NOISE", r: { samples: r.numbers.events, meanR: r.numbers.meanR }, random: { pooled: { verdict: "NOT_DISTINGUISHABLE", pctBeaten: 50, n: 300 } } });

/** Every surface's view of one board, keyed by read. */
function surfaces({ reads, judgments = {}, locks = {}, counts = {} }) {
  const sc = { axes: reads.map(axisOf), pipeline: { reads, rules: { minEvents: 30, failEvents: 100 } } };
  const slims = Object.fromEntries(Object.entries(judgments).map(([k, j]) => [k, slim(j)]));
  const groups = boardGroups(sc.axes, reads, [], { judgments: slims, locks });
  const groupOf = {};
  for (const g of groups) for (const { a } of g.rows) groupOf[a.name] = g.key;
  const boardOrder = groups.filter((g) => ["cleared", "lead", "testing"].includes(g.key)).flatMap((g) => g.rows.map(({ a }) => a.name));
  const leads = leadCards(groups, counts);
  const shelf = shelfRows(sc, NOW, { judgments: slims, locks }).filter((r) => r.kind === "read");
  const table = readTableRows(sc, { judgments: slims, locks }); // /proof's first view (2026-11-29)
  const per = {};
  for (const r of reads) {
    const block = readBlock({ read: r.axis, reads, judgment: judgments[r.axis] ?? { ok: false, error: "no_judgment" }, paper: counts[r.axis] ?? null, locks });
    per[r.axis] = { reg: r, group: groupOf[r.axis], line: pipelineLine(r, 30), block, oneLiner: blockLine(block), shelf: shelf.find((x) => x.id === r.axis), table: table.find((x) => x.axis === r.axis), lead: leads.find((c) => c.axis === r.axis) || null };
  }
  return { groups, boardOrder, leads, shelf, table, per };
}

function assertCongruent(board, label = "") {
  const s = surfaces(board);
  for (const [axis, x] of Object.entries(s.per)) {
    const at = `${label}${axis}`;
    const labelled = hasFailingLabel(x.reg);
    // stage + group
    assert.equal(x.block.kind, "read", at);
    assert.equal(x.block.group, x.group, `${at}: block group = /proof group`);
    assert.equal(x.block.stage, x.reg.stage, `${at}: the served stage`);
    assert.ok(WORDS.has(x.block.stageWord), `${at}: "${x.block.stageWord}" is a shared stage word`);
    assert.equal(x.shelf.stageWord, x.block.stageWord, `${at}: Shelf word = block word`);
    assert.equal(x.table.statusWord, x.block.stageWord, `${at}: /proof table status = block word`);
    assert.equal(x.table.group, x.group, `${at}: /proof table group = /proof group`);
    assert.equal(x.table.failing, labelled, `${at}: /proof table failing`);
    assert.equal(x.block.cleared, x.group === "cleared", `${at}: CLEARED = the board's Cleared group`);
    if (x.lead) assert.equal(x.lead.stageWord, x.block.stageWord, `${at}: lead card chip = block word`);
    assert.equal(!!x.lead, x.group === "lead", `${at}: a lead card iff the board's Leads group`);
    // The board line names the stage word (a CLEARED read's row sits under the Cleared header and names its stage).
    const rowWord = x.block.cleared ? stageWordOf(x.reg) : x.block.stageWord;
    if (!x.line.text.endsWith("needs 30")) assert.ok(x.line.text.endsWith(` · ${rowWord}`), `${at}: board line "${x.line.text}" names "${rowWord}"`);
    else assert.equal(x.reg.stage, "REGISTERED", `${at}: "needs 30" only while still testing`);
    const head = x.block.cleared ? "CLEARED." : `${STAGE_NAME[x.reg.stage]}`;
    assert.ok(x.oneLiner.startsWith(head), `${at}: one-liner "${x.oneLiner}" starts with the stage`);
    // failing = the served label, on every surface, and nowhere else
    assert.equal(x.block.failing, labelled, `${at}: block failing`);
    assert.equal(x.shelf.failing, labelled, `${at}: Shelf failing`);
    assert.equal(x.line.state === "failing", labelled, `${at}: board row state`);
    for (const [name, text] of [
      ["board line", x.line.text], ["block word", x.block.stageWord], ["Shelf word", x.shelf.stageWord],
      ["one-liner", x.oneLiner], ["lead chip", x.lead?.stageWord ?? ""],
    ]) {
      if (labelled && (name !== "lead chip" || x.lead)) assert.match(text, FAIL, `${at}: ${name} says failing`);
      if (!labelled) assert.doesNotMatch(text, FAIL, `${at}: ${name} never says failing without the label`);
    }
    if (!labelled) {
      assert.doesNotMatch(`${x.line.sub} ${x.shelf.need} ${x.shelf.eta ?? ""} ${x.shelf.note}`, FAIL, `${at}: no "failing" in the row's other lines`);
      assert.ok(!x.block.rows.some((r) => r.key === "hold:failing"), `${at}: no failing row in the block`);
    } else {
      assert.ok(x.block.rows.some((r) => r.key === "hold:failing"), `${at}: the block's failing row`);
      assert.match(x.line.sub, /Failing the 100-event check/, `${at}: the label's own line on /proof`);
    }
  }
  // order: the Shelf lists the reads as /proof does; the lead cards are the Leads group in order
  assert.deepEqual(s.shelf.map((r) => r.id), s.boardOrder, `${label}Shelf order = /proof order`);
  assert.deepEqual(s.table.map((r) => r.axis), s.boardOrder, `${label}/proof table order = /proof board order`);
  assert.deepEqual(boardReadOrder(board.reads, { judgments: Object.fromEntries(Object.entries(board.judgments || {}).map(([k, j]) => [k, slim(j)])), locks: board.locks || {} }).map((r) => r.axis), s.boardOrder, `${label}one ordering rule`);
  assert.deepEqual(s.leads.map((c) => c.axis), s.groups.find((g) => g.key === "lead")?.rows.map(({ a }) => a.name) ?? [], `${label}lead cards = Leads in order`);
  return s;
}

test("every case on one board: cleared, locked, labelled, past the count without a label, counting", () => {
  const reads = [
    reg("cleared_paper", "PAPER", { events: 160, meanR: 0.3, beatsRandomPct: 99 }, { paperWallet: "0x1", gates: [] , next: "" }),
    reg("paper_no_verdict", "PAPER", { events: 150, meanR: 0.2, beatsRandomPct: 98 }, { paperWallet: "0x2", gates: [], next: "" }),
    reg("tradeable_locked", "TRADEABLE", { events: 120, meanR: 0.2, beatsRandomPct: 97 }, { gates: [] }),
    reg("lead", "LEAD", { events: 80, meanR: 0.16, beatsRandomPct: 68 }, { gates: [{ key: "random", now: 67.7, bar: 95, met: false }], next: "95% vs random" }),
    reg("lead_labelled", "LEAD", { events: 140, meanR: 0.1, beatsRandomPct: 70 }, { failing: ["holdout: 100 events, mean R -0.1"] }),
    reg("past_count_no_label", "REGISTERED", { events: 114, meanR: -0.02, beatsRandomPct: 95 }),
    reg("labelled", "REGISTERED", { events: 140, meanR: -0.07, beatsRandomPct: 40 }, { failing: ["main card: 140 events, mean R −0.07"] }),
    reg("counting", "REGISTERED", { events: 11, meanR: 0.1, beatsRandomPct: 61 }, { next: "19 more out-of-sample events", gates: [{ key: "events", now: 11, bar: 30, met: false }] }),
  ];
  const s = assertCongruent({
    reads,
    judgments: { cleared_paper: PASS_RAW, tradeable_locked: PASS_RAW },
    locks: { tradeable_locked: { lostStage: "PAPER", demotedAt: "2026-11-20T00:00:00Z", eventsAtDemotion: 100, cleanPasses: 0 } },
    counts: { cleared_paper: { count: 30, target: 30 }, paper_no_verdict: { count: 4, target: 30 } },
  });
  assert.deepEqual(s.boardOrder, ["cleared_paper", "paper_no_verdict", "tradeable_locked", "lead", "lead_labelled", "past_count_no_label", "counting", "labelled"]);
  assert.equal(s.per.cleared_paper.block.stageWord, "CLEARED");
  assert.equal(s.per.tradeable_locked.block.stageWord, "Tradeable", "a lock holds the badge back on every surface");
  assert.equal(s.per.past_count_no_label.line.text, "114 events · Still testing");
  assert.equal(s.per.past_count_no_label.line.sub, "Hasn't passed its first bar. Needs mean R > 0 with both halves agreeing.");
  assert.equal(s.per.labelled.line.text, "140 events · Still testing · failing");
  assert.equal(s.per.lead_labelled.shelf.stageWord, "Lead · failing");
});

// mulberry32: a fixed seed, so a failure is reproducible.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

test("300 seeded random boards: every surface agrees on stage, group, failing and order", () => {
  const rand = rng(20261129);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  for (let b = 0; b < 300; b++) {
    const n = 2 + Math.floor(rand() * 10);
    const reads = [], judgments = {}, locks = {}, counts = {};
    for (let i = 0; i < n; i++) {
      const axis = `r${b}_${i}`;
      const stage = pick(STAGES);
      const events = Math.floor(rand() * 220);
      // the served rule: a labelled read is never above Lead (readPipeline.test.mjs pins it)
      const labelled = events >= 100 && ["REGISTERED", "LEAD"].includes(stage) && rand() < 0.4;
      const pct = rand() < 0.15 ? undefined : Math.round(rand() * 1000) / 10;
      reads.push(reg(axis, stage, { events, meanR: Math.round((rand() - 0.5) * 100) / 100, ...(pct === undefined ? {} : { beatsRandomPct: pct }) }, {
        failing: labelled ? [`main card: ${events} events, mean R ≤ 0`] : [], paperWallet: stage === "PAPER" ? `0x${i}` : undefined,
        next: events < 30 && stage === "REGISTERED" ? `${30 - events} more out-of-sample events` : "mean R > 0 with both halves agreeing",
      }));
      if (["PAPER", "TRADEABLE"].includes(stage) && rand() < 0.5) judgments[axis] = rand() < 0.7 ? PASS_RAW : { ...PASS_RAW, verdict: "FAIL", randomCheck: undefined };
      if (stage !== "REGISTERED" && rand() < 0.2) locks[axis] = { lostStage: "PAPER", demotedAt: "2026-11-20T00:00:00Z", eventsAtDemotion: 90, cleanPasses: 0 };
      if (rand() < 0.6) counts[axis] = { count: Math.floor(rand() * 40), target: 30 };
    }
    assertCongruent({ reads, judgments, locks, counts }, `board ${b}: `);
  }
});

test("one set of stage names: no other file in app/ or functions/ spells out its own stage-name map", () => {
  const root = new URL("../../", import.meta.url).pathname;
  const hits = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      if (f === "node_modules" || f.startsWith(".")) continue;
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(mjs|js|ts|tsx)$/.test(f) && !/\.test\.mjs$/.test(f)) {
        const src = readFileSync(p, "utf8");
        if (/REGISTERED:\s*"[^"]*"\s*,\s*LEAD:\s*"/.test(src) || /"Registered"\s*:\s*reg\.stage|stage === "REGISTERED" \? "Registered"/.test(src)) hits.push(p.slice(root.length));
      }
    }
  };
  for (const d of ["app", "functions"]) walk(join(root, d));
  assert.deepEqual(hits, ["app/lib/readPipeline.mjs"], "readPipeline.mjs STAGE_NAME is the only copy");
});
