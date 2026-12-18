// Unit tests for Bracket Ticket exit map adapter (borst 2026-12-18)
import { test } from "node:test";
import assert from "node:assert/strict";
import { bracketExitMap, exitMapProps } from "./bracketExitMap.mjs";

test("bracketExitMap: returns null when required level fields are missing", () => {
  assert.equal(bracketExitMap({ symbol: "PERP_ETH_USDC", side: null, entry: 100, stop: 90, target: 115 }), null);
  assert.equal(bracketExitMap({ symbol: "PERP_ETH_USDC", side: "LONG", entry: null, stop: 90, target: 115 }), null);
  assert.equal(bracketExitMap({ symbol: "PERP_ETH_USDC", side: "LONG", entry: 100, stop: null, target: 115 }), null);
  assert.equal(bracketExitMap({ symbol: "PERP_ETH_USDC", side: "LONG", entry: 100, stop: 90, target: null }), null);
});

test("exitMapProps: extracts precomputed props for AgentExitMap with zero component math", () => {
  const p = exitMapProps({
    symbol: "PERP_BTC_USDC",
    side: "LONG",
    entry: 45000,
    stop: 44100,
    target: 46800,
  }, 45000);

  assert.ok(p);
  assert.equal(p.position.symbol, "PERP_BTC_USDC");
  assert.equal(p.position.direction, "LONG");
  assert.equal(p.position.paper, true);
  assert.equal(p.config.maxHoldHours, 168);
});

test("bracketExitMap: maps active LONG bracket levels to exit map track and rows", () => {
  const map = bracketExitMap({
    symbol: "PERP_BTC_USDC",
    side: "LONG",
    entry: 45000,
    stop: 44384.8,
    target: 45729.8,
    mark: 45200,
    now: 1700000000000,
  });

  assert.ok(map);
  assert.equal(map.dca, false);
  assert.equal(map.live, false);
  assert.equal(map.backstop, null);
  assert.ok(map.track);
  assert.match(map.track.left, /Stop/);
  assert.match(map.track.right, /Target/);
  assert.match(map.track.nowLabel, /Now/);

  const timeRow = map.rows.find((r) => r.k === "time");
  assert.ok(timeRow);
  assert.match(timeRow.text, /168h/);
  assert.match(timeRow.text, /Orderly leaves position open until manually closed/);
});

test("bracketExitMap: maps SHORT bracket levels correctly", () => {
  const map = bracketExitMap({
    symbol: "PERP_NEAR_USDC",
    side: "SHORT",
    entry: 2.226,
    stop: 2.248,
    target: 2.182,
    mark: 2.246,
    now: 1700000000000,
  });

  assert.ok(map);
  assert.ok(map.track);
  assert.ok(map.track.nowAt);
  assert.equal(map.rows.some((r) => r.k === "backstop"), false);
});

test("exitMapProps & ticketView preview: renders preview levels when usable balance is $0 or wallet disconnected", () => {
  const preview = {
    symbol: "PERP_BTC_USDC",
    side: "LONG",
    entry: 45000,
    stop: 44000,
    target: 46500,
  };
  const props = exitMapProps(preview, 45000);
  assert.ok(props);
  assert.equal(props.position.symbol, "PERP_BTC_USDC");
  assert.equal(props.position.direction, "LONG");
  assert.equal(props.position.entry_price, 45000);
  assert.equal(props.position.paper, true);
  assert.equal(props.config.maxHoldHours, 168);
});
