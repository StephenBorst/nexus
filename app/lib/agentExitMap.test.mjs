// app/lib/agentExitMap.mjs. Run: node --test app/lib/agentExitMap.test.mjs
// The exit map prints exec's own thresholds: every level it prints is walked against the DEPLOYED evaluateExit /
// computePnl / breakevenArmed (nexus-agent-exec/logic.mjs), called exactly as exec's monitor calls them.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentExitMap, priceAtPct, rText, utcClock, BACKSTOP_MULT } from "./agentExitMap.mjs";
import { evaluateExit, computePnl, breakevenArmed } from "../../workers/nexus-agent-exec/logic.mjs";
import * as backstop from "../../workers/nexus-agent-exec/backstop.mjs";
import { agentStory } from "./agentStory.mjs";

const NOW = Date.UTC(2026, 11, 18, 12, 0);
const H = 3600e3;

// exec's monitor (nexus-agent-exec/index.js): pnl from computePnl, be_armed latched, then evaluateExit with this config.
function execDecides(pos, config, price, now) {
  const { pnlPct } = computePnl(pos.direction, pos.entry_price, price, pos.qty ?? 1);
  const p = { ...pos, pnl_percent: pnlPct };
  p.be_armed = breakevenArmed(p, pnlPct, config.breakevenTriggerPct);
  return evaluateExit(p, pnlPct, now - pos.opened_at, {
    tpPercent: p.tpPercent ?? config.tpPercent,
    slPercent: p.slPercent ?? config.slPercent,
    maxHoldHours: config.maxHoldHours,
    takeProfits: p.takeProfits,
    trailingStopPct: config.trailingStopPct,
    trailActivatePct: config.trailActivatePct,
    breakevenBufferPct: config.breakevenBufferPct,
  });
}
// A price a hair past / short of a level, on the side that matters for the move % (LONG: lower price = lower %).
const nudge = (dir, price, towardLoss, eps = 1e-7) => price * (1 + ((dir === "LONG") === towardLoss ? -eps : eps));

// mulberry32, a fixed seed: the same positions every run.
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

test("backstop constants are exec's", () => {
  assert.equal(BACKSTOP_MULT, backstop.BACKSTOP_MULT);
});

test("formatting helpers", () => {
  assert.equal(rText(0.4249), "+0.42R");
  assert.equal(rText(-1), "−1.00R");
  assert.equal(rText(0), "0.00R");
  assert.equal(rText(NaN), null);
  assert.equal(utcClock(Date.UTC(2026, 11, 20, 14, 5)), "Dec 20, 14:05 UTC");
  assert.equal(priceAtPct("LONG", 100, 2), 102);
  assert.equal(priceAtPct("SHORT", 100, 2), 98);
});

test("the stop and the target it prints are where evaluateExit closes (300 seeded positions, both sides)", () => {
  const r = rng(20261218);
  for (let i = 0; i < 300; i++) {
    const dir = r() < 0.5 ? "LONG" : "SHORT";
    const entry = [0.000412, 0.31, 2.7, 61234.5, 3100][i % 5] * (0.5 + r());
    const sl = 0.3 + r() * 5, tp = sl * (1 + r() * 2);
    const pos = { symbol: "PERP_ETH_USDC", direction: dir, entry_price: entry, slPercent: sl, tpPercent: tp, opened_at: NOW - 2 * H, paper: true, pnl_percent: 0 };
    const config = { maxHoldHours: 168 };
    const m = agentExitMap({ position: pos, config, now: NOW });
    const stopPx = priceAtPct(dir, entry, -sl), tpPx = m.targets[0].price;
    assert.equal(execDecides(pos, config, nudge(dir, stopPx, true), NOW)?.reason, "SL", `stop past ${i}`);
    assert.equal(execDecides(pos, config, nudge(dir, stopPx, false, 1e-5), NOW), null, `stop short ${i}`);
    assert.equal(execDecides(pos, config, nudge(dir, tpPx, false), NOW)?.reason, "TP", `target past ${i}`);
    assert.equal(execDecides(pos, config, nudge(dir, tpPx, true, 1e-5), NOW), null, `target short ${i}`);
    assert.match(m.rows.find((x) => x.k === "stop").text, /\(−1\.00R, /);
  }
});

test("the time stop it prints is where evaluateExit times out", () => {
  const pos = { symbol: "PERP_SOL_USDC", direction: "LONG", entry_price: 150, slPercent: 2, tpPercent: 3, opened_at: NOW - 30 * H, paper: true, pnl_percent: 0.5 };
  const config = { maxHoldHours: 168 };
  const m = agentExitMap({ position: pos, config, now: NOW });
  assert.equal(m.time.due, pos.opened_at + 168 * H);
  assert.equal(execDecides(pos, config, 150.5, m.time.due)?.reason, "TIMEOUT");
  assert.equal(execDecides(pos, config, 150.5, m.time.due - 60e3), null);
  assert.equal(m.time.text, "Held 1d 6h of 168h. Closes by time Dec 24, 06:00 UTC (in 5d 18h).");
  const late = agentExitMap({ position: pos, config, now: m.time.due + 1000 });
  assert.match(late.time.text, /Time stop due now/);
  assert.match(late.summary, /time stop due now\.$/);
});

test("a ladder: each level and its size, filled ones said, the next one in the summary", () => {
  const pos = { symbol: "PERP_ETH_USDC", direction: "SHORT", entry_price: 3000, slPercent: 2, opened_at: NOW - H, paper: true, pnl_percent: 2.2,
    current_price: 2934, takeProfits: [{ pct: 4, sizePct: 50 }, { pct: 2, sizePct: 50 }], tp_hits: [0] };
  const config = { maxHoldHours: 48 };
  const m = agentExitMap({ position: pos, config, now: NOW });
  assert.deepEqual(m.targets.map((t) => [t.pct, t.hit]), [[2, true], [4, false]]);
  assert.equal(m.rows.find((x) => x.k === "targets").text, "$2,940.00 (+1.00R) for 50%, filled · $2,880.00 (+2.00R) for 50%.");
  assert.equal(m.summary, "Stop $3,060.00 (−1.00R) · next target $2,880.00 (+2.00R) · now +1.10R · closes by time Dec 20, 11:00 UTC.");
  // the second level is where evaluateExit takes it
  assert.equal(execDecides(pos, config, nudge("SHORT", m.targets[1].price, false), NOW)?.reason, "TP");
  assert.equal(m.track.left, "Stop $3,060.00");
  assert.equal(m.track.right, "Last target $2,880.00");
  assert.ok(m.track.now > m.track.entry && m.track.now < 1);
  assert.deepEqual(m.track.ticks.map((t) => t.kind), ["entry", "target-hit", "target"]);
});

test("break-even: waiting says where it arms; armed is the stop that closes first, where evaluateExit closes BE", () => {
  const base = { symbol: "PERP_BTC_USDC", direction: "LONG", entry_price: 60000, slPercent: 2, tpPercent: 4, opened_at: NOW - H, paper: true };
  const config = { maxHoldHours: 72, breakevenTriggerPct: 1.5, breakevenBufferPct: 0.1 };
  const waiting = agentExitMap({ position: { ...base, pnl_percent: 0.5 }, config, now: NOW });
  assert.equal(waiting.be.state, "waiting");
  assert.equal(waiting.be.text, "Break-even stop arms at $60,900.00 (+0.75R), then sits at $60,060.00.");
  assert.equal(waiting.active.kind, "stop");
  const armedPos = { ...base, pnl_percent: 0.8, be_armed: true };
  const armed = agentExitMap({ position: armedPos, config, now: NOW });
  assert.equal(armed.be.state, "armed");
  assert.equal(armed.active.kind, "break-even stop");
  assert.match(armed.summary, /^Break-even stop \$60,060\.00 \(\+0\.05R\)/);
  assert.ok(armed.track.ticks.some((t) => t.kind === "active-stop"));
  assert.equal(execDecides(armedPos, config, nudge("LONG", armed.be.price, true), NOW)?.reason, "BE");
  assert.equal(execDecides(armedPos, config, nudge("LONG", armed.be.price, false, 1e-5), NOW), null);
});

test("trail: arms at the first target by default; armed sits behind the best move, where evaluateExit closes TRAIL", () => {
  const base = { symbol: "PERP_SOL_USDC", direction: "SHORT", entry_price: 200, slPercent: 2, tpPercent: 6, opened_at: NOW - H, paper: true };
  const config = { maxHoldHours: 168, trailingStopPct: 1 };
  const waiting = agentExitMap({ position: { ...base, pnl_percent: 1, peak_pnl_pct: 1 }, config, now: NOW });
  assert.equal(waiting.trail.state, "waiting");
  assert.equal(waiting.trail.text, "Trailing stop arms at $188 (+3.00R), then follows 1% behind.");
  const cfg2 = { ...config, trailActivatePct: 2 };
  const armedPos = { ...base, pnl_percent: 2.5, peak_pnl_pct: 3 };
  const armed = agentExitMap({ position: armedPos, config: cfg2, now: NOW });
  assert.equal(armed.trail.state, "armed");
  assert.equal(armed.trail.pct, 2);
  assert.equal(armed.active.kind, "trailing stop");
  assert.equal(execDecides(armedPos, cfg2, nudge("SHORT", armed.trail.price, true), NOW)?.reason, "TRAIL");
  assert.notEqual(execDecides(armedPos, cfg2, nudge("SHORT", armed.trail.price, false, 1e-5), NOW)?.reason, "TRAIL");
});

test("LIVE backstop: resting, the owner's own stop, closing, none; paper has none", () => {
  const base = { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 3000, slPercent: 2, tpPercent: 3, opened_at: NOW - H, pnl_percent: 0 };
  const cfg = { maxHoldHours: 168 };
  const b = (p) => agentExitMap({ position: { ...base, ...p }, config: cfg, now: NOW }).backstop;
  assert.equal(b({ paper: true }), null);
  assert.equal(agentExitMap({ position: { ...base, paper: true }, config: cfg, now: NOW }).rows.some((x) => x.k === "backstop"), false);
  assert.equal(b({ backstop: { id: "9", trigger: 2910 } }).text, "Exchange backstop resting on Orderly at $2,910.00 (1.5× the stop distance). It only catches a stalled agent; the agent’s own stop closes first.");
  assert.equal(b({ backstop: { id: "9", trigger: 2800, foreign: true } }).state, "foreign");
  assert.equal(b({ close_progress: { reason: "NO_STOP" } }).state, "closing");
  assert.equal(b({ backstop: { id: "9", trigger: 2910, unconfirmed: true } }).state, "none", "taken but never seen isn't a stop");
  assert.equal(b({}).tone, "watch");
  assert.match(b({ dca: { n: 3 }, backstop: { id: "9", trigger: 2500 } }).text, /resting on Orderly at \$2,500\.00 \(below the whole ladder/);
  assert.equal(b({}).state, "none");
});

test("DCA: no single level is mapped; nothing invented", () => {
  const m = agentExitMap({ position: { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 3000, dca: { n: 3 }, paper: true }, config: {}, now: NOW });
  assert.equal(m.dca, true);
  assert.equal(m.track, undefined);
  assert.match(m.summary, /blended average/);
});

test("nothing to map: no position, no side, no entry", () => {
  assert.equal(agentExitMap({ position: null }), null);
  assert.equal(agentExitMap({ position: { symbol: "PERP_ETH_USDC", direction: "NONE", entry_price: 1 } }), null);
  assert.equal(agentExitMap({ position: { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 0 } }), null);
});

test("past the stop or the target the dot sits on the end and says which side", () => {
  const pos = { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 100, slPercent: 2, tpPercent: 3, opened_at: NOW - H, paper: true };
  assert.equal(agentExitMap({ position: { ...pos, pnl_percent: -2.4 }, config: {}, now: NOW }).track.beyond, "below");
  const up = agentExitMap({ position: { ...pos, pnl_percent: 3.2 }, config: {}, now: NOW }).track;
  assert.equal(up.beyond, "above");
  assert.equal(up.now, 1);
});

test("What your agent is doing carries the map's one sentence while it holds", () => {
  const state = { active: true, current_position: { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 3000, slPercent: 2, tpPercent: 3, opened_at: NOW - H, paper: true, pnl_percent: 1 } };
  const s = agentStory({ config: { mode: "PAPER", symbols: ["PERP_ETH_USDC"], maxHoldHours: 168 }, state, now: NOW });
  const exits = s.lines.find((l) => l.k === "exits");
  assert.equal(exits.text, "Stop $2,940.00 (−1.00R) · target $3,090.00 (+1.50R) · now +0.50R · closes by time Dec 25, 11:00 UTC.");
  assert.equal(exits.tone, undefined);
  const flat = agentStory({ config: { mode: "PAPER", symbols: ["PERP_ETH_USDC"] }, state: { active: true }, now: NOW });
  assert.equal(flat.lines.find((l) => l.k === "exits"), undefined);
});

test("the card renders the map and formats nothing itself; ink only, no filling bar", () => {
  const src = readFileSync(new URL("../pages/lab/AgentExitMap.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /toFixed|toLocaleString|Math\.|toPrecision/);
  assert.doesNotMatch(src, /C\.pos|C\.neg/);
  assert.doesNotMatch(src, /width:\s*`\$\{[^}]*\}%`/, "a filling bar: the dot is placed with left, never a width");
  const view = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
  assert.match(view, /<AgentExitMap /);
  assert.doesNotMatch(view, /HELD FOR:/);
});
