// Unit tests for symbol price lookup in useLivePrices. Run: node --test app/hooks/useLivePrices.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lookupPrice, readLiveRows, subscribePrices, subscribeRows } from "./useLivePrices.ts";

const mockOrderlyPrices = {
  "PERP_BTC_USDC": 59120.5,
  "PERP_ETH_USDC": 1642.1,
  "PERP_SOL_USDC": 66.82,
  "PERP_ZEC_USDC": 725.0,
  "PERP_HYPE_USDC": 57.9,
  "CUSTOM_PAIR": 1.23,
};

test("lookupPrice matches full Orderly symbol directly", () => {
  assert.equal(lookupPrice("PERP_SOL_USDC", mockOrderlyPrices), 66.82);
  assert.equal(lookupPrice("PERP_BTC_USDC", mockOrderlyPrices), 59120.5);
  assert.equal(lookupPrice("CUSTOM_PAIR", mockOrderlyPrices), 1.23);
});

test("lookupPrice normalizes bare ticker (e.g. SOL) to PERP_‹SYMBOL›_USDC", () => {
  assert.equal(lookupPrice("SOL", mockOrderlyPrices), 66.82);
  assert.equal(lookupPrice("sol", mockOrderlyPrices), 66.82);
  assert.equal(lookupPrice("BTC", mockOrderlyPrices), 59120.5);
  assert.equal(lookupPrice("btc", mockOrderlyPrices), 59120.5);
  assert.equal(lookupPrice("ETH", mockOrderlyPrices), 1642.1);
  assert.equal(lookupPrice("HYPE", mockOrderlyPrices), 57.9);
});

test("lookupPrice handles whitespace and trims", () => {
  assert.equal(lookupPrice(" SOL ", mockOrderlyPrices), 66.82);
  assert.equal(lookupPrice("  btc  ", mockOrderlyPrices), 59120.5);
});

test("lookupPrice returns null for unknown symbols or missing input", () => {
  assert.equal(lookupPrice("UNKNOWN", mockOrderlyPrices), null);
  assert.equal(lookupPrice("", mockOrderlyPrices), null);
  assert.equal(lookupPrice(null, mockOrderlyPrices), null);
  assert.equal(lookupPrice(undefined, mockOrderlyPrices), null);
});

// ── the 59 KB poll runs only while someone reads it (2027-01-02) ──
test("the price poll stops with its last reader, pauses in a hidden tab, and picks up when either comes back", async (t) => {
  const on = new Set();
  const doc = { hidden: false, addEventListener: (_, f) => on.add(f), removeEventListener: (_, f) => on.delete(f) };
  const show = (v) => { doc.hidden = !v; for (const f of [...on]) f(); };
  const real = { fetch: globalThis.fetch, document: globalThis.document };
  let calls = 0, down = false;
  globalThis.document = doc;
  globalThis.fetch = async () => { calls++; if (down) throw new Error("net"); return { json: async () => ({ data: { rows: [{ symbol: "PERP_BTC_USDC", mark_price: 60_000 + calls }] } }) }; };
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000_000 });
  t.after(() => { globalThis.fetch = real.fetch; globalThis.document = real.document; });
  const settle = () => new Promise((r) => setImmediate(r));
  const wait = async (ms) => { for (let i = 0; i < ms; i += 5000) { t.mock.timers.tick(5000); await settle(); } };

  const seen = [];
  const leaveA = subscribePrices((p) => seen.push(p.PERP_BTC_USDC));
  const leaveB = subscribeRows(() => {});
  await wait(15_000);
  assert.equal(calls, 3, "two readers, one request every 5 s");
  assert.deepEqual(seen, [60_001, 60_002, 60_003]);

  show(false);
  await wait(600_000);
  assert.equal(calls, 3, "ten minutes hidden: nothing");
  show(true); await settle();
  assert.equal(calls, 4, "read at once on return");

  leaveA();
  await wait(5000);
  assert.equal(calls, 5, "one reader left: still polling");
  leaveB();
  await wait(3_600_000);
  assert.equal(calls, 5, "an hour with no reader: nothing");
  assert.equal(on.size, 0, "no listener left behind");
  show(false); show(true); await settle();
  assert.equal(calls, 5, "and a tab switch doesn't wake it");

  const leaveC = subscribePrices(() => {});
  await wait(10_000);
  assert.equal(calls, 7, "a new screen starts it again");

  assert.equal((await readLiveRows()).PERP_BTC_USDC.mark_price, 60_007, "a one-time read shares the poll's rows");
  assert.equal(calls, 7);
  leaveC();
  t.mock.timers.tick(60_000);
  await readLiveRows();
  await wait(60_000);
  assert.equal(calls, 8, "on its own it is one request, and it starts no poll");
  down = true;
  await assert.rejects(readLiveRows(), /unread/, "a failed read is said, never old prices passed off as now");
});

test("the four pages that downloaded their own copy of the price list read the shared one", () => {
  const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  for (const [f, call] of [["../pages/lab/DecisionBoard.tsx", "useLiveRows()"], ["../pages/intel/index.tsx", "readLiveRows()"], ["../pages/analyze/index.tsx", "readLiveRows()"], ["../pages/token/data.ts", "readLiveRows()"]]) {
    assert.ok(src(f).includes(call), f);
    assert.doesNotMatch(src(f), /public\/futures["`]/, `${f}: no second copy of the whole list`);
  }
});
