// The shadow counter (shadowCount.mjs, rules docs/research/autopsy-rules.md §4). Run: node --test workers/nexus-lab-api/shadowCount.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  countCandidate, shadowBlock, readShadowInputs, freezeClosed, shadowText, SHADOW_FINAL_KEY, CONTRACT_LINE,
} from "./shadowCount.mjs";
import { CANDIDATES_KEY } from "./autopsyJob.mjs";
import { AUTOPSY_RULES, SHADOW_LINE } from "../../app/lib/autopsy.mjs";
import { runScorecard } from "./axisbt.mjs";

const H = 3600000, DAY = 86400000;
const START = Date.UTC(2026, 11, 13); // a candidate whose autopsy was recorded Dec 12 → counts from Dec 13 00:00 UTC
const cand = (over = {}) => ({
  id: "made_up_read:side:long", parent: "made_up_read", parentName: "Made Up Read", split: "side", keep: "long",
  name: "Made Up Read, only longs", startsAt: new Date(START).toISOString(),
  closesBy: new Date(START + 120 * DAY).toISOString(), keptEventsMax: 60, ...over,
});
// A random pool on ETH: every hour from Dec 1 to May 1, longs earn −0.1R, shorts +0.1R. Synthetic, never a real tape.
function pools() {
  const hs = [], L = [], S = [];
  for (let h = Date.UTC(2026, 11, 1) / H; h < Date.UTC(2027, 4, 1) / H; h++) { hs.push(h); L.push(-0.1); S.push(0.1); }
  return new Map([["ETH", { LONG: { hs, rs: L }, SHORT: { hs: [...hs], rs: S } }]]);
}
const ev = (t, side = "LONG", r = 0.5, coin = "ETH") => ({ t, coin, side, r });
const noCtx = () => null;
const NOW = START + 30 * DAY;

test("§4.1 cutoff: an event one millisecond before the start never counts; one at the start does", () => {
  const c = countCandidate(cand(), [ev(START - 1), ev(START - 5 * DAY), ev(START), ev(START + H, "SHORT")], noCtx, pools(), { now: NOW });
  assert.equal(c.status, "counting");
  assert.equal(c.kept.events, 1);
  assert.equal(c.removed.events, 1);
  assert.equal(c.startsAt, new Date(START).toISOString());
});

test("§4.1 before the start: waiting, nothing counted, even with events in hand", () => {
  const c = countCandidate(cand(), [ev(START - H), ev(START + H)], noCtx, pools(), { now: START - 1 });
  assert.equal(c.status, "waiting");
  assert.equal(c.kept.events + c.removed.events, 0);
  assert.equal(c.statusLine, "Counts from Dec 13.");
});

test("§4.1 the start is the next 00:00 UTC after the autopsy, from the candidate as the autopsy wrote it", () => {
  // autopsy.mjs writes startsAt; the counter reads only that, never the autopsy time
  const c = countCandidate(cand({ startsAt: "2026-12-13T00:00:00.000Z" }), [ev(Date.UTC(2026, 11, 12, 23, 59))], noCtx, pools(), { now: NOW });
  assert.equal(c.kept.events, 0);
});

test("§4.4 closes at the 60th kept event: later events (both groups) don't count; settled = closed + final", () => {
  const evs = [];
  for (let i = 0; i < 70; i++) evs.push(ev(START + i * 6 * H, "LONG", i % 2 ? 1.5 : -1));
  for (let i = 0; i < 40; i++) evs.push(ev(START + 3 * H + i * 12 * H, "SHORT", -1));
  const c = countCandidate(cand(), evs, noCtx, pools(), { now: START + 100 * DAY });
  const close = START + 59 * 6 * H;
  assert.equal(c.kept.events, 60);
  assert.equal(c.closedAt, new Date(close).toISOString());
  assert.equal(c.removed.events, evs.filter((e) => e.side === "SHORT" && e.t <= close).length);
  assert.equal(c.status, "closed");
  assert.equal(c.statusLine, "Closed Dec 27 · final.");
  assert.equal(c.kept.avgR, 0.25);
});

test("§4.4 closed at 60 but an event still inside its 168h = closing, not final (and not frozen)", async () => {
  const evs = Array.from({ length: 60 }, (_, i) => ev(START + i * 6 * H, "LONG", i === 59 ? null : 1));
  const c = countCandidate(cand(), evs, noCtx, pools(), { now: START + 20 * DAY });
  assert.equal(c.status, "closing");
  assert.equal(c.kept.pending, 1);
  assert.match(c.statusLine, /1 event still open; final once it finishes\.$/);
  const env = { LAB_STORE: kv() };
  assert.deepEqual(await freezeClosed(env, { candidates: [{ ...c, stored: false }] }, { lock: noLock }), []);
  assert.equal(env.LAB_STORE.puts(), 0);
});

test("§4.4 closes 120 days after the start when 60 kept never came: an event at the limit doesn't count", () => {
  const limit = START + 120 * DAY;
  const evs = [ev(START + DAY), ev(limit - 1), ev(limit), ev(limit + DAY)];
  const open = countCandidate(cand(), evs, noCtx, pools(), { now: limit - 1 });
  assert.equal(open.status, "counting");
  const c = countCandidate(cand(), evs, noCtx, pools(), { now: limit + 2 * DAY });
  assert.equal(c.status, "closed");
  assert.equal(c.closedAt, new Date(limit).toISOString());
  assert.equal(c.kept.events, 2);
});

test("§4.2 the same check: context unread = neither group, counted as unread", () => {
  const c2 = cand({ id: "x:btc_trend:with", split: "btc_trend", keep: "with" });
  const ctx = (e) => (e.t === START + 2 * H ? null : { trend: e.t === START + H ? "DOWN" : "UP" });
  const c = countCandidate(c2, [ev(START), ev(START + H), ev(START + 2 * H)], ctx, pools(), { now: NOW });
  assert.equal(c.kept.events, 1);      // LONG with UP
  assert.equal(c.removed.events, 1);   // LONG against DOWN
  assert.equal(c.unread, 1);
  assert.equal(c.unreadLine, "1 event left out: the market data to sort it couldn’t be read.");
});

test("§4.3 events, average R and the random comparison side by side; too few = said, never a number", () => {
  const evs = [...Array.from({ length: 6 }, (_, i) => ev(START + i * DAY, "LONG", 0.5)), ev(START + 7 * DAY, "SHORT", -1)];
  const c = countCandidate(cand(), evs, noCtx, pools(), { now: NOW });
  assert.equal(c.kept.avgR, 0.5);
  assert.equal(c.kept.beatPct, 100);   // +0.5R vs random longs at −0.1R
  assert.equal(c.removed.beatPct, null);
  assert.equal(c.keptLine, "Side · longs: 6 events, average +0.50R, 6 separate bets, too few to compare with random");
  assert.equal(c.removedLine, "Side · shorts: 1 event, average −1.00R, 1 separate bet, too few to compare with random");
  const long = countCandidate(cand(), Array.from({ length: 40 }, (_, i) => ev(START + i * DAY, "LONG", 0.5)), noCtx, pools(), { now: START + 60 * DAY });
  assert.deepEqual(long.kept.bets, { days: 40, pct: 100 });
  assert.match(long.keptLine, /beat 100% of random tries over 40 separate bets$/);
});

test("no verdict words, no code names, the shadow line and the contract on every count", () => {
  const evs = Array.from({ length: 20 }, (_, i) => ev(START + i * DAY, i % 3 ? "LONG" : "SHORT", i % 2 ? 1.5 : -1));
  for (const now of [START - 1, NOW, START + 200 * DAY]) {
    const c = countCandidate(cand(), evs, noCtx, pools(), { now });
    const text = shadowText(c).join(" ");
    assert.doesNotMatch(text, /\b(edge|proven|prove|better|worse|winner|loser|outperform|underperform|works|profitable|signal|buy|sell|should)\b/i);
    assert.doesNotMatch(text, /\b[a-z]+_[a-z_]+\b/, "no snake_case in shown text");
    assert.equal(c.line, SHADOW_LINE);
    assert.equal(c.contract, CONTRACT_LINE);
  }
});

test("a malformed candidate is named, never counted", () => {
  for (const bad of [cand({ split: "nope" }), cand({ keep: "nope" }), cand({ startsAt: "never" })]) {
    assert.equal(countCandidate(bad, [ev(START + H)], noCtx, pools(), { now: NOW }).error, "bad_candidate");
  }
});

// ── the store paths ──────────────────────────────────────────────────────────────────────────────────────────────────
function kv(init = {}, { failGet = () => false, failPut = false } = {}) {
  const m = new Map(Object.entries(init));
  let puts = 0;
  return {
    m, puts: () => puts,
    get: async (k) => { if (failGet(k)) throw new Error("kv down"); return m.get(k) ?? null; },
    put: async (k, v) => { if (failPut) throw new Error("kv down"); puts++; m.set(k, v); },
  };
}
const noLock = (_k, fn) => fn();
const listed = (c = [cand()]) => ({ [CANDIDATES_KEY]: JSON.stringify(c) });

test("store: no list yet = no candidates; a list that can't be read = named unread, never empty", async () => {
  assert.deepEqual((await readShadowInputs({ LAB_STORE: kv() })).candidates, []);
  const down = await readShadowInputs({ LAB_STORE: kv(listed(), { failGet: (k) => k === CANDIDATES_KEY }) });
  assert.equal(down.error, "candidates_unread");
  const corrupt = await readShadowInputs({ LAB_STORE: kv({ [CANDIDATES_KEY]: "{not json" }) });
  assert.equal(corrupt.error, "candidates_unread");
  const block = shadowBlock(down, { mainSets: [], pools: pools(), now: NOW });
  assert.equal(block.error, "candidates_unread");
  assert.equal(block.candidates, null);
});

test("store: a frozen record that can't be read = that candidate unread, never recounted", async () => {
  const two = [cand(), cand({ id: "other:side:short", keep: "short" })];
  const env = { LAB_STORE: kv(listed(two), { failGet: (k) => k === SHADOW_FINAL_KEY("made_up_read:side:long") }) };
  const input = await readShadowInputs(env);
  const block = shadowBlock(input, { mainSets: [], pools: pools(), now: NOW });
  assert.equal(block.candidates[0].error, "final_unread");
  assert.equal(block.candidates[0].kept, undefined);
  assert.equal(block.candidates[1].error, "parent_not_on_scoreboard"); // made_up_read has no generator
});

test("store: a frozen record is served as stored, whatever the series say now", async () => {
  const frozen = { id: "made_up_read:side:long", status: "closed", kept: { events: 60, avgR: 0.31 }, frozenAt: "2027-02-01T00:00:00.000Z" };
  const env = { LAB_STORE: kv({ ...listed(), [SHADOW_FINAL_KEY(frozen.id)]: JSON.stringify(frozen) }) };
  const block = shadowBlock(await readShadowInputs(env), { mainSets: [], pools: pools(), now: NOW });
  assert.deepEqual(block.candidates[0], { ...frozen, stored: true });
});

test("freeze: written once, never rewritten; counting / closing / errored candidates are not frozen", async () => {
  const evs = Array.from({ length: 60 }, (_, i) => ev(START + i * 6 * H, "LONG", 1));
  const closed = { ...countCandidate(cand(), evs, noCtx, pools(), { now: START + 40 * DAY }), stored: false };
  const counting = { ...countCandidate(cand({ id: "b" }), evs.slice(0, 5), noCtx, pools(), { now: NOW }), stored: false };
  const env = { LAB_STORE: kv() };
  const at = START + 40 * DAY;
  assert.deepEqual(await freezeClosed(env, { candidates: [closed, counting, { id: "c", error: "final_unread" }] }, { lock: noLock, now: at }), [closed.id]);
  const rec = JSON.parse(env.LAB_STORE.m.get(SHADOW_FINAL_KEY(closed.id)));
  assert.equal(rec.kept.events, 60);
  assert.equal(rec.stored, undefined);
  assert.equal(rec.frozenAt, new Date(at).toISOString());
  // a later build with different numbers never rewrites it
  const again = { ...closed, kept: { ...closed.kept, avgR: -9 }, stored: false };
  assert.deepEqual(await freezeClosed(env, { candidates: [again] }, { lock: noLock, now: at + DAY }), []);
  assert.equal(JSON.parse(env.LAB_STORE.m.get(SHADOW_FINAL_KEY(closed.id))).kept.avgR, closed.kept.avgR);
  assert.equal(env.LAB_STORE.puts(), 1);
});

test("freeze: a store or lock that fails = nothing frozen, no throw, retried at the next build", async () => {
  const evs = Array.from({ length: 60 }, (_, i) => ev(START + i * 6 * H, "LONG", 1));
  const closed = { ...countCandidate(cand(), evs, noCtx, pools(), { now: START + 40 * DAY }), stored: false };
  assert.deepEqual(await freezeClosed({ LAB_STORE: kv({}, { failPut: true }) }, { candidates: [{ ...closed }] }, { lock: noLock }), []);
  assert.deepEqual(await freezeClosed({ LAB_STORE: kv({}, { failGet: () => true }) }, { candidates: [{ ...closed }] }, { lock: noLock }), []);
  const busy = async () => { throw new Error("lock busy"); };
  assert.deepEqual(await freezeClosed({ LAB_STORE: kv() }, { candidates: [{ ...closed }] }, { lock: busy }), []);
});

// ── wiring ───────────────────────────────────────────────────────────────────────────────────────────────────────────
test("a real scoreboard read with no events yet counts from zero; BTC context named unread when absent", () => {
  const block = shadowBlock({ candidates: [cand({ parent: "level_reclaim", id: "level_reclaim:side:long" })], finals: new Map() }, { mainSets: [], pools: pools(), now: NOW });
  assert.equal(block.btcContext, "unread");
  assert.equal(block.candidates[0].status, "counting");
  assert.equal(block.candidates[0].kept.events, 0);
  assert.deepEqual(block.rules, { ...AUTOPSY_RULES.shadow });
});

test("runScorecard hands its random pools to onPools and serves the same payload", () => {
  let got = null;
  const a = runScorecard([], { horizons: [4], minSamples: 20 });
  const b = runScorecard([], { horizons: [4], minSamples: 20, onPools: (p) => { got = p; } });
  assert.ok(got instanceof Map);
  assert.deepEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
});

test("the scoreboard build serves `shadow` from the scorecard's own pools, on the main coins, under a new cache key", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const v = Number(src.match(/axisbtCacheKey = \(min\) => `axisbt:v(\d+):min\$\{min\}`/)?.[1]);
  assert.ok(v >= 35, "the shadow block came with v35; a later payload change bumps it further");
  assert.match(src, /onPools: \(p, of\) => \{ randomPools = p; poolsOf = of; \}/);
  assert.match(src, /shadowBlock\(await readShadowInputs\(env\), \{ mainSets: studyMain, pools: randomPools, poolsOf \}\)/);
  assert.match(src, /stressStudy,\n\s+trendGate,\n\s+shadow,/);
});

test("brain and exec never import the shadow counter; it trades and stages nothing", () => {
  for (const d of ["../nexus-agent-brain/", "../nexus-agent-exec/"]) {
    const dir = new URL(d, import.meta.url);
    for (const f of readdirSync(dir).filter((x) => /\.m?js$/.test(x))) {
      assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), /shadowCount/, `${d}${f}`);
    }
  }
  const src = readFileSync(new URL("./shadowCount.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /agent:(state|config|key|signal)|pipeline-stages|paperWallet|promotionLock/);
});
