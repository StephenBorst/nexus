// The Lab's deep boards say what they measure (Lab pass 2026-11-28). Run: node --test app/lib/deepBoards.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const visible = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

test("Crowd: funding beside the wallets is a fact about two inputs, never confluence or conviction; sides in ink", () => {
  const ui = visible(read("../pages/lab/CrowdBoard.tsx")), rules = visible(read("./crowdBoard.mjs"));
  for (const s of [ui, rules]) assert.doesNotMatch(s, /confluence|conviction|\bedge\b|\bscore\b|better odds|smart money/i);
  assert.doesNotMatch(ui, /C\.pos|C\.neg|"#3ecf8e"|"#f7525f"/);
  assert.match(rules, /The two together aren’t measured/);
});

test("Funding board: the ungraded FADE verdict doesn't wear the scoreboard's ◆", () => {
  const s = visible(read("../pages/lab/FundingRead.tsx"));
  assert.doesNotMatch(s, /`◆ FADE \$\{m\.direction\}`|"◆ WATCHING"/);
});

test("Catalysts: the event→market mapping is a fixed rule, not 'a trade you can take'; sides in ink; fits a phone", () => {
  const s = visible(read("../pages/lab/CatalystBoard.tsx"));
  assert.doesNotMatch(s, /your trades|A TRADE YOU CAN TAKE|short CL|long NAS/);
  assert.doesNotMatch(s, /direction === "LONG" \? C\.pos : C\.neg|RISK_ON" \? C\.pos/);
  assert.match(s, /not measured/);
  assert.match(s, /minmax\(min\(340px, 100%\), 1fr\)/);
});

test("Q Signals: Quotient's conviction and model gap in ink, never money green", () => {
  const s = visible(read("../pages/lab/QSignals.tsx"));
  assert.doesNotMatch(s, /tier >= 3 \? POS/);
  assert.doesNotMatch(s, /upside <b style=\{\{ color: POS/);
  assert.doesNotMatch(s, /perp\.direction === "LONG" \? POS : NEG/);
  assert.doesNotMatch(s, /◆ Stake thesis/);
});
