// Live agents first, paper bots on their own run (passes.mjs), on the DEPLOYED worker (index.js) with the real lock rule. No
// network: every fetch lands here.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { pid } from "node:process";
import { fileURLToPath } from "node:url";
import { LIVE_CRON, PAPER_BEAT_KEY, PAPER_CLAIM_MS, PAPER_CRONS, PAPER_OWN_BEAT_KEY, PAPER_OWN_CLAIM_MS, PAPER_RETRY_MS, PAPER_TAKEOVER_MS, PAPER_WAIT_MS, isPaperRun, needsLivePass, paperPassMine } from "./passes.mjs";
import { HOUSE_PAPER_IDS, readPaperConfig } from "../../app/lib/housePaper.mjs";
import { NexusLock, leaseDecision } from "../nexus-lab-api/lock.mjs";
import { HEALTH_BEATS, readHealth } from "../nexus-lab-api/routes-health.mjs";
import { BEATS } from "../nexus-ledger-anchor/monitor.mjs";

async function loadWorker() {
  const copy = fileURLToPath(new URL(`./.index.passes-test-${pid}.mjs`, import.meta.url));
  writeFileSync(copy, readFileSync(new URL("./index.js", import.meta.url)));
  try { return (await import(copy)).default; } finally { rmSync(copy, { force: true }); }
}
const worker = await loadWorker();

const MIN = 60_000, T0 = Date.UTC(2026, 11, 28, 12), ETH = "PERP_ETH_USDC", READ = "range_z_fade", HOUSE = HOUSE_PAPER_IDS[READ];
const id = (n) => "0x" + n.toString(16).padStart(40, "0"), LIVE = id(1), MINE = id(2);
const PAPER_CONFIG = readPaperConfig(READ), LIVE_CONFIG = { mode: "AUTONOMOUS", signalMode: "FUNDING_ONLY", symbols: [ETH] };
const [EVEN] = PAPER_CRONS;
const readLine = (k) => k.startsWith("agent:kill:"); // read once for every wallet a pass really works on

/** `users` = { address: config }, in the order they're stored. `log` = the wallets worked on, in order. */
function world(users, { lock = true, get = () => {} } = {}) {
  const kv = new Map(), log = [], waits = [], leases = new Map(), w = { kv, log, waits, now: T0, mark: 2000 };
  kv.set("agent:users", JSON.stringify(Object.keys(users)));
  for (const [a, c] of Object.entries(users)) {
    kv.set(`agent:config:${a}`, JSON.stringify(c)); kv.set(`agent:state:${a}`, JSON.stringify({ active: true, last_reset: T0, started_at: T0 }));
    kv.set(`agent:signal:${a}`, JSON.stringify({ symbol: ETH, direction: "LONG", confidence: 80, timestamp: T0, sourceT: T0 - 5 * MIN }));
  }
  w.state = (a) => JSON.parse(kv.get(`agent:state:${a}`));
  const ns = { idFromName: (k) => k, get: (k) => {
    if (!leases.has(k)) { const m = new Map(); leases.set(k, new NexusLock({ storage: { get: async (a) => m.get(a), put: async (a, b) => void m.set(a, b), delete: async (a) => void m.delete(a) } })); }
    return { fetch: async (u) => { if (w.lockDown) throw new Error("lock down"); return leases.get(k).fetch(new Request(u)); } };
  } };
  w.env = { ...(lock ? { NEXUS_LOCK: ns } : {}), NEXUS_AGENT: {
    get: async (k) => { if (readLine(k)) log.push(k.slice(11)); const r = get(k); if (r !== undefined) return r; return kv.get(k) ?? null; },
    put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) } };
  w.run = async (...crons) => {
    const real = { fetch: globalThis.fetch, st: globalThis.setTimeout, log: console.log, err: console.error, warn: console.warn };
    mock.timers.enable({ apis: ["Date"], now: w.now });
    globalThis.setTimeout = (f, ms, ...a) => { waits.push(ms); return real.st(f, 0, ...a); };
    console.log = console.error = console.warn = () => {};
    globalThis.fetch = async (u) => {
      const { pathname, searchParams: q } = new URL(String(u)), ok = (data) => new Response(JSON.stringify({ success: true, data }));
      if (pathname === `/v1/public/futures/${ETH}`) return ok({ mark_price: w.mark, index_price: w.mark });
      if (pathname === `/v1/public/info/${ETH}`) return ok({ base_tick: 0.0001, base_min: 0.0001, min_notional: 10, quote_tick: 0.01 });
      if (pathname === "/tv/history") {
        const t = []; for (let x = Math.ceil(q.get("from") / 3600) * 3600; x <= Number(q.get("to")); x += 3600) t.push(x);
        return new Response(JSON.stringify({ s: "ok", t, o: t.map(() => 2000), h: t.map(() => 2020), l: t.map(() => 1980), c: t.map(() => 2000) }));
      }
      return new Response(JSON.stringify({ success: false, message: "refused" }), { status: 400 });
    };
    try { for (const cron of crons) await worker.scheduled({ cron }, w.env, { waitUntil() {} }); }
    finally { mock.timers.reset(); globalThis.fetch = real.fetch; globalThis.setTimeout = real.st; Object.assign(console, { log: real.log, error: real.err, warn: real.warn }); }
  };
  return w;
}

test("the deployed schedules are the live one + the paper ones, and between them the paper ones cover each minute exactly once", () => {
  const crons = JSON.parse(readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8").match(/^crons = (\[.*\])$/m)[1]);
  assert.deepEqual(crons, [LIVE_CRON, ...PAPER_CRONS]);
  const fires = (cron, m) => { const [range, step] = cron.split(" ")[0].split("/"); const from = range === "*" ? 0 : Number(range.split("-")[0]); return m >= from && (m - from) % Number(step) === 0; };
  for (let m = 0; m < 60; m++) assert.equal(PAPER_CRONS.filter((c) => fires(c, m)).length, 1, `minute ${m}`);
  assert.ok(PAPER_CRONS.every((c) => c.endsWith(" * * * *")));
  for (const c of [LIVE_CRON, undefined, "", "5 * * * *"]) assert.equal(isPaperRun(c), false, "an unknown schedule is the live run");
  assert.ok(PAPER_TAKEOVER_MS < PAPER_CLAIM_MS && PAPER_CLAIM_MS < PAPER_OWN_CLAIM_MS && PAPER_OWN_CLAIM_MS + PAPER_RETRY_MS < MIN, "claims end in time for the next minute");
  assert.ok(PAPER_WAIT_MS > PAPER_OWN_CLAIM_MS, "a paper run outlasts any claim it can meet");
});

test("only a wallet that is surely paper is left to the paper pass", () => {
  const paper = JSON.stringify({ mode: "PAPER" }), on = (o = {}) => JSON.stringify({ active: true, ...o });
  assert.equal(needsLivePass(MINE, on(), paper), false);
  assert.equal(needsLivePass(MINE, on({ current_position: { paper: true } }), paper), false);
  assert.equal(needsLivePass(HOUSE, null, null), false, "a house run is paper whatever its record says");
  for (const [why, s, c] of [
    ["live", on(), JSON.stringify({ mode: "AUTONOMOUS" })], ["assisted can hold a live trade", on(), JSON.stringify({ mode: "ASSISTED" })], ["no mode", on(), "{}"],
    ["a real position under a paper config", on({ current_position: { qty: 1 } }), paper], ["a live trade not saved yet", on({ unsaved_trades: [{}] }), paper],
    ["a stop left to cancel", on({ backstop_cleanup: [{}] }), paper], ["no state", null, paper], ["no config", on(), null], ["config unread", on(), undefined], ["broken", "{", paper],
  ]) assert.equal(needsLivePass(MINE, s, c), true, why);
});

test("live agents go first, wherever they stand in the list; each run touches only its own", async () => {
  const w = world({ [HOUSE]: PAPER_CONFIG, [MINE]: PAPER_CONFIG, [LIVE]: LIVE_CONFIG });
  await w.run(LIVE_CRON);
  assert.equal(w.log[0], LIVE); assert.deepEqual([...w.log].sort(), [LIVE, MINE, HOUSE].sort());
  const p = world({ [HOUSE]: PAPER_CONFIG, [MINE]: PAPER_CONFIG, [LIVE]: LIVE_CONFIG });
  await p.run(EVEN);
  assert.deepEqual([...p.log].sort(), [MINE, HOUSE].sort(), "the paper run never touches a live agent");
});

test("a minute's paper pass happens exactly once, whichever run gets there first", async () => {
  for (const order of [[EVEN, LIVE_CRON], [LIVE_CRON, EVEN], [EVEN, LIVE_CRON, EVEN]]) {
    const w = world({ [HOUSE]: PAPER_CONFIG, [LIVE]: LIVE_CONFIG });
    await w.run(...order);
    assert.equal(w.log.filter((a) => a === HOUSE).length, 1, order.join(" → "));
    assert.equal(w.log.filter((a) => a === LIVE).length, order.filter((c) => c === LIVE_CRON).length);
    w.now += MIN; await w.run(...order);
    assert.equal(w.log.filter((a) => a === HOUSE).length, 2, "and again the next minute");
  }
});

/** Two hours of schedules starting at any second of the minute, on the real claim and the real lock rule, on one clock. */
async function twoHours({ live, even, odd, evenFrom = 0, until = Infinity }) {
  let now = 0, lease = null, n = 0; const passes = [], queue = [];
  const at = (t, go) => { queue.push({ t, go }); queue.sort((a, b) => a.t - b.t); };
  const run = (own) => async () => {
    const claim = async (ttl) => { const d = leaseDecision(lease, "acquire", `r${n++}`, now, ttl); if (d.next) lease = d.next; return d.ok ? {} : null; };
    if (await paperPassMine(claim, own, (ms) => new Promise((r) => at(now + ms, r)))) passes.push({ t: now, own });
  };
  for (let m = 0; m < 120; m++) {
    at(m * MIN + live * 1000 + PAPER_TAKEOVER_MS, run(false));
    const own = m * MIN + (m % 2 ? odd : even) * 1000; if (own >= evenFrom && own < until) at(own, run(true));
  }
  while (queue.length) { const e = queue.shift(); now = e.t; void e.go(); await new Promise((r) => setImmediate(r)); }
  return passes;
}

test("whatever second Cloudflare starts each schedule at, the paper one takes its pass back and keeps it", async () => {
  const START = 15 * MIN; // the new schedules start late, as on 2026-12-26, with the live run covering from the first minute
  for (const live of [0, 40]) for (const even of [0, 5, 20, 33, 41, 49, 51, 58]) for (const odd of [even, 5, 50]) {
    const why = `live :${live}, paper :${even} / :${odd}`, p = await twoHours({ live, even, odd, evenFrom: START });
    assert.ok(p.filter((x) => x.t < START - MIN).every((x) => !x.own), why);
    const after = p.filter((x) => x.t >= START + 2 * MIN), covered = after.filter((x) => !x.own).length;
    assert.ok(covered <= after.length * 0.15, `${why}: the live run did ${covered} of ${after.length}`);
    for (let i = 1; i < p.length; i++) {
      const gap = p[i].t - p[i - 1].t; assert.ok(gap >= PAPER_CLAIM_MS, `${why}: two passes ${gap} ms apart`); assert.ok(gap <= 2 * MIN, `${why}: ${gap} ms with no pass`);
    }
  }
});

test("the paper schedule dies: the live run is covering within two minutes, every minute", async () => {
  const p = await twoHours({ live: 40, even: 20, odd: 20, until: 60 * MIN });
  const after = p.filter((x) => x.t > 62 * MIN); assert.ok(after.length >= 57 && after.every((x) => !x.own));
  for (let i = 1; i < p.length; i++) assert.ok(p[i].t - p[i - 1].t <= 2 * MIN);
});

test("no paper schedule yet (a fresh deploy): the live run waits 10 s, then does the pass, and no minute is lost", async () => {
  const w = world({ [HOUSE]: PAPER_CONFIG });
  await w.run(LIVE_CRON);
  assert.ok(w.waits.includes(PAPER_TAKEOVER_MS)); assert.equal(w.state(HOUSE).current_position.symbol, ETH);
  assert.equal(w.kv.get(PAPER_BEAT_KEY), String(T0));
});

test("/health tells the paper schedule from the live run covering for it", async () => {
  const w = world({ [HOUSE]: PAPER_CONFIG });
  await w.run(LIVE_CRON); assert.equal(w.kv.has(PAPER_OWN_BEAT_KEY), false, "the live run did the pass: its schedule isn't said to have run");
  await w.run(EVEN); assert.equal(w.kv.has(PAPER_OWN_BEAT_KEY), false, "too late for this minute's pass");
  for (const cron of PAPER_CRONS) { w.now += MIN; await w.run(cron, LIVE_CRON); assert.equal(w.kv.get(PAPER_OWN_BEAT_KEY), String(w.now)); assert.equal(w.kv.get(PAPER_BEAT_KEY), String(w.now)); }
  const at = w.now; w.now += 61 * MIN; await w.run(LIVE_CRON);
  assert.deepEqual([w.kv.get(PAPER_OWN_BEAT_KEY), w.kv.get(PAPER_BEAT_KEY)], [String(at), String(w.now)], "the schedule died: paper is still covered, and it shows");
  const checks = (await readHealth({ ...w.env, LAB_STORE: w.env.NEXUS_AGENT }, w.now)).checks;
  assert.deepEqual(["paper", "paper_schedule"].map((id) => checks.find((c) => c.id === id).ok), [true, false]);
});

test("the lock is down: the paper schedule still runs its pass, the live run leaves it alone", async () => {
  const w = world({ [HOUSE]: PAPER_CONFIG, [LIVE]: LIVE_CONFIG }); w.lockDown = true;
  await w.run(LIVE_CRON); assert.deepEqual(w.log, [LIVE]); assert.equal(w.kv.has(PAPER_BEAT_KEY), false);
  await w.run(EVEN); assert.deepEqual(w.log, [LIVE, HOUSE]);
  assert.equal(await paperPassMine(async () => { throw new Error(); }, true), true);
  assert.equal(await paperPassMine(async () => { throw new Error(); }, false), false);
  let waited = 0; assert.equal(await paperPassMine(async () => null, true, async (ms) => { waited += ms; }), false); assert.equal(waited, PAPER_WAIT_MS, "it gives up in the end");
});

test("a paper record comes out the same from either run, trade for trade", async () => {
  const out = [];
  for (const cron of [LIVE_CRON, EVEN]) {
    const w = world({ [HOUSE]: PAPER_CONFIG, [MINE]: PAPER_CONFIG });
    for (const mark of [2000, 2010, 2030, 2073]) { w.mark = mark; await w.run(cron); w.now += MIN; }
    for (const a of [HOUSE, MINE]) { assert.equal(w.state(a).paper_trades[0].reason, "TP"); out.push(w.kv.get(`agent:state:${a}`)); }
  }
  assert.equal(out[0], out[2]); assert.equal(out[1], out[3]);
});

test("an agent with a live trade open, or an order nobody has settled, never queues behind agents with nothing open", async () => {
  const users = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [id(200 + i), LIVE_CONFIG])), HOLDS = id(240), UNSURE = id(243);
  const w = world(users);
  w.kv.set(`agent:state:${HOLDS}`, JSON.stringify({ active: true, last_reset: T0, current_position: { symbol: ETH, direction: "LONG", qty: 1, entry_price: 2000, opened_at: T0, slPercent: 4, tpPercent: 6 } }));
  w.kv.set(`agent:state:${UNSURE}`, JSON.stringify({ active: true, last_reset: T0, stuck: { cid: "nx1", symbol: ETH, direction: "LONG", at: T0 } }));
  await w.run(LIVE_CRON); for (const a of [HOLDS, UNSURE]) assert.ok(w.log.indexOf(a) >= 0 && w.log.indexOf(a) < 10, `worked on ${w.log.indexOf(a) + 1}th of 45, ten at a time`); assert.deepEqual([...w.log].sort(), Object.keys(users).sort(), "everyone, once");
});

test("one wallet that hangs holds up its own place only", async () => {
  const users = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [id(100 + i), LIVE_CONFIG]));
  let free; const stuck = new Promise((r) => { free = r; });
  const w = world(users, { get: (k) => (k === `agent:state:${id(100)}` ? stuck : undefined) });
  const running = w.run(LIVE_CRON);
  for (let i = 0; i < 500 && w.log.length < 24; i++) await new Promise((r) => setTimeout(r, 1));
  assert.equal(new Set(w.log).size, 24, "the other 24 were worked on while the first still hung");
  free(null); await running;
});

test("a heartbeat that can't be written stops no one", async () => {
  const w = world({ [HOUSE]: PAPER_CONFIG, [LIVE]: LIVE_CONFIG }), put = w.env.NEXUS_AGENT.put;
  w.env.NEXUS_AGENT.put = (k, v) => (k.endsWith("heartbeat") ? Promise.reject(new Error("KV down")) : put(k, v));
  await w.run(EVEN, LIVE_CRON); assert.deepEqual(w.log, [HOUSE, LIVE]);
});

test("KILL goes through on a wallet whose config can't be read; anything else waits for a tick that can", async () => {
  const w = world({ [MINE]: LIVE_CONFIG }, { get: (k) => (k === `agent:config:${MINE}` ? Promise.reject(new Error("KV down")) : undefined) });
  await w.run(LIVE_CRON); assert.equal(w.state(MINE).active, true); assert.equal(w.state(MINE).current_position, undefined);
  w.kv.set(`agent:kill:${MINE}`, "1"); await w.run(LIVE_CRON);
  assert.equal(w.state(MINE).active, false);
});

test("a stopped paper pass is noticed, on /health and by the ops monitor, apart from the live one", () => {
  for (const list of [HEALTH_BEATS, BEATS]) assert.equal(list.find((b) => b.id === "paper").key, PAPER_BEAT_KEY), assert.equal(list.find((b) => b.id === "paper_schedule").key, PAPER_OWN_BEAT_KEY);
  assert.equal(new Set(BEATS.map((b) => b.id)).size, BEATS.length);
});
