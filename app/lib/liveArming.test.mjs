// Paper → live arming: the rules the Lab's confirm step, lab-api's routes and exec all read (liveArming.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LIVE_CONFIRM, capsRefusal, killRefusal, liveArmingRefusal, armingStamp, needsLiveConfirm, liveConfirmRefusal,
  liveRiskSummary, firstOrderLine, preflightBlock,
} from "./liveArming.mjs";

const LIVE = { mode: "AUTONOMOUS", maxDailyLossUsdc: 5, maxTradesPerDay: 4, capitalPerTrade: 50, leverage: 3, slPercent: 2, maxHoldHours: 24, symbols: ["PERP_ETH_USDC", "PERP_BTC_USDC"] };
const OPEN = { killPending: false, halt: { on: false } };

test("caps: real numbers in range pass; missing, zero, negative, NaN, Infinity or text are refused", () => {
  assert.equal(capsRefusal(LIVE), null);
  for (const key of ["maxDailyLossUsdc", "maxTradesPerDay", "capitalPerTrade", "leverage", "slPercent", "maxHoldHours"]) {
    for (const bad of [undefined, null, 0, -1, NaN, Infinity, "5"]) {
      assert.ok(capsRefusal({ ...LIVE, [key]: bad }), `${key}=${String(bad)}`);
    }
  }
  assert.ok(capsRefusal({ ...LIVE, maxTradesPerDay: 2.5 }), "trades must be whole");
  assert.ok(capsRefusal({ ...LIVE, maxDailyLossUsdc: 10001 }), "loss above the ceiling");
  assert.ok(capsRefusal(null) && capsRefusal(undefined), "no config at all");
});

test("daily loss cap: the refusal names the daily loss limit in plain words", () => {
  assert.match(capsRefusal({ ...LIVE, maxDailyLossUsdc: undefined }), /daily loss limit/);
  assert.match(capsRefusal({ ...LIVE, maxTradesPerDay: 0 }), /trades-per-day limit/);
});

test("kill switch: a pending kill blocks going live; an unread kill flag blocks too (fail closed)", () => {
  assert.equal(killRefusal({ killPending: false }), null);
  assert.equal(killRefusal({ killPending: true }).code, "kill_pending");
  assert.equal(killRefusal({ killPending: null }).code, "kill_unread");
  assert.equal(killRefusal({}).code, "kill_unread");
  assert.equal(liveArmingRefusal(LIVE, { ...OPEN, killPending: true }).code, "kill_pending");
});

test("live pause: on = refused, unread = refused, off = allowed; caps are checked before anything else", () => {
  assert.equal(liveArmingRefusal(LIVE, OPEN), null);
  assert.equal(liveArmingRefusal(LIVE, { ...OPEN, halt: { on: true } }).code, "live_paused");
  assert.equal(liveArmingRefusal(LIVE, { ...OPEN, halt: null }).code, "halt_unread");
  assert.equal(liveArmingRefusal(LIVE, { killPending: false }).code, "halt_unread");
  assert.equal(liveArmingRefusal({ ...LIVE, maxDailyLossUsdc: 0 }, { killPending: true, halt: { on: true } }).code, "caps_invalid");
});

test("stamp: same risk numbers = same stamp; any limit, size, leverage or market change = a new one", () => {
  assert.equal(armingStamp(LIVE), armingStamp({ ...LIVE, symbols: [...LIVE.symbols].reverse(), signalMode: "X" }));
  for (const change of [{ maxDailyLossUsdc: 6 }, { maxTradesPerDay: 5 }, { capitalPerTrade: 60 }, { leverage: 4 }, { symbols: ["PERP_SOL_USDC"] }]) {
    assert.notEqual(armingStamp(LIVE), armingStamp({ ...LIVE, ...change }), JSON.stringify(change));
  }
});

test("needsLiveConfirm: paper → live and a live limit change ask; paper saves and unchanged live saves don't", () => {
  assert.equal(needsLiveConfirm(null, LIVE), true, "no stored agent");
  assert.equal(needsLiveConfirm({ ...LIVE, mode: "PAPER" }, LIVE), true, "paper → live");
  assert.equal(needsLiveConfirm({ ...LIVE, mode: "ASSISTED" }, LIVE), true, "assisted → live");
  assert.equal(needsLiveConfirm(LIVE, { ...LIVE, maxDailyLossUsdc: 20 }), true, "raising the daily loss limit");
  assert.equal(needsLiveConfirm(LIVE, { ...LIVE, autocopy: { leaders: ["0xabc"] } }), false, "following a leader");
  assert.equal(needsLiveConfirm(LIVE, { ...LIVE, mode: "PAPER" }), false, "back to paper");
});

test("server: a live config without the confirmation, or with a stale stamp, is refused and nothing is stored", () => {
  const ok = { confirm: LIVE_CONFIRM, armingStamp: armingStamp(LIVE) };
  assert.equal(liveConfirmRefusal(null, LIVE, ok, OPEN), null, "confirmed + fresh + open");
  assert.equal(liveConfirmRefusal(null, LIVE, {}, OPEN).error, "confirm_required");
  assert.equal(liveConfirmRefusal(null, LIVE, { confirm: "go live" }, OPEN).error, "confirm_required", "exact words only");
  const stale = { confirm: LIVE_CONFIRM, armingStamp: armingStamp({ ...LIVE, maxDailyLossUsdc: 2 }) };
  assert.equal(liveConfirmRefusal(null, LIVE, stale, OPEN).error, "limits_changed");
  assert.equal(liveConfirmRefusal(null, LIVE, ok, { ...OPEN, killPending: true }).error, "kill_pending");
  assert.equal(liveConfirmRefusal(null, LIVE, ok, { killPending: null, halt: null }).error, "kill_unread");
  assert.equal(liveConfirmRefusal(null, LIVE, ok, { ...OPEN, halt: { on: true } }).error, "live_paused");
});

test("server: a live config with bad caps is refused even when no confirmation would be needed", () => {
  const broken = { ...LIVE, maxDailyLossUsdc: undefined };
  assert.equal(liveConfirmRefusal(broken, broken, {}, OPEN).error, "caps_invalid");
  assert.equal(liveConfirmRefusal(broken, broken, {}, OPEN).status, 400);
});

test("server: paper is never touched", () => {
  assert.equal(liveConfirmRefusal(null, { mode: "PAPER" }, {}, { killPending: null, halt: null }), null);
  assert.equal(liveConfirmRefusal(LIVE, { ...LIVE, mode: "PAPER", maxDailyLossUsdc: undefined }, {}, OPEN), null);
});

test("summary: every number comes from the config; KILL and the no-withdraw line are always there", () => {
  const lines = liveRiskSummary(LIVE);
  const by = Object.fromEntries(lines.map((l) => [l.key, l]));
  assert.equal(by.loss.value, "$5");
  assert.equal(by.trades.value, "Up to 4");
  assert.equal(by.size.value, "$50 margin at 3×");
  assert.match(by.size.note, /\$150/);
  assert.equal(by.markets.value, "ETH, BTC");
  assert.match(by.stop.note, /KILL/);
  assert.match(by.key.note, /can’t withdraw/);
});

test("copy: plain English, no snake_case, codenames or internal mode words", () => {
  const texts = [
    ...liveRiskSummary(LIVE).flatMap((l) => [l.label, l.value, l.note]),
    capsRefusal({}), capsRefusal({ ...LIVE, maxTradesPerDay: 0 }), capsRefusal({ ...LIVE, capitalPerTrade: 0 }), capsRefusal({ ...LIVE, leverage: 0 }),
    killRefusal({ killPending: true }).line, killRefusal({}).line,
    liveArmingRefusal(LIVE, { ...OPEN, halt: { on: true } }).line, liveArmingRefusal(LIVE, { killPending: false }).line,
    liveConfirmRefusal(null, LIVE, {}, OPEN).hint, liveConfirmRefusal(null, LIVE, { confirm: LIVE_CONFIRM }, OPEN).hint,
    preflightBlock({ checks: [{ id: "kill", status: "PASS" }, { id: "halt", status: "PASS" }, { id: "exec", status: "FAIL" }] }, LIVE).line,
    preflightBlock({ checks: [{ id: "kill", status: "PASS" }, { id: "halt", status: "PASS" }] }, LIVE).line,
    firstOrderLine({ active: true }, LIVE).line,
    firstOrderLine({ active: true, current_position: { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 3000 } }, LIVE).line,
  ];
  const component = readFileSync(new URL("../pages/lab/LiveArmingConfirm.tsx", import.meta.url), "utf8");
  const jsxText = [...component.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)].map((m) => m[1]).concat([...component.matchAll(/"([A-Z][^"]{12,})"/g)].map((m) => m[1]));
  for (const t of [...texts, ...jsxText]) {
    assert.equal(typeof t, "string");
    assert.doesNotMatch(t, /[a-z]+_[a-z]+/, `snake_case: ${t}`);
    assert.doesNotMatch(t, /\b(AUTONOMOUS|PAPER|ASSISTED|exec|lab-api|config|KV|walletSig|stamp)\b/, `jargon: ${t}`);
  }
});

test("preflight reply: unread rows block; kill / pause / worker each block with their own reason", () => {
  const pass = [{ id: "kill", status: "PASS" }, { id: "halt", status: "PASS" }, { id: "exec", status: "PASS" }];
  assert.equal(preflightBlock({ checks: pass }, LIVE).line, null);
  assert.ok(preflightBlock(null, LIVE).line, "no reply");
  assert.ok(preflightBlock({ checks: [] }, LIVE).line, "no rows");
  assert.match(preflightBlock({ checks: pass.map((c) => c.id === "kill" ? { ...c, status: "FAIL" } : c) }, LIVE).line, /kill/i);
  assert.match(preflightBlock({ checks: pass.map((c) => c.id === "halt" ? { ...c, status: "FAIL" } : c) }, LIVE).line, /paused/);
  assert.match(preflightBlock({ checks: pass.map((c) => c.id === "exec" ? { ...c, status: "FAIL" } : c) }, LIVE).line, /order worker/);
  assert.match(preflightBlock({ checks: pass }, { ...LIVE, maxDailyLossUsdc: 0 }).line, /daily loss limit/);
});

test("first live order: waiting until exec records one, then filled, then gone; nothing for paper or a stopped agent", () => {
  assert.equal(firstOrderLine({ active: true }, { ...LIVE, mode: "PAPER" }), null);
  assert.equal(firstOrderLine({ active: false }, LIVE), null);
  assert.equal(firstOrderLine(null, LIVE), null);
  assert.equal(firstOrderLine({ active: true }, LIVE).tone, "wait");
  const filled = firstOrderLine({ active: true, current_position: { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 3000 } }, LIVE);
  assert.equal(filled.tone, "done");
  assert.match(filled.line, /ETH long at 3000/);
  assert.equal(firstOrderLine({ active: true, current_position: { paper: true } }, LIVE).tone, "wait", "a paper position isn't a live order");
  assert.equal(firstOrderLine({ active: true, live_slip: [{}] }, LIVE), null, "it has traded live before");
  const held = firstOrderLine({ active: true, last_skip: { reason: "Daily stop reached", until: 2e12 } }, LIVE, { nowMs: 1e12 });
  assert.match(held.line, /on hold: Daily stop reached/);
});
