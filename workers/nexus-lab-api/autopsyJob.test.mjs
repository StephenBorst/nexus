// The autopsy job (autopsyJob.mjs, rules docs/research/autopsy-rules.md). Run: node --test workers/nexus-lab-api/autopsyJob.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  runAutopsies, handleAutopsy, contextFor, rowForExcursion, fundingAtEntry,
  AUTOPSY_KEY, AUTOPSY_WAIT_KEY, CANDIDATES_KEY, AUTOPSY_RETRY_MS, AUTOPSY_RUN_MINUTE,
} from "./autopsyJob.mjs";
import { fundingByHour } from "../../app/lib/funding.mjs";
import { WEEKLY_RUN_MINUTE } from "./weeklyScorecard.mjs";
import { SCOREBOARD_REBUILD_MINUTE } from "./scoreboardCache.mjs";

const H = 3600000, DAY = 86400000;
const NOW = Date.UTC(2026, 11, 12, 15, 51);
const SC = "axisbt:test:min20";

function kv(init = {}, { failGet = () => false, failList = false } = {}) {
  const m = new Map(Object.entries(init));
  let puts = 0;
  return {
    m, puts: () => puts,
    get: async (k) => { if (failGet(k)) throw new Error("kv down"); return m.get(k) ?? null; },
    put: async (k, v) => { puts++; m.set(k, v); },
    list: async ({ prefix }) => { if (failList) throw new Error("kv down"); return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
  };
}
const noLock = (_k, fn) => fn();

// 30 judged trades: 15 entered at 14:00 UTC (+150 bps), 15 at 03:00 UTC (−150 bps), all ETH longs. Only the time-of-day
// check can qualify without a BTC tape, so the expected candidate is exact. A synthetic run, never a real one.
function verdict(over = {}) {
  const trades = Array.from({ length: 30 }, (_, i) => {
    const us = i % 2 === 0;
    const o = Date.UTC(2026, 10, 20) + i * DAY + (us ? 14 : 3) * H;
    const net = us ? 150 : -150;
    return { n: i + 1, symbol: "PERP_ETH_USDC", side: "LONG", reason: us ? "TP" : "SL", openedAt: new Date(o).toISOString(),
      closedAt: new Date(o + 10 * H).toISOString(), paper: { entry: 100, exit: us ? 102.4 : 98.4 }, r: us ? 1.5 : -1,
      moveBps: net + 5, feesBps: 5, fundingBps: 0, netBps: net, exactNetBps: net };
  });
  return { axis: "made_up_read", verdict: "FAIL", final: true, trades, meanNetBps: 0, ...over };
}
const board = { axes: [{ name: "made_up_read", label: "Made Up Read" }] };
function env({ judge = verdict(), labFail, agentFail, agent = {} } = {}) {
  return {
    LAB_STORE: kv({ "pjudge:made_up_read": JSON.stringify(judge), [SC]: JSON.stringify(board) }, { failGet: labFail }),
    NEXUS_AGENT: kv(agent, { failGet: agentFail }),
  };
}
const run = (e, o = {}) => runAutopsies(e, { now: NOW, scorecardKey: SC, signature: "signed", lock: noLock, ...o });

test("unsigned page = nothing read, nothing written", async () => {
  const e = env();
  assert.deepEqual(await runAutopsies(e, { now: NOW, scorecardKey: SC, lock: noLock, signature: "pending" }), { skipped: "unsigned" });
  assert.equal(e.LAB_STORE.puts(), 0);
  assert.equal(e.NEXUS_AGENT.puts(), 0);
});

test("a FAIL gets its autopsy once, with its public name, context and candidates", async () => {
  const e = env();
  const r1 = await run(e);
  assert.deepEqual(r1.recorded, ["made_up_read"]);
  const a = JSON.parse(e.LAB_STORE.m.get(AUTOPSY_KEY("made_up_read")));
  assert.equal(a.name, "Made Up Read", "the board's public name, never the id");
  assert.match(a.sha256, /^[0-9a-f]{64}$/);
  assert.equal(a.candidates.length, 1);
  assert.equal(a.candidates[0].name, "Made Up Read, only entered in US hours (13:00–20:59 UTC)");
  assert.equal(a.candidates[0].startsAt, "2026-12-13T00:00:00.000Z");
  assert.deepEqual(a.context.unread, ["BTC's hourly tape", "ETH funding series", "ETH hourly tape"], "empty series are named, never guessed");
  const list = JSON.parse(e.LAB_STORE.m.get(CANDIDATES_KEY));
  assert.deepEqual(list.map((c) => c.id), ["made_up_read:session:us"]);
  assert.equal(list[0].parentName, "Made Up Read");

  const puts = e.LAB_STORE.puts();
  const r2 = await run(e, { now: NOW + 3 * H });
  assert.deepEqual(r2.recorded, []);
  assert.equal(e.LAB_STORE.puts(), puts, "written once, never rewritten, candidates not doubled");
  assert.equal(JSON.parse(e.LAB_STORE.m.get(AUTOPSY_KEY("made_up_read"))).recordedAt, a.recordedAt);
});

test("a candidate list write lost after the autopsy is repaired on the next run", async () => {
  const e = env();
  await run(e);
  e.LAB_STORE.m.delete(CANDIDATES_KEY);
  const r = await run(e, { now: NOW + H });
  assert.equal(r.synced, 1);
  assert.equal(JSON.parse(e.LAB_STORE.m.get(CANDIDATES_KEY)).length, 1);
});

test("only a final PASS / FAIL gets one", async () => {
  for (const v of ["RESET", "PENDING", "HELD"]) {
    const e = env({ judge: verdict({ verdict: v }) });
    assert.deepEqual((await run(e)).recorded, []);
    assert.equal(e.LAB_STORE.m.has(AUTOPSY_KEY("made_up_read")), false);
  }
  assert.deepEqual((await run(env({ judge: verdict({ verdict: "PASS" }) }))).recorded, ["made_up_read"]);
});

test("a failed series read waits up to 6 hours, then records with that source named", async () => {
  const e = env({ agentFail: (k) => k === "candle:hist:PERP_ETH_USDC" });
  const r1 = await run(e);
  assert.deepEqual(r1.waiting, ["made_up_read"]);
  assert.equal(e.LAB_STORE.m.has(AUTOPSY_KEY("made_up_read")), false);
  assert.equal(JSON.parse(e.LAB_STORE.m.get(AUTOPSY_WAIT_KEY("made_up_read"))).since, NOW);
  assert.deepEqual((await run(e, { now: NOW + AUTOPSY_RETRY_MS - 1 })).waiting, ["made_up_read"], "the clock is the first failure's");
  const r3 = await run(e, { now: NOW + AUTOPSY_RETRY_MS });
  assert.deepEqual(r3.recorded, ["made_up_read"]);
  const a = JSON.parse(e.LAB_STORE.m.get(AUTOPSY_KEY("made_up_read")));
  assert.deepEqual(a.context.failedReads, ["candle:hist:PERP_ETH_USDC"]);
  assert.ok(a.context.unread.includes("ETH hourly tape"));
});

test("a verdict, record or list that can't be read writes nothing", async () => {
  for (const bad of ["pjudge:made_up_read", AUTOPSY_KEY("made_up_read"), CANDIDATES_KEY]) {
    const e = env({ labFail: (k) => k === bad });
    const r = await run(e);
    assert.equal(e.LAB_STORE.m.has(CANDIDATES_KEY), false, bad);
    if (bad !== CANDIDATES_KEY) assert.equal(e.LAB_STORE.m.has(AUTOPSY_KEY("made_up_read")), false, bad);
    assert.ok(r.skipped.length >= 1, bad);
  }
  const e = env();
  e.LAB_STORE.list = async () => { throw new Error("down"); };
  assert.deepEqual(await run(e), { skipped: "verdicts_unread" });
});

test("context: BTC's regime at entry, funding carried ≤ 8h, excursion from the trade's own risk", () => {
  // 45 days of a steadily rising BTC tape, a gentle wave so true ranges differ
  const btc = Array.from({ length: 45 * 24 }, (_, i) => {
    const c = 50_000 + i * 10 + Math.sin(i / 7) * 80;
    return { t: Date.UTC(2026, 9, 10) + i * H, o: c - 5, h: c + 40 + (i % 9), l: c - 40 - (i % 5), c };
  });
  const t = { n: 1, symbol: "PERP_ETH_USDC", side: "LONG", reason: "SL", openedAt: new Date(Date.UTC(2026, 10, 20, 14)).toISOString(),
    closedAt: new Date(Date.UTC(2026, 10, 20, 20)).toISOString(), paper: { entry: 100, exit: 98 }, r: -1 };
  const eth = Array.from({ length: 10 }, (_, i) => ({ t: Date.UTC(2026, 10, 20, 15 + i), h: 101, l: 99.5, c: 100 }));
  const oi = [{ t: Date.UTC(2026, 10, 20, 9), funding: 0.0002 }];
  const { ctx, unread } = contextFor([t], { btc, oi: { ETH: oi }, candles: { ETH: eth } });
  assert.deepEqual(unread, []);
  assert.equal(ctx[1].trend, "UP");
  assert.ok(Number.isFinite(ctx[1].volPct));
  assert.equal(ctx[1].fundingRate, 0.0002, "the 09:00 row carries to a 14:00 entry (5h ≤ 8h)");
  assert.equal(ctx[1].mfeR, 0.5, "high 101 on a 2% stop from 100 = +0.5R");
  assert.equal(fundingAtEntry(fundingByHour(oi), Date.UTC(2026, 10, 20, 18)), null, "9h after the last row = unread");
});

test("rowForExcursion: risk = the move ÷ R; no usable R = no risk", () => {
  const base = { side: "SHORT", reason: "TP", openedAt: "x", closedAt: "y", paper: { entry: 100, exit: 97 }, r: 1.5 };
  const row = rowForExcursion(base);
  assert.ok(Math.abs(row.sl_percent - 2) < 1e-9, "a 3% move at +1.5R = a 2% stop");
  assert.ok(Math.abs(row.tp_percent - 3) < 1e-9);
  assert.equal(rowForExcursion({ ...base, r: 0 }), null);
  assert.equal(rowForExcursion({ ...base, r: null }), null);
  assert.equal(rowForExcursion({ ...base, paper: { entry: 0, exit: 97 } }), null);
});

test("routes: the autopsy, the candidates, a bad name, an unread store", async () => {
  const e = env();
  const get = (p) => handleAutopsy(p.split("/").filter(Boolean), new Request(`https://x/${p}`), e);
  assert.equal((await get("autopsy/made_up_read")).status, 404);
  await run(e);
  const a = await (await get("autopsy/made_up_read")).json();
  assert.equal(a.autopsy.name, "Made Up Read");
  assert.equal(a.signature, "signed");
  const c = await (await get("shadow/candidates")).json();
  assert.equal(c.candidates.length, 1);
  assert.equal(c.line, "Counted forward only. Not live, not traded, not graded.");
  assert.equal((await get("autopsy/Bad-Name!")).status, 400);
  assert.equal(await handleAutopsy(["autopsy"], new Request("https://x/autopsy"), e), null);
  const down = env({ labFail: () => true });
  assert.equal((await handleAutopsy(["shadow", "candidates"], new Request("https://x/shadow/candidates"), down)).status, 503);
  assert.equal((await handleAutopsy(["autopsy", "x"], new Request("https://x/autopsy/x", { method: "POST" }), e)).status, 405);
});

test("its minute is its own, and index.js runs it there and serves its routes", () => {
  // read from source: importing readHouseCaller.mjs pulls the sealed-read signer's packages into this test
  const house = readFileSync(new URL("./readHouseCaller.mjs", import.meta.url), "utf8").match(/READ_HOUSE_RUN_MINUTES = Object\.freeze\(\[([\d, ]+)\]\)/);
  assert.ok(house, "the read-house minutes are still declared where this test reads them");
  const taken = [41, 47, 49, SCOREBOARD_REBUILD_MINUTE, WEEKLY_RUN_MINUTE, ...house[1].split(",").map(Number)];
  assert.ok(!taken.includes(AUTOPSY_RUN_MINUTE));
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /if \(minute === AUTOPSY_RUN_MINUTE\) \{/);
  assert.match(src, /await handleAutopsy\(parts, request, env\)/);
});
