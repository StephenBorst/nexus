// The one hand-off from a market surface to the Thesis Engine (callHandoff.ts). Run: node --test app/lib/callHandoff.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the drawer and the market table ask for the side and hand off through ONE shared draft contract", () => {
  // Since 2026-12-05 the hand-off is a URL (callLink.mjs, callLink.test.mjs); the drawer and table still ask for the side.
  const handoff = readFileSync(new URL("./callHandoff.ts", import.meta.url), "utf8");
  assert.match(handoff, /callHref\(\{ market, side, chosen, source, facts \}\)/);
  const drawer = readFileSync(new URL("../components/MarketDrawer.tsx", import.meta.url), "utf8");
  const table = readFileSync(new URL("../pages/lab/CoinSheet.tsx", import.meta.url), "utf8");
  // + what the trader saw at the tap as facts (PR B, 2026-12-11; handoffFacts.test.mjs pins them)
  assert.match(drawer, /handOffCall\(resolvePerpSymbol\(coin, Object\.keys\(live \|\| \{\}\)\), side, navigate, "market-drawer", \{ facts \}\)/);
  // the table's row carries its own listed market (feeRow's `symbol`), so there is nothing to resolve
  assert.match(table, /onSide=\{\(side\) => \{ close\(\); handOffCall\(r\.symbol, side, navigate, "market-table", \{ facts: /);
  for (const src of [handoff, drawer, table]) assert.doesNotMatch(src, /From the \$\{coin\} market drawer/, "no machine-written note in the trader's call");
});

test("the Thesis Engine keeps a chosen side and builds on arrival", () => {
  const src = readFileSync(new URL("../pages/lab/ThesisView.tsx", import.meta.url), "utf8");
  assert.match(src, /if \(d\.sideChosen\)/);
  assert.match(src, /pendingDraft\.current/);
});
