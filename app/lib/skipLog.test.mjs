// The skip log: every code in plain English, no internal key ever, 50 lines at most, one line an hour a reason.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SKIP_CODES, SKIP_LOG_MAX, SKIP_REPEAT_MS, decisionText, latestDecision, latestSkip, logDryRun, logSkip, plainReason, reasonText, skipLogRows, skipLogView } from "./skipLog.mjs";
import { EXIT_WORDS } from "./exitWords.mjs";
import { quietLine } from "./quietLine.mjs";
import { agentStory } from "./agentStory.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { deriveSignal, heldBack } from "../../workers/nexus-agent-brain/logic.mjs";

const NOW = Date.UTC(2026, 11, 26, 12), MIN = 60_000, ETH = "PERP_ETH_USDC";
// An internal key: a word with an underscore in it, a camelCase setting, or a raw gate code.
const RAW = /[A-Za-z0-9]_|_[A-Za-z0-9]|\b[a-z]+[A-Z][a-zA-Z]*\b|-gated|\bRISK\b|\bundefined\b|\bnull\b|\bNaN\b|\[object/;
const plain = (s, why) => { assert.equal(typeof s, "string", why); assert.ok(s.length > 3, why); assert.doesNotMatch(s, RAW, `${why}: ${s}`); };

test("every code reads in plain English: with its numbers, with none, with hostile ones, with and without a coin", () => {
  assert.ok(SKIP_CODES.length >= 45);
  const full = { bps: 38.6, usd: 2000, day: 40_000, pct: 3.2, from: "index", liq: 1880.94, stop: 1900, lev: 50, left: 12.5, cap: 50, count: 4, pnl: -50, r: -3, losses: 3, min: 10, order: "short BTC", label: "RISK_OFF", side: "LONG", now: "ASIA", allowed: ["EUROPE", "US"], atr: 0.4, need: 0.6 };
  const hostile = Object.fromEntries(Object.keys(full).map((k) => [k, NaN]));
  for (const by of SKIP_CODES) {
    for (const n of [full, {}, null, undefined, hostile]) {
      plain(reasonText({ by, n, why: "regime-gated (RISK_OFF vs LONG)" }), by);
      plain(decisionText({ kind: "skip", by, symbol: ETH, direction: "LONG", n }), by);
      plain(decisionText({ kind: "skip", by, n }), by);
    }
  }
});

test("the wording borst asked for", () => {
  const say = (e) => decisionText({ kind: "skip", symbol: ETH, ...e });
  assert.equal(say({ by: "spread", n: { bps: 19 } }), "Skipped ETH: spread too wide (19 bps)");
  assert.equal(say({ by: "daily_loss_usd", symbol: "PERP_BTC_USDC" }), "Skipped BTC: daily loss cap reached");
  assert.equal(say({ by: "daily_loss_usd", symbol: null, n: { pnl: -50, cap: 50 } }), "New trades on hold: daily loss cap reached (−$50.00 of $50)");
  assert.equal(say({ by: "regime", n: { label: "RISK_OFF" } }), "Skipped ETH: the wider market is falling, so this agent opens no longs");
  assert.equal(say({ by: "session", n: { now: "ASIA", allowed: ["EUROPE", "US"], more: 3 } }), "Skipped ETH and 3 more: outside its trading hours (Asia session; it trades Europe and US)");
  assert.equal(say({ by: "smart_money", n: { count: 3, side: "LONG" } }), "Skipped ETH: 3 top traders are long, against this trade");
  assert.equal(say({ by: "market_list", symbol: "PERP_NATGAS_USDC_mythos" }), "Skipped NATGAS: it isn’t in this agent’s markets");
});

test("a code nobody wrote words for: its reason cleaned up, else one honest sentence", () => {
  assert.equal(reasonText({ by: "brand_new_gate", why: "session-gated (ASIA not in [US])" }), "outside its trading hours (Asia session; it trades US)");
  assert.equal(reasonText({ by: "brand_new_gate" }), "a safety check held it back");
  for (const by of ["constructor", "__proto__", "toString", ""]) assert.equal(reasonText({ by }), "a safety check held it back");
  plain(plainReason("PERP_ETH_USDC FUNDING_ONLY blocked by MAX_DELTA_CAP and oi_div_reversal_4h"), "free text");
  assert.ok(reasonText({ by: "x", why: "y ".repeat(500) }).length <= 200);
});

test("the brain's own filters, run for real: the data they carry and their raw text both come out plain", () => {
  const raw = { fundingRate: 0.002, priceChange: 0, oiChange: 0, hourUtc: 3, atrPct: 0.4, fundingPct: 50 };
  const base = { signalMode: "FUNDING_ONLY", fundingThreshold: 0.0005, symbols: [ETH] };
  const cases = [
    ["funding_calm", { fundingPercentileMin: 80 }], ["session", { tradeSessions: ["EUROPE", "US"] }], ["vol_low", { minVolAtrPct: 0.6 }], ["vol_high", { maxVolAtrPct: 0.2 }],
    ["regime", { respectRegime: true }, { label: "RISK_ON", score: 80 }], ["smart_money", { respectSmartMoney: true }, null, { count: 4, side: "LONG" }],
  ];
  for (const [by, extra, regime = null, smart = null] of cases) {
    const r = deriveSignal(raw, { ...base, ...extra }, regime, smart);
    assert.equal(r.direction, "NONE", by); assert.equal(r.gate?.by, by); assert.equal(r.gate.direction, "SHORT");
    plain(plainReason(r.reason), by); plain(reasonText({ by, n: r.gate.n }), by);
    assert.equal(plainReason(r.reason), reasonText({ by, n: r.gate.n }), "the stored text and the data say the same");
  }
  assert.equal(deriveSignal(raw, base, null, null).gate, undefined, "a trade that goes through carries none");
  const held = heldBack([{ symbol: ETH, gate: { by: "session", direction: "LONG", n: { now: "ASIA" } } }, { symbol: "PERP_BTC_USDC", gate: { by: "session", direction: "LONG", n: { now: "ASIA" } } }]);
  assert.deepEqual(held, [{ by: "session", symbol: ETH, direction: "LONG", n: { now: "ASIA", more: 1 } }], "one line a filter, however many coins");
});

test("50 lines at most, newest first; the oldest roll off", () => {
  const s = {};
  for (let i = 0; i < 130; i++) assert.equal(logSkip(s, { by: "spread", symbol: `PERP_C${i}_USDC`, n: { bps: i } }, NOW + i * MIN), true);
  assert.equal(s.skip_log.length, SKIP_LOG_MAX); assert.equal(SKIP_LOG_MAX, 50);
  assert.equal(s.skip_log[0].symbol, "PERP_C129_USDC"); assert.equal(s.skip_log.at(-1).symbol, "PERP_C80_USDC");
  assert.equal(skipLogView([...s.skip_log, ...s.skip_log]).length, 50);
  assert.ok(JSON.stringify(s.skip_log).length < 8_000, "it rides inside the agent's record");
});

test("the same reason on the same coin once an hour; a filter once an hour whichever coin leads", () => {
  const s = {}, at = (m) => NOW + m * MIN;
  assert.equal(logSkip(s, { by: "spread", symbol: ETH }, at(0)), true);
  for (let m = 1; m < 60; m++) assert.equal(logSkip(s, { by: "spread", symbol: ETH, n: { bps: m } }, at(m)), false);
  assert.equal(logSkip(s, { by: "spread", symbol: "PERP_BTC_USDC" }, at(5)), true);
  assert.equal(logSkip(s, { by: "depth", symbol: ETH }, at(5)), true);
  assert.equal(logSkip(s, { by: "spread", symbol: ETH }, at(0) + SKIP_REPEAT_MS), true);
  assert.equal(logSkip(s, { by: "session", symbol: ETH }, at(70)), true);
  assert.equal(logSkip(s, { by: "session", symbol: "PERP_BTC_USDC" }, at(75)), false);
  logDryRun(s, { kind: "open", symbol: ETH, direction: "LONG" }, at(80)); logDryRun(s, { kind: "open", symbol: ETH, direction: "LONG" }, at(80));
  assert.equal(s.skip_log.length, 7, "a dry run's trades are never folded together");
});

test("a dry run's lines: coin, side, size, levels, cost, result", () => {
  const s = {};
  logDryRun(s, { kind: "open", symbol: ETH, direction: "LONG", n: { usd: 2000, lev: 5, entry: 2000.1, stop: 1920.1, target: 2120.11, more: 1, bps: 0.5, costUsd: 0.1, cut: true } }, NOW);
  logDryRun(s, { kind: "close", by: "SL", symbol: ETH, direction: "LONG", n: { pnl: -81.2, exit: 1919, bps: null, costUsd: null } }, NOW + MIN);
  const [close, open] = skipLogView(s.skip_log);
  assert.equal(open.text, "Would have opened ETH long");
  assert.equal(open.detail, "$2,000 at 5× · in at $2,000.1 · stop $1,920.1 · target $2,120.11 + 1 more · book cost under 1 bps ($0.10) · made smaller to fit the day’s loss cap");
  assert.equal(close.text, "Would have closed ETH long at its stop"); assert.equal(close.pnl, -81.2);
  assert.match(close.detail, /^out at \$1,919 · book cost not read · before fees and funding$/);
  for (const by of [...Object.keys(EXIT_WORDS), "SOMETHING_NEW"]) for (const kind of ["open", "add", "trim", "close"]) { const [r] = skipLogView([{ at: NOW, kind, by, symbol: ETH, direction: "SHORT", n: {} }]); plain(r.text, by); }
});

test("rows survive a second pass and junk; the screen's list is finished text", () => {
  const s = {}; logSkip(s, { by: "spread", symbol: ETH, direction: "LONG", n: { bps: 19 } }, NOW);
  const once = skipLogView(s.skip_log);
  assert.deepEqual(skipLogView(once), once);
  for (const junk of [null, undefined, "x", 5, {}, [null, 1, {}, { at: "x" }]]) assert.deepEqual(skipLogView(junk), []);
  const v = skipLogRows(once, { now: NOW + 5 * MIN });
  assert.equal(v.title, "Skip log"); assert.equal(v.line, null);
  assert.deepEqual(v.rows[0], { id: `${NOW}-0`, when: "5m", at: "2026-12-26 12:00 UTC", kind: "skip", text: "Skipped ETH: spread too wide (19 bps)", detail: null, pnl: null, tone: null });
  assert.match(skipLogRows([], {}).line, /Nothing skipped yet/); assert.match(skipLogRows([], { dry: true }).line, /would have opened/);
  assert.match(skipLogRows(null, { unread: true }).line, /Couldn’t read/); assert.match(skipLogRows(null, { loading: true }).line, /Reading/);
});

test("quietLine and the agent story say the latest skip instead of nothing", () => {
  const skipped = [{ by: "session", symbol: ETH, direction: "LONG", n: { now: "ASIA", allowed: ["US"], more: 2 } }];
  const q = quietLine({ direction: "NONE", reason: "no signal · 3 of 3 markets: session-gated (ASIA not in [US])", skipped, timestamp: NOW }, NOW);
  assert.match(q.text, /^ETH long held back: outside its trading hours \(Asia session; it trades US\) · 2 more held back/); plain(q.text, "quiet");
  plain(quietLine({ direction: "NONE", reason: "no signal · 1 of 1 markets: regime-gated (RISK_OFF vs LONG)", timestamp: NOW }, NOW).text, "older record");
  const state = { active: true, last_reset: NOW - 3600_000, last_signal: { direction: "NONE", reason: "no signal", timestamp: NOW } };
  logSkip(state, { by: "spread", symbol: ETH, n: { bps: 19 } }, NOW - 10 * MIN);
  const config = { mode: "AUTONOMOUS", symbols: [ETH], maxTradesPerDay: 5, maxDailyLossUsdc: 50 };
  const lines = agentStory({ config, state, now: NOW }).lines.map((l) => l.text);
  assert.ok(lines.some((t) => /^Skipped ETH: spread too wide \(19 bps\), 10 ?m/.test(t)), lines.join("\n"));
  assert.equal(latestSkip(state, NOW + 2 * 86_400_000), null, "yesterday's reason isn't today's");
  assert.equal(latestDecision(state, NOW), null);
  const dry = { ...state, skip_log: [] }; logDryRun(dry, { kind: "close", by: "TP", symbol: ETH, direction: "LONG" }, NOW - MIN);
  const d = agentStory({ config: { ...config, mode: "dry_run" }, state: dry, now: NOW }).lines.map((l) => l.text);
  assert.ok(d.some((t) => /^Dry run: /.test(t))); assert.ok(d.some((t) => /^Last: would have closed ETH long at its target/.test(t))); d.forEach((t) => plain(t, "story"));
});

test("a strategy is called by its name, and nothing calls a dry run Shadow", () => {
  for (const r of REGISTERED_READS) plain(plainReason(`${r.axis} runs on paper only`), r.axis);
  for (const f of ["skipLog.mjs", "dryRun.mjs", "../pages/lab/AgentSkipLog.tsx", "../pages/lab/DryRunMode.tsx", "../../workers/nexus-agent-exec/dryRun.mjs", "../../workers/nexus-lab-api/dryRunGate.mjs"]) {
    assert.doesNotMatch(readFileSync(new URL(`./${f}`, import.meta.url), "utf8"), /shadow/i, f);
  }
  const ui = readFileSync(new URL("../pages/lab/AgentSkipLog.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /toFixed|Math\.|toLocale|new Date/, "the component formats nothing");
});
