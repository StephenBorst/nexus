// app/lib/eventsCalendar.mjs. Run: node --test app/lib/eventsCalendar.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { macroEvents, marketEvents, calendar, untilWords, eventDetail, dayLabel, nextHighImpact, CALENDAR_NOTE } from "./eventsCalendar.mjs";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const FF = [
  { title: "CPI m/m", country: "USD", date: "2026-11-18T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.4%" },
  { title: "CPI m/m", country: "USD", date: "2026-11-18T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.4%" },
  { title: "Retail Sales m/m", country: "USD", date: "2026-11-15T09:00:00-05:00", impact: "Medium", forecast: "", previous: "0.2%" },
  { title: "Bank Holiday", country: "USD", date: "2026-11-16T00:00:00-05:00", impact: "Holiday" },
  { title: "German ZEW", country: "EUR", date: "2026-11-17T05:00:00-05:00", impact: "High" },
  { title: "Old print", country: "USD", date: "2026-11-14T08:30:00-05:00", impact: "High" },
  { title: "Bad date", country: "USD", date: "soon", impact: "High" },
  { title: "Far away", country: "USD", date: "2026-12-30T08:30:00-05:00", impact: "High" },
];

test("macro: USD high/medium inside the window, de-duplicated; a non-array reply is unread (null)", () => {
  const m = macroEvents(FF, { now: NOW });
  assert.deepEqual(m.map((e) => e.title), ["Retail Sales m/m", "CPI m/m"]);
  assert.equal(m[1].at, Date.parse("2026-11-18T13:30:00Z"), "the feed's offset is honoured");
  assert.equal(m[0].forecast, null, "an empty forecast is absent, never \"\"");
  assert.equal(macroEvents({ error: "rate limited" }), null);
  assert.equal(macroEvents("<html>"), null);
  assert.deepEqual(macroEvents([], { now: NOW }), []);
});

test("markets: dated Catalysts rows with the crowd's odds and the coins named; a missing board is unread", () => {
  const board = { catalysts: [
    { question: "Will the Fed hike 25 bps in December?", category: "RATES", yesProbPct: 86.54, endDate: "2026-12-09T23:59:00Z", impacts: [{ coin: "BTC" }, { coin: "ETH" }, { coin: "BTC" }] },
    { question: "Closed already", endDate: "2026-11-01T00:00:00Z" },
    { question: "Next year", endDate: "2027-06-01T00:00:00Z" },
  ] };
  const m = marketEvents(board, { now: NOW });
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].coins, ["BTC", "ETH"]);
  assert.equal(m[0].yesPct, 86.5);
  assert.equal(eventDetail(m[0]), "86.5% yes on Polymarket · market closes then · touches BTC, ETH");
  assert.equal(marketEvents(null), null);
});

test("calendar: time order; words for when and what", () => {
  const rows = calendar({ macro: macroEvents(FF, { now: NOW }), markets: [{ kind: "MARKET", at: Date.parse("2026-11-18T13:30:00Z"), title: "x" }] });
  assert.deepEqual(rows.map((r) => r.kind), ["MACRO", "MACRO", "MARKET"], "macro first on a tie");
  assert.equal(untilWords(NOW + 2 * 3.6e6 + 10 * 60e3, NOW), "in 2h 10m");
  assert.equal(untilWords(NOW + 3 * 3.6e6, NOW), "in 3h");
  assert.equal(untilWords(NOW + 4 * 3.6e6 + 59.8 * 60e3, NOW), "in 5h", "never \"4h 60m\"");
  assert.equal(untilWords(NOW - 40 * 60e3, NOW), "out 40m ago");
  assert.equal(untilWords(NOW + 3 * 86.4e6, NOW), "in 3d");
  assert.equal(eventDetail(rows[1]), "High impact · forecast 0.3% · previous 0.4%");
  assert.equal(dayLabel(NOW + 3.6e6, NOW, "UTC"), "Today");
  assert.equal(dayLabel(NOW + 86.4e6, NOW, "UTC"), "Tomorrow");
  assert.equal(dayLabel(Date.parse("2026-11-18T13:30:00Z"), NOW, "UTC"), "Wed 18 Nov");
  assert.equal(nextHighImpact(rows, NOW).title, "CPI m/m");
});

test("no direction, no call, no grade in the words", () => {
  const all = [CALENDAR_NOTE, ...calendar({ macro: macroEvents(FF, { now: NOW }) }).map(eventDetail)].join(" ");
  assert.doesNotMatch(all, /\b(long|short|buy|sell|bullish|bearish|edge|graded|proven)\b/i);
});

test("wired: a Calendar lens on Lab home reading /intel/calendar", async () => {
  const { readFileSync } = await import("node:fs");
  const { lensFromQuery } = await import("./intelLenses.mjs");
  assert.equal(lensFromQuery("calendar"), "calendar");
  assert.match(readFileSync(new URL("../pages/lab/index.tsx", import.meta.url), "utf8"), /if \(id === "calendar"\) return <EventsCalendar \/>;/);
  assert.match(readFileSync(new URL("../pages/lab/EventsCalendar.tsx", import.meta.url), "utf8"), /\/intel\/calendar`/);
});

// ── Released prints, from the calendar's own rows (borst 2026-12-04, PR 2) ──
test("released: the jobs report from FRED + BLS + ForexFactory = one calendar minute, one release cluster, one brief", async () => {
  const { officialRows, mergeOfficial } = await import("./officialCalendar.mjs");
  const { clusterReleases, newRecord, briefText } = await import("./macroPrints.mjs");
  const at = Date.parse("2026-12-04T13:30:00Z");
  const ffJobs = [
    { title: "Non-Farm Employment Change", country: "USD", date: "2026-12-04T08:30:00-05:00", impact: "High", forecast: "50K", previous: "-30K" },
    { title: "Unemployment Rate", country: "USD", date: "2026-12-04T08:30:00-05:00", impact: "High", forecast: "4.4%", previous: "4.3%" },
    { title: "Average Hourly Earnings m/m", country: "USD", date: "2026-12-04T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.2%" },
  ];
  const bls = { CES0000000001: { "2026-10": 160000, "2026-09": 160032 }, LNS14000000: { "2026-10": 4.3 }, CES0500000003: { "2026-10": 37.18, "2026-09": 37.1 } };
  const merged = mergeOfficial(officialRows([{ id: 50, date: "2026-12-04" }], { bls }), ffJobs);
  const rows = calendar({ macro: macroEvents(merged, { now: at - 3600_000 }) });
  assert.equal(rows.length, 3, "each release once: the keyed rows took FF's titles, no doubles");
  assert.ok(rows.every((r) => r.at === at));
  const clusters = clusterReleases(rows);
  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].items.map((e) => e.title), ffJobs.map((f) => f.title), "the publisher's order at a tied minute (the sort used to flip it)");
  assert.equal(clusters[0].items[0].previous, "-32K", "official previous (BLS) over FF's");
  // Before any actual is read, the template still writes a plain fallback from the calendar's own numbers.
  assert.equal(briefText({ ...newRecord(clusters[0], at), btc: null }),
    "Actual not read yet from the publisher: Non-Farm Employment Change (forecast 50K, previous -32K); Unemployment Rate (forecast 4.4%, previous 4.3%); "
    + "Average Hourly Earnings m/m (forecast 0.3%, previous 0.2%). BTC’s 15-min move after it was not read.");
});

test("released: calendar rows keep their shape (no brief, no source flags, no key) on the way into a release", async () => {
  const { officialRows, mergeOfficial, redact } = await import("./officialCalendar.mjs");
  const { clusterReleases, newRecord, briefText } = await import("./macroPrints.mjs");
  const KEY = "fred-key-abcdef0123";
  const rows = macroEvents(mergeOfficial(officialRows([{ id: 50, date: "2026-12-04" }], {}), []), { now: Date.parse("2026-12-04T12:00:00Z") });
  for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ["at", "forecast", "impact", "kind", "previous", "title"]);
  const rec = newRecord(clusterReleases(rows)[0], 0);
  const text = briefText({ ...rec, btc: null });
  assert.ok(!JSON.stringify(rec).includes(KEY) && !text.includes(KEY));
  assert.equal(redact(`bad key ${KEY}`, [KEY]), "bad key [key]", "an error that did carry the key is cut before it is stored");
  assert.doesNotMatch(text, /\b(long|short|buy|sell|bullish|bearish|edge|graded|proven|caused|because)\b/i);
});
