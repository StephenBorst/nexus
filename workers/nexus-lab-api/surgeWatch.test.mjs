// Volume surges, shadow runner + route (surgeWatch.mjs). Run: node --test workers/nexus-lab-api/surgeWatch.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  runSurgeWatch, handleSurgeShadow, readBars15, SURGE_STATE_KEY, SURGE_START_KEY, surgeLinesKey, SURGE_RULES, SURGE_REBUILDS_PER_RUN,
} from "./surgeWatch.mjs";
import { BAR_MS, slotOf, SURGE_COINS, surgeSymbol } from "../../app/lib/volumeSurge.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-04T14:00:00Z") + 60_000;
const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const req = (p) => new Request(`https://og.nexustradinglabs.com${p}`);
const fast = { gapMs: 0, sleep: async () => {} };

function tape(seed, { spikeAt = null } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const out = [];
  let c = 100;
  for (let t = Math.floor((NOW - 22 * DAY) / BAR_MS) * BAR_MS; t + BAR_MS <= NOW; t += BAR_MS) {
    const o = c; c = c * (1 + (rnd() - 0.5) * 0.002);
    let v = 100 * (slotOf(t) >= 54 && slotOf(t) < 80 ? 3 : 1) * (0.6 + rnd() * 0.8);
    if (t === spikeAt) { c = o * 1.006; v *= 8; }
    out.push({ t, o, h: Math.max(o, c) * 1.0002, l: Math.min(o, c) * 0.9998, c, v });
  }
  return out;
}
const SPIKE = Date.parse("2026-12-04T13:45:00Z");
const tapes = Object.fromEntries(SURGE_COINS.map((c, i) => [c, tape(11 + i, { spikeAt: c === "XAU" || c === "XAG" ? SPIKE : null })]));
function bars() {
  const calls = [];
  const getBars = async (coin, from, to) => { calls.push({ coin, from, to }); return tapes[coin].filter((b) => b.t >= from && b.t < to); };
  return { getBars, calls };
}
const listedAll = async () => new Set(SURGE_COINS.map(surgeSymbol));
/** Warm every market's baseline first (the runner builds at most 2 a run), as the live cron does over its first runs. */
async function warm(env, getBars, now = NOW) {
  for (let i = 0; i < Math.ceil(SURGE_COINS.length / SURGE_REBUILDS_PER_RUN); i++) {
    await runSurgeWatch(env, { now: now - (4 - i) * 60e3 - 20 * 60e3, listed: listedAll, getBars, mapOpts: fast });
  }
}

test("one run: metals fire together into one event; the 20-day lines are read once and kept 6h", async () => {
  const env = { LAB_STORE: kv() };
  const b = bars();
  const cold = await runSurgeWatch({ LAB_STORE: kv() }, { now: NOW, listed: listedAll, getBars: b.getBars, mapOpts: fast });
  assert.equal(b.calls.length, SURGE_REBUILDS_PER_RUN * 5 + SURGE_REBUILDS_PER_RUN, "a cold run builds 2 baselines (5 reads each), no burst");
  assert.equal(cold.hits <= 2, true);
  await warm(env, b.getBars);
  const start = Number(env.LAB_STORE.m.get(SURGE_START_KEY));
  const r = await runSurgeWatch(env, { now: NOW, listed: listedAll, getBars: b.getBars, mapOpts: fast,
    macro: async () => [{ kind: "MACRO", at: Date.parse("2026-12-04T13:30:00Z"), title: "Non-Farm Employment Change" }] });
  assert.deepEqual([r.checked, r.hits, r.created], [8, 2, 1]);
  const state = JSON.parse(env.LAB_STORE.m.get(SURGE_STATE_KEY));
  assert.equal(state.events.length, 1);
  assert.equal(state.events[0].id, "surge-metals-20261204-1345");
  assert.equal(state.events[0].macro, "within 30m of 08:30 ET macro release (Non-Farm Employment Change)");
  for (const c of SURGE_COINS) assert.ok(env.LAB_STORE.m.has(surgeLinesKey(c)));
  assert.ok(start < NOW, "the shadow week starts on the first run");
  // The next run, 5 minutes later: lines from KV (one recent read a market), the same bar = nothing new.
  const before = b.calls.length;
  const r2 = await runSurgeWatch(env, { now: NOW + 5 * 60e3, listed: listedAll, getBars: b.getBars, mapOpts: fast });
  assert.equal(b.calls.length - before, 8, "one read of recent bars per market");
  assert.deepEqual([r2.created, r2.updated], [0, 0]);
  assert.equal(Number(env.LAB_STORE.m.get(SURGE_START_KEY)), start, "the start never moves");
});

test("markets come from Orderly's live list: one it doesn't list is named and never read; an unread list = try all", async () => {
  const env = { LAB_STORE: kv() };
  const b = bars();
  const listed = async () => new Set(SURGE_COINS.filter((c) => c !== "NAS100").map(surgeSymbol));
  const r = await runSurgeWatch(env, { now: NOW, listed, getBars: b.getBars, mapOpts: fast });
  assert.deepEqual(r.missing, ["NAS100"]);
  assert.ok(!b.calls.some((c) => c.coin === "NAS100"));
  const r2 = await runSurgeWatch({ LAB_STORE: kv() }, { now: NOW, listed: async () => { throw new Error("down"); }, getBars: bars().getBars, mapOpts: fast });
  assert.deepEqual(r2.missing, []);
  assert.equal(r2.checked, 8);
  // A market whose bars don't load is named unread, never a quiet "no surge".
  const env3 = { LAB_STORE: kv() };
  await warm(env3, bars().getBars);
  const r3 = await runSurgeWatch(env3, { now: NOW, listed: listedAll, getBars: async (coin, f, t) => (coin === "XAG" ? [] : tapes[coin].filter((x) => x.t >= f && x.t < t)), mapOpts: fast });
  assert.deepEqual(r3.unread, ["XAG"]);
});

test("GET /intel/surge/shadow: the stored log read-only, in words, with the week's count and the rules", async () => {
  const env = { LAB_STORE: kv() };
  await warm(env, bars().getBars);
  await runSurgeWatch(env, { now: NOW, listed: listedAll, getBars: bars().getBars, mapOpts: fast });
  const res = await handleSurgeShadow(["intel", "surge", "shadow"], req("/intel/surge/shadow"), env, { now: NOW + 60e3 });
  const body = await res.json();
  assert.equal(body.mode, "shadow");
  assert.equal(body.line, "A measured surge, not a read.");
  assert.equal(body.events.length, 1);
  assert.match(body.events[0].title, /^VOLUME SURGE · XA[GU]-PERP & XA[GU]-PERP — \+0\.6% · \d+(\.\d)?x normal 15m volume$/);
  assert.deepEqual(body.report.days, [{ day: "2026-12-04", rows: 1 }]);
  assert.equal(body.report.weekDone, false);
  assert.deepEqual(body.rules.groups.map((g) => g.symbols), [["PERP_XAU_USDC", "PERP_XAG_USDC"], ["PERP_NVDA_USDC", "PERP_NAS100_USDC", "PERP_SPX500_USDC"], ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"]]);
  assert.equal(SURGE_RULES.rvolPct, 99);
  assert.ok(body.lines.XAU.rvolLine > 1);
  assert.equal(await handleSurgeShadow(["intel", "surge"], req("/intel/surge"), env), null);
  assert.equal(await handleSurgeShadow(["intel", "surge", "shadow"], new Request("https://og.nexustradinglabs.com/intel/surge/shadow", { method: "POST" }), env), null);
});

test("readBars15 reads volume and fails to an empty list, never a guess", async () => {
  const get = async (u) => { assert.match(u, /symbol=PERP_XAU_USDC&resolution=15&/); return { s: "ok", t: [1764856800], o: [1], h: [2], l: [0.5], c: [1.5], v: [42] }; };
  assert.deepEqual(await readBars15("XAU", 0, 1, { get }), [{ t: 1764856800000, o: 1, h: 2, l: 0.5, c: 1.5, v: 42 }]);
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
  const call = idx.slice(idx.indexOf("runSurgeWatch(env"), idx.indexOf("runSurgeWatch(env") + 600);
  assert.ok(!/appendNotification|telegram/i.test(call), "the cron call hands it no notifier");
});
