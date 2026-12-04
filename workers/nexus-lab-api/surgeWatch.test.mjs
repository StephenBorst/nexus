// Volume surges, shadow runner + route (surgeWatch.mjs). Run: node --test workers/nexus-lab-api/surgeWatch.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  runSurgeWatch, handleSurgeShadow, readBars15, readBars60, SURGE_STATE_KEY, SURGE_START_KEY, surgeLinesKey, SURGE_RULES, SURGE_REBUILDS_PER_RUN,
  SURGE_1H_STATE_KEY, SURGE_1H_START_KEY, surge1hLinesKey, SURGE_1H_RULES,
} from "./surgeWatch.mjs";
import { BAR_MS, slotOf, SURGE_COINS, surgeSymbol, TRACK_15M, TRACK_1H } from "../../app/lib/volumeSurge.mjs";

const DAY = 86_400_000, H = 3_600_000;
const NOW = Date.parse("2026-12-04T14:00:00Z") + 60_000;
const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const req = (p) => new Request(`https://og.nexustradinglabs.com${p}`);
const fast = { gapMs: 0, sleep: async () => {} };

function tape(seed, { spikeAt = null, barMs = BAR_MS } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const out = [];
  let c = 100;
  for (let t = Math.floor((NOW - 22 * DAY) / barMs) * barMs; t + barMs <= NOW; t += barMs) {
    const o = c; c = c * (1 + (rnd() - 0.5) * 0.002);
    let v = 100 * (slotOf(t) >= 54 && slotOf(t) < 80 ? 3 : 1) * (0.6 + rnd() * 0.8);
    if (t === spikeAt) { c = o * 1.006; v *= 8; }
    out.push({ t, o, h: Math.max(o, c) * 1.0002, l: Math.min(o, c) * 0.9998, c, v });
  }
  return out;
}
const SPIKE = Date.parse("2026-12-04T13:45:00Z"), SPIKE_H = Date.parse("2026-12-04T13:00:00Z");
// 15m: BTC + ETH surge together; 1h: XAU + XAG surge together.
const tapes15 = Object.fromEntries(TRACK_15M.coins.map((c, i) => [c, tape(11 + i, { spikeAt: c === "BTC" || c === "ETH" ? SPIKE : null })]));
const tapes1h = Object.fromEntries(TRACK_1H.coins.map((c, i) => [c, tape(31 + i, { barMs: H, spikeAt: c === "XAU" || c === "XAG" ? SPIKE_H : null })]));
function bars(tapes = tapes15) {
  const calls = [];
  const getBars = async (coin, from, to) => { calls.push({ coin, from, to }); return (tapes[coin] ?? []).filter((b) => b.t >= from && b.t < to); };
  return { getBars, calls };
}
const listedAll = async () => new Set(SURGE_COINS.map(surgeSymbol));
/** Warm every market's baseline first (the runner builds at most 2 a run), as the live cron does over its first runs. */
async function warm(env, getBars, { now = NOW, track = "15m" } = {}) {
  for (let i = 0; i < 2; i++) {
    await runSurgeWatch(env, { track, now: now - (4 - i) * 60e3 - 20 * 60e3, listed: listedAll, getBars, mapOpts: fast });
  }
}

test("15m track as shipped: BTC / ETH / SOL / NVDA only, same keys and ids; the 20-day lines read once and kept 6h", async () => {
  const env = { LAB_STORE: kv() };
  const b = bars();
  const cold = await runSurgeWatch({ LAB_STORE: kv() }, { now: NOW, listed: listedAll, getBars: b.getBars, mapOpts: fast });
  assert.equal(b.calls.length, SURGE_REBUILDS_PER_RUN * 5 + SURGE_REBUILDS_PER_RUN, "a cold run builds 2 baselines (5 reads each), no burst");
  assert.equal(cold.track, "15m");
  await warm(env, b.getBars);
  const start = Number(env.LAB_STORE.m.get(SURGE_START_KEY));
  const r = await runSurgeWatch(env, { now: NOW, listed: listedAll, getBars: b.getBars, mapOpts: fast,
    macro: async () => [{ kind: "MACRO", at: Date.parse("2026-12-04T13:30:00Z"), title: "Non-Farm Employment Change" }] });
  assert.deepEqual([r.checked, r.hits, r.created], [4, 2, 1]);
  const state = JSON.parse(env.LAB_STORE.m.get(SURGE_STATE_KEY));
  assert.equal(state.events[0].id, "surge-crypto-majors-20261204-1345");
  assert.equal(state.events[0].macro, "within 30m of 08:30 ET macro release (Non-Farm Employment Change)");
  for (const c of TRACK_15M.coins) assert.ok(env.LAB_STORE.m.has(surgeLinesKey(c)));
  for (const c of TRACK_1H.coins) assert.ok(!env.LAB_STORE.m.has(surgeLinesKey(c)), `${c} is not read on 15m`);
  assert.ok(!b.calls.some((c) => TRACK_1H.coins.includes(c.coin)));
  assert.ok(start < NOW, "the shadow week starts on the first run");
  const before = b.calls.length;
  const r2 = await runSurgeWatch(env, { now: NOW + 5 * 60e3, listed: listedAll, getBars: b.getBars, mapOpts: fast });
  assert.equal(b.calls.length - before, 4, "one read of recent bars per market");
  assert.deepEqual([r2.created, r2.updated], [0, 0]);
  assert.equal(Number(env.LAB_STORE.m.get(SURGE_START_KEY)), start, "the start never moves");
});

test("1h track: XAU / XAG / NAS100 / SPX500 on hourly bars, own keys + ids, the shared clock untouched", async () => {
  const env = { LAB_STORE: kv() };
  const clock = String(NOW - 6 * H);
  env.LAB_STORE.m.set(SURGE_START_KEY, clock); // the 15m track started the week earlier that day
  const b = bars(tapes1h);
  const cold = await runSurgeWatch({ LAB_STORE: kv() }, { track: "1h", now: NOW, listed: listedAll, getBars: b.getBars, mapOpts: fast });
  assert.equal(b.calls.length, SURGE_REBUILDS_PER_RUN * 3 + SURGE_REBUILDS_PER_RUN, "21 days of 1h bars = 3 reads a baseline");
  assert.equal(cold.track, "1h");
  for (const c of b.calls) assert.ok(TRACK_1H.coins.includes(c.coin));
  await warm(env, b.getBars, { track: "1h" });
  const r = await runSurgeWatch(env, { track: "1h", now: NOW, listed: listedAll, getBars: b.getBars, mapOpts: fast,
    macro: async () => [{ kind: "MACRO", at: Date.parse("2026-12-04T13:30:00Z"), title: "CPI m/m" }] });
  assert.deepEqual([r.checked, r.hits, r.created], [4, 2, 1]);
  const state = JSON.parse(env.LAB_STORE.m.get(SURGE_1H_STATE_KEY));
  assert.equal(state.events[0].id, "surge1h-metals-20261204-1300");
  assert.equal(state.events[0].macro, "08:30 ET macro release (CPI m/m) in this 1h bar or the 30m before");
  for (const c of TRACK_1H.coins) assert.ok(env.LAB_STORE.m.has(surge1hLinesKey(c)));
  assert.ok(!env.LAB_STORE.m.has(SURGE_STATE_KEY), "the 15m log is not written by the 1h track");
  assert.equal(env.LAB_STORE.m.get(SURGE_START_KEY), clock, "one clock: the 1h track never moves it");
  assert.ok(Number(env.LAB_STORE.m.get(SURGE_1H_START_KEY)) < NOW, "the 1h track's own first run is recorded");
  await assert.rejects(runSurgeWatch(env, { track: "5m" }), /unknown surge track/);
});

test("markets come from Orderly's live list: one it doesn't list is named and never read; an unread list = try all", async () => {
  const env = { LAB_STORE: kv() };
  const b = bars(tapes1h);
  const listed = async () => new Set(SURGE_COINS.filter((c) => c !== "NAS100").map(surgeSymbol));
  const r = await runSurgeWatch(env, { track: "1h", now: NOW, listed, getBars: b.getBars, mapOpts: fast });
  assert.deepEqual(r.missing, ["NAS100"]);
  assert.ok(!b.calls.some((c) => c.coin === "NAS100"));
  const r2 = await runSurgeWatch({ LAB_STORE: kv() }, { now: NOW, listed: async () => { throw new Error("down"); }, getBars: bars().getBars, mapOpts: fast });
  assert.deepEqual(r2.missing, []);
  assert.equal(r2.checked, 4);
  // A market whose bars don't load is named unread, never a quiet "no surge".
  const env3 = { LAB_STORE: kv() };
  await warm(env3, bars().getBars);
  const r3 = await runSurgeWatch(env3, { now: NOW, listed: listedAll, getBars: async (coin, f, t) => (coin === "ETH" ? [] : tapes15[coin].filter((x) => x.t >= f && x.t < t)), mapOpts: fast });
  assert.deepEqual(r3.unread, ["ETH"]);
});

test("GET /intel/surge/shadow: the 15m block at the top as shipped, the 1h block in `oneHour`, one clock, read-only", async () => {
  const env = { LAB_STORE: kv() };
  await warm(env, bars().getBars);
  await runSurgeWatch(env, { now: NOW, listed: listedAll, getBars: bars().getBars, mapOpts: fast });
  await warm(env, bars(tapes1h).getBars, { track: "1h" });
  await runSurgeWatch(env, { track: "1h", now: NOW, listed: listedAll, getBars: bars(tapes1h).getBars, mapOpts: fast });
  const res = await handleSurgeShadow(["intel", "surge", "shadow"], req("/intel/surge/shadow"), env, { now: NOW + 60e3 });
  const body = await res.json();
  assert.equal(body.mode, "shadow");
  assert.equal(body.line, "A measured surge, not a read.");
  assert.equal(body.events.length, 1);
  assert.match(body.events[0].title, /^VOLUME SURGE · (BTC|ETH)-PERP & (BTC|ETH)-PERP — \+0\.6% · \d+(\.\d)?x normal 15m volume$/);
  assert.deepEqual(body.report.days, [{ day: "2026-12-04", rows: 1 }]);
  assert.equal(body.report.weekDone, false);
  assert.deepEqual(body.rules.groups.map((g) => g.symbols), [["PERP_NVDA_USDC"], ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"]]);
  assert.deepEqual(Object.keys(body.lines), ["BTC", "ETH", "SOL", "NVDA"]);
  assert.ok(body.lines.BTC.rvolLine > 1);
  assert.equal(SURGE_RULES.rvolPct, 99);
  // The 1h block.
  const h = body.oneHour;
  assert.equal(h.start, body.start, "the same clock");
  assert.ok(h.liveSince >= body.start);
  assert.deepEqual([h.rules.bar, h.rules.lineMinRvols, h.rules.joinMin], ["1h", 250, 60]);
  assert.deepEqual(h.rules.groups.map((g) => g.symbols), [["PERP_XAU_USDC", "PERP_XAG_USDC"], ["PERP_NAS100_USDC", "PERP_SPX500_USDC"]]);
  assert.deepEqual(SURGE_1H_RULES.groups, h.rules.groups);
  assert.equal(h.events.length, 1);
  assert.match(h.events[0].title, /^VOLUME SURGE · XA[GU]-PERP & XA[GU]-PERP — \+0\.6% · \d+(\.\d)?x normal 1h volume$/);
  assert.equal(h.events[0].id, "surge1h-metals-20261204-1300");
  assert.equal(h.report.total, 1);
  assert.deepEqual(Object.keys(h.lines), ["XAU", "XAG", "NAS100", "SPX500"]);
  assert.ok(h.lines.XAU.rvolLine > 1 && h.lines.XAU.diag.expected === 480);
  assert.equal(await handleSurgeShadow(["intel", "surge"], req("/intel/surge"), env), null);
  assert.equal(await handleSurgeShadow(["intel", "surge", "shadow"], new Request("https://og.nexustradinglabs.com/intel/surge/shadow", { method: "POST" }), env), null);
});

test("readBars15 / readBars60 read volume at their resolution and fail to an empty list, never a guess", async () => {
  const get = async (u) => { assert.match(u, /symbol=PERP_XAU_USDC&resolution=15&/); return { s: "ok", t: [1764856800], o: [1], h: [2], l: [0.5], c: [1.5], v: [42] }; };
  assert.deepEqual(await readBars15("XAU", 0, 1, { get }), [{ t: 1764856800000, o: 1, h: 2, l: 0.5, c: 1.5, v: 42 }]);
  const get60 = async (u) => { assert.match(u, /symbol=PERP_SPX500_USDC&resolution=60&/); return { s: "ok", t: [1764856800], o: [1], h: [2], l: [0.5], c: [1.5], v: [7] }; };
  assert.deepEqual(await readBars60("SPX500", 0, 1, { get: get60 }), [{ t: 1764856800000, o: 1, h: 2, l: 0.5, c: 1.5, v: 7 }]);
  assert.deepEqual(await readBars15("XAU", 0, 1, { get: async () => { throw new Error("429"); } }), []);
  assert.deepEqual(await readBars15("XAU", 0, 1, { get: async () => ({ s: "no_data" }) }), []);
});

test("SHADOW: KV only. No Wire row, no chip, no bell, no push, no Telegram reads the surge log during the shadow week", () => {
  const runner = readFileSync(new URL("./surgeWatch.mjs", import.meta.url), "utf8");
  assert.ok(!/import[^;]*(push|notif|telegram|wire|bell|signal-delivery)/i.test(runner), "the runner imports nothing that sends or shows");
  assert.ok(!/appendNotification|sendTelegram|notify\(/.test(runner));
  // Every file in lab-api and app/lib that names the surge log is the runner, its rules, the route wiring or a test.
  const allowed = new Set(["surgeWatch.mjs", "surgeWatch.test.mjs", "index.js", "volumeSurge.mjs", "volumeSurge.test.mjs"]);
  for (const dir of [new URL("./", import.meta.url), new URL("../../app/lib/", import.meta.url)]) {
    for (const f of readdirSync(dir)) {
      if (!/\.(mjs|js)$/.test(f) || allowed.has(f)) continue;
      const src = readFileSync(new URL(f, dir), "utf8");
      assert.ok(!/surgeWatch|volumeSurge|surge:state|VOLUME SURGE/.test(src), `${f} must not read the shadow log yet`);
    }
  }
  // Chip filtering: the Wire's chips and filters carry no surge kind yet (Markets / All get it when rows go on).
  const wire = readFileSync(new URL("../../app/lib/wire.mjs", import.meta.url), "utf8");
  assert.ok(!/SURGE/.test(wire), "no SURGE kind on the Wire during the shadow week");
  const idx = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const at = idx.indexOf("// Volume surges, SHADOW");
  const call = idx.slice(at, idx.indexOf("[surge] shadow run failed:", at)); // the whole surge block, both tracks
  assert.ok(call.length > 100 && /"15m", "1h"/.test(call), "both tracks run from the cron");
  assert.ok(!/appendNotification|telegram/i.test(call), "the cron call hands it no notifier");
});
