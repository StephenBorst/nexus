// Phase 3a (borst 2026-12-17): keep the cold /lab, /perp and "/" graphs small. Measured on the sourcemapped build vs main
// a68692a: /lab route JS 621,576 → 266,163 B gzip, /perp and "/" 594 KB → 531 KB. These pins keep it that way.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { THESIS_DRAFT_KEY } from "./thesisDraft.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const lab = read("../pages/lab/index.tsx");
const lazyTabs = read("../pages/lab/labTabs.lazy.ts");

const TAB_MODULES = [
  "./AnalyticsView", "./TradeLog", "./ThesisView", "./AgentView", "./CopiesView", "./MarketIntel", "./NewsWire",
  "./MarketTable", "./FlowMap", "./SmartMoneyView", "./MispricedBoard", "./CatalystBoard", "./ForecastDivergence",
  "./QSignals", "./DeepBoard", "./PositioningBoard", "./FundingVenues", "./EventsCalendar", "@/components/HoldersRoom",
];

test("the Lab imports no non-default tab statically: each loads on demand from labTabs.lazy.ts", () => {
  for (const m of TAB_MODULES) {
    assert.doesNotMatch(lab, new RegExp(`from ["']${m.replace(/[./@]/g, "\\$&")}["']`), `${m} must not be a static import of the Lab`);
    assert.match(lazyTabs, new RegExp(`import\\(["']${m.replace(/[./@]/g, "\\$&")}["']\\)`), `${m} has a loader`);
  }
  assert.match(lab, /from "\.\/labTabs\.lazy"/);
  assert.match(lab, /<Suspense fallback=\{<TabLoading \/>\}>/, "the tab area waits in one Suspense");
  assert.match(lab, /useEffect\(\(\) => prefetchLabTabs\(\), \[\]\)/, "the idle prefetch starts once and stops on unmount");
  assert.doesNotMatch(lazyTabs, /from ["']\.\/(?!.*lazy)[A-Z]\w+["']/, "the loader file imports no tab statically either");
});

test("every loader is prefetched, once, after the page has loaded and gone idle (the overlays' rule), not on Data Saver", () => {
  const keys = [...lazyTabs.slice(lazyTabs.indexOf("LAB_TAB_LOADERS = {"), lazyTabs.indexOf("} as const;")).matchAll(/^\s+(\w+): shareLoad\(/gm)].map((m) => m[1]);
  const order = [...lazyTabs.slice(lazyTabs.indexOf("PREFETCH_ORDER"), lazyTabs.indexOf("]);", lazyTabs.indexOf("PREFETCH_ORDER"))).matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.equal(keys.length, 19);
  assert.deepEqual([...order].sort(), [...keys].sort(), "PREFETCH_ORDER names every loader exactly once");
  assert.match(lazyTabs, /scheduleDeferredMount\(window,/);
  assert.match(lazyTabs, /saveData/);
  assert.match(lazyTabs, /for \(const key of PREFETCH_ORDER\)[\s\S]*?await LAB_TAB_LOADERS\[key\]\(\)/, "one chunk at a time");
});

test("the draft key lives in its own module: ThesisView + the Trade position button never pull the copilot tool config", () => {
  assert.equal(THESIS_DRAFT_KEY, "nexus_thesis_draft");
  for (const p of ["../pages/lab/ThesisView.tsx", "../components/PositionCallButton.tsx"]) {
    const s = read(p);
    assert.doesNotMatch(s, /from ["']@\/config\/assistantTools["']/, p);
    assert.match(s, /import \{ THESIS_DRAFT_KEY \} from "@\/lib\/thesisDraft\.mjs";/, p);
  }
  assert.match(read("../config/assistantTools.ts"), /export \{ THESIS_DRAFT_KEY \};/, "the old import path keeps working");
});

test("the $NEXUS tier read loads viem only when a balance is read", () => {
  const tier = read("../hooks/useNexusTier.ts");
  assert.doesNotMatch(tier, /^import [^;]*from ["']viem(\/chains)?["']/m, "no static viem import");
  assert.match(tier, /Promise\.all\(\[import\("viem"\), import\("viem\/chains"\)\]\)/);
  assert.match(tier, /\.catch\(\(e\) => \{ viemLoad = null; throw e; \}\)/, "a failed download is retried on the next read");
});
