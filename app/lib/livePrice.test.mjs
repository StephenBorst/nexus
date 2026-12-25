import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveMark, liveChange24h } from "./livePrice.mjs";

test("one price: a coin's live mark and 24h move from the shared futures rows (2026-12-04)", () => {
  const rows = { PERP_BTC_USDC: { symbol: "PERP_BTC_USDC", mark_price: 52080.1, "24h_open": 50000, "24h_close": 51000 } };
  assert.equal(liveMark(rows, "btc"), 52080.1);
  assert.equal(liveMark(rows, "ETH"), null, "not read yet = null, never 0");
  assert.equal(liveMark({ PERP_X_USDC: { mark_price: 0 } }, "X"), null);
  assert.equal(liveChange24h(rows, "BTC"), 2);
  assert.equal(liveChange24h({ PERP_X_USDC: { "24h_open": 1, "24h_close": 2 } }, "X"), null, "a bad tick (>60%) is dropped, as the tape drops it");
  assert.equal(liveChange24h(null, "BTC"), null);
});

test("the tape, the market table and the coin panel all read the one live feed", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const tape = read("../components/NexusTicker.tsx");
  assert.match(tape, /useLiveRows\(\)/);
  assert.doesNotMatch(tape, /fetch\(PROXY\)/, "the tape no longer polls its own copy");
  const table = read("../pages/lab/MarketTable.tsx");
  assert.match(table, /liveMark\(live, row\.symbol \?\? row\.coin\)/);
  assert.match(table, /liveChange24h\(live, row\.symbol \?\? row\.coin\)/);
  const panel = read("../components/MarketDrawer.tsx");
  assert.match(panel, /liveMark\(live, coin\) \?\? data\?\.price/);
  assert.match(panel, /liveChange24h\(live, coin\) \?\? data\?\.change24hPct/);
  const hook = read("../hooks/useLivePrices.ts");
  assert.match(hook, /export function useLiveRows/);
  assert.match(hook, /\.catch\(\(\) => read\(PROXY_FUTURES_URL\)\)/, "Orderly first, our proxy only when it fails");
});

test("tab names and the one-tap briefing fold (2026-12-04, fold renamed 2026-12-07)", () => {
  const lab = readFileSync(new URL("../pages/lab/index.tsx", import.meta.url), "utf8");
  // The tab names live in app/lib/labModes.mjs since the three modes (borst 2026-12-06); the words are unchanged.
  const modes = readFileSync(new URL("./labModes.mjs", import.meta.url), "utf8");
  assert.match(modes, /id: "smart", label: "Smart"/);
  assert.match(modes, /id: "thesis", label: "Call"/);
  // 2026-12-07: the "More" fold is one toggle, "Briefing & all coins"; ONE tap opens the briefing and the board, no accordion inside.
  assert.match(lab, /<Collapsible title="Briefing & all coins"[^>]*><Suspense fallback=\{<TabLoading \/>\}>\{briefing\}\{board\}<\/Suspense><\/Collapsible>/, "kept under one fold, never deleted");
  assert.doesNotMatch(lab, /<Collapsible title="More"/, "the old More fold is gone");
  assert.doesNotMatch(lab, /<Collapsible title="Every coin at a glance"/, "no inner board accordion on Runs");
  assert.match(lab, /<NexusBriefing\s+flat\b/, "the briefing renders flat inside the one fold");
  const thesis = readFileSync(new URL("../pages/lab/ThesisView.tsx", import.meta.url), "utf8");
  assert.match(thesis, /\n\s+Call\n/, "stripped Call header (2026-12-22)");
  const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.match(css, /scrollbar-width: thin; scrollbar-color: rgba\(255, 255, 255, 0\.16\) transparent;/);
});
