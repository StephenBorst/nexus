// The Bracket Ticket's after-fees line with the account's real taker rate (borst 2026-12-20). Run: node --test app/lib/bracketTakerFee.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { accountTakerBps, bracketNetRR, feeLine } from "./bracketNetRR.mjs";
import { ASSUMED_TAKER_BPS } from "./paperCosts.mjs";
import { ticketView, hourlyFromTv, rulesFromInfo, TRADING_ENABLED } from "./bracketView.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const ok = (rate) => ({ connected: true, loading: false, info: { futures_taker_fee_rate: rate } });

test("the account's rate passes through as bps: a number or a numeric string, zero included", () => {
  assert.equal(accountTakerBps(ok(2.5)), 2.5);
  assert.equal(accountTakerBps(ok(3)), 3);
  assert.equal(accountTakerBps(ok("2.5")), 2.5);
  assert.equal(accountTakerBps(ok(0)), 0, "an explicit 0 is a real rate");
  assert.equal(accountTakerBps(ok(100)), 100);
});

test("anything that can't be trusted is null: disconnected, loading, missing, malformed, out of range", () => {
  assert.equal(accountTakerBps(), null);
  assert.equal(accountTakerBps({}), null);
  assert.equal(accountTakerBps({ ...ok(2.5), connected: false }), null);
  assert.equal(accountTakerBps({ ...ok(2.5), connected: undefined }), null);
  assert.equal(accountTakerBps({ ...ok(2.5), loading: true }), null);
  assert.equal(accountTakerBps({ connected: true, loading: false, info: null }), null);
  assert.equal(accountTakerBps({ connected: true, loading: false, info: undefined }), null);
  assert.equal(accountTakerBps({ connected: true, loading: false, info: {} }), null, "a missing field is never a 0 fee");
  for (const bad of [null, undefined, "", "abc", NaN, Infinity, -0.1, -1, 100.01, 250, 25_000]) {
    assert.equal(accountTakerBps(ok(bad)), null, String(bad));
  }
});

test("the helper uses a passed rate, and falls back to ASSUMED_TAKER_BPS when it is missing or invalid", () => {
  const lv = { side: "LONG", entry: 100, stop: 98, target: 103 };
  const live = bracketNetRR({ ...lv, feeBps: 2.5 });
  assert.equal(live.feeBps, 2.5);
  assert.equal(live.feeSource, "account");
  for (const feeBps of [undefined, null, NaN, -1, "x", 500]) {
    const r = bracketNetRR({ ...lv, feeBps });
    assert.equal(r.feeBps, ASSUMED_TAKER_BPS, String(feeBps));
    assert.equal(r.feeSource, "assumed", String(feeBps));
  }
  assert.ok(live.netRR > bracketNetRR({ ...lv, feeBps: 3 }).netRR, "a lower rate leaves a higher after-fees ratio");
});

test("the words switch: your rate when read, an estimate when not; slippage and funding said both ways", () => {
  const lv = { side: "LONG", entry: 100, stop: 98, target: 103 };
  const live = feeLine(bracketNetRR({ ...lv, feeBps: 2.5 }));
  assert.equal(live.row.note, "At your 2.5 bps taker rate on entry and exit. Slippage and funding not included.");
  assert.doesNotMatch(live.row.note, /estimate|assumed|isn.t read/i);
  const est = feeLine(bracketNetRR(lv));
  assert.equal(est.row.note, "Estimate: an assumed taker fee of 3 bps on entry and exit; your account\u2019s rate isn\u2019t read here. Slippage and funding not included.");
  assert.match(feeLine(bracketNetRR({ ...lv, feeBps: 0 })).row.note, /^At your 0 bps taker rate/);
  assert.match(feeLine(bracketNetRR({ ...lv, feeBps: 1.25 })).row.note, /^At your 1\.25 bps taker rate/);
  assert.doesNotMatch(`${live.row.label} ${live.row.value} ${live.row.note}`, /[a-z]+_[a-z]+/, "no snake_case");
});

// ── in the ticket ──
const T0 = 1_700_000_000;
const TV = { s: "ok", t: [], o: [], h: [], l: [], c: [] };
for (let i = 0; i < 100; i++) { TV.t.push(T0 + i * 3600); TV.o.push(100); TV.h.push(101); TV.l.push(99); TV.c.push(100 + (i % 2 ? 0.2 : -0.2)); }
const HOURLY = hourlyFromTv(TV);
const RULES = rulesFromInfo({ success: true, data: { symbol: "PERP_ETH_USDC", base_tick: 0.001, quote_tick: 0.01, base_min: 0.001, min_notional: 10, base_imr: 0.05 } });
const base = {
  coin: "ETH", symbol: "PERP_ETH_USDC", side: "LONG", riskUsd: "10", leverage: 3, hourly: HOURLY, mark: 100, rules: RULES,
  freeCollateral: 1000, rows: [], equity: 1000, account: { balance: true, positions: true, note: null }, read: null, now: Date.UTC(2026, 11, 20, 3, 20),
};
const strip = (v) => { const { fees, ...rest } = v; return rest; };

test("the ticket: the live rate reaches the line; unread or invalid rates keep the estimate", () => {
  const live = ticketView({ ...base, takerFeeBps: 2.5 });
  assert.match(live.fees.row.note, /^At your 2\.5 bps taker rate/);
  for (const takerFeeBps of [null, undefined, -1, "x", 900]) {
    const v = ticketView({ ...base, takerFeeBps });
    assert.match(v.fees.row.note, /^Estimate: an assumed taker fee of 3 bps/, String(takerFeeBps));
  }
  const p = live.previewPlan;
  assert.deepEqual(live.fees, feeLine(bracketNetRR({ side: "LONG", entry: p.entry, stop: p.stop, target: p.target, feeBps: 2.5 })));
  assert.notEqual(live.fees.row.value, ticketView({ ...base, takerFeeBps: 9 }).fees.row.value, "the rate moves the numbers");
});

test("isolation: ready, button, plan, size, levels and the stale gate are identical whatever the rate", () => {
  const a = strip(ticketView({ ...base, takerFeeBps: null }));
  for (const takerFeeBps of [2.5, 0, 9, "junk"]) assert.deepEqual(strip(ticketView({ ...base, takerFeeBps })), a, String(takerFeeBps));
  assert.equal(a.ready, true);
  const stale = ticketView({ ...base, takerFeeBps: 2.5, stale: ["mark"] });
  assert.equal(stale.ready, false, "the #823 freshness gate still blocks submit with a live rate");
  assert.equal(stale.button.enabled, false);
  assert.ok(stale.fees, "and the line is still just math");
  assert.equal(TRADING_ENABLED, 5);
});

test("wiring: the rate comes from the SDK's account info, only when trading is enabled, and reaches nothing but the line", () => {
  const hook = src("hooks/useBracketTicket.ts");
  assert.match(hook, /useAccountInfo/);
  assert.match(hook, /accountTakerBps\(\{\s*connected: \(state as \{ status\?: number \}\)\?\.status === TRADING_ENABLED,\s*loading: accountInfo\.isLoading/);
  const reads = hook.match(/accountReads\(\{[\s\S]*?\}\)/)[0] + hook.match(/staleSources\(\{[\s\S]*?\}\)/)[0];
  assert.doesNotMatch(reads, /takerFeeBps|accountInfo/, "not an input to the account reads or the stale gate");
  assert.equal((hook.match(/takerFeeBps/g) || []).length, 4, "the type, the compute, the liquidation estimate’s fee (borst 2026-12-23), the return");
  const view = src("lib/bracketView.mjs");
  assert.equal((view.match(/takerFeeBps/g) || []).length, 3, "doc x2 and the one call into the line");
  assert.match(view, /feeLine\(bracketNetRR\(\{[^}]*feeBps: o\.takerFeeBps/);
  const gate = view.split("\n").filter((l) => /^\s*(const (ready|readiness|button|plan|previewPlan)\b|ready,|plan,)/.test(l) || /submitGate\(/.test(l)).join("\n");
  assert.doesNotMatch(gate, /takerFeeBps|fees/);
  const tsx = src("components/BracketTicket.tsx");
  assert.equal((tsx.match(/takerFeeBps/g) || []).length, 2, "the one prop name and the one value passed");
  assert.match(tsx, /takerFeeBps: r\.takerFeeBps,/);
  assert.doesNotMatch(tsx, /SIGNAL|C\.warn|C\.pos|C\.neg/, "ink only, as the ticket is pinned");
});
