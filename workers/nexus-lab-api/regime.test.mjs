// Market regime (regime.mjs, words app/lib/regimeLine.mjs). Run: node --test workers/nexus-lab-api/regime.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  volByHour, macroAt, highImpactMacro, regimeInputs, regimeAt, regimeSnapshot, runItems, stampFor, runRegime, handleRegime,
  REGIME_KEY, STAMPS_START_KEY, stampsKey, STAMP_WAIT_MS, REGIME_RULE_VERSION,
} from "./regime.mjs";
import { hourMap } from "./explorerReads.mjs";
import { btcTrendByHour } from "./trendGate.mjs";
import { REGIME_RULES, regimeLine, regimeHover, REGIME_NOTE } from "../../app/lib/regimeLine.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";

const M = 60_000, H = 60 * M, D = 24 * H;
const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const ok = (b) => new Response(JSON.stringify(b), { status: 200 });

// Hourly BTC bars from T0 (aligned to a UTC 4h boundary): a slow wave with a fixed range, then (optionally) a burst.
const T0 = Date.parse("2026-10-01T00:00:00Z");
function tape(days, { burstFrom = Infinity, burstRange = 0.05, drift = 0 } = {}) {
  const out = [];
  for (let i = 0; i < days * 24; i++) {
    const t = T0 + i * H;
    const c = 90_000 * (1 + drift * i + 0.01 * Math.sin(i / 17));
    const r = t >= burstFrom ? burstRange : 0.004 + 0.002 * ((i * 7) % 5) / 5;
    out.push({ t, o: c, h: c * (1 + r / 2), l: c * (1 - r / 2), c, v: 1 });
  }
  return out;
}

test("vol: ATR-14 over complete 4h bars, ranked in its own last 30 days; LOW ≤ 20th, EXTREME ≥ 95th (rule v2)", () => {
  const calm = volByHour(hourMap(tape(40)));
  const last = [...calm.values()].pop();
  assert.ok(last && Number.isFinite(last.atrPct) && last.n === REGIME_RULES.volWindowBars, "30 days of complete 4h bars");
  assert.ok(["LOW", "NORMAL", "EXTREME"].includes(last.state));
  // A burst in the last day: its ATR tops its own month.
  const hot = [...volByHour(hourMap(tape(40, { burstFrom: T0 + 39 * D }))).values()].pop();
  assert.equal(hot.state, "EXTREME");
  assert.equal(hot.pct, 100);
  // Too young: no percentile, no state.
  const young = [...volByHour(hourMap(tape(15))).values()].pop();
  assert.equal(young.pct, null);
  assert.equal(young.state, null);
  // The stated cutoffs: ≤ 20 LOW, ≥ 95 EXTREME.
  assert.equal(REGIME_RULES.lowPct, 20);
  assert.equal(REGIME_RULES.extremePct, 95);
  assert.equal(REGIME_RULE_VERSION, 2, "a changed cutoff is a new rule version");
});

test("vol: a 4h bar missing an hour is skipped, as the trend rule skips it", () => {
  const cs = tape(40).filter((c) => c.t !== T0 + 39 * D + 2 * H);
  const v = volByHour(hourMap(cs));
  const hr = Math.floor((T0 + 39 * D) / H) + 3; // the 4h bar with the hole closes here
  const prev = v.get(hr - 4);
  assert.deepEqual(v.get(hr), prev, "carries the last complete bar's value");
});

test("trend = the trend gate's own rule (trendGate.btcTrendByHour), read at the bar that closed at or before t", () => {
  const cs = tape(40, { drift: -0.0002 });
  const inputs = regimeInputs(cs);
  const gate = btcTrendByHour(cs);
  for (const t of [T0 + 30 * D + 5 * M, T0 + 35 * D + 4 * H + 1, T0 + 39 * D + 23 * H]) {
    const h = Math.floor(t / H) - 1;
    assert.equal(regimeAt(t, inputs, []).trend.state, gate.get(h));
  }
  assert.equal(regimeAt(T0 + 39 * D, inputs, []).trend.state, "DOWN");
  // Nothing after t: the bar that closes after t isn't read.
  assert.equal(regimeAt(T0 + 40 * D + 2 * H, inputs, []).ready, false);
});

test("macro: ACTIVE from 15 min before to 30 min after a HIGH-impact US release; unread = null", () => {
  const at = Date.parse("2026-12-05T13:30:00Z");
  const macro = highImpactMacro([
    { kind: "MACRO", at, title: "Non-Farm Employment Change", impact: "High" },
    { kind: "MACRO", at: at + 3 * H, title: "Factory Orders m/m", impact: "Medium" },
    { kind: "MARKET", at: at + 6 * H, title: "x" },
  ]);
  assert.deepEqual(macro, [{ at, title: "Non-Farm Employment Change" }], "High only, MACRO only");
  assert.equal(macroAt(at - 15 * M, macro).state, "ACTIVE");
  assert.equal(macroAt(at - 15 * M - 1, macro).state, "CLEAR");
  assert.equal(macroAt(at + 30 * M, macro).state, "ACTIVE");
  assert.equal(macroAt(at + 30 * M + 1, macro).state, "CLEAR");
  assert.equal(macroAt(at + 3 * H, macro).state, "CLEAR", "a medium-impact release isn't a window");
  assert.deepEqual(macroAt(at, macro).event, { at, title: "Non-Farm Employment Change" });
  assert.deepEqual(macroAt(at, null), { state: null, event: null });
  assert.equal(highImpactMacro(null), null);
});

test("snapshot: one line in ink words; a stale tape or unread calendar says unread, never a guess", () => {
  const cs = tape(40, { drift: -0.0002 });
  const inputs = regimeInputs(cs);
  const now = T0 + 40 * D + 10 * M;
  const s = regimeSnapshot(inputs, [], now);
  assert.equal(s.line, `Regime · BTC 4h DOWN · Vol ${s.vol.state} · Macro CLEAR`);
  assert.deepEqual(s.unread, []);
  const stale = regimeSnapshot(inputs, null, now + 5 * H);
  assert.equal(stale.line, "Regime · BTC 4h unread · Vol unread · Macro unread");
  assert.deepEqual(stale.unread, ["btc tape", "calendar"]);
  const live = regimeSnapshot(inputs, [{ at: now + 5 * M, title: "CPI m/m" }], now);
  assert.match(live.line, /Macro ACTIVE \(CPI m\/m\)$/);
  assert.equal(regimeLine(null), "Regime · unread");
});

test("words: no advice, no risk-on, no grade claim; the note says it isn't graded", () => {
  const text = [regimeLine({ trend: { state: "UP" }, vol: { state: "EXTREME" }, macro: { state: "CLEAR" } }), regimeHover({ vol: { pct: 50 } }), REGIME_NOTE].join(" ");
  assert.doesNotMatch(text, /risk[- ]?on|risk[- ]?off|bull|bear|edge|proven|buy|sell|chop/i);
  assert.match(REGIME_NOTE, /Not measured/);
  const ui = readFileSync(new URL("../../app/pages/lab/RegimeLine.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /C\.(up|down|green|red|success|danger|warn)\b|SIGNAL\.|#22c55e|#ef4444/, "ink only");
  assert.match(ui, /regimeLine\(/);
  assert.match(ui, /REGIME_NOTE/);
});

test("items: forward-only (an item's own time ≥ the ledger's start), paper entries + the live signal, one id each", () => {
  const start = Date.parse("2026-12-05T12:00:00Z");
  const state = {
    current_position: { paper: true, symbol: "PERP_ETH_USDC", direction: "SHORT", opened_at: start + 2 * H },
    paper_trades: [
      { symbol: "PERP_SOL_USDC", direction: "LONG", opened_at: new Date(start - H).toISOString(), closed_at: start },
      { symbol: "PERP_SOL_USDC", direction: "LONG", opened_at: new Date(start + H).toISOString(), closed_at: start + 90 * M },
    ],
  };
  const items = runItems("btc_lead_lag", state, { symbol: "PERP_ARB_USDC", direction: "SHORT", sourceT: start + 3 * H }, start);
  assert.deepEqual(items.map((i) => i.id), [
    `p:btc_lead_lag:ETH:SHORT:${start + 2 * H}`,
    `p:btc_lead_lag:SOL:LONG:${start + H}`,
    `s:btc_lead_lag:ARB:SHORT:${start + 3 * H}`,
  ], "the trade opened before the start is never stamped");
  assert.deepEqual(runItems("x", null, { symbol: null, direction: "NONE" }, start), []);
  assert.deepEqual(runItems("x", { current_position: { paper: false, symbol: "PERP_ETH_USDC", direction: "LONG", opened_at: start + H } }, null, start), [], "a live position isn't a paper entry");
});

test("a stamp waits for its bar (≤ 3h), then is written with what's unread named as null", () => {
  const cs = tape(40);
  const inputs = regimeInputs(cs);
  const t = T0 + 40 * D + 30 * M; // its bar (hour 23 of day 39) is recorded; the next isn't
  const item = { id: "p:a:BTC:LONG:1", kind: "paper", read: "a", coin: "BTC", side: "LONG", t };
  const s = stampFor(item, inputs, [], t + 5 * M);
  assert.ok(s && s.trend && s.vol && s.macro === "CLEAR" && s.rv === REGIME_RULE_VERSION);
  const late = { ...item, t: T0 + 40 * D + 2 * H };
  assert.equal(stampFor(late, inputs, [], late.t + H), null, "its bar isn't recorded yet: wait");
  const gaveUp = stampFor(late, inputs, [], late.t + STAMP_WAIT_MS);
  assert.equal(gaveUp.trend, null);
  assert.equal(gaveUp.vol, null);
  assert.equal(stampFor(item, inputs, null, t + 5 * M), null, "calendar unread: wait");
});

test("the */5 job: snapshot stored, first run only sets the start, later items stamped once, exec's keys never written", async () => {
  const LAB = kv(), AGENT = kv();
  const env = { LAB_STORE: LAB, NEXUS_AGENT: AGENT };
  const cs = tape(40);
  AGENT.m.set("candle:hist:PERP_BTC_USDC", JSON.stringify(cs));
  const wallet = paperRun("btc_lead_lag", null).wallet.toLowerCase(); // its own wallet, as the paper run page resolves it
  const now0 = T0 + 40 * D + 5 * M;
  const old = { paper_trades: [{ symbol: "PERP_SOL_USDC", direction: "LONG", opened_at: now0 - 2 * H, closed_at: now0 - H }] };
  AGENT.m.set(`agent:state:${wallet}`, JSON.stringify(old));
  const dispatch = async (p) => (p === "/intel/calendar" ? ok({ events: [] }) : new Response("x", { status: 404 }));
  const agentPuts = [];
  const put = AGENT.put; AGENT.put = async (k, v) => { agentPuts.push(k); return put(k, v); };

  const r0 = await runRegime(env, { dispatch, now: now0 });
  assert.equal(r0.stamped, 0, "the first run stamps nothing: everything it sees is older than the start");
  assert.equal(Number(LAB.m.get(STAMPS_START_KEY)), now0);
  assert.match(JSON.parse(LAB.m.get(REGIME_KEY)).line, /^Regime · BTC 4h (UP|DOWN) · Vol /);

  // A new paper entry and a new signal after the start.
  const now1 = now0 + 20 * M;
  AGENT.m.set(`agent:state:${wallet}`, JSON.stringify({ ...old, current_position: { paper: true, symbol: "PERP_ETH_USDC", direction: "SHORT", opened_at: now0 + 10 * M } }));
  AGENT.m.set(`agent:signal:${wallet}`, JSON.stringify({ symbol: "PERP_ETH_USDC", direction: "SHORT", sourceT: now0 + 5 * M }));
  const r1 = await runRegime(env, { dispatch, now: now1 });
  assert.equal(r1.stamped, 2);
  const r2 = await runRegime(env, { dispatch, now: now1 + 5 * M });
  assert.equal(r2.stamped, 0, "a stamp is written once");
  const doc = JSON.parse(LAB.m.get(stampsKey("2026-11")));
  assert.deepEqual(doc.stamps.map((s) => [s.kind, s.read, s.coin, s.side]).sort(), [["paper", "btc_lead_lag", "ETH", "SHORT"], ["signal", "btc_lead_lag", "ETH", "SHORT"]]);
  assert.deepEqual(agentPuts, [], "exec's state and the brain's signal are read, never written");
  assert.ok([...LAB.m.keys()].every((k) => k === REGIME_KEY || k.startsWith("regime:stamps:")), "writes only its own keys");

  // The route: the snapshot + this month's counts; ?month= the stamps in full.
  const res = await handleRegime(["intel", "regime"], new Request("https://x/intel/regime"), env, { now: now1 + 6 * M });
  const body = await res.json();
  assert.equal(body.stale, false);
  assert.equal(body.stamps.counts.total, 2);
  const m = await (await handleRegime(["intel", "regime"], new Request("https://x/intel/regime?month=2026-11"), env)).json();
  assert.equal(m.stamps.length, 2);
  assert.equal((await handleRegime(["intel", "regime"], new Request("https://x/intel/regime?month=nope"), env)).status, 400);
});

test("only lab-api's index.js imports the regime; brain and exec trade nothing on it", () => {
  const dirs = ["../nexus-agent-brain", "../nexus-agent-exec"].map((d) => new URL(`${d}/`, import.meta.url));
  for (const d of dirs) for (const f of readdirSync(d).filter((x) => /\.(m?js)$/.test(x))) {
    assert.doesNotMatch(readFileSync(new URL(f, d), "utf8"), /regime\.mjs|regimeLine/, `${f} must not read the regime label`);
  }
  const here = new URL("./", import.meta.url);
  const users = readdirSync(here).filter((f) => /\.(m?js)$/.test(f) && !f.endsWith(".test.mjs") && f !== "regime.mjs")
    .filter((f) => /from "\.\/regime\.mjs"/.test(readFileSync(new URL(f, here), "utf8")));
  assert.deepEqual(users, ["autopsyJob.mjs", "closeWrapVol.mjs", "explorerReads.mjs", "index.js", "publishLens.mjs", "routes-story.mjs"]); // routes-story.mjs (2026-12-22) prints the stored snapshot's BTC label beside the market story (REGIME_KEY + REGIME_STALE_MS only), a display; publishLens.mjs (2026-12-11, PR B) reads only REGIME_KEY + REGIME_STALE_MS to pin the stored snapshot's labels on a call at its first publish (a record of the post, never a gate); autopsyJob.mjs (2026-12-10) labels each judged trade with the regime at its entry via regimeInputs / regimeAt, for the autopsy's description only (autopsy-rules.md §1.3); closeWrapVol.mjs (2026-12-07) reads the regime's own vol helper for the close wraps; explorerReads.mjs (2026-12-07, batch 8) reads the regime's own trend + vol helpers for the session_momentum DOWN x EXTREME gate; neither computes anything itself
});

// Silent-error sweep (2026-12-06): unread claims used to read as {} (a claimed read's HOUSE run stamped as its run),
// and a misread month doc as a fresh empty one, written back over the month's stamps.
test("the */5 job: unread claims stamp nothing; an unreadable month is never rewritten as empty", async () => {
  const LAB = kv(), AGENT = kv();
  const env = { LAB_STORE: LAB, NEXUS_AGENT: AGENT };
  AGENT.m.set("candle:hist:PERP_BTC_USDC", JSON.stringify(tape(40)));
  const wallet = paperRun("btc_lead_lag", null).wallet.toLowerCase();
  const now0 = T0 + 40 * D + 5 * M;
  const dispatch = async (p) => (p === "/intel/calendar" ? ok({ events: [] }) : new Response("x", { status: 404 }));
  await runRegime(env, { dispatch, now: now0 });
  const now1 = now0 + 20 * M;
  AGENT.m.set(`agent:state:${wallet}`, JSON.stringify({ current_position: { paper: true, symbol: "PERP_ETH_USDC", direction: "SHORT", opened_at: now0 + 10 * M } }));
  const prior = JSON.stringify({ v: 1, month: "2026-11", stamps: [{ id: "keep-me" }] });
  LAB.m.set(stampsKey("2026-11"), prior);
  const realGet = LAB.get;
  LAB.get = async (k) => { if (k === stampsKey("2026-11")) throw new Error("kv 429"); return realGet(k); };
  await assert.rejects(runRegime(env, { dispatch, now: now1 }), /series_unread/);
  assert.equal(LAB.m.get(stampsKey("2026-11")), prior, "the month's stamps are untouched");
  LAB.get = async (k) => { if (k === "pipeline:paperwallets:v1") throw new Error("kv 429"); return realGet(k); };
  const r = await runRegime(env, { dispatch, now: now1 });
  assert.equal(r.unread, "paper claims");
  assert.equal(r.stamped, 0);
  LAB.get = realGet;
  assert.equal((await runRegime(env, { dispatch, now: now1 + 5 * M })).stamped, 1, "the next run catches up");
});
