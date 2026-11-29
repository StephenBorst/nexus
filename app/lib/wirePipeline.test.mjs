// The Lab's pipeline bar + the Wire's paper peeks (app/lib/wirePipeline.mjs): the same counts /proof prints, the same
// verdict reading as the badge, one trade's R per peek, never a sum.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slimJudgment, judgmentAxes, pipelineStatus, paperPeeks, peekLine, PEEKS_LINE, BAR_LINE } from "./wirePipeline.mjs";
import { boardGroups } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";
import { statusLine } from "./readTable.mjs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";

const root = (p) => new URL(`../../${p}`, import.meta.url);
const houseAxis = Object.keys(HOUSE_PAPER_IDS)[0];
const reads = [
  { axis: "own", stage: "PAPER", paperWallet: "0x1", numbers: { events: 152 } },
  { axis: houseAxis, stage: "TRADEABLE", paperWallet: null, numbers: { events: 60 } },
  { axis: "no_run", stage: "TRADEABLE", paperWallet: null, numbers: { events: 60 } },
  { axis: "lead", stage: "LEAD", numbers: { events: 80 } },
  { axis: "testing", stage: "REGISTERED", numbers: { events: 9 } },
];
const sc = { axes: reads.map((r) => ({ name: r.axis, label: `${r.axis} label (aside)` })), pipeline: { reads } };

test("the Lab's line is /proof's line: statusCounts(boardGroups(...)) through the same judgments and locks", () => {
  const judgments = { own: slimJudgment({ recorded: true, verdict: "PASS", randomCheck: { verdict: "BEAT", pctBeaten: 92, usable: 300 }, target: 30 }) };
  for (const [j, locks] of [[{}, {}], [judgments, {}], [judgments, { own: { lostStage: "PAPER" } }]]) {
    const proof = statusLine(statusCounts(boardGroups(sc.axes, reads, [], { judgments: j, locks })));
    assert.equal(pipelineStatus(sc, { judgments: j, locks }).line, proof);
  }
  assert.equal(pipelineStatus(sc, { judgments }).line, "1 cleared · 3 leads · 1 still testing");
  assert.equal(pipelineStatus(sc, { judgments, locks: { own: { lostStage: "PAPER" } } }).line, "0 cleared · 4 leads · 1 still testing", "a lock holds the badge back");
  assert.equal(pipelineStatus({}), null);
});

test("one verdict rule: the badge's reads and the slim shape are shared with usePaperJudgments", () => {
  assert.deepEqual(judgmentAxes(reads), ["own", houseAxis], "Tradeable / Paper with a wallet or a house run");
  assert.deepEqual(judgmentAxes(reads, { anyStage: true }), ["own", houseAxis]);
  assert.deepEqual(slimJudgment({ recorded: true, verdict: "FAIL", target: 30 }), { recorded: true, verdict: "FAIL", random: undefined, randomPct: null, randomUsable: null, target: 30 });
  assert.equal(slimJudgment(null), null);
  const hook = readFileSync(root("app/hooks/usePaperJudgments.ts"), "utf8");
  assert.match(hook, /slimJudgment\(j\)/, "the hook slims through the one copy");
  assert.match(hook, /judgmentAxes\(reads, \{ anyStage \}\)/, "and picks its reads through it");
});

test("a peek = a read holding an open paper trade: count of 30, the open trade, the last close with ITS R", () => {
  const runs = {
    own: { ok: true, count: 17, target: 30, open: { coin: "BTC", side: "LONG", openedAt: "2026-11-27T16:01:44Z" },
      trades: [{ coin: "ETH", side: "LONG", reason: "TP", r: 1.5, closedAt: "2026-11-20T00:00:00Z" }, { coin: "BTC", side: "SHORT", reason: "SL", r: -1.1, closedAt: "2026-11-27T05:30:40Z" }, { coin: "BTC", side: "LONG", openedAt: "2026-11-27T16:01:44Z" }] },
    lead: { ok: true, count: 5, target: 30, open: { coin: "ARB", side: "SHORT", openedAt: "2026-11-28T10:00:00Z" }, trades: [] },
    testing: { ok: true, count: 3, target: 30, open: null, trades: [{ coin: "SOL", side: "LONG", reason: "SL", r: -1, closedAt: "2026-11-28T00:00:00Z" }] },
    gone: { ok: false },
  };
  const peeks = paperPeeks(sc, runs);
  assert.deepEqual(peeks.map((p) => p.axis), ["lead", "own"], "only open runs, newest open first");
  assert.equal(peeks[1].name, "own label");
  assert.equal(peekLine(peeks[1]), "17 of 30 · open BTC long · last BTC short, stop −1.10R");
  assert.equal(peekLine(peeks[0]), "5 of 30 · open ARB short");
  for (const p of peeks) assert.doesNotMatch(peekLine(p), /\$|total|sum|avg|average/i, "one trade's R, never a sum or a dollar");
  assert.match(PEEKS_LINE, /Judged once, at 30 closed trades/);
  assert.match(BAR_LINE, /Only CLEARED is a claim/);
});

test("the Lab: the bar first on home, the Wire opens on reads + paper + calls, the tape is thin and dismissible", () => {
  const lab = readFileSync(root("app/pages/lab/index.tsx"), "utf8");
  assert.match(lab, /return <><LabPipelineBar \/>\{showSplash && <LabWelcome \/>\}\{terminal\}/);
  assert.ok(lab.indexOf("</header>") < lab.indexOf("<NexusTicker thin onDismiss="), "the tape sits under the header");
  assert.match(lab, /Show the market tape/);
  const bar = readFileSync(root("app/pages/lab/LabPipelineBar.tsx"), "utf8");
  assert.match(bar, /sharedJson\(WIRE_URL\)/, "the Wire's own request");
  assert.match(bar, /unread right now/);
  const wire = readFileSync(root("app/pages/lab/TheWire.tsx"), "utf8");
  assert.match(wire, /WIRE_DEFAULT_FILTER/);
  assert.match(wire, /PAPER RUNS NOW/);
  assert.match(wire, /peekLine\(p\)/);
});

test("the token page's card: this coin's open paper trades, else a count elsewhere, else a quiet No active read", async () => {
  const { coinPeeks, coinPeekHeadline } = await import("./wirePipeline.mjs");
  const runs = [
    { axis: "a", name: "A", count: 17, target: 30, open: { coin: "ARB", side: "LONG" }, last: null },
    { axis: "b", name: "B", count: 3, target: 30, open: { coin: "PERP_ETH_USDC", side: "SHORT" }, last: null },
    { axis: "c", name: "C", count: 9, target: 30, open: { coin: "ARB", side: "SHORT" }, last: null },
  ];
  const arb = coinPeeks(runs, "arb");
  assert.equal(arb.state, "here");
  assert.deepEqual(arb.here.map((p) => p.axis), ["a", "c"], "the Wire's order kept");
  assert.equal(coinPeekHeadline(arb), "2 reads hold a paper trade on ARB right now.");
  assert.equal(coinPeeks(runs, "ETH").here[0].axis, "b", "PERP_ETH_USDC is ETH");
  const sol = coinPeeks(runs, "$SOL");
  assert.equal(sol.state, "elsewhere");
  assert.equal(coinPeekHeadline(sol), "No active read on SOL. 3 reads hold a paper trade on other coins.");
  assert.equal(coinPeekHeadline(coinPeeks([], "SOL")), "No active read.");
  assert.equal(coinPeeks(undefined, "SOL").state, "unread", "a wire without runs is unread, never 'none'");
  assert.match(coinPeekHeadline(coinPeeks(null, "SOL")), /unread/);
  for (const v of [arb, sol]) assert.doesNotMatch(coinPeekHeadline(v), /long|short|edge|proven|win/i, "a count, never a side tally or a claim");
});
