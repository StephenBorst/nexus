// The rules and words of the go-live check. On the deployed worker: liveStart.test.mjs. Against exec's own entries: nexus-agent-exec/dryRun.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { coinCheck, fundsItem, keyItem, marketItems } from "./liveCheck.mjs";
import { fillsAgainstMark } from "../nexus-agent-exec/entryQuality.mjs";
import { slipRecord, pushSlip } from "../../app/lib/slippage.mjs";
import { slipBreach, SLIP_HIGH_BPS } from "../../app/lib/slippagePause.mjs";
import { compactBook } from "../../app/lib/orderBook.mjs";

const NOW = Date.UTC(2026, 11, 27), DAY = 86_400_000, creds = { secret: "s", accountId: "0xacc", v: 2, expiresAt: NOW + 20 * DAY };
const key = (d, o = {}) => keyItem({ creds, reply: { success: true, data: { scope: "read,trading", expiration: NOW + 20 * DAY, ...d } }, holdHours: 24, now: NOW, ...o });

test("the key: only read and trade pass, in any order or spelling; anything else, or no answer, blocks", () => {
  for (const scope of ["read,trading", "trading,read", "READ, TRADING", "trading"]) assert.equal(key({ scope }).status, "pass", scope);
  for (const scope of ["read,trading,asset", "asset", "read,trading,withdraw", "read,trading,something_new"]) { const i = key({ scope }); assert.equal(i.status, "block", scope); assert.match(i.line, /can do more than trade/); }
  for (const d of [{ scope: "read" }, { scope: "" }, { scope: null }, { key_status: "REMOVED" }, { key_status: "REMOVING" }, { expiration: NOW }]) assert.equal(key(d).status, "block", JSON.stringify(d));
  assert.equal(key({ key_status: "ACTIVE", expiration: undefined }).status, "pass");
  for (const reply of [null, undefined, "x", {}, { success: false, code: -1607 }]) assert.equal(key({}, { reply }).status, "block");
  assert.equal(key({}, { creds: null }).status, "block"); assert.equal(key({}, { creds: { unread: true } }).status, "block");
  // too little time left for the longest hold: exec would open nothing. Said, not blocked.
  assert.equal(key({}, { holdHours: 21 * 24 }).status, "warn"); assert.equal(key({}, { holdHours: 21 * 24, creds: { ...creds, v: 1 } }).status, "pass");
});
test("the money: one trade's margin plus the day's limit, to the cent; unread blocks", () => {
  const config = { capitalPerTrade: 50, maxDailyLossUsdc: 20 }, of = (free, o = {}) => fundsItem({ creds, reply: { success: true, data: { free_collateral: free } }, config, ...o });
  assert.equal(of(70).status, "pass"); assert.equal(of(69.99).status, "block"); assert.equal(of(0).status, "block"); assert.match(of(-3).line, /^You have \$0 free/);
  for (const v of [null, undefined, "", "x", true]) assert.match(of(v).line, /couldn’t be read/);
  assert.equal(of(20, { holding: true }).status, "pass"); assert.equal(of(19, { holding: true }).status, "warn");
  const vol = { config: { ...config, volTargetPct: 1 } }; assert.equal(of(119, vol).status, "warn"); assert.match(of(119, vol).line, /can double the margin to \$100/); assert.equal(of(120, vol).status, "pass"); assert.equal(of(69, vol).status, "block");
});

const row = { symbol: "PERP_BTC_USDC", mark_price: 100, index_price: 100, "24h_amount": 1e6 }, rules = { symbol: "PERP_BTC_USDC", status: "ACTIVE", base_tick: 0.01, base_min: 0.01, min_notional: 10, base_imr: 0.1 };
const filler = ["PERP_ETH_USDC", ...Array.from({ length: 60 }, (_, i) => `PERP_C${i}_USDC`)].map((symbol) => ({ symbol }));
const book = (mid = 100, half = 0.02) => compactBook({ bids: [[mid - half, 1e4]], asks: [[mid + half, 1e4]] });
const coin = (o = {}) => coinCheck({ symbol: "PERP_BTC_USDC", config: { capitalPerTrade: 50, leverage: 5, ...o.config }, info: { success: true, data: { rows: [{ ...rules, ...o.rules }, ...filler] } }, futures: { success: true, data: { rows: [{ ...row, ...o.row }] } }, book: "book" in o ? o.book : book() });
test("one coin: open, listed, traded enough, cheap to trade, and a size Orderly takes", () => {
  assert.equal(coin().why, null); assert.equal(coin().notional, 250); assert.equal(coin({ config: { leverage: 20 } }).notional, 500, "never more leverage than the market allows");
  assert.equal(coin({ rules: { status: "SUSPENDED" } }).why, "BTC isn’t open for trading on Orderly"); assert.match(coin({ row: { "24h_amount": 9999 } }).why, /only \$9,999/); assert.match(coin({ book: book(100, 0.2) }).why, /apart/); assert.match(coin({ row: { index_price: 90 } }).why, /index/);
  assert.equal(coin({ config: { capitalPerTrade: 1, leverage: 2 } }).why, "$2 is under Orderly’s smallest BTC order ($10)");
  assert.equal(coin({ config: { dcaEnabled: true, dca: { maxSafetyOrders: 3, safetyOrderVolumeScale: 1 } } }).notional, 62.5, "a ladder's first order");
  for (const o of [{ book: null }, { rules: { base_imr: null } }, { row: { mark_price: null } }, { row: { "24h_amount": null } }]) assert.equal(coin(o).unread, true, JSON.stringify(o));
  const gone = coinCheck({ symbol: "PERP_WLD_USDC", config: {}, info: { success: true, data: { rows: [rules, ...filler] } }, futures: null, book: null }); assert.equal(gone.why, "WLD isn’t listed on Orderly");
  assert.equal(coinCheck({ symbol: "PERP_WLD_USDC", config: {}, info: { success: true, data: { rows: [] } }, futures: null, book: null }).unread, true, "a short list proves nothing");
});
test("one bad coin warns while another is fine; none left blocks; no coins at all blocks", () => {
  const ok = coin(), bad = { ...coin({ book: null }), coin: "ETH" }, s = (xs) => marketItems(xs).filter((i) => i.id === "market").map((i) => i.status);
  assert.deepEqual(s([ok]), ["pass"]); assert.deepEqual(s([ok, bad]), ["pass", "warn"]); assert.deepEqual(s([bad, bad]), ["block", "block"]); assert.deepEqual(s([]), ["block"]);
});
test("the price warning is the pause's own arithmetic: a coin it flags is one whose fills would pause the agent, 3,000 seeded books", () => {
  let s = 5, flagged = 0; const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 3000; i++) {
    const mark = 10 ** (r() * 6 - 2), mid = mark * (1 + (r() - 0.5) * 0.012), half = mid * r() * 0.0014, usd = 50 + r() * 5000, lv = (d) => Array.from({ length: 6 }, (_, k) => [mid + d * half * (1 + k), (usd * (0.2 + r())) / mid]);
    const b = compactBook({ bids: lv(-1), asks: lv(1) }); if (!b) continue;
    const f = fillsAgainstMark(b, mark, usd), paused = (side) => { // three entries at exactly that fill
      let fills = []; for (let k = 1; k <= 3; k++) fills = pushSlip(fills, slipRecord({ t: NOW + k, symbol: "PERP_X_USDC", direction: side > 0 ? "LONG" : "SHORT", kind: "entry", mark, fill: { source: "exchange", price: mark * (1 + (side * (side > 0 ? f.buy : f.sell)) / 10_000) } }));
      return !!slipBreach(fills, { now: NOW + 3 });
    };
    const flag = marketItems([{ symbol: "PERP_X_USDC", coin: "X", why: null, notional: usd, fills: f }]).some((x) => x.id === "price" && x.status === "warn");
    if (Math.abs(Math.max(f.buy, f.sell) - SLIP_HIGH_BPS) > 0.11) assert.equal(flag, paused(1) || paused(-1), JSON.stringify({ i, f }));
    if (Math.abs(f.gap) >= SLIP_HIGH_BPS + 0.1) assert.equal(flag, true, "a gap of 0.3% alone always flags"); flagged += flag;
  }
  assert.ok(flagged > 500 && flagged < 2500, String(flagged));
});
test("words: no code names, nothing broken, and a line for each kind of cost", () => {
  const line = (f) => marketItems([{ symbol: "PERP_X_USDC", coin: "X", why: null, notional: 250, fills: f }]).at(-1).line;
  assert.equal(line({ gap: -35, buy: -30, sell: 40 }), "X’s order book sits 0.35% below Orderly’s price: selling $250 would fill about 0.4% worse than that price. 3 of 5 fills 0.3% or more worse pause the agent.");
  assert.equal(line({ gap: 12, buy: 33, sell: 8 }), "X’s order book is thin right now: buying $250 would fill about 0.33% worse than Orderly’s price. 3 of 5 fills 0.3% or more worse pause the agent.");
});
