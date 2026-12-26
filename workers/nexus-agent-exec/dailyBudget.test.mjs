// What is left of the day's loss limit, and the size that fits in it (dailyBudget.mjs). The whole worker: liveExecution.test.mjs 1h.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { budgetLeft, lossAtStop, ladderAdds, fitBudget, budgetRefusal } from "./dailyBudget.mjs";
import { dailyCapBlocked, dcaUnitMargin, nextSafetyOrder } from "./logic.mjs";

const cfg = { maxDailyLossUsdc: 50 }, rules = { baseTick: 0.001, baseMin: 0.001, minNotional: 10 };

test("what is left: the limit's own sum, never below 0, and gone exactly when the limit says stop", () => {
  for (const [pnl, left] of [[0, 50], [-45, 5], [20, 70], [-50, 0], [-80, 0], [undefined, 50]]) {
    assert.equal(budgetLeft({ daily_pnl: pnl }, cfg), left);
    assert.equal(left === 0, dailyCapBlocked({ daily_pnl: pnl }, { ...cfg, maxTradesPerDay: 9 }).blocked);
  }
  for (const bad of [undefined, null, 0, -5, NaN, "x"]) assert.equal(budgetLeft({}, { maxDailyLossUsdc: bad }), null);
  const r = { maxDailyLossUsdc: 1000, maxDailyLossR: 3, riskPerTradeUsd: 10 };
  assert.equal(budgetLeft({ daily_r: -2 }, r), 10); assert.equal(budgetLeft({ daily_r: 0 }, { ...r, riskPerTradeUsd: 0 }), 1000, "no known R = the dollar limit alone");
});

test("the loss at the stop counts a taker fee each way; a ladder counts every safety order it plans", () => {
  assert.ok(Math.abs(lossAtStop(2000, 4) - 81.2) < 1e-9);
  const dca = { maxSafetyOrders: 3, safetyOrderStepPct: 1, safetyOrderVolumeScale: 1.5 }, unit = dcaUnitMargin(400, dca);
  let sum = 0; for (let k = 0; k < 3; k++) sum += nextSafetyOrder({ direction: "LONG", entry_price: 100, filled_safety_orders: k }, 1, 400, dca).soMargin;
  assert.ok(Math.abs(ladderAdds(400, dca, 5) - sum * 5) < 1e-6); assert.ok(Math.abs(ladderAdds(400, dca, 5) + unit * 5 - 2000) < 1e-6); assert.equal(ladderAdds(400, null, 5), 0);
});

test("1,000 random trades: what goes out never risks more than what is left, is never bigger than asked, and one that fits is untouched", () => {
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; let cut = 0, no = 0;
  for (let i = 0; i < 1000; i++) {
    const price = 10 ** (r() * 5), slPercent = 0.25 + r() * 4.75, left = r() * 100, qty = Math.max(0.001, Math.round((r() * 5000 / price) * 1000) / 1000);
    const f = fitBudget({ left, qty, price, slPercent, rules });
    if (!f.ok) { no++; assert.ok(lossAtStop(10, slPercent) * 1.001 + lossAtStop(0.002 * price, slPercent) > left, "only when the smallest order is too much"); continue; }
    assert.ok(f.qty <= qty && lossAtStop(f.qty * price, slPercent) <= left + 1e-9); if (f.scale < 1) cut++; else assert.equal(f.qty, qty);
  }
  assert.ok(cut > 200 && no > 5, `${cut} cut, ${no} refused`);
});

test("a limit or a stop that can't be read never passes", () => {
  for (const o of [{ left: null }, { slPercent: NaN }, { slPercent: undefined }, { price: NaN }, { left: 0 }]) assert.equal(fitBudget({ left: 100, qty: 1, price: 100, slPercent: 1, rules, ...o }).ok, false, JSON.stringify(o));
  assert.match(budgetRefusal({ left: null, config: {}, coin: "ETH" }), /couldn’t be read/);
});

test("asked in one place, live only, after the stop is known and before any order", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8"), body = src.slice(src.indexOf("async function enterPosition("), src.indexOf("async function openFilled("));
  assert.equal(src.split("fitBudget(").length - 1, 1); const at = body.indexOf("fitBudget(");
  assert.match(body.slice(0, at), /if \(!paper\) \{\s*const left = budgetLeft\(state, config\)[^\n]*\s*const fit = $/);
  assert.ok(at > body.indexOf("effSl = lv.slPercent") && at < body.indexOf("await sendOrder(")); assert.doesNotMatch(body.slice(body.indexOf("const plan = {")), /snap\.qty/);
});
