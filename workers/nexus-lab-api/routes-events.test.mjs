// GET /intel/calendar (routes-events.mjs). Run: node --test workers/nexus-lab-api/routes-events.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleEvents, composeEvents, EVENTS_CACHE_KEY, MACRO_CACHE_KEY, FF_URLS, FED_FOMC_URL } from "./routes-events.mjs";

const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const req = (p) => new Request(`https://og.nexustradinglabs.com${p}`);
const ok = (b) => new Response(typeof b === "string" ? b : JSON.stringify(b), { status: 200 });
const NOW = Date.parse("2026-11-15T12:00:00Z");
const THIS = [{ title: "CPI m/m", country: "USD", date: "2026-11-18T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.4%" }];
const NEXT = [{ title: "FOMC Statement", country: "USD", date: "2026-11-25T14:00:00-05:00", impact: "High" }];
const BOARD = { catalysts: [{ question: "Fed hike in December?", yesProbPct: 86.5, endDate: "2026-12-09T23:59:00Z", impacts: [{ coin: "BTC" }] }] };
const dispatch = async (p) => (p === "/intel/catalysts-board" ? ok(BOARD) : new Response("x", { status: 404 }));
// The Fed's FOMC calendar page, as its year panels are built (2026's real schedule; no meeting falls 14–30 Nov).
const meeting = (m, d) => `<div class="row fomc-meeting"><div class="fomc-meeting__month col-xs-5 col-sm-3 col-md-2"><strong>${m}</strong></div><div class="fomc-meeting__date col-xs-4 col-sm-9 col-md-10 col-lg-1">${d}</div><div class="col-xs-12 col-md-4 col-lg-4 fomc-meeting__minutes">Minutes</div></div>`;
const yearPanel = (y, rows) => `<div class="panel panel-default"><div class="panel-heading"><h4><a id="${y}">${y} FOMC Meetings</a></h4></div>${rows.map(([m, d]) => meeting(m, d)).join("")}</div>`;
const SCHEDULE_2026 = [["January", "27-28"], ["March", "17-18*"], ["April", "28-29"], ["June", "16-17*"], ["July", "28-29"], ["September", "15-16*"], ["October", "27-28"], ["December", "8-9*"]];
const FED_HTML = `<html><body><h3>Meeting calendars, statements, and minutes</h3>${yearPanel(2027, [["January", "26-27"], ["March", "16-17*"]])}${yearPanel(2026, SCHEDULE_2026)}</body></html>`;
const ff = (thisWeek, nextWeek) => async (u) => (u === FF_URLS[0] ? thisWeek() : u === FF_URLS[1] ? nextWeek() : u === FED_FOMC_URL ? ok(FED_HTML) : new Response("x", { status: 404 }));

test("both weeks of macro + the Catalysts markets, in time order", async () => {
  const env = { LAB_STORE: kv() };
  const b = await composeEvents(env, { dispatch, fetchImpl: ff(() => ok(THIS), () => ok(NEXT)), now: NOW });
  assert.deepEqual(b.events.map((e) => e.title), ["CPI m/m", "FOMC Statement", "Fed hike in December?"]);
  assert.deepEqual(b.unread, []);
  assert.ok(env.LAB_STORE.m.has(MACRO_CACHE_KEY));
});

test("the feed is read at most once an hour; a refusal backs off an hour and serves the last good copy (7 days)", async () => {
  const env = { LAB_STORE: kv() };
  let calls = 0;
  const counting = ff(() => { calls++; return ok(THIS); }, () => ok([]));
  await composeEvents(env, { dispatch, fetchImpl: counting, now: NOW });
  await composeEvents(env, { dispatch, fetchImpl: counting, now: NOW + 30 * 60e3 });
  assert.equal(calls, 1, "served from the hour cache");
  let refusedCalls = 0;
  const refused = ff(() => { refusedCalls++; return new Response("slow down", { status: 429 }); }, () => new Response("x", { status: 429 }));
  const stale = await composeEvents(env, { dispatch, fetchImpl: refused, now: NOW + 2 * 3.6e6 });
  assert.equal(stale.macroStale, true);
  assert.equal(stale.macroAt, NOW, "the reply says how old the copy is");
  assert.equal(stale.events[0].title, "CPI m/m");
  assert.equal(stale.macroError, "http 429");
  await composeEvents(env, { dispatch, fetchImpl: refused, now: NOW + 2.5 * 3.6e6 });
  assert.equal(refusedCalls, 1, "no retry within the hour after a refusal");
  await composeEvents(env, { dispatch, fetchImpl: refused, now: NOW + 3.1 * 3.6e6 });
  assert.equal(refusedCalls, 2, "retried once the hour is up");
  const late = await composeEvents(env, { dispatch, fetchImpl: refused, now: NOW + 3 * 86.4e6 });
  assert.equal(late.macroStale, true, "a 3-day-old good copy still serves");
  const gone = await composeEvents(env, { dispatch, fetchImpl: ff(() => ok("<html>"), () => ok("<html>")), now: NOW + 8 * 86.4e6 });
  assert.deepEqual(gone.unread, ["macro"], "never an empty week passed off as quiet");
  assert.equal(gone.macroError, "not json", "the reply names why the feed failed");
  const denied = await composeEvents({ LAB_STORE: kv() }, { dispatch, fetchImpl: async () => new Response("x", { status: 403 }), now: NOW });
  assert.equal(denied.macroError, "http 403; fed: http 403", "each failing source named");
  const noNext = await composeEvents({ LAB_STORE: kv() }, { dispatch, fetchImpl: ff(() => ok(THIS), () => new Response("x", { status: 404 })), now: NOW });
  assert.deepEqual(noNext.unread, [], "next week's file missing (it posts late in the week) is not a failure");
});

test("route: cached 5 min; nothing cached when both sources fail; other paths pass", async () => {
  const env = { LAB_STORE: kv() };
  const r = await handleEvents(["intel", "calendar"], req("/intel/calendar"), env, { dispatch, fetchImpl: ff(() => ok(THIS), () => ok(NEXT)), now: NOW });
  assert.equal((await r.json()).events.length, 3);
  assert.ok(env.LAB_STORE.m.has(EVENTS_CACHE_KEY));
  const dead = { LAB_STORE: kv() };
  const d = await handleEvents(["intel", "calendar"], req("/intel/calendar"), dead, { dispatch: async () => new Response("x", { status: 500 }), fetchImpl: async () => new Response("x", { status: 500 }), now: NOW });
  assert.deepEqual((await d.json()).unread, ["macro", "fed", "markets"]);
  assert.ok(!dead.LAB_STORE.m.has(EVENTS_CACHE_KEY));
  assert.equal(await handleEvents(["intel", "market"], req("/intel/market"), env, {}), null);
  assert.equal(await handleEvents(["intel", "events"], req("/intel/events"), env, {}), null, "the older Polymarket events corner keeps its path");
  assert.equal(await handleEvents(["intel", "events", "history"], req("/intel/events/history"), env, {}), null);
});

test("index.js routes it through the worker's own handler", () => {
  assert.match(readFileSync(new URL("./index.js", import.meta.url), "utf8"), /handleEvents\(parts, request, env, \{\s*dispatch: \(path\) => worker\.fetch\(/);
});

// ── Keyed sources (FRED dates, BLS v2 + BEA + FRED previous values), ForexFactory as the fallback ──────────────────
import { readFred, readBlsCalendar, readBea, KEYED_CACHE_KEY, KEYED_FAIL_KEY } from "./routes-events.mjs";

const KEYS = { FRED_API_KEY: "fredKEY-0123456789abcdef", BLS_API_KEY: "blsKEY-0123456789abcdef", BEA_API_KEY: "beaKEY-0123456789-ABCDEF" };
const FRED_REPLY = { count: 2, release_dates: [
  { release_id: 10, release_name: "Consumer Price Index", date: "2026-11-18" },
  { release_id: 53, release_name: "Gross Domestic Product", date: "2026-11-26" },
] };
const FED_OBS = { observations: [{ date: "2026-11-14", value: "4.00" }, { date: "2026-11-13", value: "4.00" }] };
const BLS_REPLY = { status: "REQUEST_SUCCEEDED", Results: { series: [
  { seriesID: "CUSR0000SA0", data: [{ year: "2026", period: "M09", value: "325.100" }, { year: "2026", period: "M08", value: "324.200" }] },
] } };
const BEA_GDP = { BEAAPI: { Results: { Data: [{ LineNumber: "1", LineDescription: "Gross domestic product", TimePeriod: "2026Q3", DataValue: "4.3" }] } } };
const BEA_PCE = { BEAAPI: { Results: { Data: [{ LineNumber: "25", LineDescription: "PCE excluding food and energy", TimePeriod: "2026M09", DataValue: "126.2" }] } } };

/** One fake network: each host answers from a table; every URL + body is kept so a test can look for a key in it. */
function net(over = {}) {
  const seen = [];
  const answer = {
    fred: () => ok(FRED_REPLY), fedobs: () => ok(FED_OBS), bls: () => ok(BLS_REPLY),
    beaQ: () => ok(BEA_GDP), beaM: () => ok(BEA_PCE), ff0: () => ok(THIS), ff1: () => ok(NEXT), fed: () => ok(FED_HTML), ...over,
  };
  const fetchImpl = async (url, init) => {
    seen.push({ url, body: init?.body ?? null });
    if (url.startsWith("https://api.stlouisfed.org/fred/releases/dates")) return answer.fred(url);
    if (url.startsWith("https://api.stlouisfed.org/fred/series/observations")) return answer.fedobs(url);
    if (url.startsWith("https://api.bls.gov/publicAPI/v2/")) return answer.bls(url, init);
    if (url.startsWith("https://apps.bea.gov/api/data/")) return /TableName=T10101/.test(url) ? answer.beaQ(url) : answer.beaM(url);
    if (url === FF_URLS[0]) return answer.ff0();
    if (url === FF_URLS[1]) return answer.ff1();
    if (url === FED_FOMC_URL) return answer.fed(url);
    return new Response("x", { status: 404 });
  };
  return { fetchImpl, seen };
}
const status = (n, body = "x") => () => new Response(body, { status: n });
const notJson = () => ok("<html>oops</html>");

test("FRED fetcher: bad key, 429, bad JSON, empty list", async () => {
  const k = KEYS.FRED_API_KEY;
  const bad = await readFred(net({ fred: status(400, JSON.stringify({ error_code: 400, error_message: "Bad Request. The value for variable api_key is not registered." })) }).fetchImpl, k, NOW);
  assert.deepEqual(bad, { data: null, err: "http 400" });
  assert.deepEqual(await readFred(net({ fred: status(429) }).fetchImpl, k, NOW), { data: null, err: "http 429" });
  assert.deepEqual(await readFred(net({ fred: notJson }).fetchImpl, k, NOW), { data: null, err: "not json" });
  assert.equal((await readFred(net({ fred: () => ok({ error_code: 400, error_message: "x" }) }).fetchImpl, k, NOW)).err, "fred error 400");
  const empty = await readFred(net({ fred: () => ok({ count: 0, release_dates: [] }) }).fetchImpl, k, NOW);
  assert.deepEqual(empty.data.dates, [], "an empty list is a read: no releases in the window");
  assert.equal(empty.err, null);
  const n = net();
  const good = await readFred(n.fetchImpl, k, NOW);
  assert.deepEqual(good.data.dates.map((d) => d.id), [10, 53]);
  assert.deepEqual(good.data.fed, [{ date: "2026-11-14", value: 4 }, { date: "2026-11-13", value: 4 }]);
  assert.match(n.seen[0].url, /realtime_start=2026-11-14&include_release_dates_with_no_data=true/);
});

test("FRED pages: follows offset to the window's end, never more than 3 pages", async () => {
  let pages = 0;
  const page = (url) => {
    pages++;
    const off = Number(new URL(url).searchParams.get("offset"));
    return ok({ count: 5000, release_dates: [{ release_id: 10, release_name: "Consumer Price Index", date: off ? "2026-11-20" : "2026-11-18" }, { release_id: 1, release_name: "x", date: "2026-11-19" }] });
  };
  const r = await readFred(net({ fred: page }).fetchImpl, KEYS.FRED_API_KEY, NOW);
  assert.equal(pages, 3);
  assert.equal(r.data.dates.length, 3);
});

test("BLS fetcher: bad key, 429, bad JSON, empty list; the key rides in the body, and the day's counter is shared", async () => {
  const k = KEYS.BLS_API_KEY;
  const env = () => ({ LAB_STORE: kv() });
  assert.deepEqual(await readBlsCalendar(env(), net({ bls: () => ok({ status: "REQUEST_NOT_PROCESSED", message: ["Invalid key"] }) }).fetchImpl, k, NOW), { data: null, err: "not processed" });
  assert.deepEqual(await readBlsCalendar(env(), net({ bls: status(429) }).fetchImpl, k, NOW), { data: null, err: "http 429" });
  assert.equal((await readBlsCalendar(env(), net({ bls: notJson }).fetchImpl, k, NOW)).data, null);
  assert.deepEqual(await readBlsCalendar(env(), net({ bls: () => ok({ status: "REQUEST_SUCCEEDED", Results: { series: [] } }) }).fetchImpl, k, NOW), { data: {}, err: null });
  const e = env(), n = net();
  const r = await readBlsCalendar(e, n.fetchImpl, k, NOW);
  assert.deepEqual(r.data.CUSR0000SA0, { "2026-09": 325.1, "2026-08": 324.2 });
  const body = JSON.parse(n.seen[0].body);
  assert.equal(body.registrationkey, k);
  assert.equal(body.startyear, "2024", "y/y in January needs two years back");
  assert.ok(!n.seen[0].url.includes(k), "never in the URL");
  assert.equal(e.LAB_STORE.m.get("macro:bls:day:2026-11-15"), "1");
  e.LAB_STORE.m.set("macro:bls:day:2026-11-15", "400");
  assert.deepEqual(await readBlsCalendar(e, n.fetchImpl, k, NOW), { data: null, err: "day cap" });
});

test("BEA fetcher: bad key, 429, bad JSON, empty list", async () => {
  const k = KEYS.BEA_API_KEY;
  const badKey = () => ok({ BEAAPI: { Results: { Error: { APIErrorCode: "3", APIErrorDescription: "Invalid API UserId" } } } });
  assert.deepEqual(await readBea(net({ beaQ: badKey, beaM: badKey }).fetchImpl, k, NOW), { data: null, err: "bea error 3" });
  assert.deepEqual(await readBea(net({ beaQ: status(429), beaM: status(429) }).fetchImpl, k, NOW), { data: null, err: "http 429" });
  assert.deepEqual(await readBea(net({ beaQ: notJson, beaM: notJson }).fetchImpl, k, NOW), { data: null, err: "not json" });
  const empty = () => ok({ BEAAPI: { Results: { Data: [] } } });
  assert.deepEqual(await readBea(net({ beaQ: empty, beaM: empty }).fetchImpl, k, NOW), { data: null, err: "no rows" });
  const half = await readBea(net({ beaM: status(500) }).fetchImpl, k, NOW);
  assert.deepEqual(half.data, { gdp: { "2026Q3": 4.3 }, corePce: null }, "one table is enough to serve what it holds");
  assert.deepEqual((await readBea(net().fetchImpl, k, NOW)).data, { gdp: { "2026Q3": 4.3 }, corePce: { "2026-09": 126.2 } });
});

test("keyed first, ForexFactory fills: one CPI row at FRED's time with FF's forecast and the official previous", async () => {
  const env = { LAB_STORE: kv(), ...KEYS };
  const rate = { title: "Federal Funds Rate", country: "USD", date: "2026-11-25T14:00:00-05:00", impact: "High", forecast: "3.75%", previous: "4.25%" };
  const b = await composeEvents(env, { dispatch, fetchImpl: net({ ff1: () => ok([...NEXT, rate]) }).fetchImpl, now: NOW });
  const cpi = b.events.filter((e) => e.title === "CPI m/m");
  assert.equal(cpi.length, 1);
  assert.deepEqual(cpi[0], { kind: "MACRO", at: Date.parse("2026-11-18T13:30:00Z"), title: "CPI m/m", impact: "High", forecast: "0.3%", previous: "0.3%" });
  assert.equal(b.events.filter((e) => e.title === "FOMC Statement").length, 1, "the FOMC comes from FF alone");
  assert.equal(b.events.find((e) => e.title === "Federal Funds Rate").previous, "4.00%");
  assert.equal(b.events.find((e) => e.title === "GDP q/q").previous, "4.3%");
  assert.deepEqual(b.unread, []);
  assert.deepEqual(Object.keys(b.sources), ["fred", "bls", "bea", "fed", "macro", "markets"], "the keyed feeds are named");
  for (const s of Object.values(b.sources)) assert.deepEqual(Object.keys(s).sort(), ["name", "url"]);
  for (const src of ["fred", "bls", "bea"]) assert.ok(env.LAB_STORE.m.has(KEYED_CACHE_KEY(src)));
  assert.equal(b.macroError, null);
});

test("the response shape is unchanged: the same top-level keys and row keys with and without keys", async () => {
  const withKeys = await composeEvents({ LAB_STORE: kv(), ...KEYS }, { dispatch, fetchImpl: net().fetchImpl, now: NOW });
  const without = await composeEvents({ LAB_STORE: kv() }, { dispatch, fetchImpl: net().fetchImpl, now: NOW });
  const TOP = ["builtAt", "events", "macroAt", "macroError", "macroStale", "sources", "unread", "v"];
  assert.deepEqual(Object.keys(withKeys).sort(), TOP);
  assert.deepEqual(Object.keys(without).sort(), TOP);
  assert.deepEqual(Object.keys(without.sources), ["fed", "macro", "markets"], "no key = ForexFactory + the Fed's own (keyless) FOMC page");
  for (const e of [...withKeys.events, ...without.events]) {
    assert.deepEqual(Object.keys(e).sort(), e.kind === "MACRO" ? ["at", "forecast", "impact", "kind", "previous", "title"] : ["at", "category", "coins", "kind", "title", "yesPct"]);
  }
});

test("each keyed source is cached an hour, backs off an hour after a refusal, serves its last good copy, and is named when unread", async () => {
  const env = { LAB_STORE: kv(), ...KEYS };
  let fredCalls = 0;
  const counted = net({ fred: () => { fredCalls++; return ok(FRED_REPLY); } });
  await composeEvents(env, { dispatch, fetchImpl: counted.fetchImpl, now: NOW });
  await composeEvents(env, { dispatch, fetchImpl: counted.fetchImpl, now: NOW + 30 * 60e3 });
  assert.equal(fredCalls, 1);
  let refused = 0;
  const down = net({ fred: () => { refused++; return new Response("x", { status: 429 }); }, bls: status(429), beaQ: status(429), beaM: status(429) });
  const stale = await composeEvents(env, { dispatch, fetchImpl: down.fetchImpl, now: NOW + 2 * 3.6e6 });
  assert.equal(stale.macroStale, true, "FRED's last good dates still serve");
  assert.equal(stale.macroAt, NOW);
  assert.match(stale.macroError, /^fred: http 429; bls: http 429; bea: http 429$/, "the Fed's page still read: not named");
  assert.equal(stale.events.filter((e) => e.title === "CPI m/m").length, 1);
  await composeEvents(env, { dispatch, fetchImpl: down.fetchImpl, now: NOW + 2.5 * 3.6e6 });
  assert.equal(refused, 1, "no retry inside the hour");
  assert.ok(env.LAB_STORE.m.has(KEYED_FAIL_KEY("fred")));

  // Nothing ever read from FRED: named; FF still fills the week, so the macro calendar isn't unread.
  const fresh = { LAB_STORE: kv(), ...KEYS };
  const noFred = await composeEvents(fresh, { dispatch, fetchImpl: net({ fred: status(400), fedobs: status(400) }).fetchImpl, now: NOW });
  assert.deepEqual(noFred.unread, ["fred"]);
  assert.equal(noFred.events.find((e) => e.title === "CPI m/m").at, Date.parse(THIS[0].date), "ForexFactory's time when FRED is unread");
  // FF down, FRED up: FF is named, the official rows stand on their own.
  const noFF = await composeEvents({ LAB_STORE: kv(), ...KEYS }, { dispatch, fetchImpl: net({ ff0: status(403), ff1: status(403) }).fetchImpl, now: NOW });
  assert.deepEqual(noFF.unread, ["forexfactory"]);
  assert.equal(noFF.events.find((e) => e.title === "CPI m/m").forecast, null);
  // Everything down, markets too: every source named, nothing cached at the route.
  const dead = { LAB_STORE: kv(), ...KEYS };
  const all = await handleEvents(["intel", "calendar"], req("/intel/calendar"), dead, { dispatch: async () => new Response("x", { status: 500 }), fetchImpl: async () => new Response("x", { status: 500 }), now: NOW });
  assert.deepEqual((await all.json()).unread, ["macro", "fred", "bls", "bea", "fed", "markets"]);
  assert.ok(!dead.LAB_STORE.m.has(EVENTS_CACHE_KEY));
});

test("no key value ever reaches a reply, a stored value or a log line, even when an error echoes the URL", async () => {
  const lines = [];
  const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(orig)) console[k] = (...a) => lines.push(a.map(String).join(" "));
  try {
    const echo = (url) => { throw new Error(`connect failed for ${url}`); };
    const blsEcho = (url, init) => { throw new Error(`refused ${init?.body}`); };
    const runs = [
      net({ fred: echo, fedobs: echo, bls: blsEcho, beaQ: echo, beaM: echo }),
      net({ fred: (u) => ok({ error_code: 400, error_message: `bad ${u}` }), beaQ: () => ok({ BEAAPI: { Error: { APIErrorCode: KEYS.BEA_API_KEY } } }), beaM: status(429) }),
      net(),
    ];
    const env = { LAB_STORE: kv(), ...KEYS };
    const snapshots = [];
    for (const [i, n] of runs.entries()) {
      const r = await handleEvents(["intel", "calendar"], req("/intel/calendar"), env, { dispatch, fetchImpl: n.fetchImpl, now: NOW + i * 2 * 3.6e6 });
      const text = await r.text();
      snapshots.push(text, [...env.LAB_STORE.m.values()].join("\n"));
      for (const v of Object.values(KEYS)) {
        assert.ok(!text.includes(v), `reply ${i} carries no key`);
        assert.ok(!text.includes(encodeURIComponent(v)));
      }
    }
    const stored = snapshots.join("\n");
    for (const v of Object.values(KEYS)) {
      assert.ok(!stored.includes(v), "no key in KV or a reply, at any point");
      assert.ok(!stored.includes(v.slice(0, 10)), "nor a cut-off piece of one");
      assert.ok(!lines.join("\n").includes(v), "no key in a log line");
    }
    assert.match(snapshots[0], /fred: fetch: connect failed for https:\/\/api\.stlouisfed\.org\/fred\/releases\/dates\?api_key=\[key\]/, "the echoed key was redacted in the reply");
  } finally { Object.assign(console, orig); }
});

test("FOMC: the Fed's page dates the decision (14:00 ET), FF's twin adds its forecast, FRED the previous; a broken page = FF's row + 'fed' named", async () => {
  const dec = Date.parse("2026-12-04T12:00:00Z");
  const rate = { title: "Federal Funds Rate", country: "USD", date: "2026-12-09T14:00:00-05:00", impact: "High", forecast: "3.50%", previous: "3.50%" };
  const obs = { observations: [{ date: "2026-12-03", value: "3.75" }] };
  const run = (over, env = { LAB_STORE: kv(), ...KEYS }) => composeEvents(env, { dispatch, now: dec,
    fetchImpl: net({ fred: () => ok({ count: 0, release_dates: [] }), fedobs: () => ok(obs), ff0: () => ok([rate]), ff1: () => ok([]), ...over }).fetchImpl });
  const b = await run({});
  const rows = b.events.filter((e) => e.title === "Federal Funds Rate");
  assert.deepEqual(rows, [{ kind: "MACRO", at: Date.parse("2026-12-09T19:00:00Z"), title: "Federal Funds Rate", impact: "High", forecast: "3.50%", previous: "3.75%" }]);
  assert.deepEqual(b.unread, []);
  // Without FF, the Fed's own row stands alone (no forecast).
  const noFF = await run({ ff0: status(403), ff1: status(403) });
  assert.equal(noFF.events.find((e) => e.title === "Federal Funds Rate").at, Date.parse("2026-12-09T19:00:00Z"));
  // A page that doesn't parse: FF's row stays as it was, and the Fed's page is named.
  const broken = await run({ fed: () => ok("<html><body>We are updating this page.</body></html>") });
  assert.deepEqual(broken.unread, ["fed"]);
  assert.equal(broken.events.filter((e) => e.title === "Federal Funds Rate").length, 1);
  assert.match(broken.macroError, /fed: page didn't read as a schedule/);
  // Keyless: the Fed's page needs no key and is read the same way.
  const keyless = await composeEvents({ LAB_STORE: kv() }, { dispatch, now: dec, fetchImpl: net({ ff0: () => ok([rate]), ff1: () => ok([]) }).fetchImpl });
  assert.equal(keyless.events.filter((e) => e.title === "Federal Funds Rate").length, 1);
  assert.equal(keyless.events.find((e) => e.title === "Federal Funds Rate").forecast, "3.50%");
});

test("a catalyst board that couldn't read Polymarket makes its markets unread, never an empty week (sweep 2026-12-06)", async () => {
  const failed = async (p) => (p === "/intel/catalysts-board" ? ok({ count: 0, catalysts: [], unread: ["polymarket"], error: "polymarket unread (every page failed)" }) : new Response("x", { status: 404 }));
  const b = await composeEvents({ LAB_STORE: kv() }, { dispatch: failed, fetchImpl: ff(() => ok(THIS), () => ok(NEXT)), now: NOW });
  assert.ok(b.unread.includes("markets"));
  assert.deepEqual(b.events.map((e) => e.title), ["CPI m/m", "FOMC Statement"], "the macro rows still show");
  const partial = async (p) => (p === "/intel/catalysts-board" ? ok({ ...BOARD, unread: ["polymarket (2 of 4 pages)"] }) : new Response("x", { status: 404 }));
  const p = await composeEvents({ LAB_STORE: kv() }, { dispatch: partial, fetchImpl: ff(() => ok(THIS), () => ok(NEXT)), now: NOW });
  assert.ok(p.unread.includes("markets"), "missing pages are named");
  assert.ok(p.events.some((e) => e.title === "Fed hike in December?"), "the pages that read still show");
});

test("the route joins the resolver's actual onto a cached board at once; a store that won't answer = unread, never pending", async () => {
  const { MACRO_RECORD_KEY } = await import("./macroResolve.mjs");
  const at = NOW - 60_000;
  const store = kv();
  const row = { kind: "MACRO", at, title: "Core PCE Price Index m/m", impact: "High", forecast: "0.2%", previous: "0.3%" };
  store.m.set(EVENTS_CACHE_KEY, JSON.stringify({ v: 1, builtAt: NOW - 60_000, events: [row], unread: [] }));
  const get = async (LAB_STORE = store) => (await (await handleEvents(["intel", "calendar"], new Request("https://x/intel/calendar"), { LAB_STORE }, { now: NOW })).json()).events[0];
  assert.deepEqual(await get(), row, "no record yet: the row as it was");
  store.m.set(MACRO_RECORD_KEY(at), JSON.stringify({ at, items: [{ title: row.title, actual: "0.2%" }] }));
  assert.deepEqual(await get(), { ...row, actual: "0.2%" }, "inside the board's own 5 minutes");
  assert.equal(JSON.parse(store.m.get(EVENTS_CACHE_KEY)).events[0].actual, undefined, "joined per request, not stored in the board");
  const down = { ...store, get: async (k) => { if (k.startsWith("macro:release:")) throw new Error("kv"); return store.get(k); } };
  assert.deepEqual(await get(down), { ...row, actualUnread: true });
});
