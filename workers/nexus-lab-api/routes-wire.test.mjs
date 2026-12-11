// GET /intel/wire (routes-wire.mjs). Run: node --test workers/nexus-lab-api/routes-wire.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { composeWire, handleWire, WIRE_SEEN_KEY, WIRE_CACHE_KEY } from "./routes-wire.mjs";

const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
const NOW = Date.parse("2026-11-20T18:00:00Z");
const H = 3600_000;

const SC = { axes: [{ name: "spot_absorb", label: "Spot absorbs a perp-led move" }], pipeline: { reads: [{ axis: "spot_absorb", stage: "REGISTERED", numbers: { events: 3 } }] } };
const BOARDS = {
  "/intel/bell": { list: [{ id: "fund-RAY-LONG", kind: "FUNDING", ts: NOW, title: "RAY funding stretched -0.062%/8h", graded: "the fade's grade" }] },
  "/intel/axis-backtest": SC,
  "/smart/events": { events: [{ source: "orderly", addr: "0xabc0000000000000000000000000000000000def", coin: "ETH", side: "LONG", type: "OPEN", szUsd: 40_000, ts: NOW - 10 * 60_000 }] },
  "/calls/pulse": { recentGraded: [{ symbol: "BTC", direction: "LONG", path: "/feed/thesis/a/1", caller: "Banksy", outcome: "WIN", r: 1.1, at: NOW - H }], engines: {} },
  "/intel/calendar": { events: [{ kind: "MACRO", at: NOW + 2 * H, title: "CPI m/m", impact: "High" }] },
  "/signals/paper-run/spot_absorb": { ok: true, axis: "spot_absorb", count: 1, target: 30, open: { coin: "SOL", side: "SHORT", openedAt: new Date(NOW - 30 * 60_000).toISOString() }, trades: [] },
  "/signals/paper-verdicts": { ok: true, verdicts: {} },
};
const dispatch = (boards) => async (p) => (p in boards ? ok(boards[p]) : new Response("x", { status: 404 }));
const news = async () => ({ items: [{ id: "n1", title: "Bitcoin falls below $60K", source: "Cointelegraph", coins: ["BTC"], publishedAt: NOW - 5 * 60_000, firstSeenAt: NOW, link: "https://x.test" }], sources: [{ name: "Decrypt", ok: false }] });

test("one stream from every board: a house run's paper trade, funding, news, a wallet move, a graded call", async () => {
  const env = { LAB_STORE: kv() };
  const w = await composeWire(env, { dispatch: dispatch(BOARDS), news, now: NOW });
  assert.deepEqual(w.rows.map((r) => r.kind), ["FUNDING", "NEWS", "WALLET", "READ", "CALL"]);
  assert.equal(w.rows.find((r) => r.kind === "READ").title, "SOL: a registered read opened a paper short");
  assert.deepEqual(w.upcoming.map((r) => r.title), ["CPI m/m"]);
  assert.deepEqual(w.unread, ["news: Decrypt"]);
});

test("funding stays where it entered the stream: dated by first sight, not every build", async () => {
  const env = { LAB_STORE: kv() };
  await composeWire(env, { dispatch: dispatch(BOARDS), news, now: NOW });
  assert.equal(JSON.parse(env.LAB_STORE.m.get(WIRE_SEEN_KEY))["fund-RAY-LONG"], NOW);
  const later = await composeWire(env, { dispatch: dispatch(BOARDS), news, now: NOW + 2 * H });
  assert.equal(later.rows.find((r) => r.kind === "FUNDING").t, NOW);
});

test("a board that fails drops its rows and is named", async () => {
  const env = { LAB_STORE: kv() };
  const { "/smart/events": _drop, ...rest } = BOARDS;
  const w = await composeWire(env, { dispatch: dispatch(rest), news: async () => { throw new Error("x"); }, now: NOW });
  assert.ok(!w.rows.some((r) => r.kind === "WALLET" || r.kind === "NEWS"));
  assert.deepEqual(w.unread, ["news", "wallets"]);
});

test("served from a 60 s cache; other paths are not ours", async () => {
  const env = { LAB_STORE: kv() };
  let calls = 0;
  const d = async (p) => { calls++; return dispatch(BOARDS)(p); };
  const req = new Request("https://og.nexustradinglabs.com/intel/wire");
  await handleWire(["intel", "wire"], req, env, { dispatch: d, news, now: NOW });
  const n = calls;
  const res = await handleWire(["intel", "wire"], req, env, { dispatch: d, news, now: NOW + 30_000 });
  assert.equal(calls, n);
  assert.equal((await res.json()).rows.length, 5);
  assert.ok(env.LAB_STORE.m.has(WIRE_CACHE_KEY));
  assert.equal(await handleWire(["intel", "bell"], req, env, { dispatch: d }), null);
});

test("wired into the worker", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /import \{ handleWire \} from "\.\/routes-wire\.mjs"/);
  assert.match(src, /await handleWire\(parts, request, env, \{/);
});

// borst 2026-11-29 ("make the Lab Wire the home"): the board's own counts, in the payload. The paper peeks (`runs`) left
// the Wire 2026-12-10 (borst): open runs live on the Hero Table.
test("the pipeline line rides on the Wire, built with /proof's own rules; no paper peeks", async () => {
  const env = { LAB_STORE: kv() };
  const w = await composeWire(env, { dispatch: dispatch(BOARDS), news, now: NOW });
  assert.equal(w.v, 8);
  assert.deepEqual(w.pipeline, { counts: { cleared: 0, lead: 0, testing: 1 }, line: "0 cleared · 0 leads · 1 still testing" });
  assert.equal("runs" in w, false, "no paper peeks: the Hero Table is the one home for open runs");
  assert.ok(Array.isArray(w.paperRecent) && w.paperRecent.length <= 3, "the quiet state rides on the Wire");
  assert.deepEqual(w.coins.SOL.map((e) => [e.axis, e.open.side]), [["spot_absorb", "SHORT"]], "paper on one coin rides on the same reads");
  // A cleared read only on a RECORDED PASS that beat random, read through the verdicts route like /proof reads it.
  const paperSc = { axes: [{ name: "funding_basis_split", label: "BTC impulse" }], pipeline: { reads: [{ axis: "funding_basis_split", stage: "PAPER", paperWallet: "0x1", numbers: { events: 152 } }] } };
  const judged = { ...BOARDS, "/intel/axis-backtest": paperSc,
    "/signals/paper-verdicts": { ok: true, verdicts: { funding_basis_split: { recorded: true, verdict: "PASS", random: "BEAT", randomPct: 93, target: 30 } } } };
  const cleared = await composeWire({ LAB_STORE: kv() }, { dispatch: dispatch(judged), news, now: NOW });
  assert.equal(cleared.pipeline.line, "1 cleared · 0 leads · 0 still testing");
  const { "/signals/paper-verdicts": _j, ...noVerdict } = judged;
  const blind = await composeWire({ LAB_STORE: kv() }, { dispatch: dispatch(noVerdict), news, now: NOW });
  assert.equal(blind.pipeline.line, "0 cleared · 1 lead · 0 still testing", "no verdict read = not cleared");
  assert.ok(blind.unread.includes("paper verdicts"), "and the Wire says the verdicts are unread");
  const { "/intel/axis-backtest": _s, ...noBoard } = BOARDS;
  const unread = await composeWire({ LAB_STORE: kv() }, { dispatch: dispatch(noBoard), news, now: NOW });
  assert.equal(unread.pipeline, null, "an unread board = no counts, never zeros");
  assert.equal("runs" in unread, false);
  assert.equal(unread.coins, null, "an unread board = no per-coin view, never an empty one");
  assert.equal(unread.coinHistory, null, "an unread board = no history, never an empty one");
  assert.equal(typeof w.coinHistory, "object", "the coin panel's paper history rides on the Wire");
  assert.equal(WIRE_CACHE_KEY, "intel:wire:v8", "the payload changed (+ SURGE rows): the cache key moved with it");
  const src = readFileSync(new URL("./routes-wire.mjs", import.meta.url), "utf8");
  assert.match(src, /pipelineStatus\(sc, \{ judgments, locks: PROMOTION_LOCKS \}\)/);
  assert.doesNotMatch(src, /paperPeeks/);
});

test("macro prints out in the last 18h: the stored record + the calendar's not-yet-recorded release, one row a minute, in place", async () => {
  const env = { LAB_STORE: kv() };
  const AT = NOW - 30 * 60_000;
  const record = { v: 1, at: AT, createdAt: AT, btc: { from: 100_000, to: 100_500, pct: 0.5 }, items: [
    { title: "CPI m/m", impact: "High", forecast: "0.2%", previous: "0.4%", series: "CPI m/m", actual: "0.3%" },
  ] };
  const boards = { ...BOARDS, "/intel/calendar": { events: [
    { kind: "MACRO", at: AT, title: "CPI m/m", impact: "High", forecast: "0.2%" },
    { kind: "MACRO", at: AT, title: "Core CPI m/m", impact: "High", forecast: "0.3%" },
    { kind: "MACRO", at: NOW - 2 * H, title: "Core PCE Price Index m/m", impact: "High", forecast: "0.2%" },
    { kind: "MACRO", at: NOW + 2 * H, title: "FOMC", impact: "High" },
  ] } };
  const w = await composeWire(env, { dispatch: dispatch(boards), news, releases: async () => [record], now: NOW });
  assert.deepEqual(w.released.map((c) => c.id), [`macro-${AT}`, `macro-${NOW - 2 * H}`]);
  assert.deepEqual(w.released[0].items.map((i) => [i.title, i.actual, i.vs]), [["CPI m/m", "0.3%", "above"], ["Core CPI m/m", null, null]]);
  assert.equal(w.released[0].btcLine, "BTC +0.50% in the 15 min after (100,000 → 100,500)");
  assert.equal(w.released[0].paperLine, "Paper entries in the 30 min around release: 1 · open paper trades: 0");
  assert.deepEqual(w.upcoming.map((r) => r.title), ["FOMC"]);
  const macro = w.rows.filter((r) => r.kind === "MACRO");
  assert.deepEqual(macro.map((r) => r.id), [`macro-${AT}`, `macro-${NOW - 2 * H}`]);
  assert.equal(w.released[0].summary, null, "no brief stored yet: none served, none built per request");
  // The resolver stores the brief: the same id now carries it, and the stream row shows it in place.
  const briefed = { ...record, brief: { text: "CPI m/m printed 0.3%, above forecast 0.2% (previous 0.4%). BTC +0.50% in the 15 min after (100,000 → 100,500).", v: 1, by: "template", key: "k", at: NOW } };
  const wb = await composeWire({ LAB_STORE: kv() }, { dispatch: dispatch(boards), news, releases: async () => [briefed], now: NOW });
  assert.equal(wb.released[0].id, `macro-${AT}`);
  assert.equal(wb.released[0].summary, briefed.brief.text);
  assert.equal(wb.rows.find((r) => r.id === `macro-${AT}`).detail, briefed.brief.text);
  // An unreadable store is named; the calendar's releases still show (actuals not read).
  const w2 = await composeWire(env, { dispatch: dispatch(boards), news, releases: async () => { throw new Error("kv"); }, now: NOW });
  assert.ok(w2.unread.includes("macro prints"));
  assert.equal(w2.released.length, 2);
  assert.equal(w2.released[0].items[0].actual, null);
});

// borst 2026-12-11: the 15-minute volume-surge track graduated onto the Wire (BTC / ETH / SOL, 3 a day, plain words).
import { SURGE_STATE_KEY } from "./surgeWatch.mjs";
const SURGE_AT = NOW - 40 * 60_000;
const surgeState = (events) => JSON.stringify({ events });
const surgeEvent = (over = {}) => ({ id: "surge-crypto-majors-20261120-1715", group: "crypto-majors", first: SURGE_AT, last: SURGE_AT, members: { ETH: { t: SURGE_AT, rvol: 31.2, movePct: -2.2, impulse: 2.6 } }, ...over });

test("volume surges ride the stream as their own rows; the paper count is the true one", async () => {
  const env = { LAB_STORE: kv() };
  env.LAB_STORE.m.set(SURGE_STATE_KEY, surgeState([surgeEvent(), surgeEvent({ id: "surge-us-equity-20261120-1700", group: "us-equity", members: { NVDA: { t: SURGE_AT, rvol: 307, movePct: 3.1, impulse: 3 } } })]));
  const w = await composeWire(env, { dispatch: dispatch(BOARDS), news, now: NOW });
  const rows = w.rows.filter((r) => r.kind === "SURGE");
  assert.equal(rows.length, 1, "NVDA is off the track");
  assert.equal(rows[0].title, "ETH-PERP traded 31x its usual 15-minute volume");
  assert.match(rows[0].graded, /^A measured surge, not a read\./);
  assert.doesNotMatch(rows[0].detail, /paper/, "no paper read holds ETH here: nothing is claimed");
  assert.deepEqual(w.unread, ["news: Decrypt"], "a read surge log is not 'unread'");
  // A read holds SOL on paper in BOARDS: its surge row says so.
  env.LAB_STORE.m.set(SURGE_STATE_KEY, surgeState([surgeEvent({ members: { SOL: { t: SURGE_AT, rvol: 14, movePct: 1.1, impulse: 1.8 } } })]));
  const w2 = await composeWire(env, { dispatch: dispatch(BOARDS), news, now: NOW });
  assert.match(w2.rows.find((r) => r.kind === "SURGE").detail, /1 of our paper reads holds a SOL trade now\.$/);
});

test("no surge log yet = no rows and nothing unread; a log that will not read is named, and the Wire still builds", async () => {
  const none = await composeWire({ LAB_STORE: kv() }, { dispatch: dispatch(BOARDS), news, now: NOW });
  assert.equal(none.rows.some((r) => r.kind === "SURGE"), false);
  assert.equal(none.unread.includes("volume surges"), false);
  const bad = kv();
  bad.get = async (k) => { if (k === SURGE_STATE_KEY) throw new Error("kv down"); return null; };
  const w = await composeWire({ LAB_STORE: bad }, { dispatch: dispatch(BOARDS), news, now: NOW });
  assert.equal(w.rows.some((r) => r.kind === "SURGE"), false);
  assert.ok(w.unread.includes("volume surges"));
  assert.ok(w.rows.length >= 5, "every other row still serves");
});
