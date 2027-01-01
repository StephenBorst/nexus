import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "./simpleTicket.mjs";
import { answered } from "./orderReply.mjs";
import { inputPrice } from "./tickPrice.mjs";

const ETH = "PERP_ETH_USDC", SOL = "PERP_SOL_USDC";
// Orderly's own rules for ETH (GET /v1/public/info/PERP_ETH_USDC, 2026-12-23)
const infos = {
  [ETH]: { quote_tick: 0.01, base_tick: 0.0001, base_min: 0.0001, base_max: 1100, min_notional: 10, price_range: 0.0094, price_scope: 0.6, base_imr: 0.01, base_mmr: 0.006, imr_factor: 0.0000001724 },
  [SOL]: { quote_tick: 0.001, base_tick: 0.01, base_min: 0.01, base_max: 9000, min_notional: 10, price_range: 0.03, price_scope: 0.6, base_imr: 0.05, base_mmr: 0.025, imr_factor: 0.0000009 },
};
const accountInfo = { futures_taker_fee_rate: 5, futures_maker_fee_rate: 2, imr_factor: { [ETH]: 0.0000001724, [SOL]: 0.0000009 } };
const base = {
  symbol: ETH, side: "LONG", type: "MARKET", sizeText: "250", pct: null, priceText: "", tpText: "", slText: "", leverageText: null, currentLeverage: 5, marginMode: "CROSS",
  mark: 3000, infos, accountInfo, collateral: 500, positions: [], slippage: 1, waiting: null,
};
const tk = (o = {}) => T.simpleTicket({ ...base, ...o });
/** The sized rows of the order preview on one line: "Margin … · Est. liq … · Fee …". */
const SHORT = { "Margin required": "Margin", "Est. liq. price": "Est. liq", "Est. fee": "Fee" };
const say = (t) => t.facts.slice(1, 4).map((f) => `${SHORT[f.label] ?? f.label} ${f.value}`).join(" · ");
const held = (qty, o = {}) => ({ symbol: ETH, position_qty: qty, mark_price: 3000, average_open_price: 3000, mmr: 0.006, leverage: 5, margin_mode: "CROSS", pending_long_qty: 0, pending_short_qty: 0, ...o });

test("$250 of ETH at 5×: value, coins, margin, fee and the two button texts", () => {
  const t = tk();
  assert.equal(t.ready, true);
  assert.equal(t.label, "Long ETH · $250 · 5×");
  assert.equal(T.confirmLabel(t.plan), "Confirm Long ETH · $250");
  assert.equal(t.plan.qty, 0.0833, "snapped DOWN to the market's step, never over what was typed");
  assert.equal(t.qtyText, "0.0833 ETH");
  assert.match(say(t), /^Margin \$49\.98 · Est\. liq (none|\$[\d,.]+) · Fee \$0\.12$/);
  assert.equal(t.how, "Fills now at the market price, up to 1% slippage.");
  assert.deepEqual([t.plan.setLeverage, t.plan.slippagePct], [false, 1]);
  assert.equal(T.confirmLabel(tk({ side: "SHORT", sizeText: "42.5" }).plan), "Confirm Short ETH · $42.30", "cents under $100, and always what will really be sent");
});

test("every read has to be in and fresh: the button names what is missing and there is no order behind it", () => {
  const cases = [
    [{ waiting: "Waiting for a live price…" }, /live price/], [{ infos: {} }, /order rules/], [{ mark: null }, /live price/], [{ positions: null }, /account/],
    [{ collateral: null }, /account/], [{ accountInfo: null }, /account/], [{ currentLeverage: null }, /Enter your leverage/], [{ collateral: 0 }, /No USDC/], [{ unlisted: true }, /^ETH isn’t listed here$/],
    [{ sizeText: "" }, /Enter a size/], [{ sizeText: "9.99" }, /Minimum is \$10/], [{ sizeText: "99999" }, /^Max is \$[\d,]+ at 5×$/], [{ type: "LIMIT" }, /Enter a price/],
  ];
  for (const [o, words] of cases) { const t = tk(o); assert.match(t.label, words); assert.equal(t.ready, false); assert.equal(t.plan, null, `${t.label} must leave nothing to send`); }
});

test("nothing to trade with: a deposit is the button; on a linked phone, or with positions using it all, the reason is said instead", () => {
  const empty = tk({ collateral: 0, canDeposit: true }), phone = tk({ collateral: 0, canDeposit: false }), used = tk({ collateral: 0, canDeposit: true, positions: [held(0.5)] });
  assert.deepEqual([empty.deposit, empty.label, empty.ready, empty.plan], [true, "Deposit USDC to trade", false, null]);
  assert.deepEqual([phone.deposit, phone.label], [false, "No USDC to trade with"]); assert.match(phone.how, /linked/);
  assert.deepEqual([used.deposit, used.label], [false, "No collateral free at 5×"]); assert.match(used.how, /positions and orders/);
  assert.equal(tk({ collateral: null, canDeposit: true }).deposit, false, "an unread balance is never an empty one");
  assert.equal(tk({ canDeposit: true }).deposit, false);
});

test("a size too big to open has no liquidation price, and its margin is what it would need", () => {
  const t = tk({ sizeText: "99999" });
  assert.match(say(t), /^Needs \$[\d,.]+ · Est\. liq — · Fee \$/);
});

test("waitingFor: a stopped price, an unread account and a dead account socket are three different waits", () => {
  const ok = { priceAt: 1_000_000, connected: true, accountLive: true, holdingsRead: true, positionsRead: true, marginRead: true, now: 1_005_000 };
  assert.equal(T.waitingFor(ok), null);
  assert.match(T.waitingFor({ ...ok, now: 1_000_000 + T.PRICE_STALE_MS + 1 }), /live price/);
  assert.match(T.waitingFor({ ...ok, priceAt: null }), /live price/);
  assert.match(T.waitingFor({ ...ok, holdingsRead: false }), /Reading your account/);
  assert.match(T.waitingFor({ ...ok, positionsRead: false }), /Reading your account/);
  assert.match(T.waitingFor({ ...ok, marginRead: false }), /Reading your account/, "cross or isolated is never assumed");
  assert.match(T.waitingFor({ ...ok, accountLive: false }), /Reconnecting/);
  assert.match(T.waitingFor({ ...ok, connected: false }), /Reconnecting/);
  assert.match(T.waitingFor({ ...ok, accountLive: false, heard: false }), /^Connecting/, "the first seconds aren't a dropped connection");
});

test("a funded account is never told it has no collateral while Orderly's total is still being worked out", () => {
  assert.equal(T.collateralRead(0, 500), false);
  assert.equal(T.collateralRead(498, 500), true);
  assert.equal(T.collateralRead(0, 0), true);
  assert.equal(T.collateralRead(undefined, 0), false);
});

test("the maximum is Orderly's own formula at the leverage PICKED, with other positions and resting orders taken off", () => {
  const max = (o = {}) => T.maxOrderQty({ side: "LONG", symbol: ETH, mark: 3000, leverage: 5, collateral: 500, positions: [], accountInfo, infos, ...o });
  assert.ok(max() * 3000 < 2500 && max() * 3000 > 2450, "about $500 × 5, less fees and Orderly's half a percent");
  assert.ok(Math.abs(max({ leverage: 10 }) / max() - 2) < 0.02);
  const sol = { symbol: SOL, position_qty: 10, mark_price: 100, leverage: 5, margin_mode: "CROSS", pending_long_qty: 0, pending_short_qty: 0 };
  assert.ok(max({ positions: [sol] }) < max() * 0.62, "a $1,000 SOL position at 5× holds $200 of the $500");
  assert.ok(max({ positions: [{ ...sol, margin_mode: "ISOLATED" }] }) === max(), "an isolated one has its own margin");
  assert.ok(max({ positions: [held(0, { pending_long_qty: 0.4 })] }) < max() * 0.55, "a market with only resting orders counts too");
  assert.equal(max({ accountInfo: null }), null);
  assert.equal(max({ positions: null }), null);
  assert.equal(max({ collateral: 0 }), 0);
});

test("25 / 50 / 75 / Max follow the maximum, and Max is always an order Orderly's formula takes", () => {
  const max = T.maxOrderQty({ side: "LONG", symbol: ETH, mark: 3000, leverage: 5, collateral: 500, positions: [], accountInfo, infos });
  for (const pct of T.SIZE_PCTS) {
    const t = tk({ pct, sizeText: "" });
    assert.equal(t.ready, true, `${pct}%`);
    assert.ok(t.plan.qty <= max * pct / 100 + 1e-9 && t.plan.qty > max * pct / 100 - 0.0002);
    assert.equal(t.sizeShown, (t.plan.qty * 3000).toFixed(2));
  }
  assert.equal(tk().sizeShown, null, "a typed size is never rewritten");
  assert.equal(tk({ pct: 50, positions: null }).sizeShown, "");
});

test("leverage: nothing changes until the order is placed, and an open position on the coin says so in one line", () => {
  assert.equal(tk({ leverageText: "10" }).leverageNote, null, "flat: hidden");
  assert.equal(tk({ leverageText: "10" }).plan.setLeverage, true);
  const long = [held(0.1)];
  assert.equal(tk({ positions: long }).leverageNote, null, "same leverage: hidden");
  assert.equal(tk({ positions: long, leverageText: "2" }).leverageNote, "Placing this also moves your open ETH long from 5× to 2×.");
  assert.equal(tk({ positions: [{ ...held(1), symbol: SOL, mark_price: 100 }], leverageText: "2" }).leverageNote, null, "another coin's position isn't touched");
  assert.deepEqual(T.leverageChoices(100), [1, 2, 5, 10]);
  assert.deepEqual(T.leverageChoices(5), [1, 2, 5], "never past the market's maximum");
  assert.deepEqual(T.leverageChoices(null), [1, 2, 5, 10]);
});

test("typed leverage: any whole number the market takes, its range beside the box, over the max is set to the max and says so", () => {
  const at = (leverageText, o = {}) => { const t = tk({ leverageText, ...o }); return { box: t.leverageBox, lev: t.plan?.leverage ?? null, t }; };
  const own = at(null);
  assert.deepEqual([own.box.shown, own.box.maxText, own.box.range, own.box.note, own.lev], ["5", "max 100×", "1 to 100×", null, 5], "untouched: the account's own");
  assert.equal(at(null, { currentLeverage: 25 }).box.shown, "25", "one that has no pill still shows");
  assert.deepEqual([at("37").box.shown, at("37").box.note, at("37").lev, at("37").t.plan.setLeverage], ["37", null, 37, true]);
  assert.match(say(at("37").t), /Margin \$6\.75/, "the margin is at the leverage typed");
  const over = at("250");
  assert.deepEqual([over.box.shown, over.lev, over.box.note], ["100", 100, "ETH goes up to 100×, so it’s set to 100×."]);
  assert.equal(at("1005").lev, 100, "a digit added to a full box changes nothing");
  assert.deepEqual([at("100").lev, at("100").box.note], [100, null], "the max itself is not over it");
  const sol = at("50", { symbol: SOL, mark: 100 });
  assert.deepEqual([sol.box.maxText, sol.lev, sol.box.note], ["max 20×", 20, "SOL goes up to 20×, so it’s set to 20×."], "each market has its own");
  assert.deepEqual([at("7.5").box.shown, at("7.5").lev, at("7.5").box.note], ["7.5", 7, "Leverage is a whole number, so this uses 7×."], "never 75");
  for (const blank of ["", "0", "0.9", "."]) { const b = at(blank); assert.deepEqual([b.lev, b.t.label, b.t.leverageNote, b.box.shown], [null, "Enter your leverage", null, blank], `"${blank}" is no leverage, never the account's behind an empty box`); }
  assert.equal(at("", { positions: [held(0.1)] }).t.leverageNote, null);
  assert.deepEqual([T.leverageBox({ text: "50", current: 5, max: null, coin: "ETH" }).range, at("50", { infos: {} }).t.plan], [null, null], "the market's rules unread: no range, and no order");
});

test("a coin Orderly has no leverage for starts at 1×, as in Pro, and the order sets it", () => {
  const none = tk({ currentLeverage: null, leveragesRead: true });
  assert.deepEqual([none.leverageBox.shown, none.leverage, none.plan.leverage, none.plan.setLeverage], ["1", 1, 1, true]);
  assert.equal(none.leverageNote, null);
  assert.deepEqual([tk({ currentLeverage: null, leveragesRead: false }).label, tk({ currentLeverage: 5, leveragesRead: true }).leverage], ["Enter your leverage", 5], "an unread list is never 1×");
  assert.equal(tk({ currentLeverage: null, leveragesRead: true, leverageText: "" }).plan, null);
});

test("the leverage box is never rewritten while it is being typed in: 25 after a clamped 100 must not read 10025", () => {
  const ui = readFileSync(new URL("../pages/perp/SimpleTicket.tsx", import.meta.url), "utf8");
  assert.match(ui, /value=\{levOpen \? levText \?\? t\.leverageBox\.shown : t\.leverageBox\.shown\}/);
  assert.match(ui, /onClick=\{\(e\) => e\.currentTarget\.select\(\)\} onFocus=\{\(e\) => \{ if \(levText != null\) setLev\(t\.leverageBox\.shown\);/, "coming back starts from what is on screen, selected");
  assert.match(ui, /onBlur=\{\(\) => \{ setLevOpen\(false\);/);
});

test("funding: this order's own, a day, with the side that pays; what it can't work out is a dash", () => {
  const funding = { rate: 0.0001, periodH: 8 }; // 3 × 0.01% of $249.90 = 7 cents
  assert.equal(tk({ funding }).note, "Funding: you pay about $0.07 a day");
  assert.equal(tk({ funding, side: "SHORT" }).note, "Funding: you earn about $0.07 a day");
  assert.equal(tk({ funding: null }).note, "Funding —");
  assert.equal(tk({ funding, sizeText: "99999" }).note, "Funding —", "it can't be opened");
  const p = [held(0.2)];
  assert.equal(tk({ funding, side: "SHORT", positions: p }).note, "Closes $250 of your ETH long", "an order that only closes costs no funding");
});

test("an order against your position says it closes, not what margin it uses, and can't carry its own TP / SL", () => {
  const p = [held(0.2)]; // $600 long
  const part = tk({ side: "SHORT", positions: p });
  assert.equal(part.note, "Closes $250 of your ETH long");
  assert.match(say(part), /Margin \$0\.00/);
  assert.equal(part.plan.opposite, true);
  const flip = tk({ side: "SHORT", sizeText: "900", positions: p });
  assert.equal(flip.note, "Closes your ETH long, then opens a short");
  assert.match(say(flip), /Margin \$(59|60)\.\d\d/, "only what it opens the other way");
  const exits = tk({ side: "SHORT", positions: p, slText: "3100" });
  assert.equal(exits.plan, null);
  assert.match(exits.why, /closes your ETH long/);
});

test("limit: snapped never worse than typed, held to Orderly's band, and it says whether it rests or fills", () => {
  const buy = tk({ type: "LIMIT", priceText: "2950.129" });
  assert.equal(buy.plan.price, 2950.12);
  assert.equal(tk({ type: "LIMIT", side: "SHORT", priceText: "3050.121" }).plan.price, 3050.13);
  assert.equal(buy.how, "Rests on Orderly until ETH trades at $2,950.12.");
  assert.match(say(buy), /Fee \$0\.05$/, "a resting order pays the maker rate");
  const now = tk({ type: "LIMIT", priceText: "3010" });
  assert.equal(now.how, "Fills now: your price is above the market.");
  assert.match(say(now), /Fee \$0\.12$/, "one that crosses pays the taker rate");
  for (const px of ["3000", "3001", "2999"]) assert.equal(tk({ type: "LIMIT", priceText: px }).how, "Right at the market: it can fill now or rest.", px);
  assert.match(tk({ type: "LIMIT", priceText: "3100" }).why, /up to \$3,028\.20 right now/);
  assert.match(tk({ type: "LIMIT", side: "SHORT", priceText: "2900" }).why, /sell from \$2,971\.80 right now/);
  assert.equal(tk({ type: "LIMIT", side: "SHORT", priceText: "4500" }).ready, true, "far away on the safe side is Orderly's wide band");
});

test("TP / SL: the right side of the entry, the money each would make or lose, and a stop past liquidation is refused", () => {
  const t = tk({ tpText: "3300", slText: "2900" });
  assert.deepEqual([t.tp, t.sl], [{ text: "+$24.73", tone: "up" }, { text: "−$8.58", tone: "down" }], "after the fee in and the fee out");
  assert.deepEqual([t.plan.tp, t.plan.sl], [3300, 2900]);
  const s = tk({ side: "SHORT", tpText: "2900", slText: "3100" });
  assert.deepEqual([s.tp.tone, s.sl.tone, s.ready], ["up", "down", true]);
  assert.match(tk({ tpText: "2900" }).label, /Take profit is on the wrong side/);
  assert.match(tk({ slText: "3100" }).label, /Stop loss is on the wrong side/);
  assert.equal(tk({ type: "LIMIT", priceText: "2950", slText: "2960" }).ready, false, "measured from the limit price, not today's");
  const big = { pct: 100, sizeText: "", leverageText: "10" };
  const liq = Number(say(tk(big)).match(/liq \$([\d,.]+) ·/)[1].replace(/,/g, ""));
  assert.ok(liq > 2600 && liq < 3000);
  assert.match(tk({ ...big, slText: String(liq - 5) }).label, /past liquidation/);
  assert.equal(tk({ ...big, slText: String(liq + 5) }).ready, true);
  const bigS = { ...big, side: "SHORT" }, liqS = Number(say(tk(bigS)).match(/liq \$([\d,.]+) ·/)[1].replace(/,/g, ""));
  assert.match(tk({ ...bigS, slText: String(liqS + 5) }).label, /past liquidation/);
});

test("the % exits: right side for long and short, at the market's own step, and the box shows exactly what will be sent", () => {
  for (const [side, dir] of [["LONG", 1], ["SHORT", -1]]) for (const [symbol, mark] of [[ETH, 3013.37], [SOL, 101.237]]) {
    const at = (o) => tk({ symbol, mark, side, sizeText: "250", ...o }), tick = infos[symbol].quote_tick;
    for (const p of T.TP_PCTS) for (const q of T.SL_PCTS) {
      const t = at({ tpPct: p, slPct: q });
      assert.equal(t.ready, true, `${side} ${symbol} +${p} −${q}: ${t.label}`);
      assert.ok(Math.abs(t.plan.tp - mark * (1 + (dir * p) / 100)) <= tick / 2 + 1e-9 && Math.abs(t.plan.sl - mark * (1 - (dir * q) / 100)) <= tick / 2 + 1e-9);
      for (const [px, shown] of [[t.plan.tp, t.tpShown], [t.plan.sl, t.slShown]]) { assert.equal(Number(shown), px); assert.equal(shown, inputPrice(px, tick)); assert.ok(Math.abs(px / tick - Math.round(px / tick)) < 1e-6); }
      assert.deepEqual([t.tp.tone, t.sl.tone], ["up", "down"]);
    }
  }
  assert.deepEqual([T.TP_PCTS, T.SL_PCTS], [[2, 5, 10], [1, 2, 5]]);
  const lim = tk({ type: "LIMIT", priceText: "2900", tpPct: 5, slPct: 2, mark: 3000 });
  assert.deepEqual([lim.plan.tp, lim.plan.sl], [3045, 2842], "from the limit price, not today's");
  assert.match(tk({ pct: 100, sizeText: "", leverageText: "50", slPct: 5 }).label, /past liquidation/, "a chip gets the same checks as a typed stop");
  assert.deepEqual([tk().tpShown, tk({ tpText: "3300" }).tpShown, tk({ mark: null, tpPct: 2 }).tpShown, tk({ type: "LIMIT", slPct: 2 }).slShown], [null, null, "", ""], "a typed price is never rewritten, and no price means no level");
});

test("a tapped exit follows the price, and stays where it was once the order is armed", () => {
  const a = tk({ slPct: 2, tpPct: 5 }), later = tk({ slPct: 2, tpPct: 5, mark: 3003 });
  assert.deepEqual([a.plan.sl, later.plan.sl], [2940, 2942.94]);
  const armed = tk({ slPct: 2, tpPct: 5, mark: 3003, armed: a.plan });
  assert.deepEqual([armed.plan.sl, armed.plan.tp, armed.slShown], [2940, 3150, "2940.00"]);
  assert.equal(T.sameOrder(a.plan, armed.plan), true, "the price ticking doesn't cancel the confirm step");
  assert.equal(T.sameOrder(a.plan, tk({ slPct: 5, tpPct: 5 }).plan), false);
  assert.equal(tk({ slText: "2900", armed: a.plan }).plan.sl, 2900, "a typed one is its own");
});

test("a resting order's fee in is the maker rate; with no rate read there is no dollar figure", () => {
  assert.equal(tk({ type: "LIMIT", priceText: "2900", tpText: "2900.01" }).tp.text, "−$0.17"); // 0.0862 × (0.01 − 2900 × 0.0007)
  assert.equal(tk({ accountInfo: null, tpText: "3300" }).tp, null);
});

test("Mid: halfway between the live bid and ask, never rounded across the spread; without a fresh pair it is the mark and says so", () => {
  const at = (best, o = {}) => T.midPrice({ best: best && { at: 1000, ...best }, side: "LONG", mark: 3000.5, tick: 0.01, now: 2000, ...o });
  assert.deepEqual(at({ bid: 3000, ask: 3000.4 }), { label: "Mid", text: "3000.20" });
  assert.equal(at({ bid: 3000, ask: 3000.01 }).text, "3000.00", "a buy stays at the bid");
  assert.equal(at({ bid: 3000, ask: 3000.01 }, { side: "SHORT" }).text, "3000.01", "a sell stays at the ask");
  for (const bad of [null, { bid: NaN, ask: 3000 }, { bid: 0, ask: 3000 }, { bid: 3001, ask: 3000 }]) assert.deepEqual(at(bad), { label: "Mark", text: "3000.50" });
  assert.equal(at({ bid: 3000, ask: 3000.4 }, { now: 1001 + T.BEST_STALE_MS }).label, "Mark");
  assert.equal(at(null, { mark: null }).text, "");
  const ui = readFileSync(new URL("../pages/perp/SimpleTicket.tsx", import.meta.url), "utf8"), hook = readFileSync(new URL("../hooks/useBestPrices.ts", import.meta.url), "utf8");
  assert.match(ui, /if \(next === "LIMIT" && type !== next\) setPrice\(inputPrice\(mark, t\.tick\)\)/, "Limit opens on today's price, not one from earlier");
  assert.match(ui, /useBestPrices\(symbol, type === "LIMIT"\)/);
  assert.doesNotMatch(hook, /useOrderbookStream|useOrderEntry/, "either would write into the page's own order form");
});

test("the account rows: what is free, used and levered, only once read; a preview shows the contract", () => {
  const rows = (o) => tk(o).summary.map((f) => f.value);
  assert.deepEqual([1234.56, 42.5, 0, null].map((free) => rows({ free })[0]), ["$1,235", "$42.50", "$0.00", "—"]);
  assert.deepEqual(rows({ free: 400, positions: [held(0.1)] }), ["$400", "$100", "0.60×"]);
  assert.deepEqual(rows({ free: null }), ["—", "—", "—"]);
  assert.deepEqual(rows({ preview: true }), ["USDC", "100×", "about 0.03% / 0.03%"]);
});

test("the order preview is there before a size, and its funding row carries the countdown", () => {
  const t = tk({ sizeText: "", clock: { rate: "+0.0100%", periodH: 8, left: "3h 5m" } });
  assert.deepEqual(t.facts.map((f) => [f.label, f.value]), [["Est. entry", "3,000.00"], ["Margin required", "$0.00"], ["Est. liq. price", "—"], ["Est. fee", "0.05%"], ["8h funding", "+0.0100% · 3h 5m"]].map(([l, v]) => [l, l === "Est. entry" ? t.facts[0].value : v]));
  assert.equal(tk({ sizeText: "" }).facts[4].value, "—", "unread funding is a dash");
});

test("under 1024px the rows are the short list: a connected account's four, a preview nothing until a size", () => {
  const short = (o) => tk(o).compact.map((f) => f.label);
  assert.deepEqual(short({ sizeText: "" }), ["Avail", "Margin", "Est. liq", "Fee"]);
  assert.deepEqual(short({ preview: true, sizeText: "" }), []);
  assert.deepEqual(short({ preview: true, sizeText: "1000" }), ["Margin", "Est. liq", "Fee"]);
  const ui = readFileSync(new URL("../pages/perp/SimpleTicket.tsx", import.meta.url), "utf8");
  assert.match(ui, /\(min-width: 1024px\)/);
  assert.match(ui, /!wide \? t\.compact/);
  assert.match(ui, /\{wide && \(<>[\s\S]*nx-ticket-summary/, "the account rows are desktop's alone");
});

test("before a wallet connects: 2× and a typed size give real numbers, and there is never an order behind them", () => {
  const none = { preview: true, currentLeverage: null, collateral: null, positions: null, accountInfo: null, funding: { rate: 0.0001, periodH: 8 } };
  const pv = (o = {}) => tk({ ...none, ...o });
  const t = pv({ sizeText: "1000" });
  assert.deepEqual([t.leverage, t.leverageBox.shown, t.facts[1]], [2, "2", { label: "Margin required", value: "$499.95" }]);
  const liq = (x) => Number(say(x).match(/liq \$([\d,.]+) ·/)[1].replace(/,/g, ""));
  assert.ok(liq(t) > 1500 && liq(t) < 1520, "a 2× long goes about halfway down");
  assert.ok(liq(pv({ sizeText: "1000", side: "SHORT" })) > 4460);
  assert.ok(liq(pv({ sizeText: "1000", leverageText: "10" })) > 2700, "more leverage, closer");
  assert.match(say(t), /Fee about \$0\.30$/);
  assert.equal(t.note, "Funding: you pay about $0.30 a day");
  assert.equal(t.how, "Preview: 0.03% fee, only this margin in the account.");
  const blank = pv({ sizeText: "" });
  assert.deepEqual([blank.facts[1].value, blank.facts[2].value, blank.note], ["$0.00", "—", null], "no size: nothing priced yet");
  assert.equal(pv({ sizeText: "5" }).how, "Minimum is $10.00");
  const ex = pv({ sizeText: "1000", tpPct: 5, slPct: 2 });
  assert.deepEqual([ex.tp.tone, ex.sl.tone, ex.slShown], ["up", "down", "2940.00"]);
  for (const x of [t, blank, ex, pv({ type: "LIMIT", priceText: "2900" }), pv({ pct: 50 })]) assert.deepEqual([x.plan, x.ready, x.deposit, x.pro, x.maxText], [null, false, false, false, null]);
  assert.deepEqual([pv({ infos: {}, sizeText: "1000" }).facts.slice(1, 3).map((x) => x.value), pv({ infos: {}, sizeText: "1000" }).how], [["—", "—"], "Reading ETH’s order rules…"], "unread: no number, and why");
  assert.equal(pv({ funding: null }).note, "Funding —");
});

test("the ticket's words: Size (USD) with no second $, one facts block above the button, % chips off with nothing to trade", () => {
  const ui = readFileSync(new URL("../pages/perp/SimpleTicket.tsx", import.meta.url), "utf8"), css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.match(ui, /label="Size \(USD\)" unit=\{null\}/);
  assert.doesNotMatch(ui, /Size is the position/);
  assert.ok(ui.indexOf("SIZE_PCTS.map") < ui.indexOf("t.facts.map") && ui.indexOf("t.facts.map") < ui.indexOf("<AuthGuard "));
  assert.match(ui, /disabled=\{!t\.maxText\}/);
  assert.match(css, /\.nx-ticket-levname \{ white-space: nowrap; \}/, "Leverage and its max on one line");
  assert.match(css, /\.nx-ticket-said \{ [^}]*min-height: 56px/, "what happened takes the facts' place at the same height");
  assert.match(ui, /asking && \{ color: TONE\[asking\.plan\.side === "LONG" \? "up" : "down"\] \}/, "the confirm step wears the side's colour");
});

test("an isolated market is sent to Pro and never gets a cross order", () => {
  const t = tk({ marginMode: "ISOLATED" });
  assert.deepEqual([t.pro, t.ready, t.plan, t.label], [true, false, null, "Trade ETH in Pro"]);
  assert.match(t.why, /isolated/);
});

test("typed numbers: a phone's comma is a decimal point, a pasted thousands comma is not", () => {
  assert.equal(T.cleanNumber("1,"), "1.");
  assert.equal(T.cleanNumber("0,5"), "0.5");
  assert.equal(T.cleanNumber("1,000"), "1000");
  assert.equal(T.cleanNumber("$12,500.50"), "12500.50");
  assert.equal(T.cleanNumber("1.234", 2), "1.23");
  assert.equal(T.cleanNumber("1.5", 0), "1");
  assert.equal(T.cleanNumber("-1e5abc"), "15");
  assert.equal(T.cleanNumber("1.2.3"), "1.23");
  assert.equal(inputPrice(3000.1, 0.01), "3000.10");
  assert.equal(inputPrice(null, 0.01), "");
});

test("the settings are Pro's own: confirm on unless switched off, slippage 1% unless changed, never uncapped", () => {
  assert.deepEqual(["true", null, undefined, "", "x"].map(T.needsConfirm), [true, true, true, true, true]);
  assert.equal(T.needsConfirm("false"), false);
  assert.deepEqual(["1", '"1"', '"0.5"', "3", '""', null, "0", "-1", "x", "500"].map(T.slippagePct), [1, 1, 0.5, 3, 1, 1, 1, 1, 1, 1]);
  const oe = readFileSync(new URL("../../node_modules/@orderly.network/ui-order-entry/dist/index.mjs", import.meta.url), "utf8");
  assert.ok(oe.includes(`"${T.CONFIRM_KEY}"`) && oe.includes(`"${T.SLIPPAGE_KEY}", "1"`), "an SDK bump that renames a key must fail here");
});

test("two taps: the first arms, a double tap is one tap, a late second tap arms again", () => {
  const at = 1_000_000;
  assert.equal(T.tapResult({ confirm: true, armedAt: null, now: at }), "arm");
  assert.equal(T.tapResult({ confirm: true, armedAt: at, now: at + 120 }), "ignore");
  assert.equal(T.tapResult({ confirm: true, armedAt: at, now: at + 900 }), "send");
  assert.equal(T.tapResult({ confirm: true, armedAt: at, now: at + T.CONFIRM_TTL_MS + 1 }), "arm");
  assert.equal(T.tapResult({ confirm: false, armedAt: null, now: at }), "send");
});

test("an armed order lets go the moment anything but the size's drift changes", () => {
  const a = tk().plan;
  assert.equal(T.sameOrder(a, tk({ mark: 3003 }).plan), true, "the price moving a little is the same order");
  for (const o of [{ side: "SHORT" }, { sizeText: "300" }, { leverageText: "10" }, { slText: "2900" }, { type: "LIMIT", priceText: "2950" }, { waiting: "…" }, { mark: 3100 }]) assert.equal(T.sameOrder(a, tk(o).plan), false, JSON.stringify(o));
});

test("the bodies: a plain order on /v1/order, exits inside ONE bracket on /v1/algo/order, shaped as the SDK shapes them", () => {
  const m = T.orderRequest(tk().plan, "nxs1");
  assert.deepEqual(m, { path: "order", body: { symbol: ETH, order_type: "MARKET", side: "BUY", reduce_only: false, order_quantity: 0.0833, margin_mode: "CROSS", slippage: 0.01, order_tag: "nexus_simple", client_order_id: "nxs1" } });
  const l = T.orderRequest(tk({ type: "LIMIT", side: "SHORT", priceText: "3050" }).plan, "nxs2").body;
  assert.deepEqual([l.order_price, l.side, "slippage" in l], [3050, "SELL", false]);
  const b = T.orderRequest(tk({ tpText: "3300", slText: "2900" }).plan, "nxs3");
  assert.equal(b.path, "algo");
  assert.deepEqual([b.body.algo_type, b.body.quantity, b.body.type, b.body.slippage], ["BRACKET", 0.0833, "MARKET", 0.01]);
  assert.deepEqual(b.body.child_orders, [{ symbol: ETH, algo_type: "TP_SL", child_orders: [
    { algo_type: "TAKE_PROFIT", side: "SELL", type: "MARKET", trigger_price: 3300, symbol: ETH, reduce_only: true },
    { algo_type: "STOP_LOSS", side: "SELL", type: "MARKET", trigger_price: 2900, symbol: ETH, reduce_only: true },
  ] }]);
  assert.equal(T.orderRequest(tk({ slText: "2900" }).plan, "x").body.child_orders[0].child_orders.length, 1);
  // pinned to the installed SDK: the names and units above are its own
  const sdk = readFileSync(new URL("../../node_modules/@orderly.network/hooks/dist/index.mjs", import.meta.url), "utf8");
  for (const s of ["order.slippage = new Decimal(data.slippage).div(100).toNumber()", "algo_type: AlgoOrderRootType.BRACKET,\n      child_orders: [bracketOrder]", "quantity: order.order_quantity,\n      type: order.order_type,\n      price: order.order_price", 'return isAlgoOrder ? "/v1/algo/order" : "/v1/order"', "data.position_type === PositionType.PARTIAL ? AlgoOrderRootType.TP_SL"]) assert.ok(sdk.includes(s), s);
});

test("Close: the whole position, at market, reduce only, in its own margin mode", () => {
  assert.deepEqual(T.closeRequest(held(0.30000000000000004), infos[ETH]), { symbol: ETH, order_type: "MARKET", side: "SELL", order_quantity: 0.3, reduce_only: true, margin_mode: "CROSS", order_tag: "nexus_simple" });
  const s = T.closeRequest(held(-1.5, { margin_mode: "ISOLATED" }), undefined);
  assert.deepEqual([s.side, s.order_quantity, s.margin_mode, s.reduce_only], ["BUY", 1.5, "ISOLATED", true]);
  assert.equal(T.closeRequest(held(0), infos[ETH]), null);
});

const ok = (data) => ({ success: true, data });
function io(o = {}) {
  const calls = [];
  const say = (name, dflt) => async (arg) => { calls.push([name, arg]); const v = name in o ? o[name] : dflt; const r = typeof v === "function" ? v(arg) : v; if (r instanceof Error) throw r; return r; };
  return { calls, id: "nxsT", setLeverage: say("setLeverage", ok({})), placeOrder: say("placeOrder", ok({ order_id: 7 })), placeAlgo: say("placeAlgo", ok({ rows: [{ order_id: 9 }] })),
    readOrders: say("readOrders", ok({ rows: [{ order_id: 7, client_order_id: "nxsT", status: "FILLED", average_executed_price: 3001, total_executed_quantity: 0.0833 }] })),
    readAlgo: say("readAlgo", ok({ rows: [{ client_order_id: "nxsT", algo_type: "BRACKET", algo_status: "FILLED", average_executed_price: 3001, total_executed_quantity: 0.0833 }] })), wait: async () => {} };
}
const http = (status, message = "") => Object.assign(new Error(message), { status });
const line = async (plan, o) => { const f = io(o), r = await T.runOrder(plan, f); return { ...T.outcomeLine(r, 0.01), kind: r.kind, calls: f.calls }; };

test("a run that works says the fill Orderly reports; leverage goes first and only when it differs", async () => {
  const a = await line(tk().plan);
  assert.deepEqual([a.tone, a.text], ["ok", "Opened long 0.0833 ETH at $3,001.00."]);
  assert.deepEqual(a.calls.map((c) => c[0]), ["placeOrder", "readOrders"]);
  const b = await line(tk({ leverageText: "10", slText: "2900" }).plan);
  assert.deepEqual(b.calls.map((c) => c[0]), ["setLeverage", "placeAlgo", "readAlgo"]);
  assert.equal(b.text, "Opened long 0.0833 ETH at $3,001.00. SL is on it.");
  const c = await line(tk({ side: "SHORT", positions: [held(0.2)] }).plan);
  assert.equal(c.text, "Sold 0.0833 ETH at $3,001.00.", "closing part of a long is not opening a short");
  const l = await line(tk({ type: "LIMIT", priceText: "2950" }).plan);
  assert.deepEqual([l.kind, l.text, l.calls.length], ["placed", "Limit buy placed: $250 of ETH at $2,950.00.", 1]);
});

test("refused = nothing placed, in Orderly's words; refused leverage never sends the order", async () => {
  const a = await line(tk({ leverageText: "10" }).plan, { setLeverage: http(400, "leverage too high") });
  assert.deepEqual(a.calls.map((c) => c[0]), ["setLeverage"]);
  assert.match(a.text, /^Nothing was placed\. Orderly refused the leverage change: leverage too high/);
  const b = await line(tk({ leverageText: "10" }).plan, { placeOrder: { success: false, message: "margin insufficient" } });
  assert.equal(b.text, "Nothing was placed. Orderly refused the order: margin insufficient. ETH leverage is now 10×.");
  assert.equal(b.tone, "info");
  const d = await line(tk().plan, { readOrders: ok({ rows: [{ order_id: 7, client_order_id: "nxsT", status: "CANCELLED", total_executed_quantity: 0 }] }) });
  assert.match(d.text, /^Nothing filled\..*1% slippage cap/);
  const part = await line(tk().plan, { readOrders: ok({ rows: [{ order_id: 7, status: "CANCELLED", total_executed_quantity: 0.04, average_executed_price: 3000 }] }) });
  assert.match(part.text, /0\.04 ETH at \$3,000\.00\. The rest didn’t fill\./);
});

test("a lost reply is looked up by our own id, never sent twice and never called nothing placed", async () => {
  for (const lost of [new TypeError("Failed to fetch"), http(502, "Bad Gateway"), http(504)]) {
    const found = await line(tk().plan, { placeOrder: lost });
    assert.equal(found.kind, "filled");
    assert.equal(found.calls.filter((c) => c[0] === "placeOrder").length, 1);
    for (const readOrders of [ok({ rows: [] }), new TypeError("Failed to fetch"), { success: false }]) {
      const gone = await line(tk().plan, { placeOrder: lost, readOrders });
      assert.equal(gone.tone, "alarm");
      assert.match(gone.text, /may still have gone through/);
      assert.equal(gone.calls.filter((c) => c[0] === "placeOrder").length, 1);
      assert.doesNotMatch(gone.text, /Nothing was placed/);
    }
  }
  const lim = await line(tk({ type: "LIMIT", priceText: "2950" }).plan, { placeOrder: http(502), readOrders: ok({ rows: [{ order_id: 7, client_order_id: "nxsT", status: "NEW" }] }) });
  assert.equal(lim.kind, "placed");
  const slow = await line(tk().plan, { readOrders: ok({ rows: [] }) });
  assert.deepEqual([slow.kind, slow.tone], ["placed", "ok"], "Orderly took it; the fill just isn't listed yet");
  assert.equal(answered(http(502)), false);
  assert.equal(answered(http(400)), true);
});

test("Close and Cancel: Orderly's refusal in its words, a lost reply says to look first", () => {
  assert.equal(T.actionError({ reply: { success: true }, error: null }, "close", "ETH"), null);
  assert.equal(T.actionError({ reply: null, error: http(400, "order not found") }, "cancel", "ETH"), "Cancel didn’t go through: order not found");
  assert.match(T.actionError({ reply: null, error: new TypeError("Failed to fetch") }, "close", "ETH"), /may have gone through/);
  assert.match(T.actionError({ reply: undefined, error: null }, "close", "ETH"), /didn’t go through/);
});

test("the ticket formats nothing, signs through the one hook, and Simple loads none of the Bracket Ticket", () => {
  const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  for (const f of ["pages/perp/SimpleTicket.tsx", "pages/perp/SimpleOpenOrders.tsx", "pages/perp/SimplePositions.tsx", "pages/perp/StopBox.tsx", "pages/perp/SimpleView.tsx"]) {
    const s = src(f);
    assert.doesNotMatch(s, /toFixed|toLocaleString|C\.pos|C\.neg|#[0-9a-f]{3,6}\b/i, f);
    assert.doesNotMatch(s, /useMutation|\/v1\/|cancelAllOrders|cancelOrder\(/, `${f}: every order goes through useSimpleOrders`);
    assert.doesNotMatch(s, /bracketTicket|bracketExec|bracketView|useOrderEntry/, f);
  }
  const hook = src("hooks/useSimpleOrders.ts");
  assert.deepEqual([...hook.matchAll(/useMutation\("([^"]+)", "(\w+)"\)/g)].map((m) => `${m[2]} ${m[1]}`).sort(), ["DELETE /v1/algo/order", "DELETE /v1/order", "GET /v1/algo/orders", "GET /v1/orders", "POST /v1/algo/order", "POST /v1/order", "POST /v1/order", "PUT /v1/algo/order"]);
  assert.doesNotMatch(src("lib/simpleTicket.mjs"), /bracketTicket|bracketExec/);
});

test("neither side picked: no order, nothing that leans, and the button asks for the side", () => {
  const flat = tk({ side: null, tpPct: 5, slPct: 2 }), long = tk({ tpPct: 5, slPct: 2 }), short = tk({ side: "SHORT", tpPct: 5, slPct: 2 });
  assert.deepEqual([flat.label, flat.ready, flat.plan, flat.pro, flat.deposit], [T.PICK_SIDE, false, null, false, false]);
  assert.deepEqual([flat.tpShown, flat.slShown, flat.tp, flat.sl, flat.draft], ["", "", null, null, { limit: null, tp: null, sl: null }], "no exits, no lines on the chart");
  assert.ok(long.tpShown !== short.tpShown && long.plan && short.plan, "the two sides do differ, and each works once tapped");
  assert.equal(flat.maxText, long.maxText, "what is the same both ways stays: the max on a flat account");
  flat.facts.forEach((f, i) => assert.equal(f.value, long.facts[i].value === short.facts[i].value ? long.facts[i].value : "—", f.label));
  assert.equal(tk({ side: null, positions: [held(0.1)] }).maxText, null, "with a position open the two maxes differ, so neither is shown");
  assert.equal(tk({ side: null, type: "LIMIT", priceText: "2990", sizeText: "" }).label, T.PICK_SIDE);
  for (const o of [{ waiting: "Waiting for a live price…" }, { collateral: 0, canDeposit: true }, { marginMode: "ISOLATED" }, { unlisted: true }]) {
    const t = tk({ side: null, ...o }), l = tk(o);
    assert.deepEqual([t.label, t.pro, t.deposit, t.plan], [l.label, l.pro, l.deposit, null], "what stands in the way before a side matters is still said, and Deposit still opens");
  }
  const preview = tk({ side: null, preview: true });
  assert.equal(preview.how, T.PICK_SIDE);
  assert.equal(preview.plan, null);
});
