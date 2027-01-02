// The owner alerts end to end on a stand-in store (2027-01): the alert job's own heartbeat, the three feeds strategies trade
// on, lost liquidation hours, the 3h repeat, and the state the old code left behind. No network.
// Run: node --test workers/nexus-lab-api/alertJobs.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { DIGEST_STATE_KEY, REPEAT_MS, alertsFor, digestState, digestText, jobAlerts } from "../../app/lib/opsDigest.mjs";
import { PAPER_CLAIMS_KEY } from "../../app/lib/paperClaim.mjs";
import { FLOW_COINS } from "../../app/lib/recordedUniverse.mjs";
import { REALERT_MS } from "../nexus-ledger-anchor/monitor.mjs";
import { BEAT_PREFIX, JOBS, mostFresh } from "./jobBeats.mjs";
import { snapshotFlow } from "./flow.mjs";
import { snapshotLiquidations } from "./liquidations.mjs";
import { DEPTH_H, LIQ_STATE_KEY, liqGaps, newestTaken } from "./okxLiq.mjs";
import { runOpsDigest } from "./opsDigest.mjs";
import { warmBoard } from "./routes-smart.mjs";

const MIN = 60_000, H = 60 * MIN;
const T0 = Date.UTC(2027, 0, 5, 0, 49);   // well before the 15:00 digest, so only alerts are sent
const KEY = "axisbt:test";
const LR = "0x95e26e980e300c34360933b849457f42c6bd7622";
const FEEDS = ["smart", "liq", "cvd"];

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])), bad = new Set(), noPut = new Set();
  return { m, bad, noPut,
    async get(k) { if (bad.has(k)) throw new Error("kv down"); return m.get(k) ?? null; },
    async put(k, v) { if (noPut.has(k) || noPut.has("*")) throw new Error("kv refused"); m.set(k, String(v)); },
    async delete(k) { m.delete(k); }, async list() { return { keys: [], list_complete: true }; } };
}
const board = { asOf: "2027-01-04T23:53:00Z", pipeline: { reads: [{ axis: "level_reclaim", status: "running", live: false }] } };
const envOf = (beats = {}, state) => ({
  TELEGRAM_TOKEN: "t", OPS_TELEGRAM_CHAT_ID: "42",
  LAB_STORE: kv({ [KEY]: board, ...(state ? { [DIGEST_STATE_KEY]: state } : {}) }),
  NEXUS_AGENT: kv({ ...Object.fromEntries(Object.entries(beats).map(([id, t]) => [BEAT_PREFIX + id, String(t)])),
    [`agent:state:${LR}`]: { started_at: T0 - 5 * 24 * H, paper_trades: [], current_position: null },
    [`agent:config:${LR}`]: { mode: "PAPER", signalMode: "LEVEL_RECLAIM", exitContract: "R_CONTRACT", symbols: ["PERP_XRP_USDC"] } }),
});
const quietly = async (fn) => { const e = console.error, l = console.log; console.error = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.log = l; } };
/** One hourly run. Returns the lines it alerted, without the header. */
async function hour(env, at, { ok = true } = {}) {
  const sent = [];
  const fetchImpl = async (_u, init) => { sent.push(JSON.parse(init.body).text); return new Response(JSON.stringify({ ok })); };
  const r = await quietly(() => runOpsDigest(env, { scorecardKey: KEY, nowMs: () => at, fetchImpl, eventsFor: async () => [], revenue: async () => ({ groups: [] }), unreadFor: async () => ({ rows: [], failed: [], watched: [] }) }));
  return { r, sent, lines: sent.flatMap((t) => t.split("\n").filter((x) => x.startsWith("· "))) };
}
const saved = (env) => JSON.parse(env.LAB_STORE.m.get(DIGEST_STATE_KEY));
const beat = (env, id) => Number(env.NEXUS_AGENT.m.get(BEAT_PREFIX + id)) || null;
/** A state as a healthy last run left it. */
const calm = (over = {}) => ({ at: T0 - H, statuses: { level_reclaim: "Running" }, parity: {}, pending: [], quietEngines: [], lateJobs: {}, unreadMarkets: {}, liq: { lost: {}, lostAt: null, risk: {} }, ...over });

// ── 1. The alert job's own heartbeat ─────────────────────────────────────────────────────────────
test("the alert job stamps itself last, and only when nothing is still owed to the owner", async () => {
  const env = envOf({}, calm());
  await hour(env, T0);
  assert.equal(beat(env, "digest"), T0);
  env.NEXUS_AGENT.m.set(`${BEAT_PREFIX}smart`, String(T0 - 5 * H));
  await hour(env, T0 + H, { ok: false });
  assert.equal(beat(env, "digest"), T0, "Telegram refused the alert: not finished");
  await hour(env, T0 + 2 * H);
  assert.equal(beat(env, "digest"), T0 + 2 * H);
  env.LAB_STORE.noPut.add(DIGEST_STATE_KEY);
  await assert.rejects(hour(env, T0 + 3 * H));
  assert.equal(beat(env, "digest"), T0 + 2 * H, "a run that threw stamps nothing");
  const due = envOf({}, calm());
  await hour(due, Date.UTC(2027, 0, 5, 15, 49), { ok: false });
  assert.equal(beat(due, "digest"), null, "the daily digest refused: not finished either");
});

test("paper claims unread: job alerts still go out, parity keeps its last reading, and a known DRIFT isn't news an hour later", async () => {
  const env = envOf({ liq: T0 - 4 * H }, calm({ parity: { level_reclaim: "DRIFT" } }));
  env.LAB_STORE.bad.add(PAPER_CLAIMS_KEY);
  const blind = await hour(env, T0);
  assert.equal(blind.lines.length, 1);
  assert.match(blind.lines[0], /^· The liquidation feed hasn't finished a run in 4h\./);
  assert.equal(saved(env).parity.level_reclaim, "DRIFT");
  assert.equal(beat(env, "digest"), T0);
  const drift = { asOf: T0, statuses: {}, paper: [{ axis: "level_reclaim", parity: "DRIFT" }] };
  assert.deepEqual(alertsFor(saved(env), drift), [], "still drifting: already said");
  assert.match(alertsFor(saved(env), { ...drift, paper: [{ axis: "level_reclaim", parity: "CLEAN" }] })[0].text, /CLEAN again/);
  assert.equal(digestState({ asOf: 2, paper: [{ axis: "level_reclaim", unread: true }] }, saved(env)).parity.level_reclaim, "DRIFT", "one wallet unread keeps its own too");
  const t = digestText({ asOf: T0, paper: null, pending: [] });
  assert.match(t, /The paper runs couldn't be read, so their parity wasn't checked\./);
  assert.doesNotMatch(t, /Nothing waiting on you/);
});

test("an unread board or an unread state never repeats an alert every hour, and never says hello again", async () => {
  const env = envOf({ cvd: T0 - 4 * H }, calm({ pending: ["history:x"] }));
  env.LAB_STORE.m.delete(KEY);
  assert.equal((await hour(env, T0)).lines.length, 1);
  assert.equal((await hour(env, T0 + H)).lines.length, 0);
  assert.deepEqual([saved(env).statuses, saved(env).pending], [{ level_reclaim: "Running" }, ["history:x"]], "what the board knew is kept");
  env.LAB_STORE.bad.add(DIGEST_STATE_KEY);
  await assert.rejects(hour(env, T0 + 2 * H), /series_unread/);
  env.LAB_STORE.bad.clear();
  assert.equal((await hour(env, T0 + 2 * H)).sent.length, 0);
});

// ── 2. The three feeds ───────────────────────────────────────────────────────────────────────────
const at = async (now, fetchImpl, fn) => {
  const f = globalThis.fetch, d = Date.now; globalThis.fetch = fetchImpl; Date.now = () => now;
  try { return await quietly(fn); } finally { globalThis.fetch = f; Date.now = d; }
};
const reply = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const LIQ9 = ["BTC", "ETH", "SOL", "BNB", "XRP", "LINK", "DOGE", "AVAX", "HYPE"];
/** One hour of each feed. `down` = coins whose call fails; `empty` = OKX answers with nothing at all. */
const liqHour = (env, now, { down = [], empty = false } = {}) => at(now, async (u) => {
  const coin = new URL(u).searchParams.get("instFamily").split("-")[0];
  if (down.includes(coin)) return reply({ code: "1", msg: "no", data: [] });
  return reply({ code: "0", data: empty ? [] : [{ details: [{ ts: String(now - 2 * H), posSide: "long", sz: "1", bkPx: "10" }] }] });
}, () => snapshotLiquidations(env, LIQ9));
const flowHour = (env, now, { perp = [], spot = [], empty = false } = {}) => snapshotFlow(env, [...FLOW_COINS], {
  fetchImpl: async (u) => {
    const id = new URL(u).searchParams.get("instId"), coin = id.split("-")[0];
    if ((id.endsWith("-SWAP") ? perp : spot).includes(coin)) return reply({ code: "1", msg: "no" });
    return reply({ code: "0", data: empty ? [] : [{ ts: String(now - MIN), side: "buy", sz: "1", px: "10" }] });
  }, sleep: async () => {}, random: () => 0, clock: () => now, log: { log() {}, error() {} },
});
const SEED = Array.from({ length: 10 }, (_, i) => ({ a: `0x${String(i).repeat(40)}`, p: 10 - i, r: 0.1 }));
const smartHour = (env, now, { down = false, held = ["BTC", "ETH", "SOL", "XRP"] } = {}) => {
  env.LAB_STORE.m.set("sm:watch", JSON.stringify({ seed: SEED }));
  env.LAB_STORE.m.set("sm:orderly_coins", JSON.stringify(["BTC", "ETH", "SOL", "XRP", "LINK"]));
  return at(now, async (u) => {
    if (String(u).includes("hyperliquid")) return down ? reply({}, 503) : reply({ marginSummary: { accountValue: "1" }, assetPositions: held.map((coin) => ({ position: { coin, szi: "1", positionValue: "50000", entryPx: "1" } })) });
    return reply({ data: { rows: [{ address: `0x${"a".repeat(40)}`, account_id: "a", symbol: "PERP_BTC_USDC", holding: held.includes("BTC") ? 1 : 0, holding_value: 9000, total_realized_pnl: "1" }] } });
  }, () => warmBoard(env, { sleep: async () => {}, now }));
};
const HOURS = { smart: smartHour, liq: liqHour, cvd: flowHour };
const DEATHS = { smart: { down: true }, liq: { down: LIQ9 }, cvd: { perp: FLOW_COINS } };
const LABEL = { smart: "smart-wallet feed", liq: "liquidation feed", cvd: "buy/sell flow feed" };

for (const id of FEEDS) {
  test(`${LABEL[id]}: alive = stamped every hour; dead = one alert about 3 hours later, and one when it is back`, async () => {
    const env = envOf({}, calm()), start = T0 - 32 * MIN, heard = []; // the feeds run at :17, the alerts at :49
    for (let h = 0; h < 12; h++) {
      const dead = h >= 2 && h < 9;
      await HOURS[id](env, start + h * H, dead ? DEATHS[id] : {});
      // Carried wallets (smartBoardReads.mjs) keep recording for up to 3 hours: real rows, so the feed isn't dead yet.
      for (const l of (await hour(env, T0 + h * H)).lines) heard.push([h, l]);
    }
    const last = id === "smart" ? 4 : 1; // the last hour that was recorded
    assert.deepEqual(heard.map(([h]) => h), id === "smart" ? [last + 3, 9] : [last + 3, last + 6, 9], JSON.stringify(heard));
    assert.match(heard[0][1], new RegExp(`^· The ${LABEL[id]} hasn't finished a run in 4h\\.`));
    assert.equal(heard.at(-1)[1], `· The ${LABEL[id]} is running again.`);
  });
}

test("one coin missing one hour, or one coin missing for good, stays quiet on every feed", async () => {
  const env = envOf({}, calm());
  for (let h = 0; h < 8; h++) {
    const t = T0 - 32 * MIN + h * H;
    env.NEXUS_AGENT.noPut.clear();
    if (h === 3) env.NEXUS_AGENT.noPut.add("sm:hist:ETH");
    await smartHour(env, t);
    await liqHour(env, t, { down: h === 3 ? ["ETH"] : h > 3 ? ["HYPE"] : [] });
    await flowHour(env, t, { perp: h === 3 ? ["ETH"] : [], spot: h > 3 ? ["ZRO"] : [] });
    for (const id of FEEDS) assert.equal(beat(env, id), t, `${id} at hour ${h}`);
    assert.deepEqual((await hour(env, T0 + h * H)).lines, []);
  }
  assert.deepEqual(["sm:hist:ETH", "liq:hist:ETH", "cvd:hist:ETH"].map((k) => JSON.parse(env.NEXUS_AGENT.m.get(k)).length), [7, 7, 7], "the hole is real");
});

test("a run that recorded too little stamps nothing, whatever it returned", async () => {
  const cases = [
    ["liq", (e) => liqHour(e, T0, { down: LIQ9.slice(0, 5) })], ["liq", (e) => liqHour(e, T0, { empty: true })],
    ["cvd", (e) => flowHour(e, T0, { perp: FLOW_COINS.slice(0, 9) })], ["cvd", (e) => flowHour(e, T0, { spot: FLOW_COINS })], ["cvd", (e) => flowHour(e, T0, { empty: true })],
  ];
  for (const [id, go] of cases) { const env = envOf(); await go(env); assert.equal(beat(env, id), null, id); }
  const env = envOf();
  for (const c of ["BTC", "ETH"]) env.NEXUS_AGENT.noPut.add(`sm:hist:${c}`);
  await smartHour(env, T0);
  assert.equal(beat(env, "smart"), null, "2 of 4 held coins is not most");
  assert.deepEqual([mostFresh(0, 0), mostFresh(1, 2), mostFresh(2, 3)], [false, false, true]);
});

test("smart wallets: a coin nobody holds has no row by design and is never a failure, nor is a board that holds nothing", async () => {
  const env = envOf();
  await smartHour(env, T0, { held: ["BTC"] });
  assert.equal(beat(env, "smart"), T0);
  assert.equal(env.NEXUS_AGENT.m.has("sm:hist:LINK"), false);
  await smartHour(env, T0 + H, { held: [] });
  assert.equal(beat(env, "smart"), T0 + H);
});

test("the heartbeats change no recorded row", async () => {
  const env = envOf();
  await liqHour(env, T0); await flowHour(env, T0); await smartHour(env, T0);
  const row = (k) => JSON.parse(env.NEXUS_AGENT.m.get(k));
  assert.deepEqual(row("liq:hist:BTC"), [{ t: T0, longMag: 0, shortMag: 0, count: 0 }]);
  assert.deepEqual(row("cvd:hist:BTC"), [{ t: T0, cvd: 10, buy: 10, sell: 0 }]);
  assert.deepEqual(row("spotcvd:hist:BTC"), [{ t: T0, cvd: 10, buy: 10, sell: 0 }]);
  assert.deepEqual(row("sm:hist:BTC"), [{ t: T0, side: "LONG", long: 11, short: 0 }]);
});

// ── 3. The OKX liquidation recorder's hours ──────────────────────────────────────────────────────
const top = newestTaken(T0);
/** A coin's line: 40 hours old, `owing` = ages (in hours before the newest) still missing, `lost` gone already. */
const line = ({ owing = [], lost = 0, upTo = top, ...o } = {}) => {
  const start = top - 39 * H, due = (upTo - start) / H + 1;
  return { start, to: upTo, upTo, owing: owing.map((h) => top - h * H), owed: owing.length, lost, chunks: { "2027Q1": due - owing.length - lost }, quiet: false, error: null, ...o };
};
const liqEnv = (coins, state) => { const e = envOf({}, state); e.NEXUS_AGENT.m.set(LIQ_STATE_KEY, JSON.stringify({ at: T0, coins })); return e; };
const setLiq = (e, coins) => e.NEXUS_AGENT.m.set(LIQ_STATE_KEY, JSON.stringify({ at: T0, coins }));

test("lost hours: only growth is said, never the running total; nothing on the first run after this ships", async () => {
  const old = calm(); delete old.liq;
  const e = liqEnv({ BTC: line({ lost: 5 }), ETH: line() }, old);
  assert.deepEqual((await hour(e, T0)).lines, [], "5 were lost before anyone was watching: noted, not announced");
  assert.deepEqual((await hour(e, T0 + 10 * MIN)).lines, []);
  setLiq(e, { BTC: line({ lost: 7 }), ETH: line({ lost: 1 }) });
  const { lines } = await hour(e, T0 + 20 * MIN);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /lost hours for good: BTC 2h, ETH 1h\. OKX no longer serves them\. No strategy trades on this series\./);
  assert.deepEqual((await hour(e, T0 + 30 * MIN)).lines, []);
  setLiq(e, { BTC: line({ lost: 9 }), ETH: line({ lost: 1 }) });
  assert.deepEqual((await hour(e, T0 + 40 * MIN)).lines, [], "a loss that goes on is said every 3h, not every run");
  setLiq(e, { BTC: line({ lost: 9, upTo: top + 3 * H }), ETH: line({ lost: 1, upTo: top + 3 * H }) });
  assert.match((await hour(e, T0 + 20 * MIN + 3 * H)).lines[0], /for good: BTC 2h\./, "and what grew in between is in it");
});

test("a missing hour is warned about at 18h, while OKX still has it: once, then every 3h, never for a fresh one", async () => {
  // The age of an hour = now − its open. At T0 the newest hour taken opened 1h49 ago.
  const e = liqEnv({ BTC: line({ owing: [16, 2] }), ETH: line({ owing: [3] }) }, calm());
  assert.deepEqual((await hour(e, T0)).lines, [], "17h49: not yet");
  const s = await hour(e, T0 + 11 * MIN);
  assert.equal(s.lines.length, 1);
  assert.match(s.lines[0], /about to lose hours\. Oldest hour still missing: BTC 18h old\. OKX keeps 24h, so it can still be recovered/);
  assert.deepEqual((await hour(e, T0 + 71 * MIN)).lines, []);
  setLiq(e, { BTC: line(), ETH: line() });
  assert.deepEqual((await hour(e, T0 + 80 * MIN)).lines, [], "recovered: nothing was lost, nothing to say");
  assert.deepEqual(saved(e).liq.risk, {});
  const again = liqEnv({ BTC: line({ owing: [18] }) }, calm());
  assert.equal((await hour(again, T0)).lines.length, 1);
  assert.match((await hour(again, T0 + 3 * H)).lines[0], /BTC 22h old/, "3h later it is still missing");
});

test("liqGaps counts as of now: a coin the recorder can't open for a day is warned about and then counted lost, though its line never changed", async () => {
  const gaps = (x, now) => liqGaps({ NEXUS_AGENT: kv({ [LIQ_STATE_KEY]: { at: T0, coins: { BTC: x } } }) }, now).then((g) => g.BTC);
  const stuck = line({ error: "kv down" });
  assert.deepEqual(await gaps(stuck, T0), { lost: 0, oldest: null });
  assert.deepEqual(await gaps(stuck, T0 + 20 * H), { lost: 0, oldest: top + H });
  assert.deepEqual(await gaps(stuck, T0 + 30 * H), { lost: 30 - DEPTH_H, oldest: top + 30 * H - (DEPTH_H - 1) * H });
  const { owing, upTo, ...before } = line({ owing: [20], lost: 2 });
  assert.deepEqual(await gaps(before, T0), { lost: 2, oldest: null }, "a line from before this shipped: its next run names the hours");
  assert.equal((await gaps(line({ owing: [20], quiet: true }), T0)).oldest, null, "no order all day: its next order fills them");
  assert.ok((await gaps(line({ owing: [20], quiet: true, error: "refused" }), T0)).oldest);
  assert.deepEqual(await liqGaps({ NEXUS_AGENT: kv() }, T0), {});
  const unread = liqEnv({ BTC: line({ lost: 9 }) }, calm({ liq: { lost: { BTC: 9 }, lostAt: null, risk: {} } }));
  unread.NEXUS_AGENT.bad.add(LIQ_STATE_KEY);
  assert.deepEqual((await hour(unread, T0)).lines, []);
  unread.NEXUS_AGENT.bad.clear();
  assert.deepEqual((await hour(unread, T0 + 10 * MIN)).lines, [], "an unread hour never turns the total into news");
});

// ── 4. Repeats, recovery, and the state the old code left ────────────────────────────────────────
test("a job that stays late is said again every 3h, through seconds of drift, then back once", async () => {
  assert.equal(REPEAT_MS, REALERT_MS, "the ops monitor's own pace");
  const env = envOf({ macrolog: T0 - 3 * H }, calm()), heard = [];
  for (let h = 0; h < 9; h++) {
    if (h === 7) env.NEXUS_AGENT.m.set(`${BEAT_PREFIX}macrolog`, String(T0 + 7 * H - MIN));
    if (h === 8) env.NEXUS_AGENT.m.set(`${BEAT_PREFIX}macrolog`, String(T0 + 8 * H - MIN));
    for (const l of (await hour(env, T0 + h * H - h * 900)).lines) heard.push([h, l.split(". ")[0]]); // each run starts a little earlier in its minute
  }
  assert.deepEqual(heard, [
    [0, "· The macro release log hasn't finished a run in 3h"], [3, "· The macro release log still hasn't finished a run in 6h"],
    [6, "· The macro release log still hasn't finished a run in 9h"], [7, "· The macro release log is running again."],
  ]);
});

test("a repeat Telegram refused goes out on the next run, and the 3h count from when it was really said", async () => {
  const env = envOf({ macrolog: T0 - 3 * H }, calm());
  await hour(env, T0, { ok: false });
  assert.deepEqual(saved(env).lateJobs, {});
  assert.equal((await hour(env, T0 + H)).lines.length, 1);
  for (const [h, n] of [[2, 0], [3, 0], [4, 1]]) assert.equal((await hour(env, T0 + h * H)).lines.length, n, `hour ${h}`);
});

test("the plain list the old code saved: no burst on the first run, then the 3h repeat and the recovery work", async () => {
  const late = { macrolog: T0 - 9 * H, settle: T0 - 9 * H, palerts: T0 - MIN };
  for (const at of [T0 - H, T0 - 30 * H]) { // also when the alert job itself had been down for a day
    const old = calm({ at, lateJobs: ["macrolog", "settle"] }); delete old.liq;
    const env = envOf(late, old);
    assert.deepEqual((await hour(env, T0)).sent, [], "both were announced by the old code already");
    assert.deepEqual(saved(env).lateJobs, { macrolog: T0, settle: T0 });
    env.NEXUS_AGENT.m.set(`${BEAT_PREFIX}settle`, String(T0 + H)); env.NEXUS_AGENT.m.set(`${BEAT_PREFIX}palerts`, String(T0 + 3 * H));
    assert.deepEqual((await hour(env, T0 + H)).lines, ["· The call settlement is running again."]);
    env.NEXUS_AGENT.m.set(`${BEAT_PREFIX}settle`, String(T0 + 3 * H));
    assert.match((await hour(env, T0 + 3 * H)).lines.join("|"), /^· The macro release log still hasn't finished a run in 12h\.[^|]*$/);
  }
  const back = envOf({ macrolog: T0 - MIN }, calm({ lateJobs: ["macrolog"] }));
  assert.deepEqual((await hour(back, T0)).lines, ["· The macro release log is running again."], "recovered across the deploy: still said");
  const never = envOf(late, calm({ lateJobs: null }));
  assert.deepEqual((await hour(never, T0)).sent, [], "an old state that had read no stamps");
});

test("never stamped is never late; a stamp that can't be read is neither late nor recovered", async () => {
  const env = envOf({}, calm());
  for (let h = 0; h < 14; h += 3) assert.deepEqual((await hour(env, T0 + h * H)).lines, [], "the three new feeds before their first stamp");
  const e = envOf({ liq: T0 - 4 * H }, calm());
  assert.equal((await hour(e, T0)).lines.length, 1);
  e.NEXUS_AGENT.bad.add(`${BEAT_PREFIX}liq`);
  assert.deepEqual((await hour(e, T0 + H)).lines, []);
  e.NEXUS_AGENT.bad.clear();
  assert.deepEqual((await hour(e, T0 + 2 * H)).lines, [], "still late, already said");
  e.NEXUS_AGENT.m.set(`${BEAT_PREFIX}liq`, String(T0 + 3 * H));
  assert.deepEqual((await hour(e, T0 + 3 * H)).lines, ["· The liquidation feed is running again."]);
  assert.deepEqual(jobAlerts({}, null), []);
  assert.deepEqual(JOBS.filter((j) => FEEDS.includes(j.id)).map((j) => [j.maxMin, j.alert]), [[180, true], [180, true], [180, true]]);
});
