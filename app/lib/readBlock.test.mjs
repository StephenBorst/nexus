// The read block (app/lib/readBlock.mjs + app/components/ReadBlock.tsx): one component, one hook, two sizes, on the Shelf,
// the paper page and the Agent tab; the stage and group are the board's own; your run only with a wallet whose run it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  readBlock, blockView, blockStageWord, judgmentNeeded, judgmentFromReply, blockLine,
  NOT_REGISTERED_LINE, BLOCK_UNREAD_LINE, MINE_UNREAD_LINE, COMPACT_ROWS, PAIRS_SHOWN,
} from "./readBlock.mjs";
import { boardGroups } from "./signalCard.mjs";
import { STAGE_NAME } from "./readChecklist.mjs";
import { NO_STAGE_LINE, GAP_SIGN_LINE } from "./executionGap.mjs";

const reg = (axis, stage, extra = {}) => ({
  axis, stage, failing: null,
  gates: stage === "REGISTERED" ? [{ key: "events", now: 11, bar: 30, met: false }, { key: "mean_r", now: 0.12, bar: 0, met: true }, { key: "halves", now: null, bar: null, met: false }] : [],
  ...extra,
});
const READS = [
  reg("a_testing", "REGISTERED"),
  reg("b_lead", "LEAD", { gates: [{ key: "random", now: 71, bar: 95, met: false }] }),
  reg("c_paper", "PAPER"),
  reg("d_cleared", "PAPER"),
  reg("e_locked", "PAPER"),
  reg("f_failing", "REGISTERED", { failing: ["main card: 118 events, mean R 0"] }),
];
const PASS = { ok: true, recorded: true, verdict: "PASS", count: 30, target: 30, meanNetBps: 4.2, randomCheck: { verdict: "BEAT", pctBeaten: 93, usable: 300 } };
const JUDGMENTS = { d_cleared: PASS, e_locked: PASS };
const LOCKS = { e_locked: { cleanPasses: 1 } };
const slim = (j) => ({ recorded: j.recorded, verdict: j.verdict, random: j.randomCheck.verdict, randomPct: j.randomCheck.pctBeaten });
const GAP = {
  ok: true, read: "c_paper", refWallet: "0xref", house: true, line: "Paired 3 of the read's own 4 trades · missed 1 · extra 0.",
  note: "Both runs are paper.", runs: { mine: { count: 3, target: 30 }, ref: { count: 4, target: 30 } },
  pairs: Array.from({ length: 7 }, (_, i) => ({ coin: "ETH", side: "LONG", refOpenedAt: `t${i}`, lagMin: 1, entryBps: 2, refR: 1.5, myR: 1.4 })),
};

test("the stage and group are the board's: every registered read lands where boardGroups puts it", () => {
  const axes = READS.map((r) => ({ name: r.axis }));
  const groups = boardGroups(axes, READS, [], { judgments: Object.fromEntries(Object.entries(JUDGMENTS).map(([k, j]) => [k, slim(j)])), locks: LOCKS });
  const onBoard = Object.fromEntries(groups.flatMap((g) => g.rows.map((x) => [x.a.name, g.key])));
  for (const r of READS) {
    const b = readBlock({ read: r.axis, reads: READS, judgment: JUDGMENTS[r.axis], locks: LOCKS });
    assert.equal(b.kind, "read", r.axis);
    assert.equal(b.group, onBoard[r.axis], `${r.axis}: same group as the board`);
    assert.equal(b.stage, r.stage, `${r.axis}: the served stage, as is`);
    assert.equal(b.cleared, onBoard[r.axis] === "cleared");
  }
  assert.equal(readBlock({ read: "d_cleared", reads: READS, judgment: PASS, locks: LOCKS }).stageWord, "CLEARED");
  assert.equal(readBlock({ read: "e_locked", reads: READS, judgment: PASS, locks: LOCKS }).stageWord, "Paper", "a lock holds CLEARED back, as on the board");
  assert.equal(readBlock({ read: "a_testing", reads: READS }).stageWord, "Still testing");
  assert.equal(readBlock({ read: "f_failing", reads: READS }).stageWord, "Still testing · failing", "failing only from the served label");
  for (const [k, w] of Object.entries(STAGE_NAME)) assert.equal(blockStageWord({ stage: k }, false), w);
});

test("live stage only: the block never reads the watcher's recorded snapshot", () => {
  for (const f of ["./readBlock.mjs", "../components/ReadBlock.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.doesNotMatch(src, /pipeline-stages\.json|pipelineWatch|PIPELINE_SNAPSHOT/, f);
  }
  assert.match(readFileSync(new URL("../components/ReadBlock.tsx", import.meta.url), "utf8"), /part<[^>]+>\("board"\)/, "the served scoreboard, shared through the Lab snapshot (Spine S3)");
});

test("two sizes: compact = head + the next open rows, no groups; full = every row grouped", () => {
  const b = readBlock({ read: "a_testing", reads: READS, paper: { count: 4, target: 30 } });
  const c = blockView(b, "compact");
  assert.equal(c.kind, "read");
  assert.match(c.head, /^Still testing · \d+ requirements left$/);
  assert.equal(c.rows.length, COMPACT_ROWS);
  assert.ok(c.rows.every((r) => r.state === "open" || r.state === "unread"), "only open rows in compact");
  assert.deepEqual(c.groups, [], "no group headers in compact");
  assert.equal(c.hidden, b.rows.length - COMPACT_ROWS);
  const f = blockView(b, "full");
  assert.equal(f.rows.length, b.rows.length);
  assert.equal(f.hidden, 0);
  assert.deepEqual(f.groups.map((g) => g.name), ["To reach Lead", "Then Edge", "Then Tradeable", "Then Paper", "Then CLEARED"]);
  const all = blockView(b, "compact", { allRows: true });
  assert.equal(all.rows.length, b.rows.length, "Show all = every row");
  assert.equal(all.groups.length, 5);
});

test("your run: compact = counts + line; full = + pairs, the note and the sign line; never more than the cap", () => {
  const b = readBlock({ read: "c_paper", reads: READS, wallet: "0xme", gap: GAP });
  const c = blockView(b, "compact").mine;
  assert.deepEqual(c.runs, GAP.runs);
  assert.equal(c.line, GAP.line);
  assert.equal(c.noStage, NO_STAGE_LINE);
  assert.equal(c.pairs, undefined, "no pair list on a Shelf card");
  const f = blockView(b, "full").mine;
  assert.equal(f.pairs.length, PAIRS_SHOWN);
  assert.equal(f.sign, GAP_SIGN_LINE);
  assert.equal(f.note, GAP.note);
});

test("no wallet: the your-run half is hidden, whatever gap is handed in", () => {
  assert.equal(readBlock({ read: "c_paper", reads: READS, wallet: null, gap: GAP }).mine, null);
  assert.equal(blockView(readBlock({ read: "c_paper", reads: READS, wallet: null, gap: GAP }), "full").mine, null);
  assert.equal(readBlock({ read: "c_paper", reads: READS, wallet: "0xme", gap: null }).mine, null, "no run of it");
  assert.equal(readBlock({ read: "b_lead", reads: READS, wallet: "0xme", gap: GAP }).mine, null, "a run of another read");
  assert.equal(readBlock({ read: "c_paper", reads: READS, wallet: "0xref", gap: { ...GAP, self: true } }).mine, null, "the read's own wallet");
  assert.deepEqual(blockView(readBlock({ read: "c_paper", reads: READS, wallet: "0xme", gap: "failed" }), "compact").mine, { unread: true, line: MINE_UNREAD_LINE });
});

test("the empty states: not a registered read says one line; an unread board says unread, never a guess", () => {
  for (const read of [null, "basis_x_cvd"]) {
    const b = readBlock({ read, reads: READS });
    assert.deepEqual([b.kind, b.line], ["none", NOT_REGISTERED_LINE]);
    assert.deepEqual(blockView(b, "full"), { kind: "none", line: NOT_REGISTERED_LINE });
  }
  assert.equal(NOT_REGISTERED_LINE, "Not a registered read: no stage, no bars.");
  assert.deepEqual(blockView(readBlock({ read: "c_paper", reads: null }), "full"), { kind: "unread", line: BLOCK_UNREAD_LINE });
  // At Paper with no served gates left, the block still shows the CLEARED stretch, in numbers.
  const p = blockView(readBlock({ read: "c_paper", reads: READS, paper: { count: 0, target: 30 } }), "full");
  assert.deepEqual(p.groups.map((g) => g.name), ["Then CLEARED"]);
  assert.equal(p.rows.find((r) => r.key === "paper:count").line, "0 of 30 · needs 30 more closed trades");
});

test("the judgment: read only where it can matter, the 404 'no judgment page' kept apart from unread", () => {
  assert.equal(judgmentNeeded(reg("x", "PAPER"), null), true);
  assert.equal(judgmentNeeded(reg("x", "TRADEABLE"), null), true);
  assert.equal(judgmentNeeded(reg("x", "LEAD"), { count: 12 }), false);
  assert.equal(judgmentNeeded(reg("x", "LEAD"), { count: 30 }), true);
  assert.deepEqual(judgmentFromReply(404, { ok: false, error: "no_judgment" }), { ok: false, error: "no_judgment" });
  assert.equal(judgmentFromReply(500, { ok: false, error: "x" }), null);
  assert.equal(judgmentFromReply(404, { error: "not_found" }), null);
  assert.deepEqual(judgmentFromReply(200, PASS), PASS);
});

test("numbers only: no comparative words in the block's copy, no money colours", () => {
  for (const f of ["./readBlock.mjs", "../components/ReadBlock.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*\*[\s\S]*?\*\//g, "");
    // The one allowed comparative (borst 2026-12-04): the random check's "beat N% of", bound to its number.
    const strings = [...src.matchAll(/["`]([^"`]*)["`]/g)].map((m) => m[1]).join("\n").replace(/\b(did better than|beat) (\$\{[^}]+\}|[\d.]+)% of/g, "");
    assert.doesNotMatch(strings, /\b(better|worse|beat|beats|beaten|outperform|edge|proven|ahead|behind)\b/i, f);
    assert.doesNotMatch(src, /C\.pos|C\.neg/, `${f}: no money colours`);
  }
});

test("one component on all three surfaces; the old separate cards are gone", () => {
  assert.equal(existsSync(new URL("../pages/lab/ExecutionGapCard.tsx", import.meta.url)), false);
  assert.equal(existsSync(new URL("../components/ReadChecklist.tsx", import.meta.url)), false);
  const shelf = readFileSync(new URL("../pages/lab/StrategyShelf.tsx", import.meta.url), "utf8");
  assert.match(shelf, /<ReadBlockView block=\{block\} size="compact" \/>/);
  assert.match(shelf, /const stageWord = isRead && block\?\.kind === "read" \? block\.stageWord : r\.stageWord/, "the chip is the block's stage");
  const page = readFileSync(new URL("../pages/proof/PaperRun.tsx", import.meta.url), "utf8");
  assert.match(page, /<ReadBlock read=\{axis\} wallet=\{wallet\} paper=\{\{ count: run\.count, target: run\.target \}\} judgment=\{judgeRaw\} size="full" \/>/);
  const agent = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
  assert.match(agent, /<ReadBlock read=\{axisForConfig\(config as unknown as Record<string, unknown>\)\} wallet=\{walletAddress\}/);
  assert.match(agent, /size="full" showNone/, "the Agent tab says when a strategy isn't a registered read");
  for (const src of [shelf, page, agent]) assert.doesNotMatch(src, /ExecutionGapCard|<ReadChecklist|readChecklist\(/, "no second copy of either half");
});

test("the one-liner: where it stands, the next unmet row with its own numbers, how many are left; from the rows only", () => {
  const a = readBlock({ read: "a_testing", reads: READS, paper: { count: 4, target: 30 } });
  const left = a.rows.filter((r) => r.state !== "met").length;
  const next = a.rows.find((r) => r.state !== "met");
  assert.equal(blockLine(a), `Still testing. Next: ${next.title} (${next.line}). ${left} requirements left before CLEARED.`);
  assert.equal(blockLine(a), "Still testing. Next: out-of-sample events (11 of 30 · needs 19 more). " + left + " requirements left before CLEARED.");
  assert.equal(blockView(a, "compact").line, blockLine(a), "both sizes print the same line");
  assert.equal(blockView(a, "full").line, blockLine(a));

  const p = readBlock({ read: "c_paper", reads: READS, paper: { count: 0, target: 30 } });
  assert.equal(blockLine(p), "Paper. Next: 30 closed paper trades (0 of 30 · needs 30 more closed trades). 3 requirements left before CLEARED.");

  assert.match(blockLine(readBlock({ read: "f_failing", reads: READS })), /^Still testing, failing the 100-event check\. Next: /, "the failing label first, from its row");
  assert.match(blockLine(readBlock({ read: "e_locked", reads: READS, judgment: PASS, locks: LOCKS })), /^Paper, locked after falling back a stage\. /, "a lock first, from its row");
  assert.equal(blockLine(readBlock({ read: "d_cleared", reads: READS, judgment: PASS, locks: LOCKS })),
    "CLEARED. 30 of 30 paper trades judged; +4.2 bps a trade after fees and funding; beat 93% of 300 random runs.");
  assert.equal(blockLine(readBlock({ read: "basis_x_cvd", reads: READS })), NOT_REGISTERED_LINE);
  assert.equal(blockLine(readBlock({ read: "c_paper", reads: null })), BLOCK_UNREAD_LINE);
  // Pure: the same block gives the same line; a row's numbers change the line only through that row.
  assert.equal(blockLine(a), blockLine(JSON.parse(JSON.stringify(a))));
  const fewer = readBlock({ read: "a_testing", reads: [{ ...READS[0], gates: [{ key: "events", now: 29, bar: 30, met: false }] }] });
  assert.match(blockLine(fewer), /29 of 30 · needs 1 more/);
});

test("the one-liner's words: numbers and stage names only, no comparative words", () => {
  const src = readFileSync(new URL("./readBlock.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("export function blockLine"));
  // The CLEARED read-back says "beat 93% of 300 random runs": the one comparative allowed, bound to its number (2026-12-04).
  const strings = [...body.matchAll(/["`]([^"`]*)["`]/g)].map((m) => m[1]).join("\n").replace(/\b(did better than|beat) (\$\{[^}]+\}|[\d.]+)% of/g, "");
  assert.doesNotMatch(strings, /\b(better|worse|beat|beats|outperform|edge|proven|strong|weak|promising|likely|soon)\b/i);
});
