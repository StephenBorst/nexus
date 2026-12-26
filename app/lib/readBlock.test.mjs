// The read block (app/lib/readBlock.mjs + app/components/ReadBlock.tsx): running / stopped, live or paper only, its record in
// plain numbers, and your run only with a wallet whose run it is. One component on /proof, the paper page and the Agent tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readBlock, blockView, recordLine, statusWordOf, NOT_REGISTERED_LINE, BLOCK_UNREAD_LINE, MINE_UNREAD_LINE, LIVE_LINE, PAPER_ONLY_LINE, PAIRS_SHOWN } from "./readBlock.mjs";
import { OWN_RUN_LINE, GAP_SIGN_LINE } from "./executionGap.mjs";

const reg = (axis, over = {}) => ({ axis, status: "running", live: false, registeredAt: "2026-11-08T00:00:00Z", numbers: { events: 85, meanR: 0.31, beatsRandomPct: 99.2, bets: { days: 40, pct: 71.2 } }, ...over });
const READS = [reg("a_run"), reg("b_live", { live: true }), reg("c_stopped", { status: "stopped", live: true })];
const GAP = {
  ok: true, read: "a_run", refWallet: "0xref", house: true, line: "Paired 3 of the read's own 4 trades · missed 1 · extra 0.",
  note: "Both runs are paper.", runs: { mine: { count: 3 }, ref: { count: 4 } },
  pairs: Array.from({ length: 7 }, (_, i) => ({ coin: "ETH", side: "LONG", refOpenedAt: `t${i}`, lagMin: 1, entryBps: 2, refR: 1.5, myR: 1.4 })),
};
const view = (read, over = {}, size = "full") => blockView(readBlock({ read, reads: READS, ...over }), size);

test("the switches as served: running, live, stopped; a stopped read is never live", () => {
  assert.deepEqual([view("a_run").statusWord, view("a_run").live, view("a_run").money], ["Running", false, PAPER_ONLY_LINE]);
  assert.deepEqual([view("b_live").statusWord, view("b_live").live, view("b_live").money], ["Running · Live", true, LIVE_LINE]);
  assert.deepEqual([view("c_stopped").statusWord, view("c_stopped").live, view("c_stopped").money], ["Stopped", false, PAPER_ONLY_LINE]);
  for (const live of ["true", 1, undefined, null]) assert.equal(statusWordOf(reg("x", { live })), "Running", "only true is live");
});

test("the record in plain numbers: no bar, no verdict, a missing number left out", () => {
  assert.equal(view("a_run").line, "85 signals since Nov 8 · average +0.31R · beat 71% of random tries over 40 separate bets", "the same number as /proof's column");
  assert.equal(recordLine(reg("x", { numbers: { events: 1, meanR: -0.5, beatsRandomPct: null } })), "1 signal since Nov 8 · average −0.50R");
  assert.equal(recordLine(reg("x", { numbers: { events: 44, meanR: 0.51, beatsRandomPct: 100, bets: { days: 6, pct: null } } })), "44 signals since Nov 8 · average +0.51R · 6 separate bets, too few to compare with random");
  assert.equal(recordLine(reg("x", { numbers: { events: 0, meanR: 0, beatsRandomPct: null } })), "0 signals since Nov 8");
  assert.equal(recordLine(reg("x", { numbers: null })), "Its record is unread right now.");
});

test("your run: compact = counts + line; full = + pairs, the note and the sign line; never more than the cap", () => {
  const c = view("a_run", { wallet: "0xme", gap: GAP }, "compact").mine;
  assert.deepEqual([c.runs, c.line, c.own, c.pairs], [GAP.runs, GAP.line, OWN_RUN_LINE, undefined]);
  const f = view("a_run", { wallet: "0xme", gap: GAP }).mine;
  assert.deepEqual([f.pairs.length, f.sign, f.note], [PAIRS_SHOWN, GAP_SIGN_LINE, GAP.note]);
});

test("no wallet, another read's run, or the read's own wallet: the your-run half is hidden", () => {
  assert.equal(view("a_run", { wallet: null, gap: GAP }).mine, null);
  assert.equal(view("a_run", { wallet: "0xme", gap: null }).mine, null, "no run of it");
  assert.equal(view("b_live", { wallet: "0xme", gap: GAP }).mine, null, "a run of another read");
  assert.equal(view("a_run", { wallet: "0xref", gap: { ...GAP, self: true } }).mine, null, "the read's own wallet");
  assert.deepEqual(view("a_run", { wallet: "0xme", gap: "failed" }).mine, { unread: true, line: MINE_UNREAD_LINE });
});

test("not a registered read says one line; an unread board says unread, never a guess", () => {
  for (const read of [null, "basis_x_cvd"]) assert.deepEqual(view(read), { kind: "none", line: NOT_REGISTERED_LINE });
  assert.deepEqual(blockView(readBlock({ read: "a_run", reads: null })), { kind: "unread", line: BLOCK_UNREAD_LINE });
});

test("no stage, bar or claim word in the block's copy, no money colours", () => {
  for (const f of ["./readBlock.mjs", "../components/ReadBlock.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*\*[\s\S]*?\*\//g, "");
    // The one allowed comparative: "beat N% of", bound to its number.
    const strings = [...src.matchAll(/["`]([^"`]*)["`]/g)].map((m) => m[1]).join("\n").replace(/\bbeat \$\{[^}]+\}% of/g, "");
    assert.doesNotMatch(strings, /\b(better|worse|beat|beats|beaten|outperform|edge|proven|ahead|behind|CLEARED|stage|requirements)\b/i, f);
    assert.doesNotMatch(src, /C\.pos|C\.neg/, `${f}: no money colours`);
  }
});

test("one component on /proof's rows, the paper page and the Agent tab", () => {
  for (const f of ["../pages/proof/PaperRun.tsx", "../pages/lab/AgentView.tsx", "../components/OpenBoardDetail.tsx"]) assert.match(readFileSync(new URL(f, import.meta.url), "utf8"), /<ReadBlock read=/, f);
  assert.match(readFileSync(new URL("../components/ReadBlock.tsx", import.meta.url), "utf8"), /part(<[^>]+>)?\("board"\)/, "the served scoreboard, through the Lab snapshot");
});
