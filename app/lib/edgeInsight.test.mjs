// Tests for TRADING INSIGHT gating & wording (app/config/edge.ts, NexusAssistant.tsx, ForkSheet.tsx).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

async function loadComputeEdge() {
  const raw = read("../config/edge.ts").replace(
    'import { bareTicker } from "@/utils/utils";',
    'const bareTicker = (s) => String(s).replace(/^PERP_/, "").replace(/_USDC.*$/, "");'
  );
  const { outputText } = ts.transpileModule(raw, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
  return mod.computeEdge;
}

test("computeEdge: requires >= 3 closed trades per symbol before flagging bleeding/strongest insights", async () => {
  const computeEdge = await loadComputeEdge();

  const oneLoss = computeEdge([{ symbol: "PERP_SOL_USDC", pnl: -42, side: "LONG" }]);
  assert.deepEqual(oneLoss.weaknesses, [], "1 losing trade must not flag bleeding / 0% win rate");
  assert.deepEqual(oneLoss.strengths, []);
  assert.equal(oneLoss.sample_note, "Only 1 closed trade — treat this as directional, not conclusive.");

  const twoLosses = computeEdge([
    { symbol: "PERP_SOL_USDC", pnl: -20, side: "LONG" },
    { symbol: "PERP_SOL_USDC", pnl: -30, side: "LONG" },
  ]);
  assert.deepEqual(twoLosses.weaknesses, [], "2 losing trades must not flag bleeding");
  assert.equal(twoLosses.sample_note, "Only 2 closed trades — treat this as directional, not conclusive.");

  const threeLosses = computeEdge([
    { symbol: "PERP_SOL_USDC", pnl: -20, side: "LONG" },
    { symbol: "PERP_SOL_USDC", pnl: -30, side: "LONG" },
    { symbol: "PERP_SOL_USDC", pnl: -10, side: "LONG" },
  ]);
  assert.ok(threeLosses.weaknesses.some((w) => w.includes("Bleeding on SOL: 0% win rate over 3 trades (-$60).")));
  assert.ok(threeLosses.weaknesses.some((w) => w.includes("Bleeding long: -$60 over 3 trades")));

  const oneWin = computeEdge([{ symbol: "PERP_BTC_USDC", pnl: 100, side: "SHORT" }]);
  assert.deepEqual(oneWin.strengths, [], "1 winning trade must not flag strongest");

  const threeWins = computeEdge([
    { symbol: "PERP_BTC_USDC", pnl: 50, side: "SHORT" },
    { symbol: "PERP_BTC_USDC", pnl: 30, side: "SHORT" },
    { symbol: "PERP_BTC_USDC", pnl: 20, side: "SHORT" },
  ]);
  assert.ok(threeWins.strengths.some((s) => s.includes("Strongest on BTC: 100% win rate over 3 trades (+$100).")));
});

test("NexusAssistant hides Ask me CTA without key/PRO and uses Obsidian Mercury insight box", () => {
  const src = read("../components/NexusAssistant.tsx");
  assert.match(src, /const cta = \(s: string\) => \(ready \? ` \$\{s\}` : ""\);/);
  assert.doesNotMatch(src, /background: "#2a1a00", border: "1px solid #4a3a00"/, "old amber block removed");
  assert.match(src, /if \(typeof d\?\.seed === "string" && d\.seed\)/, "handles pre-seeded Ask input");
});

test("ForkSheet bridges to Ask via pre-seeded nexus:assistant-ask event", () => {
  const src = read("../components/ForkSheet.tsx");
  assert.match(src, /Tweak in Nexus\s*<\/button>/);
  assert.match(src, /detail: \{ seed \}/);
});
