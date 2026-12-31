import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { QUIET_MARKETS_GLOBAL, installQuietMarkets, traded, withMark } from "./quietMarkets.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
// as Orderly sent it on 2026-12-31
const quiet = { symbol: "PERP_WIF_USDC", index_price: 0.1156, mark_price: 0.1155, open_interest: 86611, "24h_open": 0, "24h_close": 0, "24h_amount": 0, change: NaN };
const busy = { symbol: "PERP_BTC_USDC", mark_price: 49374.6, "24h_open": 48650, "24h_close": 49370, "24h_amount": 4984621, change: 0.0148 };

test("a market with no trade in 24h shows its mark and no change; a traded one is untouched", () => {
  const w = withMark(quiet);
  assert.equal(w["24h_close"], 0.1155);
  assert.ok(Number.isNaN(w.change), "NaN prints as -- in the SDK; null or 0 would print 0.00%");
  assert.equal(quiet["24h_close"], 0, "never mutates");
  assert.equal(withMark(busy), busy);
});

test("no last price, no mark: the row is left alone, and no price is made up", () => {
  const none = { symbol: "X", "24h_close": 0, mark_price: 0 };
  assert.equal(withMark(none), none);
  assert.equal(withMark({ ...none, index_price: 2 })["24h_close"], 2);
  assert.equal(withMark(null), null);
});

test("New listings keeps traded markets only", () => {
  assert.equal(traded(quiet), false);
  assert.equal(traded(busy), true);
  assert.equal(traded({}), false);
});

test("the patches are the ones installed, and hang on the global main.tsx installs", () => {
  const t = {};
  installQuietMarkets(t);
  assert.deepEqual(t[QUIET_MARKETS_GLOBAL], { withMark, traded });
  assert.match(read("../main.tsx"), /installQuietMarkets\(\)/);
  const names = readdirSync(new URL("../../.yarn/patches/", import.meta.url)), resolutions = Object.values(JSON.parse(read("../../package.json")).resolutions);
  for (const [pkg, uses] of [["hooks", 3], ["markets-core", 1]]) {
    const patch = names.find((n) => n.startsWith(`@orderly.network-${pkg}-npm-`));
    assert.ok(resolutions.some((r) => r.includes(patch)), pkg);
    for (const f of ["index.js", "index.mjs"]) assert.equal(read(`../../node_modules/@orderly.network/${pkg}/dist/${f}`).split(QUIET_MARKETS_GLOBAL).length - 1, uses, `${pkg} ${f}`);
  }
});
