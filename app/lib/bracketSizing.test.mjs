// The Bracket Ticket's flexible sizing (borst 2026-12-20, PR 4): no dollar cap on the ticket, two risk warnings that never
// block, and a typable whole-number leverage held to the market's maximum. Pure: no network, no orders.
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "./bracketTicket.mjs";
import { riskWarning, clampLeverage, ticketSize, ticketCall, ticketReadiness, RISK_WARN_PCT, RISK_WARN_USD, RISK_ACK_PCT } from "./bracketTicket.mjs";
import { RISK_PER_TRADE_MAX_USD } from "./riskSizing.mjs";
import { callInvalidReason } from "./callMath.mjs";

const RULES = { base_tick: 0.001, base_min: 0.001, min_notional: 10 };

test("the ticket has no dollar cap of its own; the agent's paper-sizing cap is untouched", () => {
  assert.equal("TICKET_RISK_MAX_USD" in T, false);
  assert.equal(RISK_PER_TRADE_MAX_USD, 1000);
  const big = ticketSize({ riskUsd: 5000, entry: 100, stop: 99, rules: RULES, leverage: 10, freeCollateral: 1e9 });
  assert.equal(big.ok, true);
  assert.equal(big.riskUsd, 5000);
});

test("the 95% margin check still limits a trade, and an unread balance still fails closed", () => {
  const s = ticketSize({ riskUsd: 5000, entry: 100, stop: 99, rules: RULES, leverage: 10, freeCollateral: 1000 });
  assert.equal(s.ok, false);
  assert.match(s.reason, /of margin at 10×; you have \$950\.00 usable/);
  assert.match(ticketSize({ riskUsd: 10, entry: 100, stop: 99, rules: RULES, leverage: 3, freeCollateral: null }).reason, /free collateral couldn’t be read/);
  assert.match(ticketSize({ riskUsd: 10, entry: 100, stop: 99, rules: RULES, leverage: null, freeCollateral: 1000 }).reason, /leverage of 1× or more/);
  const all = { atr: true, mark: true, rules: true, balance: false, positions: true };
  const size = ticketSize({ riskUsd: 10, entry: 100, stop: 99, rules: RULES, leverage: 3, freeCollateral: 1000 });
  assert.equal(ticketReadiness({ reads: all, symbol: "PERP_SOL_USDC", levels: { ok: true }, size }).ready, false);
});

test("tier 1: more than 10% of free collateral, or more than $1,000", () => {
  assert.equal(RISK_WARN_PCT, 10); assert.equal(RISK_WARN_USD, 1000); assert.equal(RISK_ACK_PCT, 25);
  assert.equal(riskWarning({ riskUsd: 100, freeCollateral: 1000 }).tier, 0, "exactly 10% is not over");
  const a = riskWarning({ riskUsd: 101, freeCollateral: 1000 });
  assert.equal(a.tier, 1);
  assert.match(a.text, /^Heavy risk: \$101\.00 is 10\.1% of your \$1,000 free collateral\./);
  const b = riskWarning({ riskUsd: 1001, freeCollateral: 1e6 });
  assert.equal(b.tier, 1);
  assert.match(b.text, /\$1,001 is more than \$1,000 on one trade/);
  assert.equal(riskWarning({ riskUsd: 1000, freeCollateral: 1e6 }).tier, 0, "exactly $1,000 is not over");
  assert.equal(riskWarning({ riskUsd: 1500, freeCollateral: null }).tier, 1, "balance unread: the dollar line still fires");
  assert.equal(riskWarning({ riskUsd: 50, freeCollateral: null }).tier, 0);
  assert.equal(riskWarning({ riskUsd: 5, freeCollateral: 0 }).tier, 0, "no free collateral: the margin check speaks, not this");
  assert.equal(riskWarning({ riskUsd: "", freeCollateral: 1000 }).tier, 0);
  assert.equal(riskWarning({ riskUsd: "abc", freeCollateral: 1000 }).tier, 0);
  assert.equal(riskWarning().tier, 0);
});

test("tier 2: 25% of free collateral or more asks for one extra tick", () => {
  assert.equal(riskWarning({ riskUsd: 249, freeCollateral: 1000 }).tier, 1);
  const c = riskWarning({ riskUsd: 250, freeCollateral: 1000 });
  assert.equal(c.tier, 2);
  assert.equal(c.pct, 25);
  assert.match(c.ackLabel, /^I’m risking \$250\.00 \(25% of my free collateral\) on this trade\.$/);
  const both = riskWarning({ riskUsd: 2000, freeCollateral: 4000 });
  assert.equal(both.tier, 2);
  assert.match(both.text, /50% of your \$4,000 free collateral and \$2,000 is more than \$1,000/);
  assert.doesNotMatch(JSON.stringify(riskWarning({ riskUsd: 300, freeCollateral: 1000 })), /should|[a-z]+_[a-z]+/);
});

test("leverage: whole numbers only, held to 1..max for this market", () => {
  const v = (x, m = 20) => clampLeverage(x, m, "SOL");
  assert.deepEqual(v("3"), { value: 3, max: 20, helper: "Max 20× on SOL.", note: null });
  assert.equal(v(" 7 ").value, 7);
  assert.equal(v(3).value, 3, "a preset's number");
  assert.equal(v("15").value, 15, "above the 10× chip, within the market's max");
  assert.equal(v("20").note, null);
  const over = v("25");
  assert.equal(over.value, 20);
  assert.match(over.note, /Held to 20×/);
  assert.equal(v("0").value, 1);
  assert.equal(v("99999999999999999999").value, 20);
  for (const bad of ["1.5", "15.0", "abc", "-2", "1e1", "", null, undefined]) {
    const r = v(bad);
    assert.equal(r.value, null, `${String(bad)} has no value`);
    assert.ok(r.note, `${String(bad)} says why`);
  }
  assert.match(v("1.5").note, /Whole numbers only/);
  const unread = clampLeverage("15", null, "SOL");
  assert.deepEqual([unread.value, unread.max, unread.helper], [15, null, null], "rules unread: no max to clamp to (the ticket can't size without the rules)");
  assert.equal(clampLeverage("3", 20.9, "").helper, "Max 20×.");
  assert.equal(clampLeverage("3", 0, "SOL").max, null);
});

test("a whole leverage above 10 posts a valid graded call: the call's validity never reads leverage", () => {
  for (const lev of [1, 3, 10, 15, 20, 50]) {
    const c = ticketCall({ symbol: "PERP_SOL_USDC", side: "LONG", entry: 100, stop: 98, target: 103, qty: 1, leverage: lev, now: 1_700_000_000_000 });
    assert.equal(c.ok, true, `${lev}×`);
    assert.equal(c.call.leverage, lev);
    assert.equal(callInvalidReason(c.call), null);
  }
});

import { readFileSync } from "node:fs";
test("wiring: the tier-2 tick resets on risk, leverage, side, market and the confirm step; Confirm waits for it", () => {
  const ui = readFileSync(new URL("../components/BracketTicket.tsx", import.meta.url), "utf8");
  assert.match(ui, /useEffect\(\(\) => \{ setAck\(false\); \}, \[confirm, risk, levText, side, symbol\]\);/);
  assert.match(ui, /const needAck = v\.riskWarn\.tier === 2 && !ack;/);
  assert.match(ui, /disabled=\{!!conf\.blocked \|\| !v\.ready \|\| needAck\}/);
  assert.match(ui, /conf\?\.blocked \|\| needAck \|\| !lock\.current\.take\(\)/, "place() itself refuses without the tick");
});
