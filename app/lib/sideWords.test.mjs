// The long / short colour (borst 2026-12-28, docs/brand.md rule 5): long / buy / bull = green, short / sell / bear = red, on every
// side named, picked or not. No grey sides, but two exceptions (borst 2026-12-29): funding payers, Flow's exits. It reverses the older "a side is not money" greying. Run: node --test app/lib/sideWords.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sideParts } from "./sideWords.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const lab = (f) => code(`../pages/lab/${f}.tsx`);
const sides = (t) => sideParts(t).filter((p) => p.side).map((p) => [p.text, p.side]);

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
    ["2S · 7L", [["2S", "SHORT"], ["7L", "LONG"]]],
    ["longs pay 12%/yr", []],
    ["shorts pay longs", []],
    ["paying 40%/yr to stay long BTC, so the play is FADE SHORT.", [["SHORT", "SHORT"]]],
    ["Shorts are paying 41.2%/yr to stay short ETH, so the play is FADE LONG.", [["LONG", "LONG"]]],
    ["Shorts are paying to stay in while most top wallets sit long.", [["long", "LONG"]]],
    ["a long pays about 3¢ a day", []],
    ["24 longs / 4 shorts", [["longs", "LONG"], ["shorts", "SHORT"]]],
    ["Short covering", [["Short", "SHORT"]]],
    ["BUY / SELL", [["BUY", "LONG"], ["SELL", "SHORT"]]],
    ["the bull case, the bear case", [["bull", "LONG"], ["bear", "SHORT"]]],
    ["along the shortlist, 30s ago", []],
    ["buy-and-hold, how long, a short streak of days, cutting them short", []],
    ["as long as it holds, in short: a short record, 3 points short", []],
    ["Crowd balanced", []],
  ]) {
    assert.deepEqual(sides(t), want, t);
    assert.equal(sideParts(t).map((p) => p.text).join(""), t, "word for word");
  }
  assert.deepEqual(sideParts(null), []);
});

test("one rule for the colour: theme.ts sideColor, long / buy / up = pos, short / sell / down = neg, anything else = the ink around it", () => {
  const theme = read("../config/theme.ts");
  assert.match(theme, /export const sideColor = /);
  assert.match(theme, /\^\(long\|buy\|bull\|up\)\$\/i\.test\(s\) \? C\.pos/);
  assert.match(theme, /\^\(short\|sell\|bear\|down\)\$\/i\.test\(s\) \? C\.neg/);
  assert.match(read("../components/SideWords.tsx"), /color: sideColor\(p\.side\)/);
});

test("every surface that names a side wears it (don't grey these again)", () => {
  for (const f of ["ThesisView", "CrowdSheet", "ForecastDivergence", "SmartMoneyView", "AgentView", "DecisionBoard", "QSignals", "LiveRead",
    "FundingRead", "TradeLog", "CopiesView", "TraderDetail", "RiskDeskPanel", "AnalyticsView", "marketMarks", "AgentPanels", "FlashBracketButton",
    "HeroTable", "WatchlistPanel", "PaperToasts", "TheWire", "NexusBriefing", "FlowMap", "FundingVenues", "CallStarts", "ThesisAdvisor", "MarketTable", "SimComposer"]) {
    assert.match(lab(f), /sideColor\(|<SideWords /, f);
  }
  for (const f of ["components/HoldersRoom", "components/CoinCrowd", "components/MarketDrawer", "components/InspectorSections", "components/CoinPaperRuns", "components/BracketTicket",
    "components/OpenBoard", "components/OpenBoardDetail", "components/MarketStory", "components/ReadBlock", "components/SignalsNavButton", "components/XImportDialog", "components/LiveAlerts",
    "components/TimeStopReminder", "components/AwaitingFill", "pages/feed/index", "pages/feed/Contested", "pages/feed/LiveNow", "pages/feed/Resolved", "pages/feed/TakesStrip", "pages/feed/ArenaStrip",
    "pages/feed/XHandle", "pages/trader/index", "pages/trader/ProfileSynthesis", "pages/thesis/index", "pages/proof/index", "pages/proof/PaperRun", "pages/proof/ReadTable", "pages/proof/EngineOverview",
    "pages/proof/WeeklyScorecard", "pages/proof/Autopsy", "pages/proof/ShadowLane", "pages/proof/Studies", "pages/arena/index", "pages/analyze/index", "pages/intel/index", "pages/intel/IntelVisuals"]) {
    assert.match(code(`../${f}.tsx`), /sideColor\(|<SideWords /, f);
  }
  assert.match(lab("MarketTable"), /<SideWords text=\{smartCell\(r\)\} \/>/, "Every market: both counts, whichever side they lean to");
  assert.match(lab("TheWire"), /\{plain \? u : <SideWords text=\{u\} \/>\}/);
  assert.equal((lab("TheWire").match(/plain=\{r\.kind === "NEWS"\}/g) || []).length, 4, "only an outlet's own headline is printed as it wrote it");
  assert.match(read("../components/ProjectionBand.tsx"), /<SideWords text=\{dir === "SHORT" \? "funding fade: short"/);
  assert.match(lab("StatsCards"), /<SideWords text=\{s\.label\} \/>/, "a side slice (\"Longs\") in where the money goes");
});

test("selectors: both sides always in colour; the pick is the bright pill, a suggestion a dashed rim", () => {
  const t = lab("ThesisView");
  assert.equal((t.match(/color: sideColor\(d\), fontWeight: on \? 700 : 500/g) || []).length, 2, "Quick Call + Fine-tune, one rule");
  assert.match(t, /const SUGGESTED_SIDE = \{ borderColor: C\.text\.fog, borderStyle: "dashed" \} as const;/, "the rim says suggested, the word keeps its colour");
  assert.match(lab("SimComposer"), /color: col,/);
  assert.match(code("../components/BracketTicket.tsx"), /const sideChip = \(on: boolean, s: Side\)[^\n]*color: sideColor\(s\)/);
  assert.match(code("../components/XImportDialog.tsx"), /<SideWords text=\{s === "LONG" \? "↑ Long" : "↓ Short"\} \/>/);
});

test("Funding read: the crowd's side and the fade's side are named side by side and never share a colour", () => {
  const f = lab("FundingRead");
  assert.match(f, /<SideWords text=\{stanceLabel\(m\.direction\)\} \/>/, "Crowd over-long = green");
  assert.match(f, /const verdictColor = isFade \? sideColor\(m\.direction\)/, "FADE SHORT = red");
  assert.match(f, /dir === "SHORT" \? "Crowd over-long" : dir === "LONG" \? "Crowd over-short"/);
  assert.match(f, /paying to be \{crowdSide\}/, "who pays stays in ink");
  assert.match(f, /color: sideColor\("LONG"\)[^\n]*◄ FADE LONG/, "both poles, always");
  assert.match(f, /color: sideColor\("SHORT"\)[^\n]*FADE SHORT ►/);
});

test("Flash express link: Buy green, Sell red, same treatment", () => {
  assert.match(lab("FlashBracketButton"), /color: sideColor\(spotSide\)/);
  assert.doesNotMatch(lab("FlashBracketButton"), /#3ecf8e/);
});

// Green on bone is 1.7:1 and red on bone 2.8:1: unreadable. So a button that names a side is dark, never bone.
test("a button that names a side is dark, so the side can wear its colour", () => {
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const side of ["#3ecf8e", "#f7525f"]) { assert.ok(ratio(side, "#ededf0") < 3, "fails on bone"); assert.ok(ratio(side, "#181b20") >= 4.5, "passes on the raised step"); }
  const s = lab("SmartMoneyView");
  assert.match(s, /className="nx-pill-silver" onClick=\{\(\) => \{ if \(gate\?\.pass\) onConfirm\(\); \}\}/, "⚡ Copy LONG SOL");
  assert.match(s, /<SideWords text=\{gate \? \(gate\.pass \? `Copy \$\{side\} \$\{sym\}`/);
});

// borst 2026-12-29: who PAYS the funding is a fact about the fee, not a side to take, so it stays in ink everywhere (the rule is in sideParts).
test("funding payers stay in ink on every Lab screen; the snapshot bar's own counts keep their colours", () => {
  assert.match(lab("MarketTable"), /title=\{f\.high \? f\.paysText : undefined\}/);
  assert.doesNotMatch(lab("ThesisView"), /<SideWords text=\{formFunding/);
  assert.match(lab("CallStarts"), /color: FOG \}\}>\{c\.fact\}<\/span>/);
  const vis = code("../pages/intel/IntelVisuals.tsx");
  assert.match(vis, /\{b \? "longs pay" : "unread"\}/);
  assert.doesNotMatch(vis, /<SideWords text=\{b \? "longs pay"|<SideWords text=\{t\.funding/);
  assert.match(vis, /\{t\.funding \? `per 8h · \$\{t\.side\}` : "OI ÷ 24h volume"\}/);
  assert.match(lab("ForecastDivergence"), /\{read\.read\}<\/div>/);
  assert.doesNotMatch(lab("ForecastDivergence"), /<SideWords/);
});

test("what stays neutral: YES / NO. Flow's two exit quadrants wear one colour for the whole name, never a green LONG or red SHORT", () => {
  assert.match(lab("QSignals"), /\{s\.side \? <span style=\{\{ color: BONE/);
  const flow = lab("FlowMap");
  assert.match(flow, /SHORT_COVERING: SIGNAL\.watch,/);
  assert.match(flow, /LONG_LIQUIDATION: SILVER,/);
  assert.match(flow, /<FlowWords svg text=\{q\.label\} \/>/);
  assert.match(flow, /const EXIT_RE = \/\(short\[ -\]covering\|long liquidation\)\/i;/);
  assert.equal((flow.match(/<SideWords /g) || []).length, 3, "inside FlowWords, the Long / Short pair and the paper-run links only")
});

test("the poster and the agent blotter read their green / red from the tokens", () => {
  for (const f of ["SharePoster", "AgentPanels"]) assert.doesNotMatch(lab(f), /#3ecf8e|#f7525f/i, f);
});

// docs/brand.md: an "against" stance is monochrome; a conflict warning is a caution and stays amber.
test("Funding read: the AGAINST tag is monochrome, conflict warnings stay amber", () => {
  const f = lab("FundingRead");
  assert.equal((f.match(/C\.accent : C\.text\.muted\) : undefined/g) || []).length, 2, "Smart $ and Callers tags");
  assert.doesNotMatch(f, /tagTone=\{[^\n]*SIGNAL\.watch/);
  assert.match(f, /color: SIGNAL\.watch \}\}><Bolt \/>they disagree/);
  assert.match(f, /v\.tone === "aligned" \? C\.accent : SIGNAL\.watch/);
});
