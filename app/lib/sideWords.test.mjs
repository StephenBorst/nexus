// The long / short colour (borst 2026-12-28, docs/brand.md rule 5): long / buy / bull = green, short / sell / bear = red, on every
// side named in the Lab. It reverses the older "a side is not money" greying. Run: node --test app/lib/sideWords.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sideParts } from "./sideWords.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const lab = (f) => code(`../pages/lab/${f}.tsx`);
const sides = (t, o) => sideParts(t, o).filter((p) => p.side).map((p) => [p.text, p.side]);

test("the colour is the side named, and the sentence is never changed", () => {
  for (const [t, want] of [
    ["betting LONG · 3", [["LONG", "LONG"]]],
    ["3 sharps SHORT · 4L/1S", [["SHORT", "SHORT"], ["4L", "LONG"], ["1S", "SHORT"]]],
    ["Crowd over-long", [["over-long", "LONG"]]],
    ["Crowd over-short", [["over-short", "SHORT"]]],
    ["FADE SHORT", [["SHORT", "SHORT"]]],
    ["callers long · smart money short", [["long", "LONG"], ["short", "SHORT"]]],
    ["your shorts: 3 of 5 won", [["shorts", "SHORT"]]],
    ["▲ LONG", [["▲ LONG", "LONG"]]],
    ["along the shortlist, 30s ago", []],
    ["Crowd balanced", []],
  ]) {
    assert.deepEqual(sides(t), want, t);
    assert.equal(sideParts(t).map((p) => p.text).join(""), t, "word for word");
  }
  assert.deepEqual(sideParts(null), []);
});

test("who pays the funding stays neutral; the side beside it doesn't", () => {
  for (const t of ["longs pay 12%/yr", "shorts pay longs".replace(" longs", ""), "a long pays about 3 cents a day"]) assert.deepEqual(sides(t), [], t);
  assert.deepEqual(sides("Longs pay 40%/yr, the top wallets sit short"), [["short", "SHORT"]]);
  assert.deepEqual(sides("Traders are paying 40%/yr to stay long BTC, so the play is FADE SHORT.", { caps: true }), [["SHORT", "SHORT"]]);
});

test("one rule for the colour: theme.ts sideColor, long / buy / up = pos, short / sell / down = neg, anything else = the ink around it", () => {
  const theme = read("../config/theme.ts");
  assert.match(theme, /export const sideColor = /);
  assert.match(theme, /\^\(long\|buy\|bull\|up\)\$\/i\.test\(s\) \? C\.pos/);
  assert.match(theme, /\^\(short\|sell\|bear\|down\)\$\/i\.test\(s\) \? C\.neg/);
  assert.match(read("../components/SideWords.tsx"), /color: sideColor\(p\.side\)/);
});

test("every Lab core surface wears it (don't grey these again)", () => {
  for (const f of ["ThesisView", "CrowdSheet", "ForecastDivergence", "SmartMoneyView", "AgentView", "DecisionBoard", "CatalystBoard", "QSignals", "LiveRead",
    "FundingRead", "TradeLog", "CopiesView", "TraderDetail", "RiskDeskPanel", "AnalyticsView", "marketMarks", "AgentPanels", "FlashBracketButton"]) {
    assert.match(lab(f), /sideColor\(|<SideWords /, f);
  }
  assert.match(lab("MarketTable"), /<SmartCount text=\{smartCell\(r\)\} side=\{f\.side\} \/>/, "Every market: the leaning side's count, nothing when they don't lean");
  assert.match(read("../components/ProjectionBand.tsx"), /<SideWords text=\{dir === "SHORT" \? "funding fade: short"/);
  assert.match(lab("StatsCards"), /<SideWords text=\{s\.label\} \/>/, "a side slice (\"Longs\") in where the money goes");
});

test("selectors: the committed side in colour, the other one fog, a suggestion in silver (never amber)", () => {
  const t = lab("ThesisView");
  assert.equal((t.match(/color: on \? sideColor\(d\) : suggested \? SUGGESTED_SIDE\.color : C\.text\.fog/g) || []).length, 2, "Quick Call + Fine-tune, one rule");
  assert.match(t, /const SUGGESTED_SIDE = \{ color: C\.info, borderColor: C\.text\.fog, borderStyle: "dashed" \} as const;/);
  assert.doesNotMatch(t, /suggestedDir === d \? "#e0a458"/, "no amber on a suggested side");
});

test("Funding read: the crowd's side and the fade's side are named side by side and never share a colour", () => {
  const f = lab("FundingRead");
  assert.match(f, /<SideWords text=\{stanceLabel\(m\.direction\)\} \/>/, "Crowd over-long = green");
  assert.match(f, /const verdictColor = isFade \? sideColor\(m\.direction\)/, "FADE SHORT = red");
  assert.match(f, /dir === "SHORT" \? "Crowd over-long" : dir === "LONG" \? "Crowd over-short"/);
  assert.match(f, /paying to be \{crowdSide\}/, "who pays stays plain text");
});

test("Flash express link: Buy green, Sell red, same treatment", () => {
  assert.match(lab("FlashBracketButton"), /color: sideColor\(spotSide\)/);
  assert.doesNotMatch(lab("FlashBracketButton"), /#3ecf8e/);
});

test("bone-filled buttons stay monochrome: green / red fails contrast on bone", () => {
  assert.match(lab("SmartMoneyView"), /background: "#ededf0"[^\n]*\n\s*\{gate \? \(gate\.pass \? `⚡ Copy \$\{side\} \$\{sym\}`/, "⚡ Copy LONG SOL is one plain string on bone");
});

test("what stays neutral: YES / NO, and Flow's two exit quadrants keep their own colour", () => {
  assert.match(lab("QSignals"), /\{s\.side \? <span style=\{\{ color: BONE/);
  const flow = lab("FlowMap");
  assert.match(flow, /SHORT_COVERING: SIGNAL\.watch,/);
  assert.match(flow, /LONG_LIQUIDATION: SILVER,/);
});

test("the poster and the agent blotter read their green / red from the tokens", () => {
  for (const f of ["SharePoster", "AgentPanels"]) assert.doesNotMatch(lab(f), /#3ecf8e|#f7525f/i, f);
});
