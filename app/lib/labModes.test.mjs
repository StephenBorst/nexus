// The Lab synthesis pass (borst 2026-12-06): three modes, the Hero Table as a dumb renderer, the Inspector drawer, the Wire
// on first paint. Run: node --test app/lib/labModes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LAB_MODES, TOOL_TABS, normTab, modeOfTab, tabFromParams, toolTabs } from "./labModes.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const q = (s) => new URLSearchParams(s);

test("the modes: Runs · Flow · Proof · Tools; the three tools on the bar, the rest under More", () => {
  assert.deepEqual(LAB_MODES.map((m) => m.label), ["Runs", "Flow", "Proof", "Tools"]);
  assert.deepEqual(TOOL_TABS.filter((t) => !t.more).map((t) => t.label), ["Market boards", "Smart Money", "Thesis Engine"]);
  assert.deepEqual(TOOL_TABS.filter((t) => t.more).map((t) => t.id), ["agent", "copies", "tradelog", "analytics", "holders"]);
  assert.deepEqual(toolTabs("smart", false).map((t) => t.id), ["boards", "smart", "thesis"]);
  // the phone's collapsed bar: Boards · Smart · Thesis · More + (Auto under More; Quick Trade retired 2026-12-11)
  assert.deepEqual(toolTabs("boards", false).map((t) => t.short), ["Boards", "Smart", "Thesis"]);
  assert.deepEqual(toolTabs("boards", true).map((t) => t.id), TOOL_TABS.map((t) => t.id), "More + shows the whole row, Auto trader first among the extras");
  assert.equal(toolTabs("agent", false).length, TOOL_TABS.length, "Auto trader open = the full row");
  // the trader workflow, Plan it → Run it → Prove it (borst 2026-12-11), the full row in this order
  assert.deepEqual(TOOL_TABS.map((t) => t.label), ["Market boards", "Smart Money", "Thesis Engine", "Auto trader", "Copy Trades", "Trading Log", "Analytics", "Holders Room"]);
  assert.equal(toolTabs("analytics", false).length, TOOL_TABS.length, "a More tool open = the full row, never orphaned");
});

test("every old link still lands: ?tab=, the folded tabs, ?lens=, ?paper=, ?market=, ?mode=", () => {
  assert.equal(tabFromParams(q("")), "intel");
  assert.equal(modeOfTab(tabFromParams(q(""))), "runs", "Runs is the home");
  for (const t of ["intel", "smart", "thesis", "agent", "copies", "holders", "tradelog", "analytics"]) assert.equal(tabFromParams(q(`tab=${t}`)), t, t);
  // Quick Trade retired (borst 2026-12-11, PR C): its links land on Runs, where the Hero Table's Bracket is.
  assert.equal(tabFromParams(q("tab=quicktrade")), "intel");
  assert.ok(!TOOL_TABS.some((t) => t.id === "quicktrade"));
  assert.equal(tabFromParams(q("tab=mispriced")), "smart");
  assert.equal(tabFromParams(q("tab=gaps")), "smart");
  assert.equal(tabFromParams(q("lens=funding")), "boards");
  assert.equal(tabFromParams(q("paper=btc_lead_lag")), "agent");
  assert.equal(tabFromParams(q("tab=agent&deploy=read-paper-btc_lead_lag")), "agent");
  assert.equal(tabFromParams(q("tab=thesis&call=PERP_ETH_USDC&side=LONG")), "thesis");
  assert.equal(modeOfTab(tabFromParams(q("market=ETH"))), "runs", "a coin link opens the drawer over Runs");
  // The Shelf tab became Proof (borst 2026-12-11): its old links keep landing, on the Proof tab.
  assert.equal(tabFromParams(q("mode=shelf")), "proof");
  assert.equal(tabFromParams(q("tab=shelf")), "proof");
  assert.equal(tabFromParams(q("tab=proof")), "proof");
  assert.equal(tabFromParams(q("mode=proof")), "proof");
  assert.equal(modeOfTab("proof"), "proof");
  assert.equal(tabFromParams(q("tab=flow")), "flow", "the Flow Map has its own link");
  assert.equal(tabFromParams(q("mode=flow")), "flow");
  assert.equal(modeOfTab("flow"), "flow");
  assert.equal(tabFromParams(q("mode=tools")), "boards", "the Tools mode opens Market boards");
  assert.equal(tabFromParams(q("tab=tools")), "boards");
  assert.equal(LAB_MODES.find((m) => m.id === "tools").tab, "boards", "tapping Tools lands on Market boards");
  assert.equal(modeOfTab("boards"), "tools");
  const lab = src("pages/lab/index.tsx");
  assert.match(lab, /useState<TabId>\(\(\) => \(mode === "tools" \? activeTab : "boards"\)\)/, "the remembered tool starts as Market boards");
  assert.match(lab, /setActiveTab\(t === "boards" \? \(mode === "tools"/, "the Tools pill returns to the last tool, Boards first time");
  assert.equal(normTab("<script>"), null);
  assert.equal(modeOfTab("thesis"), "tools");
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
  assert.ok(insp.indexOf("<RawNumbers") < insp.indexOf("<ProPresets") && insp.indexOf("<ProPresets") < insp.indexOf("Advanced · rules") && insp.indexOf("Advanced · rules") < insp.indexOf("<RecentFills"), "raw → PRO → Advanced → fills");
  assert.match(insp, /if \(!isPro\) \{ setLock\(p\.name\); return; \}/, "non-PRO sees the PRO note, never a dead button");
  assert.match(insp, /<ProLockNote /);
  assert.doesNotMatch(insp, /disabled=/, "no dead buttons");
  assert.match(insp, /mode: "PAPER"/, "a PRO preset lands on paper");
});

test("(c) the Wire is on Runs at first paint, never folded; no coin dock; no PAPER OPEN chips; no column pills", () => {
  const lab = src("pages/lab/index.tsx");
  assert.match(lab, /tabFromParams\(searchParams\)/, "Runs by default");
  const runs = lab.slice(lab.indexOf("const runs = wide ?"), lab.indexOf("return <><FamilyStrip isMobile={isMobile} />{runs}{showSplash && <LabWelcome />}"));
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
  for (const s of ["tab=proof", "tab=shelf", "mode=proof", "mode=shelf", "tab=proof&mode=flow", "tab=shelf&foo=1"]) assert.equal(opensProofTab(q(s)), true, s);
  for (const s of ["", "tab=flow", "tab=intel", "mode=flow", "mode=tools", "tab=agent&mode=proof", "lens=funding", "paper=x", "tab=nope"]) assert.equal(opensProofTab(q(s)), false, s);
  assert.equal(opensProofTab(null), false);
});
