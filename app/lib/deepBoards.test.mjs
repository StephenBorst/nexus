// The Lab's deep boards say what they measure (Lab pass 2026-11-28). Run: node --test app/lib/deepBoards.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const visible = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

test("Every market: funding beside the wallets is a fact about two inputs, never confluence or conviction", () => {
  const ui = visible(read("../pages/lab/MarketTable.tsx")), rules = visible(read("./crowdBoard.mjs")), sheet = visible(read("../pages/lab/CrowdSheet.tsx"));
  for (const s of [ui, rules, sheet]) assert.doesNotMatch(s, /confluence|conviction|\bedge\b|\bscore\b|better odds/i);
  assert.doesNotMatch(rules, /C\.pos|C\.neg|"#3ecf8e"|"#f7525f"/);
  for (const s of [ui, sheet]) for (const [, on] of s.matchAll(/(\w+) [<>] 0 \? C\.(?:pos|neg)/g)) assert.match(on, /^(ch|change24hPct)$/, "P&L colours by hand = the price’s own move; a side goes through sideColor");
  for (const s of [ui, sheet]) assert.equal((s.match(/C\.(pos|neg)/g) || []).length, 2);
  assert.match(read("./marketTable.mjs"), /The two together aren’t measured/);
});

test("Funding board: the ungraded FADE verdict doesn't wear the scoreboard's ◆", () => {
  const s = visible(read("../pages/lab/FundingRead.tsx"));
  assert.doesNotMatch(s, /`◆ FADE \$\{m\.direction\}`|"◆ WATCHING"/);
});

test("Q Signals: Quotient's conviction and model gap in ink, never money green", () => {
  const s = visible(read("../pages/lab/QSignals.tsx"));
  assert.doesNotMatch(s, /tier >= 3 \? POS/);
  assert.doesNotMatch(s, /upside <b style=\{\{ color: POS/);
  assert.match(s, /color: sideColor\(s\.perp\.direction\)/, "the perp side wears its colour; YES / NO doesn't");
  assert.doesNotMatch(s, /◆ Stake thesis/);
});
