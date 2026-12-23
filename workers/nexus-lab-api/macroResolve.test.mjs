// Macro releases, recorded (macroResolve.mjs). Run: node --test workers/nexus-lab-api/macroResolve.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { runMacroResolve, readReleases, MACRO_RECORD_KEY, MACRO_INDEX_KEY, MACRO_BLS_DAY_KEY, MACRO_FED_KEY, MACRO_BEA_KEY, MACRO_GDP_KEY, BLS_DAY_CAP_KEYLESS } from "./macroResolve.mjs";

const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
const M = 60_000, H = 60 * M;
const AT = Date.parse("2026-11-12T13:30:00Z");
const ev = (title, at = AT) => ({ kind: "MACRO", at, title, impact: "High", forecast: "0.2%", previous: "0.4%" });
const CAL = { events: [ev("CPI m/m"), ev("Core CPI m/m"), ev("ISM Services PMI", AT + H), { kind: "MARKET", at: AT, title: "x" }] };
const dispatch = (cal = CAL) => async (p) => (p === "/intel/calendar" ? ok(cal) : new Response("x", { status: 404 }));
const row = (m, v) => ({ year: "2026", period: `M${m}`, value: v });
const BLS = { status: "REQUEST_SUCCEEDED", Results: { series: [
  { seriesID: "CUSR0000SA0", data: [row("10", "325.100"), row("09", "324.200")] },
  { seriesID: "CUSR0000SA0L1E", data: [row("09", "330.330"), row("08", "329.700")] }, // core's month not posted yet
] } };
const blsFetch = (calls, reply = BLS) => async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return ok(reply); };
const bars = (calls) => async (coin, from, to, res) => {
  calls.push({ coin, from, to, res });
  return [{ t: AT - M, o: 1, h: 1, l: 1, c: 100_000 }, { t: AT + 14 * M, o: 1, h: 1, l: 1, c: 100_500 }];
};

test("records each release once per minute, reads what BLS has posted, never what it hasn't", async () => {
  const env = { LAB_STORE: kv(), BLS_API_KEY: "k" };
  const calls = [], barCalls = [];
  const now = AT + 5 * M;
  const r = await runMacroResolve(env, { dispatch: dispatch(), fetchImpl: blsFetch(calls), bars: bars(barCalls), now });
  assert.deepEqual(r, { created: 1, actuals: 1, btc: 0, bls: "read" }, "ISM is an hour ahead: not out yet");
  assert.equal(calls.length, 1, "one batched request");
  assert.match(calls[0].url, /\/v2\//);
  assert.deepEqual(calls[0].body.seriesid, ["CUSR0000SA0", "CUSR0000SA0L1E"]);
  assert.equal(calls[0].body.registrationkey, "k");
  assert.equal(barCalls.length, 0, "BTC's window isn't closed yet");
  const rec = JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(AT)));
  assert.deepEqual(rec.items.map((i) => [i.title, i.actual]), [["CPI m/m", "0.3%"], ["Core CPI m/m", null]]);
  assert.deepEqual(JSON.parse(env.LAB_STORE.m.get(MACRO_INDEX_KEY)), [AT]);
  assert.equal(env.LAB_STORE.m.get(MACRO_BLS_DAY_KEY("2026-11-12")), "1");

  // Next run: core posted, BTC's window closed. Filled fields stay; only the blanks fill.
  const later = { ...BLS, Results: { series: [
    { seriesID: "CUSR0000SA0L1E", data: [row("10", "331.000"), row("09", "330.330")] },
    { seriesID: "CUSR0000SA0", data: [row("10", "999"), row("09", "324.200")] },
  ] } };
  const calls2 = [];
  const r2 = await runMacroResolve(env, { dispatch: dispatch(), fetchImpl: blsFetch(calls2, later), bars: bars(barCalls), now: AT + 20 * M });
  assert.deepEqual(r2, { created: 0, actuals: 1, btc: 1, bls: "read", briefs: 1 }, "both actuals + BTC in: the brief is written");
  assert.deepEqual(calls2[0].body.seriesid, ["CUSR0000SA0L1E"], "only what's still unread");
  const rec2 = JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(AT)));
  assert.deepEqual(rec2.items.map((i) => i.actual), ["0.3%", "0.2%"], "CPI m/m kept its first read");
  assert.deepEqual([rec2.btc.from, rec2.btc.to, rec2.btc.pct], [100_000, 100_500, 0.5]);
  assert.deepEqual(barCalls[0], { coin: "BTC", from: AT - 2 * M, to: AT + 16 * M, res: 1 });
  assert.equal(rec2.brief.text, "CPI m/m printed 0.3%, above forecast 0.2% (previous 0.4%); Core CPI m/m printed 0.2%, in line with forecast 0.2% (previous 0.4%). BTC +0.50% in the 15 min after (100,000 → 100,500).");
  assert.equal(rec2.brief.by, "template");

  // Nothing left to read = no request; the record outlives the calendar's 6h window.
  const calls3 = [];
  const r3 = await runMacroResolve(env, { dispatch: dispatch({ events: [] }), fetchImpl: blsFetch(calls3), bars: bars([]), now: AT + 8 * H });
  assert.deepEqual(r3, { created: 0, actuals: 0, btc: 0, bls: null }, "same inputs: the stored brief is not rebuilt");
  assert.equal(calls3.length, 0);
  assert.equal((await readReleases(env, AT + 8 * H)).length, 1);
  assert.equal((await readReleases(env, AT + 19 * H)).length, 0, "off the Wire after 18h");
});

test("no key = the keyless endpoint under a small daily cap; a refusal reads nothing", async () => {
  const env = { LAB_STORE: kv() };
  const calls = [];
  const r = await runMacroResolve(env, { dispatch: dispatch(), fetchImpl: blsFetch(calls, { status: "REQUEST_NOT_PROCESSED" }), bars: bars([]), now: AT + 5 * M });
  assert.equal(r.bls, "not processed");
  assert.match(calls[0].url, /\/v1\//);
  assert.equal(calls[0].body.registrationkey, undefined);
  assert.deepEqual(JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(AT))).items.map((i) => i.actual), [null, null]);
  env.LAB_STORE.m.set(MACRO_BLS_DAY_KEY("2026-11-12"), String(BLS_DAY_CAP_KEYLESS));
  const calls2 = [];
  const r2 = await runMacroResolve(env, { dispatch: dispatch(), fetchImpl: blsFetch(calls2), bars: bars([]), now: AT + 10 * M });
  assert.equal(r2.bls, "day cap");
  assert.equal(calls2.length, 0);
});

test("an unread calendar records nothing new and says so; a release first seen past 6h isn't recorded", async () => {
  const env = { LAB_STORE: kv() };
  const r = await runMacroResolve(env, { dispatch: async () => new Response("x", { status: 500 }), fetchImpl: blsFetch([]), bars: bars([]), now: AT + 5 * M });
  assert.equal(r.calendar, "unread");
  assert.equal(r.created, 0);
  const r2 = await runMacroResolve(env, { dispatch: dispatch(), fetchImpl: blsFetch([]), bars: bars([]), now: AT + 7 * H + M });
  assert.equal(r2.created, 0, "CPI 7h old, ISM 6h 1m old");
});

test("one run at a time: a held lease = skipped, nothing read", async () => {
  const held = { get: () => ({ fetch: async () => Response.json({ ok: false, until: Date.now() + 60_000 }) }), idFromName: (n) => n };
  const calls = [];
  const r = await runMacroResolve({ LAB_STORE: kv(), NEXUS_LOCK: held }, { dispatch: dispatch(), fetchImpl: blsFetch(calls), bars: bars([]), now: AT + 5 * M, lockOpts: { waitMs: 0 } });
  assert.deepEqual(r, { skipped: "busy" });
  assert.equal(calls.length, 0);
});

test("a recorded release the calendar stops listing inside its 6h window is withdrawn from the Wire (2026-12-04 daily FOMC rows)", async () => {
  const env = { LAB_STORE: kv() };
  const phantom = { events: [ev("CPI m/m"), ev("FOMC Statement", AT + 30 * M)] };
  await runMacroResolve(env, { dispatch: dispatch(phantom), fetchImpl: blsFetch([]), bars: bars([]), now: AT + 31 * M });
  assert.deepEqual(JSON.parse(env.LAB_STORE.m.get(MACRO_INDEX_KEY)), [AT, AT + 30 * M]);
  const r = await runMacroResolve(env, { dispatch: dispatch({ events: [ev("CPI m/m")], unread: [] }), fetchImpl: blsFetch([]), bars: bars([]), now: AT + 40 * M });
  assert.equal(r.withdrawn, 1);
  assert.deepEqual(JSON.parse(env.LAB_STORE.m.get(MACRO_INDEX_KEY)), [AT]);
  assert.deepEqual((await readReleases(env, AT + 41 * M)).map((x) => x.at), [AT]);
  // An unread macro calendar withdraws nothing.
  const env2 = { LAB_STORE: kv() };
  await runMacroResolve(env2, { dispatch: dispatch(phantom), fetchImpl: blsFetch([]), bars: bars([]), now: AT + 31 * M });
  const r2 = await runMacroResolve(env2, { dispatch: dispatch({ events: [], unread: ["macro"] }), fetchImpl: blsFetch([]), bars: bars([]), now: AT + 40 * M });
  assert.equal(r2.withdrawn, undefined);
  assert.equal(JSON.parse(env2.LAB_STORE.m.get(MACRO_INDEX_KEY)).length, 2);
});

test("FOMC actual: FRED DFEDTARU fills it the morning after, never the meeting day's own (stale) observation", async () => {
  const KEY = "fred-test-key-0123456789";
  const env = { LAB_STORE: kv(), FRED_API_KEY: KEY };
  const FOMC_AT = Date.parse("2026-12-09T19:00:00Z"); // Dec 9 FOMC, 14:00 ET
  const cal = { events: [{ kind: "MACRO", at: FOMC_AT, title: "Federal Funds Rate", impact: "High", forecast: "4.25%", previous: "4.00%" }] };
  const dispatchF = async (p) => (p === "/intel/calendar" ? ok(cal) : new Response("x", { status: 404 }));
  let fredObs = [
    { date: "2026-12-08", value: "4.00" },
    { date: "2026-12-09", value: "4.00" },
  ];
  const fredCalls = [];
  const fetchMock = async (url) => {
    if (String(url).includes("fred/series/observations")) {
      fredCalls.push(String(url));
      return ok({ observations: fredObs });
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
  const barsF = async () => [
    { t: FOMC_AT - M, o: 1, h: 1, l: 1, c: 98_000 },
    { t: FOMC_AT, o: 98_000, h: 1, l: 1, c: 98_200 },
    { t: FOMC_AT + 14 * M, o: 1, h: 1, l: 1, c: 98_500 },
  ];

  // Run 1: the meeting just happened; FRED only holds the morning's old rate (same date).
  const r1 = await runMacroResolve(env, { dispatch: dispatchF, fetchImpl: fetchMock, bars: barsF, now: FOMC_AT + 5 * M });
  assert.deepEqual(r1, { created: 1, actuals: 0, btc: 0, bls: null, fed: "read" });
  assert.equal(fredCalls.length, 1, "one FRED read");
  assert.match(fredCalls[0], /series_id=DFEDTARU/);
  assert.ok(env.LAB_STORE.m.get(MACRO_FED_KEY), "the observations are cached");
  const rec1 = JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(FOMC_AT)));
  assert.equal(rec1.items[0].actual, null, "Dec 9's own observation is stale, not the actual");
  assert.equal(rec1.brief, undefined, "BTC's move isn't read yet");

  // Run 2: BTC's window closed, the brief is written without the rate; FRED is cached, not re-read.
  const r2 = await runMacroResolve(env, { dispatch: dispatchF, fetchImpl: fetchMock, bars: barsF, now: FOMC_AT + 20 * M });
  assert.deepEqual(r2, { created: 0, actuals: 0, btc: 1, bls: null, fed: "read", briefs: 1 });
  assert.equal(fredCalls.length, 1, "the hour-old cache serves, no second FRED call");
  const rec2 = JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(FOMC_AT)));
  assert.equal(rec2.items[0].actual, null);
  assert.match(rec2.brief.text, /Actual not read yet from the publisher: Federal Funds Rate/);

  // Run 3: next morning, FRED published the Dec 10 observation (the new target's effective date). It fills, and the brief rewrites.
  fredObs = [...fredObs, { date: "2026-12-10", value: "3.75" }];
  const r3 = await runMacroResolve(env, { dispatch: dispatchF, fetchImpl: fetchMock, bars: barsF, now: FOMC_AT + 18 * H });
  assert.deepEqual(r3, { created: 0, actuals: 1, btc: 0, bls: null, fed: "read", briefs: 1 });
  assert.equal(fredCalls.length, 2, "the stale cache is re-read");
  const rec3 = JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(FOMC_AT)));
  assert.equal(rec3.items[0].actual, "3.75%");
  assert.equal(rec3.items[0].prior, "4.00%");
  assert.match(rec3.brief.text, /Federal Funds Rate printed 3\.75%, below forecast 4\.25% \(previous 4\.00%\)/);
  for (const [k, v] of env.LAB_STORE.m) assert.ok(!String(v).includes(KEY) && !k.includes(KEY), `no key in ${k}`);
  assert.ok(!JSON.stringify(r3).includes(KEY));
});

test("the brief is cached on the record and no key reaches any stored value, even when BLS echoes it back", async () => {
  const KEY = "bls-secret-key-0123456789";
  const env = { LAB_STORE: kv(), BLS_API_KEY: KEY };
  const echo = async (url, init) => { throw new Error(`bad request for ${JSON.parse(init.body).registrationkey} at ${url}`); };
  const r = await runMacroResolve(env, { dispatch: dispatch(), fetchImpl: echo, bars: bars([]), now: AT + 3 * H });
  assert.doesNotMatch(r.bls, /secret/, "the run's own summary is redacted");
  assert.equal(r.briefs, 1, "actuals unread past their wait: the template brief is written without them");
  const rec = JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(AT)));
  assert.match(rec.brief.text, /^Actual not read yet from the publisher: CPI m\/m \(forecast 0\.2%, previous 0\.4%\); Core CPI m\/m/);
  for (const [k, v] of env.LAB_STORE.m) assert.ok(!String(v).includes(KEY) && !k.includes(KEY), `no key in ${k}`);
  assert.ok(!JSON.stringify(r).includes(KEY));
});

test("BEA day: core PCE from BEA, the final GDP only once FRED dates a new vintage; its own cache, never a pre-print copy, no key stored", async () => {
  const KEYS = { BEA_API_KEY: "bea-test-key-0123456789", FRED_API_KEY: "fred-test-key-0123456789" };
  const env = { LAB_STORE: kv(), ...KEYS };
  const T = Date.parse("2026-12-23T13:30:00Z");
  const cal = { events: ["Final GDP q/q", "Core PCE Price Index m/m"].map((t) => ({ ...ev(t, T), forecast: t.startsWith("Core") ? "0.2%" : "4.3%" })) };
  const pce = (m, v) => ({ LineDescription: "PCE excluding food and energy", TimePeriod: `2026M${m}`, DataValue: v });
  let table = [pce("09", "125.600"), pce("10", "126.000")];
  let gdp = [["2026-04-01", "24000", "2026-12-22", "9999-12-31"], ["2026-07-01", "24241.2", "2026-12-22", "9999-12-31"]];
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (url.startsWith("https://apps.bea.gov/")) return ok({ BEAAPI: { Results: { Data: table } } });
    if (url.startsWith("https://api.stlouisfed.org/fred/series/observations")) return ok({ observations: gdp.map(([date, value, realtime_start, realtime_end]) => ({ date, value, realtime_start, realtime_end })) });
    throw new Error(`unexpected: ${url}`);
  };
  const run = (now) => runMacroResolve(env, { dispatch: dispatch(cal), fetchImpl, bars: async () => [], now });
  const actuals = () => JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(T))).items.map((i) => i.actual);

  // The calendar's hourly BEA copy and a print copy both read a minute BEFORE the release: neither may answer for it.
  const poison = JSON.stringify({ at: T - M, rows: { corePce: { "2026-10": 1, "2026-11": 2 } } });
  env.LAB_STORE.m.set("intel:events:bea:v1", poison);
  env.LAB_STORE.m.set(MACRO_BEA_KEY, JSON.stringify({ at: T - M, want: ["corePce"], data: { corePce: { "2026-10": 1, "2026-11": 2 } } }));

  const r1 = await run(T + 5_000);
  assert.deepEqual(r1, { created: 1, actuals: 0, btc: 0, bls: null, bea: "read", gdp: "read" });
  assert.deepEqual(actuals(), [null, null], "BEA hasn't posted; FRED still holds the second estimate");
  assert.equal(calls.length, 2, "one table, one vintage read: T10101 isn't asked for a final estimate");
  assert.match(calls.find((u) => u.includes("bea.gov")), /TableName=T20804/);
  const fred = new URL(calls.find((u) => u.includes("stlouisfed"))).searchParams;
  assert.deepEqual([fred.get("series_id"), fred.get("realtime_start"), fred.get("observation_start")], ["GDPC1", "2026-12-22", "2026-04-01"]);

  await run(T + 2 * M);
  assert.equal(calls.length, 2, "inside 5 minutes the copies serve");

  // The next cron run: BEA has posted, FRED hasn't. Core PCE lands; the final GDP stays blank.
  table = [...table, pce("11", "126.250")];
  const r2 = await run(T + 5 * M);
  assert.equal(r2.actuals, 1);
  assert.deepEqual(actuals(), [null, "0.2%"]);

  gdp = [gdp[0], [...gdp[1].slice(0, 3), "2026-12-22"], ["2026-07-01", "24254.3", "2026-12-23", "9999-12-31"]];
  const before = calls.length;
  await run(T + 10 * M);
  assert.deepEqual(actuals(), ["4.3%", "0.2%"]);
  assert.deepEqual(calls.slice(before).map((u) => new URL(u).hostname), ["api.stlouisfed.org"], "nothing left to ask BEA");
  await run(T + 15 * M);
  assert.equal(calls.length, before + 1, "all in: no more reads");

  assert.equal(env.LAB_STORE.m.get("intel:events:bea:v1"), poison, "the calendar's own copy is never touched");
  assert.ok(env.LAB_STORE.m.has(MACRO_GDP_KEY));
  for (const [k, v] of env.LAB_STORE.m) for (const s of Object.values(KEYS)) assert.ok(!String(v).includes(s), `no key in ${k}`);
});

test("advance GDP comes from BEA's own table; a refusal or a missing key leaves the blank, redacted and named", async () => {
  const T = Date.parse("2026-10-29T12:30:00Z"), KEY = "bea-test-key-0123456789";
  const cal = { events: [ev("Advance GDP q/q", T)] };
  const go = (env, fetchImpl, now = T + M) => runMacroResolve(env, { dispatch: dispatch(cal), fetchImpl, bars: async () => [], now });
  const env = { LAB_STORE: kv(), BEA_API_KEY: KEY };
  const bad = await go(env, async (url) => { throw new Error(`${"x".repeat(60)} ${url}`); });
  assert.doesNotMatch(JSON.stringify([bad, ...env.LAB_STORE.m.values()]), /bea-test/);
  const q = (p, v) => ({ LineNumber: "1", LineDescription: "Gross domestic product", TimePeriod: p, DataValue: v });
  const good = await go(env, async (url) => { assert.match(url, /TableName=T10101/); return ok({ BEAAPI: { Results: { Data: [q("2026Q2", "3.8"), q("2026Q3", "4.1")] } } }); }, T + 6 * M);
  assert.equal(good.actuals, 1);
  assert.equal(JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(T))).items[0].actual, "4.1%");
  assert.equal((await go({ LAB_STORE: kv() }, async () => { throw new Error("no call"); })).bea, "no key");
});

test("claims day + the GDP price index: each from its own FRED series, kept 5 minutes, one series down never blocks the other", async () => {
  const T = Date.parse("2026-12-23T13:30:00Z");
  const env = { LAB_STORE: kv(), FRED_API_KEY: "fred-test-key-0123456789" };
  const cal = { events: ["Final GDP q/q", "Final GDP Price Index q/q", "Unemployment Claims"].map((t) => ev(t, T)) };
  const v = (date, value, realtime_start) => ({ date, value, realtime_start, realtime_end: "9999-12-31" });
  const asked = [];
  const fetchImpl = async (url) => {
    const id = new URL(url).searchParams.get("series_id"); asked.push(id);
    if (id === "GDPC1") return new Response("down", { status: 503 });
    if (id === "GDPCTPI") return ok({ observations: [v("2026-04-01", "128.000", "2026-12-22"), v("2026-07-01", "128.604", "2026-12-23")] });
    return ok({ observations: [{ date: "2026-12-19", value: "224000" }, { date: "2026-12-12", value: "219000" }] });
  };
  const run = (now) => runMacroResolve(env, { dispatch: dispatch(cal), fetchImpl, bars: async () => [], now });
  const r = await run(T + M);
  assert.deepEqual([r.actuals, r.gdp, r.claims], [2, "http 503", "read"]);
  assert.deepEqual(asked.sort(), ["GDPC1", "GDPCTPI", "ICSA"]);
  assert.deepEqual(JSON.parse(env.LAB_STORE.m.get(MACRO_RECORD_KEY(T))).items.map((i) => i.actual), [null, "1.9%", "224K"]);
  await run(T + 7 * M);
  assert.deepEqual(asked.slice(3), ["GDPC1"], "only what is still blank is asked again");
});
