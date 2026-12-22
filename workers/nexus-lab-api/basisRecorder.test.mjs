import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runBasis, basisFromLists, coverageOf, handleBasisCoverage, basisKey, BASIS_STATE_KEY, BASIS_RUN_MINUTES, RUN_BUDGET_MS, WRITE_UNTIL_MS, ROW_CAP, LIST_TRIES } from "./basisRecorder.mjs";
import { fundingBasisSplitEvents, spotLeadBasisEvents } from "./explorerReads.mjs";
import { BASIS_GROUP_COINS, basisGroupContext, basisRelativeFadeEvents } from "./basisRelativeFade.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { FLOW_COINS } from "../../app/lib/recordedUniverse.mjs";
import { JOBS, alertJobs } from "./jobBeats.mjs";

const H = 3600_000, MIN = 60_000, HOUR = 499_000, at = (min, h = HOUR) => h * H + min * MIN;
const reply = (b) => ({ status: 200, headers: { get: () => null }, text: async () => JSON.stringify(b) });
const LIMITED = { code: "50011", msg: "Too Many Requests" };
const lists = (skip = []) => ({
  SPOT: { code: "0", data: FLOW_COINS.filter((c) => !skip.includes(c)).map((c) => ({ instId: `${c}-USDT`, last: "100" })) },
  SWAP: { code: "0", data: FLOW_COINS.map((c) => ({ instId: `${c}-USDT-SWAP`, last: "99.95" })) },
});

/** A fake OKX + KV on a virtual clock. `list(n)` / `one(coin, n)` say whether that try is answered. */
function world({ start = at(17), list = () => true, one = () => true, seed = {}, skip = [] } = {}) {
  const w = { clock: start, store: new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)])), calls: [], listN: 0, puts: [] };
  const L = lists(skip);
  w.env = { NEXUS_AGENT: { get: async (k) => w.store.get(k) ?? null, put: async (k, v) => { w.puts.push(k); w.store.set(k, v); } } };
  const fetchImpl = async (url) => {
    w.calls.push(url);
    const u = new URL(url), type = u.searchParams.get("instType"), id = u.searchParams.get("instId");
    if (type) return reply(list(Math.floor(w.listN++ / 2)) ? L[type] : LIMITED);
    return reply(one(id.split("-")[0]) ? { code: "0", data: [{ last: id.endsWith("-SWAP") ? "99.9" : "100" }] } : LIMITED);
  };
  w.opts = { fetchImpl, clock: () => w.clock, sleep: async (ms) => { w.clock += ms; }, random: () => 0.5 };
  w.rows = (c) => JSON.parse(w.store.get(basisKey(c)) || "[]");
  w.run = (t) => { if (t) w.clock = t; return runBasis(w.env, w.opts); };
  return w;
}

test("two calls record every coin, in the same row shape as before", async () => {
  const w = world();
  const r = await w.run();
  assert.deepEqual([w.calls.length, r.added, r.missing], [2, 17, []]);
  for (const c of FLOW_COINS) assert.deepEqual(w.rows(c), [{ t: at(17), basisPct: -0.05 }], c);
  const calls = w.calls.length;
  assert.equal((await w.run(at(21))).skipped, "hour complete");
  assert.equal(w.calls.length, calls, "a complete hour asks OKX for nothing more");
});

test("refused for the whole first run: the next run still gets the hour", async () => {
  let open = false;
  const w = world({ list: () => open, one: () => open });
  const a = await w.run(at(17));
  assert.deepEqual([a.added, a.missing.length, a.listTries], [0, 17, LIST_TRIES]);
  assert.match(a.errors[0], /50011 Too Many Requests/);
  assert.ok(w.clock < at(21) - MIN, "a run is over a minute before the next one starts");
  open = true;
  const b = await w.run(at(21));
  assert.deepEqual([b.added, b.missing], [17, []]);
  assert.equal(hourBucket(w.rows("BTC")[0].t), HOUR);
});

test("lists refused: the per-coin pairs fill in, and the next run asks only for the coins still missing", async () => {
  const w = world({ list: () => false, one: (c) => c !== "HYPE" });
  const a = await w.run(at(17));
  assert.deepEqual(a.missing, ["HYPE"]);
  w.calls.length = 0;
  await w.run(at(21));
  assert.ok(w.calls.filter((u) => u.includes("instId=")).every((u) => u.includes("HYPE")));
  assert.equal(w.rows("BTC").length, 1, "never a second row in the same hour");
});

test("never a second row in an hour, never a row after h + 28:30, and a row at :28 doesn't block the next :17", async () => {
  const w = world({ list: () => false, one: () => false });
  await w.run(at(28));
  assert.equal(w.rows("BTC").length, 0);
  assert.equal((await w.run(at(28.5))).skipped, "hour closing");
  const slow = world({ start: at(25) });
  const f = slow.opts.fetchImpl;
  slow.opts.fetchImpl = async (u) => { slow.clock = at(28.6); return f(u); };
  assert.equal((await slow.run()).added, 0, "an answer that lands too late is dropped, not written");
  const late = world({ seed: { [basisKey("BTC")]: [{ t: at(28), basisPct: -0.01 }] } });
  await late.run(at(17, HOUR + 1)); // 49 min later: the old 55-minute guard would have skipped it
  assert.deepEqual(late.rows("BTC").map((r) => hourBucket(r.t)), [HOUR, HOUR + 1]);
  assert.ok(BASIS_RUN_MINUTES.every((m, i, a) => !i || (m - a[i - 1]) * MIN - RUN_BUDGET_MS >= MIN) && WRITE_UNTIL_MS < 30 * MIN);
});

test("stored rows are only appended to; an unreadable series is left alone and named", async () => {
  const old = Array.from({ length: ROW_CAP }, (_, i) => ({ t: at(17, HOUR - ROW_CAP + i), basisPct: i / 1e4 }));
  const w = world({ seed: { [basisKey("BTC")]: old } });
  w.store.set(basisKey("ETH"), "{broken");
  const r = await w.run();
  assert.deepEqual(w.rows("BTC").slice(0, -1), old.slice(1));
  assert.deepEqual([r.unread, r.missing], [["ETH"], ["ETH"]]);
  assert.equal(w.store.get(basisKey("ETH")), "{broken", "a misread is never overwritten");
});

test("a coin absent from a list, or a bad price, is missing, never 0", () => {
  const L = lists(["ZRO"]);
  const b = basisFromLists(L.SPOT.data, [...L.SWAP.data, { instId: "ETH-USDT-SWAP", last: "" }], ["BTC", "ETH", "ZRO"]);
  assert.deepEqual(b, { BTC: -0.05, ETH: null, ZRO: null });
  assert.deepEqual(basisFromLists(null, undefined, ["BTC"]), { BTC: null });
});

test("coverage: ok while every coin has ≥ 22 of 24 hours; the third lost hour on one coin stops the stamp and alerts", async () => {
  const seedWith = (lost) => Object.fromEntries(FLOW_COINS.map((c) => [basisKey(c), Array.from({ length: 30 }, (_, i) => ({ t: at(17, HOUR - 30 + i), basisPct: -0.05 })).filter((_, i) => !(c === "SOL" && i >= 30 - lost))]));
  const good = await world({ seed: seedWith(2) }).run();
  assert.deepEqual([good.ok, good.low], [true, []]);
  const bad = await world({ seed: seedWith(3) }).run();
  assert.deepEqual([bad.ok, bad.low], [false, ["SOL"]]);
  const cov = coverageOf({ BTC: new Set([10, 9]), ETH: null }, 10);
  assert.deepEqual([cov.coins, cov.groupHours, cov.low], [{ BTC: 2, ETH: null }, 0, ["BTC", "ETH"]]);

  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /BASIS_RUN_MINUTES\.includes\(minute\)/);
  assert.match(src, /if \(r\.ok\) await stampJob\(env, "basis"\)/);
  assert.ok(JOBS.find((j) => j.id === "basis").alert);
  const now = 1e12, alert = (min) => alertJobs({ basis: now - min * MIN }, now).find((j) => j.id === "basis").late;
  assert.deepEqual([alert(60), alert(200)], [false, true]);
});

test("a skipped run still reports coverage, so a complete hour can't stamp over a bad day", async () => {
  const w = world();
  assert.equal((await w.run()).ok, false, "one hour of history isn't 22");
  assert.deepEqual(await w.run(at(21)), { ok: false, skipped: "hour complete" });
});

// The reads' settled grades: a run adds one row to the newest hour, so every event before that hour must stay as it was.
test("no drift: hours recorded late in their bucket leave every earlier event of all three basis reads unchanged", () => {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const N = 1100, h0 = HOUR - N;
  const sets = BASIS_GROUP_COINS.map((coin) => ({ coin, cvdHist: [], smHist: [], candleHist: [], liqHist: [],
    oiHist: Array.from({ length: N }, (_, i) => ({ t: at(5, h0 + i), price: 100 + rnd(), oi: 1000, funding: (rnd() - 0.5) / 1e3 })),
    basisHist: Array.from({ length: N }, (_, i) => ({ t: at([17, 21, 25, 28.4][Math.floor(rnd() * 4)], h0 + i), basisPct: Math.round((rnd() - 0.6) * 200) / 1000 })) }));
  const reads = { funding_basis_split: fundingBasisSplitEvents, spot_lead_basis: spotLeadBasisEvents, basis_relative_fade: basisRelativeFadeEvents };
  const events = (ss, fn) => { const g = basisGroupContext(ss); return ss.flatMap((cs) => fn(cs, null, g).map((e) => ({ ...e, coin: cs.coin }))); };
  for (const [name, fn] of Object.entries(reads)) {
    const full = events(sets, fn);
    assert.ok(full.length > 10, `${name} must fire on the tape`);
    for (const cut of [700, 850, 1000, 1099]) {
      const upTo = sets.map((x) => ({ ...x, oiHist: x.oiHist.slice(0, cut), basisHist: x.basisHist.slice(0, cut) }));
      assert.deepEqual(events(upTo, fn), full.filter((e) => hourBucket(e.t) < h0 + cut), `${name} at ${cut}`);
    }
  }
});

test("GET /intel/basis-coverage: the last run's counts; none yet says so; unread is a 503", async () => {
  const w = world(), req = new Request("https://og.nexustradinglabs.com/intel/basis-coverage"), parts = ["intel", "basis-coverage"];
  assert.equal((await (await handleBasisCoverage(parts, req, w.env)).json()).at, null);
  await w.run();
  const b = await (await handleBasisCoverage(parts, req, w.env)).json();
  assert.deepEqual([b.hour, b.missingThisHour, b.coins.BTC, b.groupHours], [new Date(HOUR * H).toISOString(), [], 1, 1]);
  w.store.set(BASIS_STATE_KEY, "{nope");
  assert.equal((await handleBasisCoverage(parts, req, w.env)).status, 503);
  assert.equal(await handleBasisCoverage(["intel", "other"], req, w.env), null);
});
