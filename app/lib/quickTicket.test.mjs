import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clipDisabled, openingSide, readLeverage, readOneTap, readSizeMode, saveLeverage, saveOneTap, saveSizeMode, sideParam, simpleHref, USD_CLIPS, wantsSimple } from "./quickTicket.mjs";
import { simpleTicket, SL_PCTS, TP_PCTS } from "./simpleTicket.mjs";

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const infos = { PERP_ETH_USDC: { quote_tick: 0.01, base_tick: 0.0001, base_min: 0.0001, base_max: 1000, min_notional: 10, base_imr: 0.02 } };
const ticket = (o) => simpleTicket({ symbol: "PERP_ETH_USDC", side: "LONG", type: "MARKET", preview: true, mark: 2000, infos, ...o });

test("sizing mode, 1-tap and leverage persist per market, with safe defaults", () => {
  const s = mem();
  assert.deepEqual([readSizeMode(s), readOneTap(s), readLeverage("PERP_ETH_USDC", s)], ["pct", false, null]);
  saveSizeMode("usd", s); saveOneTap(true, s); saveLeverage("PERP_ETH_USDC", 5, s); saveLeverage("PERP_BTC_USDC", 10, s); saveLeverage("PERP_ETH_USDC", 2.5, s);
  assert.deepEqual([readSizeMode(s), readOneTap(s), readLeverage("PERP_ETH_USDC", s), readLeverage("PERP_BTC_USDC", s)], ["usd", true, "5", "10"]);
  const blocked = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } };
  saveLeverage("X", 3, blocked);
  assert.deepEqual([readSizeMode(blocked), readOneTap(blocked), readLeverage("X", blocked)], ["pct", false, null]);
});

test("$ clips size the order and switch off over buying power", () => {
  assert.deepEqual([...USD_CLIPS], [25, 50, 100, 250]);
  assert.equal(ticket({ sizeText: "100" }).qty, 0.05);
  assert.deepEqual(USD_CLIPS.map((c) => clipDisabled(c, 80)), [false, false, true, true]);
  assert.equal(clipDisabled(250, null), false);
  assert.equal(clipDisabled(25, 0), true);
});

test("TP / SL chips price from the mark or limit and flip with the side", () => {
  for (const tp of TP_PCTS) for (const sl of SL_PCTS) {
    const l = ticket({ tpPct: tp, slPct: sl }).draft, s = ticket({ side: "SHORT", tpPct: tp, slPct: sl }).draft;
    assert.deepEqual([l.tp, l.sl, s.tp, s.sl], [2000 + 20 * tp, 2000 - 20 * sl, 2000 - 20 * tp, 2000 + 20 * sl]);
  }
  assert.deepEqual(ticket({ type: "LIMIT", priceText: "1000", tpPct: 10, slPct: 5 }).draft, { limit: 1000, tp: 1100, sl: 950 });
});

test("Lab deep links open Simple with a side, and junk picks none", () => {
  assert.equal(sideParam("?side=short"), "SHORT");
  assert.equal(sideParam("side=LONG"), "LONG");
  assert.equal(sideParam("?side=buy"), null);
  assert.equal(simpleHref("PERP_ETH_USDC"), "/perp/PERP_ETH_USDC?view=simple");
  assert.equal(simpleHref("PERP_ETH_USDC", "SHORT"), "/perp/PERP_ETH_USDC?view=simple&side=short");
  assert.deepEqual(["?view=simple", "?side=long", "?src=boards_all", "", "?guest=1"].map(wantsSimple), [true, true, true, false, false]);
});

test("a Trade link that names no side opens with neither picked; /markets names Long; only a plain visit starts on Long", () => {
  const q = (href) => href.slice(href.indexOf("?"));
  assert.equal(openingSide(q(simpleHref("PERP_ETH_USDC"))), null);
  assert.equal(openingSide(q(simpleHref("PERP_ETH_USDC", "LONG"))), "LONG");
  assert.deepEqual(["?view=simple&side=short", "?view=simple&side=buy", "?src=boards_all", "", "?guest=1", null].map(openingSide), ["SHORT", null, null, "LONG", "LONG", "LONG"]);
  const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(src("../pages/perp/SimpleView.tsx"), /initialSide=\{openingSide\(query\)\}/);
  // the coin panel, Q Signals, the agreement cards and /intel hand over the coin alone
  for (const f of ["components/MarketDrawer", "components/Agreements", "pages/lab/QSignals", "pages/intel/index"]) {
    const calls = src(`../${f}.tsx`).match(/simpleHref\([^;\n]*/g);
    assert.ok(calls.length, f);
    for (const c of calls) assert.doesNotMatch(c, /LONG|SHORT|side/i, f);
  }
  assert.match(src("../pages/lab/CoinSheet.tsx"), /: simpleHref\(r\.symbol, "LONG"\)\)\}/);
});
