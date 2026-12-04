// The macro calendar from the official sources (officialCalendar.mjs). Run: node --test app/lib/officialCalendar.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  OFFICIAL_RELEASES, etToUtc, usDst, fredReleaseDates, fredObservations, beaData, beaGdp, beaCorePce, gdpPrevious,
  fedPrevious, officialRows, mergeOfficial, redact, MATCH_WINDOW_MS,
} from "./officialCalendar.mjs";
import { MACRO_SERIES } from "./macroPrints.mjs";
import { macroEvents } from "./eventsCalendar.mjs";

const NOW = Date.parse("2026-12-04T12:00:00Z");

test("US Eastern → UTC follows the daylight rule (2nd Sunday of March → 1st Sunday of November)", () => {
  assert.equal(new Date(etToUtc("2026-12-10", [8, 30])).toISOString(), "2026-12-10T13:30:00.000Z");
  assert.equal(new Date(etToUtc("2026-07-29", [14, 0])).toISOString(), "2026-07-29T18:00:00.000Z");
  assert.equal(usDst(2026, 3, 7), false);
  assert.equal(usDst(2026, 3, 8), true);
  assert.equal(usDst(2026, 10, 31), true);
  assert.equal(usDst(2026, 11, 1), false);
  assert.equal(usDst(2027, 3, 14), true);
  assert.equal(usDst(2027, 3, 13), false);
  assert.equal(etToUtc("2026-13-01", [8, 30]), null);
  assert.equal(etToUtc("Dec 10", [8, 30]), null);
});

test("every BLS-backed row is a title macroPrints maps; every title is ForexFactory's own wording", () => {
  for (const rel of OFFICIAL_RELEASES) {
    for (const r of rel.rows) {
      if (r.prev?.from === "bls") assert.ok(MACRO_SERIES[r.title], r.title);
      assert.ok(r.ff.test(r.title), `${r.title} matches its own rule`);
    }
  }
  const gdp = OFFICIAL_RELEASES.find((r) => r.id === 53).rows[0].ff;
  for (const t of ["Advance GDP q/q", "Prelim GDP q/q", "Final GDP q/q", "GDP q/q"]) assert.ok(gdp.test(t), t);
  assert.ok(!gdp.test("Advance GDP Price Index q/q"), "the price index is another release row");
});

test("FRED dates: only our releases, and an id whose name doesn't match is skipped, never mislabelled", () => {
  const p = fredReleaseDates({ count: 4, release_dates: [
    { release_id: 10, release_name: "Consumer Price Index", date: "2026-12-10" },
    { release_id: 10, release_name: "Something Else", date: "2026-12-11" },
    { release_id: 999, release_name: "H.10 Foreign Exchange Rates", date: "2026-12-07" },
    { release_id: 50, release_name: "Employment Situation", date: "bad" },
  ] });
  assert.deepEqual(p.rows, [{ id: 10, name: "Consumer Price Index", date: "2026-12-10" }]);
  assert.equal(p.got, 4);
  assert.equal(fredReleaseDates({ error_code: 400, error_message: "Bad Request." }), null);
  assert.equal(fredReleaseDates(null), null);
  assert.deepEqual(fredReleaseDates({ count: 0, release_dates: [] }).rows, [], "an empty list is a read, not a failure");
  assert.deepEqual(fredObservations({ observations: [{ date: "2026-12-01", value: "4.00" }, { date: "2026-12-02", value: "." }] }), [{ date: "2026-12-01", value: 4 }]);
  assert.equal(fredObservations({}), null);
});

test("BEA: errors come back as errors (HTTP 200 + an Error block); GDP + core PCE parse from their lines", () => {
  assert.equal(beaData({ BEAAPI: { Results: { Error: { APIErrorCode: "3", APIErrorDescription: "Invalid UserID" } } } }).err, "bea error 3");
  assert.equal(beaData({ BEAAPI: { Error: { APIErrorCode: "1" } } }).err, "bea error 1");
  assert.equal(beaData({}).err, "not a BEA reply");
  assert.equal(beaData({ BEAAPI: { Results: {} } }).err, "no data");
  const gdp = beaGdp([
    { LineNumber: "1", LineDescription: "Gross domestic product", TimePeriod: "2026Q2", DataValue: "3.8" },
    { LineNumber: "1", LineDescription: "Gross domestic product", TimePeriod: "2026Q3", DataValue: "4.3" },
    { LineNumber: "2", LineDescription: "Personal consumption expenditures", TimePeriod: "2026Q3", DataValue: "3.5" },
  ]);
  assert.deepEqual(gdp, { "2026Q2": 3.8, "2026Q3": 4.3 });
  const pce = beaCorePce([
    { LineDescription: "PCE excluding food and energy", TimePeriod: "2026M08", DataValue: "126.000" },
    { LineDescription: "PCE excluding food and energy", TimePeriod: "2026M09", DataValue: "126.252" },
    { LineDescription: "Food", TimePeriod: "2026M09", DataValue: "1,111" },
  ]);
  assert.deepEqual(pce, { "2026-08": 126, "2026-09": 126.252 });
});

test("previous values: GDP only from a copy read before the release; the fed rate in force before the meeting", () => {
  const gdp = { "2026Q2": 3.8, "2026Q3": 4.3 };
  const dec = Date.parse("2026-12-22T13:30:00Z"); // third estimate of Q3: Q3 is already in the data
  assert.equal(gdpPrevious(gdp, dec, dec - 3.6e6), "4.3%");
  const oct = Date.parse("2026-10-29T12:30:00Z"); // advance Q3, read before Q3 existed
  assert.equal(gdpPrevious({ "2026Q2": 3.8 }, oct, oct - 3.6e6), "3.8%");
  assert.equal(gdpPrevious(gdp, dec, dec + 60e3), null, "a copy read after the print may hold the new value");
  const obs = [{ date: "2026-12-08", value: 3.75 }, { date: "2026-12-09", value: 3.75 }, { date: "2026-12-10", value: 3.5 }];
  assert.equal(fedPrevious(obs, "2026-12-10"), "3.75%");
  assert.equal(fedPrevious([], "2026-12-10"), null);
});

const DATES = [
  { id: 10, name: "Consumer Price Index", date: "2026-12-10" },
  { id: 53, name: "Gross Domestic Product", date: "2026-12-22" },
];
const BLS = {
  CUSR0000SA0: { "2026-09": 324.2, "2026-10": 325.1 },
  CUSR0000SA0L1E: { "2026-09": 330.33, "2026-10": 331 },
  CUUR0000SA0: { "2025-10": 315, "2026-10": 324 },
};

test("official rows: FRED's date at the publisher's time, official previous values, ForexFactory's shape", () => {
  const rows = officialRows(DATES, { bls: BLS, bea: { gdp: { "2026Q3": 4.3 } }, beaAt: NOW });
  const by = Object.fromEntries(rows.map((r) => [r.title, r]));
  assert.deepEqual(Object.keys(by), ["CPI m/m", "Core CPI m/m", "CPI y/y", "GDP q/q"]);
  assert.equal(by["CPI m/m"].date, "2026-12-10T13:30:00.000Z");
  assert.equal(by["CPI m/m"].previous, "0.3%", "October's print for a December release about November");
  assert.equal(by["Core CPI m/m"].previous, "0.2%");
  assert.equal(by["CPI y/y"].previous, "2.9%");
  assert.equal(by["GDP q/q"].previous, "4.3%");
  for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ["country", "date", "forecast", "impact", "keyed", "previous", "title"]);
  const none = officialRows(DATES, {});
  assert.ok(none.every((r) => r.previous == null), "an unread BLS / BEA leaves previous empty for FF to fill");
  assert.equal(officialRows(null), null);
  assert.deepEqual(officialRows([]), []);
});

test("keyed first, ForexFactory fills the gaps, never a duplicate", () => {
  const keyed = officialRows(DATES, { bls: BLS });
  const ff = [
    { title: "CPI m/m", country: "USD", date: "2026-12-10T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.4%" },
    { title: "Core CPI m/m", country: "USD", date: "2026-12-10T08:30:00-05:00", impact: "High", forecast: "0.2%", previous: "0.3%" },
    { title: "Final GDP q/q", country: "USD", date: "2026-12-22T08:30:00-05:00", impact: "Medium", forecast: "4.2%", previous: "4.3%" },
    { title: "ISM Services PMI", country: "USD", date: "2026-12-07T10:00:00-05:00", impact: "High", forecast: "52.1", previous: "52.4" },
    { title: "CPI m/m", country: "EUR", date: "2026-12-10T05:00:00-05:00", impact: "High" },
    { title: "CPI m/m", country: "USD", date: "2026-12-13T08:30:00-05:00", impact: "High", forecast: "9%" },
  ];
  const out = mergeOfficial(keyed, ff);
  const cpi = out.filter((r) => r.title === "CPI m/m" && r.country === "USD");
  assert.equal(cpi.length, 2, "the same release once; FF's row 3 days off is another row (gap)");
  assert.deepEqual([cpi[0].date, cpi[0].forecast, cpi[0].previous, cpi[0].keyed], ["2026-12-10T13:30:00.000Z", "0.3%", "0.3%", true], "official time + previous, FF's forecast");
  const gdp = out.find((r) => /GDP/.test(r.title));
  assert.deepEqual([gdp.title, gdp.impact, gdp.forecast, gdp.previous], ["Final GDP q/q", "Medium", "4.2%", "4.3%"], "FF's title, impact and forecast; FF's previous when BEA is unread");
  assert.ok(out.some((r) => r.title === "ISM Services PMI"), "a release FRED doesn't list stays");
  assert.ok(out.some((r) => r.country === "EUR"), "non-USD rows pass to macroEvents, which drops them");
  const events = macroEvents(out, { now: NOW });
  const keys = events.map((e) => `${e.at}|${e.title}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(events.filter((e) => e.title === "CPI m/m" && e.at === Date.parse("2026-12-10T13:30:00Z")).length, 1);
  for (const e of events) assert.deepEqual(Object.keys(e).sort(), ["at", "forecast", "impact", "kind", "previous", "title"], "the event row shape is unchanged");
  assert.ok(MATCH_WINDOW_MS === 12 * 3.6e6);
  assert.equal(mergeOfficial(null, null), null);
  assert.deepEqual(mergeOfficial(null, ff), ff, "no keyed rows = ForexFactory as before");
  assert.deepEqual(mergeOfficial(keyed, null), keyed);
});

test("redact removes a key in raw and URL-encoded form; short or missing keys are ignored", () => {
  const k = "abc123+/=SECRET";
  assert.equal(redact(`GET https://x/?api_key=${encodeURIComponent(k)} failed ${k}`, [k]), "GET https://x/?api_key=[key] failed [key]");
  assert.equal(redact("http 429", ["ab", null, undefined]), "http 429");
  assert.equal(redact(null, [k]), null);
});

test("a release FRED dates more often than it can happen is dropped whole; FOMC dates never come from FRED (live 2026-12-04)", () => {
  assert.ok(!OFFICIAL_RELEASES.some((r) => r.id === 101), "FRED's FOMC Press Release carries a date every day");
  const daily = ["2026-12-04", "2026-12-05", "2026-12-06"].map((date) => ({ id: 10, name: "Consumer Price Index", date }));
  assert.deepEqual(officialRows(daily, {}), [], "three CPI dates in 16 days = not a schedule");
  const claims = ["2026-12-03", "2026-12-10", "2026-12-17"].map((date) => ({ id: 180, name: "Unemployment Insurance Weekly Claims Report", date }));
  assert.equal(officialRows(claims, {}).length, 3, "weekly claims: three in the window is right");
  assert.deepEqual(officialRows([{ id: 101, name: "FOMC Press Release", date: "2026-12-16" }], {}), [], "an id we don't read is skipped");
});

test("FF's fed funds row gets the target in force before its meeting day from FRED", () => {
  const ff = [
    { title: "Federal Funds Rate", country: "USD", date: "2026-12-16T14:00:00-05:00", impact: "High", forecast: "3.75%", previous: "4.00%" },
    { title: "FOMC Statement", country: "USD", date: "2026-12-16T14:00:00-05:00", impact: "High" },
  ];
  const fed = [{ date: "2026-12-15", value: 4.25 }, { date: "2026-12-16", value: 4 }];
  const out = mergeOfficial([], ff, { fed });
  assert.equal(out[0].previous, "4.25%");
  assert.equal(out[1].previous, undefined, "only the rate row");
  assert.equal(mergeOfficial([], ff, {})[0].previous, "4.00%", "FRED unread = FF's own");
});
