import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

// Quick Trade is retired (borst 2026-12-11, PR C): the Bracket Ticket is the Lab's one order path. Its rules moved with
// it (MAX_BUFFER lives in bracketTicket.mjs); its tab links land on Runs, where the Hero Table's Bracket is.
test("Quick Trade is gone: no file, no tab, no rules of its own", () => {
  for (const f of ["../pages/lab/QuickTrade.tsx", "../components/TradeChart.tsx", "./quickTradeRules.mjs"]) {
    assert.ok(!existsSync(new URL(f, import.meta.url)), `${f} is deleted`);
  }
  const lab = readFileSync(new URL("../pages/lab/index.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(lab, /QuickTrade|"quicktrade"/);
});

test("no screen still advertises the deleted Trading Score (2026-11-14)", () => {
  for (const f of ["../pages/lab/Onboarding.tsx", "../pages/lab/TraderDetail.tsx"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /trading score/i, f);
  }
});
