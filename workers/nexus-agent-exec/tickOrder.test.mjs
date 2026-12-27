// The order of exec's per-agent tick (processUser), pinned by source position: index.js isn't
// importable without the worker runtime. Exits and position management must come before anything
// that can stop the tick for entry reasons.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
const body = src.slice(src.indexOf("async function processUser("), src.indexOf("\nasync function ", src.indexOf("async function processUser(") + 10));
const at = (needle) => { const i = body.indexOf(needle); assert.ok(i > 0, `missing: ${needle}`); return i; };

test("daily caps gate entries only: they come after the position monitor and ghost adoption", () => {
  // Before 2026-11-06 the cap check ran first, so the day's last allowed trade went unmanaged until
  // the 24h reset (trades_today is bumped at entry). No SL, TP or timeout on a live position.
  const cap = at("entryCapBlocked(state, config)");
  assert.ok(at("await monitorPosition(") < cap, "an open position is managed even when capped");
  assert.ok(at("adoptOrphanPosition(") < cap, "a ghost position is adopted even when capped");
  assert.ok(at('wh.action === "CLOSE"') < cap, "an external CLOSE works even when capped");
  assert.equal(body.split("entryCapBlocked(").length - 1, 1, "one cap check");
});

test("the kill branch runs before everything else", () => {
  const kill = at("if (killRaw || state.kill_requested)");
  for (const later of ["if (!state.active && !stop) return;", "entryCapBlocked(", "await monitorPosition("]) assert.ok(kill < at(later), later);
});

test("DEACTIVATE: an open trade is managed first, an unfinished entry settled next, then off, before adoption or any entry", () => {
  const off = at('switchOff({ state, io: offIo, name: "Deactivate" });\n    console.log');
  assert.ok(at("await monitorPosition(") < off);
  assert.ok(at("await holdLease(env, LOCK_KEYS.agentLive(address), LIVE_LEASE_MS)") < off, "under the wallet's lock");
  assert.ok(at("(await recoverEntry(address, state, config, env, cache))") < off);
  for (const later of ["adoptOrphanPosition(", "entryCapBlocked(state, config)", "enterPosition(address, state, config, signal, env, cache)"]) assert.ok(off < at(later), later);
});

test("a live safety order or partial TP with no key books nothing (fails closed)", () => {
  for (const fn of ["async function addSafetyOrder(", "async function partialClose("]) {
    const start = src.indexOf(fn);
    const chunk = src.slice(start, src.indexOf("\nasync function ", start + 10));
    const keyed = chunk.indexOf("if (keyRaw) {");
    assert.ok(keyed > 0, fn);
    assert.match(chunk.slice(keyed), /\} else \{[\s\S]{0,200}?no key[\s\S]{0,80}?return;/, `${fn} returns when there is no key`);
  }
});

test("position reads go through exchangePositionQty/Rows (an error is never 'flat')", () => {
  assert.doesNotMatch(src, /posRes\?\.data\?\.position_qty \?\? 0/);
  assert.match(src, /const liveQty = exchangePositionQty\(posRes\);\s*\n\s*if \(liveQty === null\) throw/);
  assert.match(src, /exchangePositionRows\(res\);\s*\n\s*if \(rows === null\) return null;/);
  const adopt = src.slice(src.indexOf("async function adoptOrphanPosition("), src.indexOf("async function processUser("));
  assert.match(adopt, /exchangePositionQty\(res\) === null\) throw/);
});

test("every live market order goes through sendOrder and books what Orderly executed, not the ask or the mark", () => {
  const fnBody = (name) => { const i = src.indexOf(`async function ${name}(`); return src.slice(i, src.indexOf("\nasync function ", i + 10)); };
  // One place sends a live order (orderIo.post, behind sendOrder). TWAP is the one exception: its own schedule, untouched here.
  const posts = [...src.matchAll(/"POST", "\/v1\/order"/g)].map((m) => src.lastIndexOf("function ", m.index)).map((i) => src.slice(i + 9, src.indexOf("(", i)));
  assert.deepEqual(posts.filter((f) => !/twap/i.test(f)).length, 1, posts.join(", "));
  assert.match(fnBody("openFilled"), /const \{ qty \} = fill;/);
  assert.match(fnBody("openFilled"), /filledPosition\(note\.plan, \{ qty, \.\.\.entryFill,/);
  assert.match(fnBody("addSafetyOrder"), /addQty = r\.qty;/);
  assert.match(fnBody("addSafetyOrder"), /countAdd\(pos, addQty, addPrice\);/);
  assert.match(src, /function countAdd\(pos, qty, price\) \{\s*\n\s*const blended = blendAvg\(pos\.total_qty, pos\.avg_entry, qty, price\);/);
  assert.match(fnBody("partialClose"), /slice = r\.qty;/);
  assert.match(fnBody("partialClose"), /exit_price: slicePrice,/);
  assert.match(fnBody("closePosition"), /closeQty = r\.qty;/);
  assert.match(fnBody("closePosition"), /if \(!paper && closeFill\?\.source === "exchange"\) \{\s*\n\s*exitPrice = closeFill\.price;/);
});

test("circuit breakers gate entries only, with the caps; their counters move at every booked close", () => {
  // app/lib/agentGuardrails.mjs (2026-12-13): opt-in daily stop in R + losing-streak pause. Same place as the daily
  // caps: after exits, the position monitor and ghost adoption, before any signal is read.
  const gate = at("evaluateAgentGuardrails(config, state, now)");
  assert.ok(at("await monitorPosition(") < gate, "an open position is managed while a breaker holds");
  assert.ok(at("adoptOrphanPosition(") < gate);
  assert.ok(at('wh.action === "CLOSE"') < gate, "an external CLOSE works while a breaker holds");
  assert.ok(gate < at("agent:signal:${address}"), "held before the brain's signal is read");
  assert.ok(gate < at("enterPosition(address, state, config, signal, env, cache)"));
  assert.equal(body.split("evaluateAgentGuardrails(").length - 1, 1, "one breaker check");
  // the hold record is written only when it changes (holdUpdate), never every tick
  assert.match(body, /const rec = holdUpdate\(state\.last_skip, hold, now\);\s*\n\s*if \(rec\) \{/);
  // the day's R resets with the day
  assert.match(body, /state\.daily_pnl = 0;\s*\n\s*state\.daily_r = 0;/);
  const close = src.slice(src.indexOf("async function closePosition("), src.indexOf("\nasync function ", src.indexOf("async function closePosition(") + 10));
  const daily = close.indexOf("state.daily_pnl = (state.daily_pnl || 0) + pnlUsdc;");
  const counters = close.indexOf("guardAfterClose(state, config, { pnl: pnlUsdc + (Number(pos.partial_pnl) || 0), riskUsd: pos.risk_usd");
  assert.ok(daily > 0 && counters > daily, "counted on the whole position, right after the day's P&L");
  assert.ok(counters < close.indexOf("state.current_position = null;"));
});

test("live entries go through entryCapBlocked: a live agent with a missing cap is held, not uncapped (2026-12-19)", () => {
  assert.doesNotMatch(body, /dailyCapBlocked\(/, "processUser never calls the bare cap check");
  assert.match(src, /const cap = entryCapBlocked\(state, config\);/);
});
