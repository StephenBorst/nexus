// The Lab synthesis pass (borst 2026-12-06): three modes, the Hero Table as a dumb renderer, the Inspector drawer, the Wire
// on first paint. Run: node --test app/lib/labModes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LAB_MODES, TOOL_TABS, normTab, modeOfTab, tabFromParams, toolTabs } from "./labModes.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const q = (s) => new URLSearchParams(s);

test("one row: Boards · Flow · Smart · Call · Auto; the rest under More (2026-12-22)", () => {
  assert.deepEqual(LAB_MODES.map((m) => m.label), ["Boards", "Flow", "Smart", "Call", "Auto"]);
  assert.deepEqual(TOOL_TABS.filter((t) => !t.more).map((t) => t.label), ["Boards", "Flow", "Smart", "Call", "Auto"]);
  assert.deepEqual(TOOL_TABS.filter((t) => t.more).map((t) => t.id), ["copies", "tradelog", "analytics", "holders"]);
  assert.deepEqual(toolTabs("boards", false).map((t) => t.id), ["boards", "flow", "smart", "thesis", "agent"]);
  assert.equal(toolTabs("boards", true).length, TOOL_TABS.length, "More + shows the whole row");
  assert.equal(toolTabs("analytics", false).length, TOOL_TABS.length, "a More tab open = the full row, never orphaned");
});

test("every old link still lands; Runs folded into Proof", () => {
  assert.equal(tabFromParams(q("")), "boards", "Boards is the home");
  for (const t of ["boards", "flow", "smart", "thesis", "agent", "copies", "holders", "tradelog", "analytics", "proof"]) assert.equal(tabFromParams(q(`tab=${t}`)), t, t);
  for (const t of ["intel", "runs", "home", "shelf"]) assert.equal(tabFromParams(q(`tab=${t}`)), "proof", `${t} folds into Proof`);
  assert.equal(tabFromParams(q("tab=quicktrade")), "boards");
  // Phone alerts and shared links carry a coin: Proof would drop it on a phone (the redirect to /proof).
  for (const t of ["intel", "runs", "home"]) assert.equal(tabFromParams(q(`tab=${t}&market=ETH`)), "boards", `${t} with a coin stays in the Lab`);
  assert.equal(tabFromParams(q("tab=intel&guest=1&play=BTC")), "boards");
  assert.equal(tabFromParams(q("tab=proof&market=ETH")), "proof", "a Proof link is still a Proof link");
  assert.equal(tabFromParams(q("tab=mispriced")), "smart");
  assert.equal(tabFromParams(q("lens=funding")), "boards");
  assert.equal(tabFromParams(q("paper=btc_lead_lag")), "agent");
  assert.equal(tabFromParams(q("mode=proof")), "proof");
  assert.equal(tabFromParams(q("mode=call")), "thesis");
  assert.equal(tabFromParams(q("mode=auto")), "agent");
  assert.equal(tabFromParams(q("mode=tools")), "boards");
  assert.equal(modeOfTab("proof"), "proof");
  assert.equal(modeOfTab("thesis"), "call");
  assert.equal(normTab("<script>"), null);
});

test("(a) the Hero Table draws the server's five columns and runs no client math", () => {
  const ui = src("pages/lab/HeroTable.tsx");
  assert.match(ui, /hero\.columns\.map\(/, "headers come from the payload");
  for (const k of ["r.asset", "r.engine", "r.read", "r.style", "r.paper", "r.action"]) assert.ok(ui.includes(k), k);
  assert.doesNotMatch(ui, /\.sort\(|\.filter\(|Math\.|reduce\(/, "no sorting, filtering or arithmetic in the browser");
  assert.doesNotMatch(ui, /from "@\/lib\/marketTable\.mjs"|from "@\/lib\/heroTable\.mjs"/, "no grading or table rules imported");
  assert.match(ui, /view\.idx\.map\(\(i\) => hero\.rows\[i\]\)/, "a pill picks the server's own row list for that view");
  assert.match(ui, /inView\.slice\(0, hero\.first\)/, "Show all only reveals rows the server already sent, in its order");
  assert.doesNotMatch(ui, /Inspect <|r\.action\} </, "no separate Inspect button: the card itself opens the drawer");
  const grid = ui.match(/const GRID = "([^"]+)"/)[1];
  assert.equal(grid.trim().split(/\s+(?![^(]*\))/).length, 5, "five columns on desktop");
  // and the server's own column list is five
  return import("./heroTable.mjs").then(({ HERO_COLUMNS }) => assert.equal(HERO_COLUMNS.length, 5));
});

test("(b) a row tap opens the Inspector with its read pinned; Advanced starts collapsed", () => {
  const ui = src("pages/lab/HeroTable.tsx");
  assert.match(ui, /openMarket\(r\.coin, r\.axis\)/);
  assert.match(ui, /onKeyDown: pressKey\(open\)/, "keyboard too");
  const drawer = src("components/MarketDrawer.tsx");
  assert.match(drawer, /width: 440/, "a 440 px slide-over on desktop");
  assert.match(drawer, /maxHeight: "86dvh"/, "a bottom sheet on a phone");
  assert.match(drawer, /background: "rgba\(0,0,0,0\.55\)"/, "a dark scrim");
  assert.match(drawer, /<InspectorSections coin=\{coin\} pinned=\{read\}/);
  assert.match(drawer, /setRead\(pinnedRead\(d\?\.read\)\)/);
  const insp = src("components/InspectorSections.tsx");
  assert.match(insp, /const \[advancedOpen, setAdvancedOpen\] = useState\(false\)/, "Advanced collapsed by default");
  assert.match(insp, /aria-expanded=\{advancedOpen\}/);
  assert.ok(insp.indexOf("<RawNumbers") < insp.indexOf("<VenueOpenInterest") && insp.indexOf("<VenueOpenInterest") < insp.indexOf("<ProPresets"), "open interest by venue sits under the raw numbers");
  assert.ok(insp.indexOf("<RawNumbers") < insp.indexOf("<ProPresets") && insp.indexOf("<ProPresets") < insp.indexOf("Advanced · rules") && insp.indexOf("Advanced · rules") < insp.indexOf("<RecentFills"), "raw → PRO → Advanced → fills");
  assert.match(insp, /if \(!isPro\) \{ setLock\(p\.name\); return; \}/, "non-PRO sees the PRO note, never a dead button");
  assert.match(insp, /<ProLockNote /);
  assert.doesNotMatch(insp, /disabled=/, "no dead buttons");
  assert.match(insp, /mode: "PAPER"/, "a PRO preset lands on paper");
});

test("(c) the Wire is on Runs at first paint, never folded; no coin dock; no PAPER OPEN chips; no column pills", () => {
  const lab = src("pages/lab/index.tsx");
  assert.match(lab, /tabFromParams\(searchParams\)/, "Runs by default");
  const runs = lab.slice(lab.indexOf("const runs = wide ?"), lab.indexOf("return <>{runs}<WatchlistPanel />"));
  // Wide: the Wire's rail left, the Hero Table right. Phone (borst 2026-12-10): the Hero Table first, then the Wire.
  const [wideLayout, phoneLayout] = runs.split(") : ");
  assert.ok(phoneLayout, "both layouts present");
  assert.ok(wideLayout.indexOf("<TheWire") >= 0 && wideLayout.indexOf("<TheWire") < wideLayout.indexOf("<RunsBoard"), "wide: the Wire, then the board");
  assert.ok(phoneLayout.indexOf("<RunsBoard") >= 0 && phoneLayout.indexOf("<RunsBoard") < phoneLayout.indexOf("<TheWire"), "phone: the board, then the Wire");
  assert.equal((runs.match(/<TheWire /g) || []).length, 2, "both layouts render the Wire");
  assert.doesNotMatch(runs, /hideRuns/, "the Wire has no open-runs card to hide");
  assert.doesNotMatch(runs, /Collapsible/, "never behind a fold");
  assert.doesNotMatch(lab, /<MarketDock|PaperCoinChips|<LabPipelineBar/);
  assert.doesNotMatch(src("pages/lab/MarketTable.tsx"), /TABLE_TABS\.map/);
  assert.match(lab, /<PaperToasts \/>/, "fills arrive as toasts");
  // The Proof tab IS /proof's page (borst 2026-12-11), not a copy of it; the Shelf tab and its Clone handler are gone.
  assert.match(lab, /const ProofPage = lazy\(\(\) => import\("\.\.\/proof"\)\)/, "one page, lazily loaded");
  assert.match(lab, /activeTab === "proof"[\s\S]{0,400}<ProofPage embedded \/>/, "the Proof tab renders the page, embedded");
  assert.doesNotMatch(lab, /StrategyShelf|activeTab === "shelf"|\(from the Shelf\)/, "no Shelf tab in the Lab");
  assert.ok(!LAB_MODES.some((m) => m.id === "shelf" || m.tab === "shelf"), "no Shelf mode");
});

test("phone: every Lab link that names the Proof tab is a /proof redirect; the others stay in the Lab", async () => {
  const { opensProofTab } = await import("./labModes.mjs");
  for (const s of ["tab=proof", "tab=shelf", "tab=intel", "tab=runs", "mode=proof", "mode=shelf", "tab=proof&mode=flow"]) assert.equal(opensProofTab(q(s)), true, s);
  for (const s of ["", "tab=flow", "tab=boards", "mode=flow", "mode=tools", "tab=agent&mode=proof", "lens=funding", "paper=x", "tab=nope"]) assert.equal(opensProofTab(q(s)), false, s);
  assert.equal(opensProofTab(null), false);
});
