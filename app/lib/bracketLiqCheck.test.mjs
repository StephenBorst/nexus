import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bracketLiqCheck, LIQ_NEAR_FRACTION } from "./bracketLiqCheck.mjs";
import { ticketView, hourlyFromTv, rulesFromInfo } from "./bracketView.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const fmt = (p) => `$${p.toFixed(2)}`;

test("long: a stop past the estimate says so; the words name the estimate and never the leverage formula", () => {
  const r = bracketLiqCheck({ side: "LONG", entry: 3000, stop: 2800, estLiq: 2840, format: fmt });
  assert.equal(r.kind, "past");
  assert.equal(r.text, "Your stop sits past Orderly’s estimated liquidation (~$2840.00). Liquidation would come before the stop fires.");
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 3000, stop: 2840, estLiq: 2840, format: fmt }).kind, "past", "on the estimate counts as past");
});

test("short: the mirror", () => {
  const r = bracketLiqCheck({ side: "SHORT", entry: 100, stop: 112, estLiq: 110, format: fmt });
  assert.equal(r.kind, "past");
  assert.match(r.text, /~\$110\.00/);
  assert.equal(bracketLiqCheck({ side: "SHORT", entry: 100, stop: 110, estLiq: 110 }).kind, "past");
});

test("near: in the last tenth of the way to the estimate, with the share said in whole percent, rounded down", () => {
  const long = bracketLiqCheck({ side: "LONG", entry: 100, stop: 91.9, estLiq: 90, format: fmt }); // 8.1 of 10
  assert.equal(long, null, "81% of the way is comfortable");
  const near = bracketLiqCheck({ side: "LONG", entry: 100, stop: 90.6, estLiq: 90, format: fmt }); // 9.4 of 10
  assert.equal(near.kind, "near");
  assert.match(near.text, /^Your stop sits 94% of the way from entry to Orderly’s estimated liquidation \(~\$90\.00\)\./);
  const shortNear = bracketLiqCheck({ side: "SHORT", entry: 100, stop: 109.5, estLiq: 110, format: fmt });
  assert.equal(shortNear.kind, "near");
  assert.match(shortNear.text, /95%/);
  // the boundary: exactly 90% is in, just under is out
  assert.equal(LIQ_NEAR_FRACTION, 0.9);
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 100, stop: 91, estLiq: 90 }).kind, "near");
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 100, stop: 91.01, estLiq: 90 }), null);
});

test("a stop with room to spare, and anything unread or untrustworthy: null, never a guess", () => {
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 100, stop: 97, estLiq: 70 }), null, "safe");
  assert.equal(bracketLiqCheck({ side: "SHORT", entry: 100, stop: 103, estLiq: 130 }), null, "safe");
  for (const estLiq of [null, undefined, 0, -5, NaN, Infinity, "", "x", {}, true]) {
    assert.equal(bracketLiqCheck({ side: "LONG", entry: 100, stop: 80, estLiq }), null, String(estLiq));
  }
  for (const side of [null, undefined, "BUY", "long", ""]) assert.equal(bracketLiqCheck({ side, entry: 100, stop: 80, estLiq: 85 }), null, String(side));
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 0, stop: 80, estLiq: 85 }), null);
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 100, stop: -1, estLiq: 85 }), null);
  assert.equal(bracketLiqCheck(), null);
  assert.equal(bracketLiqCheck({}), null);
});

test("an estimate on the wrong side of the entry (a stale one from the other side) says nothing", () => {
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 100, stop: 95, estLiq: 120 }), null, "a short's liquidation under a long");
  assert.equal(bracketLiqCheck({ side: "SHORT", entry: 100, stop: 105, estLiq: 80 }), null, "a long's liquidation under a short");
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 100, stop: 105, estLiq: 90 }), null, "a stop on the wrong side of the entry");
  assert.equal(bracketLiqCheck({ side: "LONG", entry: 100, stop: 95, estLiq: 100 }), null, "an estimate at the entry");
});

test("plain English: no snake_case, no advice words, no leverage claim", () => {
  for (const r of [
    bracketLiqCheck({ side: "LONG", entry: 100, stop: 85, estLiq: 90, format: fmt }),
    bracketLiqCheck({ side: "LONG", entry: 100, stop: 90.4, estLiq: 90, format: fmt }),
  ]) {
    assert.doesNotMatch(r.text, /[a-z]+_[a-z]+/, "no snake_case");
    assert.doesNotMatch(r.text, /\b(should|must|avoid|recommend|buy|sell|trap|signal)\b/i);
    assert.doesNotMatch(r.text, /\d+\s?[x×]\b/, "the estimate's leverage isn't the ticket chip, so none is claimed");
  }
});

// ---- the ticket ----
const T0 = 1_700_000_000;
const TV = { s: "ok", t: [], o: [], h: [], l: [], c: [] };
for (let i = 0; i < 100; i++) { TV.t.push(T0 + i * 3600); TV.o.push(100); TV.h.push(101); TV.l.push(99); TV.c.push(100 + (i % 2 ? 0.2 : -0.2)); }
const RULES = rulesFromInfo({ success: true, data: { symbol: "PERP_ETH_USDC", base_tick: 0.001, quote_tick: 0.01, base_min: 0.001, min_notional: 10, base_imr: 0.05 } });
const base = {
  coin: "ETH", symbol: "PERP_ETH_USDC", side: "LONG", riskUsd: "10", leverage: 3, hourly: hourlyFromTv(TV), mark: 100, rules: RULES,
  freeCollateral: 1000, rows: [], equity: 1000, account: { balance: true, positions: true, note: null }, read: null, now: Date.UTC(2026, 11, 20, 3, 20),
};
const strip = (v) => { const { liqNote, ...rest } = v; return rest; };

test("the ticket: the note shows only with a ready plan and an estimate the stop is past or near; otherwise null", () => {
  const plain = ticketView({ ...base });
  assert.equal(plain.liqNote, null, "no estimate, no note");
  assert.equal(plain.ready, true);
  const { entry, stop } = plain.plan;
  const past = ticketView({ ...base, estLiq: stop + 0.01 });
  assert.match(past.liqNote, /^Your stop sits past Orderly’s estimated liquidation \(~/);
  const roomy = ticketView({ ...base, estLiq: entry - (entry - stop) * 3 });
  assert.equal(roomy.liqNote, null, "comfortable room: hidden completely");
  const near = ticketView({ ...base, estLiq: entry - (entry - stop) / 0.95 });
  assert.match(near.liqNote, /of the way from entry to Orderly’s estimated liquidation/);
  const short = ticketView({ ...base, side: "SHORT", estLiq: ticketView({ ...base, side: "SHORT" }).plan.stop - 0.01 });
  assert.match(short.liqNote, /^Your stop sits past/);
  assert.equal(ticketView({ ...base, side: null, estLiq: 50 }).liqNote, null, "no side, no note");
  assert.equal(ticketView({ ...base, mark: null, estLiq: 50 }).liqNote, null, "no mark, no levels, no note");
  assert.equal(ticketView({ ...base, freeCollateral: 0, estLiq: stop }).liqNote, null, "no ready plan, no note");
});

test("isolation: ready, button, plan, size, levels, fees and the #823 stale gate are identical whatever the estimate", () => {
  const plain = ticketView({ ...base });
  const a = strip(plain);
  const { stop } = plain.plan;
  for (const estLiq of [null, undefined, stop - 5, stop, stop + 0.01, 1e9, "junk", NaN, 0]) {
    assert.deepEqual(strip(ticketView({ ...base, estLiq })), a, String(estLiq));
  }
  const stale = ticketView({ ...base, estLiq: stop, stale: ["mark"] });
  assert.equal(stale.ready, false, "a stale source still turns submit off with a liquidation note");
  assert.equal(stale.button.enabled, false);
  assert.equal(stale.liqNote, null, "and a plan that isn't ready carries no note");
  const warned = ticketView({ ...base, estLiq: stop });
  assert.ok(warned.liqNote);
  assert.equal(warned.button.enabled, true, "the note never switches the button off: the confirm step's own block does that");
});

test("wiring: the view reads the note in one place, no gate line reads it, the confirm block is untouched", () => {
  const view = src("lib/bracketView.mjs");
  assert.equal((view.match(/liqNote/g) || []).length, 2, "the one compute and the one return");
  assert.equal((view.match(/o\.estLiq/g) || []).length, 1, "the estimate enters once");
  const gate = view.split("\n").filter((l) => /^\s*(const (ready|readiness|button|plan|previewPlan)\b|ready,|plan,)/.test(l) || /submitGate\(/.test(l)).join("\n");
  assert.doesNotMatch(gate, /liq|estLiq/i);
  const exec = src("lib/bracketExec.mjs");
  assert.match(exec, /Your stop is past Orderly’s liquidation estimate: liquidation would come first\. Lower the leverage or the risk\./);
  assert.match(exec, /buy \? stop <= liq : stop >= liq/);
  assert.doesNotMatch(exec, /bracketLiqCheck|liqNote/, "the hard block doesn't know the note exists");
  assert.doesNotMatch(src("lib/bracketLiqCheck.mjs"), /^import /m, "pure: imports nothing");
});

test("screen: one ink-only line under the fees block; place() still reads only what it read before", () => {
  const tsx = src("components/BracketTicket.tsx");
  assert.equal((tsx.match(/v\.liqNote/g) || []).length, 2, "the guard and the text");
  assert.match(tsx, /\{v\.liqNote && <div role="status"[^>]*color: C\.text\.bright/);
  assert.doesNotMatch(tsx, /SIGNAL|C\.warn|C\.pos|C\.neg/, "ink only, as the ticket is pinned");
  assert.match(tsx, /estLiq: exec\.estLiq,/, "the estimate goes in as one input of the view");
  const place = tsx.slice(tsx.indexOf("async function place()"), tsx.indexOf("function startOver()"));
  assert.doesNotMatch(place, /liqNote|estLiq|previewLiq/, "the run never reads the note or the estimate");
  assert.match(place, /if \(!confirm \|\| !v\.ready \|\| conf\?\.blocked \|\| needAck \|\| !lock\.current\.take\(\)\) return;/);
  const open = tsx.slice(tsx.indexOf("function openConfirm()"), tsx.indexOf("async function place()"));
  assert.match(open, /exec\.previewLiq\(plan\.side, plan\.qty\);\s*setConfirm\(plan\);/, "the confirm step still previews its own order");
  assert.doesNotMatch(tsx, /liqNote[^\n]*(disabled|openConfirm|place\()/);
});

test("no clobber: the early preview feeds only the SDK's order-entry state; the placing path never reads it", () => {
  const hook = src("hooks/useBracketExec.ts");
  assert.equal((hook.match(/useOrderEntry\(/g) || []).length, 1, "one order-entry instance, owned by this hook");
  assert.equal((hook.match(/setValues/g) || []).length, 3, "the destructure, the one call, the dependency");
  const run = hook.slice(hook.indexOf("const run = useCallback("), hook.indexOf("const close = useCallback("));
  assert.ok(run.length > 200);
  assert.doesNotMatch(run, /setValues|estLiqPrice|previewLiq|useOrderEntry/, "runBracket's io never touches the preview state");
  assert.match(run, /placeOrder: \(body: unknown\) => \(placeOrder as Call\)\(body\)/, "orders go through useMutation with the plan's own body");
  const tsx = src("components/BracketTicket.tsx");
  const effect = tsx.slice(tsx.indexOf("// Orderly’s own liquidation estimate for the order the ticket shows"));
  assert.match(effect, /useEffect\(\(\) => \{ if \(planSide && planQty && !inFlight\) exec\.previewLiq\(planSide, planQty\); \}, \[planSide, planQty, inFlight\]\);/);
  assert.equal((tsx.match(/exec\.previewLiq\(/g) || []).length, 2, "the confirm step and the one early effect");
});
