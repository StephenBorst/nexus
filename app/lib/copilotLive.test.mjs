// Ask Nexus, grounded (app/lib/copilotLive.mjs + copilotStarters.mjs, borst 2026-12-05, Lab upgrade Phase 3).
// Run: node --test app/lib/copilotLive.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  regimeForCopilot, regimeContextLine, paperRunForCopilot, paperCountsForCopilot, resolveRead, agentForCopilot, forecastsForCopilot,
} from "./copilotLive.mjs";
import { startersFor } from "./copilotStarters.mjs";

const NOW = Date.parse("2026-12-05T04:00:00Z");
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const BANNED = /\b(edge|proven|provabl[ey]|guarantee\w*|should (buy|sell|long|short)|will (rise|fall|pump|dump)|bullish|bearish|price target)\b/i;
const words = (o) => JSON.stringify(o);

const REGIME = {
  v: 1, rv: 2, builtAt: NOW - 3 * 60000, stale: false, lastBarClose: NOW - 3600000,
  trend: { state: "DOWN", barClose: Date.parse("2026-12-05T00:00:00Z") },
  vol: { state: "EXTREME", pct: 100, atrPct: 0.062324, barClose: Date.parse("2026-12-05T00:00:00Z") },
  macro: { state: "CLEAR", event: null }, nextMacro: { at: Date.parse("2026-12-09T19:00:00Z"), title: "Federal Funds Rate" },
  unread: [], stamps: { start: NOW - 40 * 60000, month: "2026-12", counts: { total: 0, signal: 0, paper: 0 } },
};

test("regime: the live line with its age and rules; zero tags said plainly; unread never described", () => {
  const r = regimeForCopilot(REGIME, NOW);
  assert.equal(r.line, "Regime · BTC 4h DOWN · Vol EXTREME · Macro CLEAR");
  assert.equal(r.as_of, new Date(NOW - 180000).toISOString());
  assert.equal(r.age_min, 3);
  assert.equal(r.rule_version, 2);
  assert.equal(r.volatility.percentile_of_own_30d, 100);
  assert.equal(r.volatility.atr14_pct_of_price, 6.23);
  assert.match(r.volatility.rule, /≥ 95th EXTREME/);
  assert.deepEqual(r.next_high_impact_release, { title: "Federal Funds Rate", at: "2026-12-09T19:00:00.000Z" });
  assert.equal(r.tags.this_month, 0);
  assert.match(r.tags.say, /no tagged sample/);
  assert.match(r.note, /Not measured/);
  assert.equal(regimeForCopilot(null).unread, true);
  assert.equal(regimeForCopilot({ ok: false, error: "regime_unread" }).unread, true);
  assert.equal(regimeContextLine(REGIME, NOW), "Regime · BTC 4h DOWN · Vol EXTREME · Macro CLEAR (read 3 min ago; a label, not measured)");
  assert.equal(regimeContextLine(null), "unread right now (say so if asked)");
  const tagged = regimeForCopilot({ ...REGIME, stamps: { ...REGIME.stamps, counts: { total: 4, signal: 1, paper: 3 } } }, NOW);
  assert.equal(tagged.tags.say, undefined);
  assert.equal(tagged.tags.paper_entries, 3);
});

const RUN = {
  ok: true, asOf: "2026-12-05T03:59:00Z", axis: "btc_lead_lag", wallet: "0x1f74", house: false,
  doc: "docs/research/btc-lead-lag-prereg.md", startedAt: "2026-11-27T00:00:00Z", count: 12, wins: 6,
  exits: { target: 6, stop: 6, time: 0, other: 0 },
  open: { n: 13, coin: "HYPE", side: "SHORT", openedAt: "2026-12-04T23:05:43.220Z", entry: 59.985 },
  trades: [{ n: 12, coin: "XRP", side: "SHORT", openedAt: "2026-12-04T22:40:48.080Z", closedAt: "2026-12-04T22:49:42.614Z", holdH: 0.15, entry: 0.7559, exit: 0.6993, reason: "TP", outcome: "WIN", r: 1.53 }],
  quiet: null,
};
const ROW = { axis: "btc_lead_lag", status: "running", live: false, numbers: { events: 206, meanR: 0.34, beatsRandomPct: 97, bets: { days: 39, pct: 86.9 } } };

test("a paper run: the rule in words, each trade on its own, the regime at entry when tagged, two samples apart", () => {
  const stamps = [{ id: `p:btc_lead_lag:HYPE:SHORT:${Date.parse("2026-12-04T23:05:43.220Z")}`, trend: "DOWN", vol: "EXTREME", macro: "CLEAR" }];
  const v = paperRunForCopilot(RUN, { axis: "btc_lead_lag", label: "BTC impulse, lagging alt follows", pipelineRow: ROW, stamps, now: NOW });
  assert.equal(v.rule_in_words, "BTC impulse, lagging alt follows");
  assert.equal(v.rule_page, "https://github.com/StephenBorst/nexus/blob/main/docs/research/btc-lead-lag-prereg.md");
  assert.equal(v.status, "running");
  assert.equal(v.live, false);
  assert.deepEqual(v.record_since_registration, { signals: 206, mean_r: 0.34, vs_random: "beat 87% of random tries over 39 separate bets" });
  assert.equal(v.paper_run.trades, 12);
  assert.deepEqual(v.paper_run.open_trade, { coin: "HYPE", side: "SHORT", entry: 59.985, opened_at: "2026-12-04T23:05:43.220Z", regime_at_entry: { trend: "DOWN", vol: "EXTREME", macro: "CLEAR" } });
  assert.equal(v.paper_run.last_closed[0].r, 1.53);
  assert.equal(v.paper_run.last_closed[0].exit_reason !== null, true);
  assert.equal(v.regime_tags, "read");
  assert.doesNotMatch(words(v), /"(total_r|sum_r|mean_paper_r|avg_r)"/, "no R sum or average: these rows carry no costs");
  assert.match(v.note, /two samples/);
  assert.match(v.note, /don't invent a reason/);
  // No stamps read: said, never "untagged".
  assert.equal(paperRunForCopilot(RUN, { axis: "btc_lead_lag", pipelineRow: ROW }).regime_tags, "unread");
  // The read with no run of its own, and an unread run, each said plainly.
  assert.match(paperRunForCopilot({ ok: false, error: "no_paper_wallet" }, { axis: "session_momentum", label: "NY open drive (13–15 UTC), followed" }).say, /has no paper run of its own/);
  assert.equal(paperRunForCopilot(null, { axis: "x" }).unread, true);
  assert.equal(paperRunForCopilot(RUN, { axis: "btc_lead_lag" }).status, "unread", "no scoreboard row = status unread, never a guess");
});

test("reads are found by id or by words from their public name; an ambiguous name finds nothing", () => {
  const axes = [{ name: "btc_lead_lag", label: "BTC impulse, lagging alt follows" }, { name: "session_momentum", label: "NY open drive (13–15 UTC), followed" }, { name: "session_fade", label: "NY open drive, faded" }];
  assert.equal(resolveRead("btc_lead_lag", axes), "btc_lead_lag");
  assert.equal(resolveRead("btc lead lag", axes), "btc_lead_lag");
  assert.equal(resolveRead("BTC impulse", axes), "btc_lead_lag");
  assert.equal(resolveRead("NY open drive", axes), null, "two reads match: ask, don't pick");
  assert.equal(resolveRead("nope", axes), null);
  const counts = paperCountsForCopilot({ runs: { btc_lead_lag: { count: 12, wins: 6, open: true }, rsi_reset_deep: { unread: true } } }, { btc_lead_lag: "BTC impulse" });
  assert.deepEqual(counts.runs[0], { read: "btc_lead_lag", label: "BTC impulse", trades: 12, wins: 6, trade_open: true });
  assert.equal(counts.runs[1].unread, true);
  assert.equal(paperCountsForCopilot(null).unread, true);
});

test("the agent: picked fields only (no key, signature, session or secret reaches a prompt), Mythos markets by label", () => {
  const reply = {
    config: { mode: "PAPER", signalMode: "REGISTERED_READ", read: "btc_lead_lag", symbols: ["PERP_BTC_USDC", "PERP_NATGAS_USDC_mythos"], maxTradesPerDay: 4, maxDailyLossUsdc: 30,
      webhookSecret: "whsec_SUPERSECRET_1234567890", callbackUrl: "https://hook.example/secret", apiKey: "sk-ant-leak" },
    state: { active: true, trades_today: 2, daily_pnl: -4.5, last_reset: NOW - 3600000,
      current_position: { symbol: "PERP_NATGAS_USDC_mythos", direction: "LONG", entry_price: "3.21", opened_at: NOW - 600000, paper: true },
      paper_trades: [{ symbol: "PERP_ETH_USDC", direction: "SHORT", reason: "SL", closed_at: NOW - 7200000 }],
      orderly_key: "ed25519:SECRETKEY", walletSig: "0xsig" },
    key: "v1:iv:ciphertext", walletSig: "0xsig", session: { sig: "0xsess" },
  };
  const a = agentForCopilot(reply, NOW);
  assert.equal(a.position.coin, "NATGAS");
  assert.deepEqual(a.markets_watched, ["BTC", "NATGAS"]);
  assert.equal(a.strategy, "registered read: btc_lead_lag");
  assert.deepEqual({ t: a.guardrails.trades_today, m: a.guardrails.max_trades_per_day, l: a.guardrails.max_daily_loss_usdc }, { t: 2, m: 4, l: 30 });
  assert.match(a.guardrails.day_window, /rolling 24 hours/);
  const out = words(a);
  for (const leak of ["SUPERSECRET", "hook.example", "sk-ant", "SECRETKEY", "0xsig", "ciphertext", "0xsess", "_mythos", "MYTHOS"]) assert.ok(!out.includes(leak), `${leak} must not reach the prompt`);
  assert.equal(agentForCopilot(null).unread, true);
  assert.equal(agentForCopilot({}).set_up, false);
});

test("forecast divergence: crowd vs the coin's own history, widest gaps first, Mythos by label, empty and unread said", () => {
  const reply = { asOf: "2026-12-05T03:55:00Z", scanned: 3, markets: [
    { coin: "BTC", symbol: "PERP_BTC_USDC", question: "Will Bitcoin dip to $40,000 by December 31, 2026?", forecastProbPct: 62.2, target: 40000, targetDirection: "DOWN",
      history: { pct: 21, kind: "touch", windows: 300, lookbackDays: 365 }, crowdGapPts: 41.2, forecastLean: "DOWN", fundingLean: "UP", divergence: true, endDate: "2027-01-01T05:00:00Z" },
    { coin: "NATGAS_USDC_MYTHOS", symbol: "PERP_NATGAS_USDC_mythos", question: "NATGAS above $4?", forecastProbPct: 30, target: 4, targetDirection: "UP", history: null, crowdGapPts: null },
    { coin: "SOL", symbol: null, question: "not a target", forecastProbPct: 50, target: null },
  ] };
  const f = forecastsForCopilot(reply);
  assert.equal(f.markets.length, 2, "only price-target markets");
  assert.equal(f.markets[0].coin, "BTC");
  assert.equal(f.markets[0].crowd_vs_funding, "against");
  assert.equal(f.markets[0].history, "21% of 300 start days in its last 365d touched the target in the time left");
  assert.equal(f.markets[1].coin, "NATGAS");
  assert.equal(f.markets[1].history, "unread");
  assert.match(forecastsForCopilot(reply, { coin: "ETH" }).say, /No price-target market on ETH/);
  // Polymarket unread is unread, never "no markets" (silent-error sweep 2026-12-06); the last good board says it's stale
  assert.equal(forecastsForCopilot({ markets: [], error: "polymarket unread" }).unread, true);
  assert.match(forecastsForCopilot({ ...reply, stale: true }).stale, /last board read/);
  assert.equal(forecastsForCopilot(null).unread, true);
});

test("no shaper's words claim an edge, a prediction or advice", () => {
  const all = [
    regimeForCopilot(REGIME, NOW), regimeForCopilot(null), paperRunForCopilot(RUN, { axis: "btc_lead_lag", label: "x", pipelineRow: ROW }),
    paperCountsForCopilot({ runs: {} }), agentForCopilot({ config: {}, state: {} }, NOW), forecastsForCopilot({ markets: [] }),
  ];
  for (const o of all) assert.doesNotMatch(words(o), BANNED);
});

test("starters fit the screen and the Lab tab, Mythos coins by label, questions about the data only", () => {
  assert.deepEqual(startersFor("/lab", ""), ["What moved after the last macro print?", "Explain the current regime", "What changed today?", "Where is funding most stretched?"]);
  assert.deepEqual(startersFor("/lab", "?tab=intel"), startersFor("/lab", ""));
  assert.match(startersFor("/lab", "?tab=smart")[0], /sharp wallets disagree with funding/);
  assert.equal(startersFor("/lab", "?tab=agent")[0], "Run Quiet reclaim on BTC and ETH, dry run");
  assert.match(startersFor("/lab", "?tab=agent").join(" "), /daily caps/);
  assert.match(startersFor("/lab", "?tab=thesis").join(" "), /closed calls/);
  assert.match(startersFor("/proof", "").join(" "), /paper run/);
  assert.deepEqual(startersFor("/proof/paper/btc_lead_lag", "").slice(0, 2), ["How is btc_lead_lag's paper run doing?", "Why did btc_lead_lag take its last trade?"]);
  assert.match(startersFor("/perp/PERP_NATGAS_USDC_mythos", "")[0], /^Why is NATGAS moving/);
  assert.match(startersFor("/perp/PERP_ETH_USDC", "")[1], /Read ETH for me/);
  for (const p of ["/", "/lab", "/proof", "/intel", "/feed/trader/0x" + "1".repeat(40)]) {
    const s = startersFor(p, "");
    assert.ok(s.length >= 3 && s.length <= 4, p);
    assert.doesNotMatch(s.join(" "), /should I (buy|sell|long|short)|best trade|will .* (pump|rise|fall)/i);
  }
});

test("wiring: the tools exist, the prompt grounds every number, the context carries the live regime, BYOK + hosted share it", () => {
  const tools = read("../config/assistantTools.ts");
  for (const n of ["get_regime", "get_paper_run", "get_forecast_divergence"]) assert.match(tools, new RegExp(`name: "${n}"`));
  assert.match(tools, /return JSON\.stringify\(agentForCopilot\(/, "the agent tool hands over picked fields only");
  assert.doesNotMatch(tools, /current_position: s\.current_position/, "no raw state in a tool reply");
  const asst = read("../config/assistant.ts");
  assert.match(asst, /- GROUNDING: every number you state comes from a tool reply or the context below, with when it was read/);
  assert.match(asst, /A source a tool marks unread: say it wasn't read, never guess or treat it as 0\./);
  assert.match(asst, /Never call a read an edge: "running" says it trades on paper, and "live" is a switch the owner flips by hand, not a result\./);
  assert.match(asst, /get_regime \(a label on the market, not a signal\)/);
  const ui = read("../components/NexusAssistant.tsx");
  assert.match(ui, /regime: regimeContextLine\(regimeReply as never\),/);
  assert.match(ui, /const pageSuggestions = startersFor\(location\.pathname, location\.search\);/);
  // One context builder for both paths: the hosted call and the BYOK call take the same `system` + tools.
  assert.match(ui, /provider: hosted \? "anthropic" : provider,/);
  const ctx = asst.slice(asst.indexOf("export function buildContextBlock"), asst.indexOf("export async function runChat"));
  assert.doesNotMatch(ctx, /apiKey|labAuth|walletSig|session|secret/i, "the context block carries no key, signature or session");
});

test("your own key starts on the current model family, as hosted does", () => {
  const asst = read("../config/assistant.ts");
  assert.match(asst, /defaultModel: "claude-opus-5-5",\n\s*models: \["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"\],/);
  assert.doesNotMatch(asst.slice(0, asst.indexOf("export const HOSTED_TIERS")), /claude-(opus|sonnet|haiku)-4-/);
});
