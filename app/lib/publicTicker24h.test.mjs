import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  change24h, pct24h, withPublicChange24h, installPublicTicker24h, PUBLIC_TICKER_24H_GLOBAL,
} from "./publicTicker24h.mjs";

// Row shape as returned by GET /v1/public/futures/PERP_ETH_USDC (no change / 24h_change fields).
const row = { symbol: "PERP_ETH_USDC", mark_price: 1477.57, "24h_open": 1531.43, "24h_close": 1477.26, "24h_high": 1556.95 };

test("change24h returns abs and fraction", () => {
  const c = change24h(100, 110);
  assert.equal(c.abs, 10);
  assert.ok(Math.abs(c.fraction - 0.1) < 1e-12);
});

test("change24h is null for missing, zero, negative or non-numeric open, and for missing last", () => {
  for (const open of [undefined, null, "", 0, -1, "abc", NaN]) assert.equal(change24h(open, 5), null);
  assert.equal(change24h(5, undefined), null);
  assert.equal(change24h(5, ""), null);
});

test("pct24h matches the MarketStatStrip formula: (mark - open) / open * 100", () => {
  assert.ok(Math.abs(pct24h(1526.45, 1479.65) - ((1479.65 - 1526.45) / 1526.45) * 100) < 1e-12);
  assert.equal(pct24h(0, 10), null);
  assert.equal(pct24h("1531.43", "1477.57") < 0, true);
});

test("withPublicChange24h fills change (fraction) and 24h_change (abs) from 24h_open and 24h_close", () => {
  const out = withPublicChange24h(row);
  assert.ok(Math.abs(out.change - (1477.26 - 1531.43) / 1531.43) < 1e-12);
  assert.ok(Math.abs(out["24h_change"] - (1477.26 - 1531.43)) < 1e-9);
  assert.equal(out.mark_price, row.mark_price);
  assert.equal(row.change, undefined, "input row must not be mutated");
});

test("falls back to mark_price when 24h_close is missing", () => {
  const { ["24h_close"]: _drop, ...noClose } = row;
  const out = withPublicChange24h(noClose);
  assert.ok(Math.abs(out.change - (1477.57 - 1531.43) / 1531.43) < 1e-12);
});

test("leaves a row alone when it already has a change or has no usable open", () => {
  const has = { ...row, change: 0.01 };
  assert.equal(withPublicChange24h(has), has);
  const noOpen = { symbol: "X", mark_price: 1 };
  assert.equal(withPublicChange24h(noOpen), noOpen);
  assert.equal(withPublicChange24h(null), null);
  assert.equal(withPublicChange24h(undefined), undefined);
});

test("installPublicTicker24h registers the function under the global the patch reads", () => {
  const t = {};
  installPublicTicker24h(t);
  assert.equal(t[PUBLIC_TICKER_24H_GLOBAL], withPublicChange24h);
  assert.equal(PUBLIC_TICKER_24H_GLOBAL, "__NX_PUBLIC_TICKER_24H");
});

test("the hooks yarn patch reads the same global, and package.json points at that patch", () => {
  const dir = new URL("../../.yarn/patches/", import.meta.url);
  const name = readdirSync(dir).find((f) => f.includes("orderly.network-hooks"));
  assert.ok(name, "hooks patch file exists");
  const patch = readFileSync(new URL(name, dir), "utf8");
  assert.ok(patch.includes(PUBLIC_TICKER_24H_GLOBAL), "patch must call the registered function");
  for (const f of ["dist/index.js", "dist/index.mjs"]) assert.ok(patch.includes("+++ b/" + f), f + " patched");
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.ok(Object.values(pkg.resolutions || {}).some((v) => v.includes(name)), "resolutions references the patch");
});

test("MarketStatStrip and main.tsx use the shared helper", () => {
  const strip = readFileSync(new URL("../components/MarketStatStrip.tsx", import.meta.url), "utf8");
  assert.match(strip, /from "@\/lib\/publicTicker24h\.mjs"/);
  assert.match(strip, /pct24h\(/);
  const main = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");
  assert.match(main, /installPublicTicker24h\(\)/);
});
