// Macro prints, released (app/lib/macroPrints.mjs). Run: node --test app/lib/macroPrints.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MACRO_SERIES, seriesFor, sourceFor, expectedPeriod, blsReply, readPrint, formatPrint, parseFigure, versusForecast,
  clusterReleases, newRecord, mergeItems, pendingSeries, fillActuals, btcMove, btcDue, btcLine, paperAround, paperLine,
  itemLine, releasedView, releasedRows, NOT_READ, MACRO_LINE, RELEASED_WINDOW_MS, RESOLVE_MAX_MS, VS_WORDS,
} from "./macroPrints.mjs";

const M = 60_000, H = 60 * M;
const CPI_AT = Date.parse("2026-11-12T13:30:00Z"); // October CPI, 08:30 ET
const NFP_AT = Date.parse("2026-12-04T13:30:00Z"); // November jobs

// A BLS v2 reply, as the API shapes it (newest first, strings, an M13 annual row that must be ignored).
const row = (year, m, value) => ({ year: String(year), period: `M${String(m).padStart(2, "0")}`, periodName: "x", value: String(value), footnotes: [{}] });
const BLS = {
  status: "REQUEST_SUCCEEDED", responseTime: 120, message: [],
  Results: { series: [
    { seriesID: "CUSR0000SA0", data: [row(2026, 10, "325.100"), row(2026, 9, "324.200"), row(2026, 8, "323.500")] },
    { seriesID: "CUSR0000SA0L1E", data: [row(2026, 10, "331.000"), row(2026, 9, "330.330"), row(2026, 8, "329.700")] },
    { seriesID: "CUUR0000SA0", data: [row(2026, 10, "324.800"), row(2025, 13, "315.000"), row(2025, 10, "315.500")] },
    { seriesID: "CES0000000001", data: [row(2026, 11, "160,119"), row(2026, 10, "160000"), row(2026, 9, "160032")] },
    { seriesID: "LNS14000000", data: [row(2026, 11, "4.4"), row(2026, 10, "4.3")] },
  ] },
};

test("every mapped series names its publisher and an exact BLS id; titles are ForexFactory's own", () => {
  for (const [title, s] of Object.entries(MACRO_SERIES)) {
    assert.match(s.id, /^(CES|LNS|CUSR|CUUR)[0-9A-Z]+$/, title);
    assert.ok(["diff", "level", "pct_mm", "pct_yy"].includes(s.how), title);
    assert.match(s.source.url, /^https:\/\/www\.bls\.gov\//, title);
  }
  assert.equal(seriesFor("CPI m/m").id, "CUSR0000SA0");
  assert.equal(seriesFor("cpi m/m"), null, "matched exactly, never loosely");
});

test("unmapped titles still link their publisher first-hand", () => {
  assert.equal(sourceFor("Core PCE Price Index m/m").name, "BEA");
  assert.equal(sourceFor("Federal Funds Rate").name, "Federal Reserve");
  assert.equal(sourceFor("Unemployment Claims").name, "BLS");
  assert.equal(sourceFor("Initial Jobless Claims").name, "US Department of Labor");
  assert.equal(sourceFor("ISM Manufacturing PMI").name, "ForexFactory calendar");
});

test("the release is about the month before; January's is December of the year before", () => {
  assert.deepEqual(expectedPeriod(CPI_AT), { year: 2026, month: 10 });
  assert.deepEqual(expectedPeriod(Date.parse("2027-01-09T13:30:00Z")), { year: 2026, month: 12 });
});

test("prints from the publisher's levels, in the calendar's own format", () => {
  const v = blsReply(BLS);
  assert.equal(readPrint(MACRO_SERIES["CPI m/m"], v.CUSR0000SA0, CPI_AT).actual, "0.3%");
  assert.equal(readPrint(MACRO_SERIES["Core CPI m/m"], v.CUSR0000SA0L1E, CPI_AT).actual, "0.2%");
  assert.equal(readPrint(MACRO_SERIES["CPI y/y"], v.CUUR0000SA0, CPI_AT).actual, "2.9%", "12 months back, M13 ignored");
  const nfp = readPrint(MACRO_SERIES["Non-Farm Employment Change"], v.CES0000000001, NFP_AT);
  assert.equal(nfp.actual, "119K", "commas in the value are read");
  assert.equal(nfp.prior, "-32K", "the month before, as the publisher shows it now");
  assert.equal(nfp.period, "2026-11");
  assert.equal(readPrint(MACRO_SERIES["Unemployment Rate"], v.LNS14000000, NFP_AT).actual, "4.4%");
  assert.equal(formatPrint(-0.04, { dp: 1, unit: "%" }), "0.0%", "never -0.0%");
});

test("never a guess: the release's own month missing = no print (before 08:30 the series still ends a month early)", () => {
  const v = blsReply(BLS);
  assert.equal(readPrint(MACRO_SERIES["CPI m/m"], v.CUSR0000SA0, Date.parse("2026-12-10T13:30:00Z")), null);
  assert.equal(readPrint(MACRO_SERIES["CPI m/m"], undefined, CPI_AT), null);
  assert.equal(blsReply({ status: "REQUEST_NOT_PROCESSED", message: ["threshold"] }), null);
  assert.equal(blsReply(null), null);
});

test("above / below / in line, as printed; no forecast = no word", () => {
  assert.equal(versusForecast("0.3%", "0.2%"), "above");
  assert.equal(versusForecast("119K", "165K"), "below");
  assert.equal(versusForecast("-32K", "-40K"), "above");
  assert.equal(versusForecast("4.4%", "4.4%"), "in_line");
  assert.equal(versusForecast("0.3%", "0%"), "above");
  assert.equal(versusForecast("0.3%", ""), null);
  assert.equal(versusForecast("0.3%", "119K"), null, "units must match");
  assert.deepEqual(parseFigure("1,200K"), { n: 1200, unit: "K", dp: 0 });
  assert.deepEqual(Object.values(VS_WORDS), ["above forecast", "below forecast", "in line with forecast"]);
});

const ev = (at, title, extra = {}) => ({ kind: "MACRO", at, title, impact: "High", forecast: "0.2%", previous: "0.4%", ...extra });

test("releases at the same minute are one cluster; a title once; markets never", () => {
  const c = clusterReleases([ev(CPI_AT, "CPI m/m"), ev(CPI_AT, "Core CPI m/m"), ev(CPI_AT, "CPI m/m"), ev(CPI_AT + H, "Retail"), { kind: "MARKET", at: CPI_AT, title: "x" }]);
  assert.deepEqual(c.map((x) => [x.at, x.items.map((i) => i.title)]), [[CPI_AT, ["CPI m/m", "Core CPI m/m"]], [CPI_AT + H, ["Retail"]]]);
});

test("records are write-once: actuals fill once, nothing filled is rewritten, new titles only add", () => {
  const [c] = clusterReleases([ev(CPI_AT, "CPI m/m"), ev(CPI_AT, "ISM Services PMI")]);
  const r0 = newRecord(c, CPI_AT + M);
  assert.deepEqual(pendingSeries(r0, CPI_AT - M), [], "not before the release");
  assert.deepEqual(pendingSeries(r0, CPI_AT + 5 * M), ["CUSR0000SA0"], "unmapped titles aren't asked for");
  assert.deepEqual(pendingSeries(r0, CPI_AT + RESOLVE_MAX_MS + M), [], "given up after 48h");
  const v = blsReply(BLS);
  const r1 = fillActuals(r0, v, CPI_AT + 5 * M);
  assert.equal(r1.items[0].actual, "0.3%");
  assert.equal(r1.items[0].readAt, CPI_AT + 5 * M);
  assert.equal(r1.items[1].actual, null);
  const changed = { ...v, CUSR0000SA0: { ...v.CUSR0000SA0, "2026-10": 999 } };
  assert.equal(fillActuals(r1, changed, CPI_AT + H), r1, "a later read never rewrites a filled actual");
  assert.equal(fillActuals(r0, {}, CPI_AT + H), r0, "nothing read = the same record");
  const [c2] = clusterReleases([ev(CPI_AT, "CPI m/m", { forecast: "9%" }), ev(CPI_AT, "CPI y/y")]);
  const r2 = mergeItems(r1, c2);
  assert.deepEqual(r2.items.map((i) => i.title), ["CPI m/m", "ISM Services PMI", "CPI y/y"]);
  assert.equal(r2.items[0].forecast, "0.2%", "the stored forecast is kept");
  assert.equal(mergeItems(r2, c2), r2);
});

const bar = (t, o, c) => ({ t, o, h: Math.max(o, c), l: Math.min(o, c), c });

test("BTC's 15-minute move: the last close before → the 15th minute's close; a missing bar = not read", () => {
  const bars = [bar(CPI_AT - M, 98_000, 98_120), bar(CPI_AT, 98_120, 98_300), bar(CPI_AT + 14 * M, 98_500, 98_532)];
  assert.deepEqual(btcMove(bars, CPI_AT), { from: 98_120, to: 98_532, pct: 0.42 });
  assert.deepEqual(btcMove(bars.slice(1), CPI_AT), { from: 98_120, to: 98_532, pct: 0.42 }, "else the release minute's open");
  assert.equal(btcMove(bars.slice(0, 2), CPI_AT), null);
  assert.equal(btcLine({ from: 98_120, to: 98_532, pct: 0.42 }, CPI_AT, CPI_AT + H), "BTC +0.42% in the 15 min after (98,120 → 98,532)");
  assert.equal(btcLine({ from: 98_532, to: 98_120, pct: -0.42 }, CPI_AT, CPI_AT + H), "BTC -0.42% in the 15 min after (98,532 → 98,120)");
  assert.equal(btcLine(null, CPI_AT, CPI_AT + 5 * M), "BTC 15-min move: after the first 15 minutes");
  assert.equal(btcLine(null, CPI_AT, CPI_AT + 7 * H), "BTC 15-min move: not read");
  const rec = { at: CPI_AT, btc: null };
  assert.equal(btcDue(rec, CPI_AT + 15 * M), false, "the 15th bar isn't closed yet");
  assert.equal(btcDue(rec, CPI_AT + 16 * M), true);
  assert.equal(btcDue({ ...rec, btc: { pct: 0 } }, CPI_AT + H), false, "read once");
  assert.equal(btcDue(rec, CPI_AT + 7 * H), false);
});

test("the paper engine around a release, counts only", () => {
  const iso = (t) => new Date(t).toISOString();
  const runs = {
    a: { trades: [{ openedAt: iso(CPI_AT - 10 * M), closedAt: iso(CPI_AT + H) }, { openedAt: iso(CPI_AT - 2 * H), closedAt: iso(CPI_AT - H) }], open: null },
    b: { trades: [], open: { openedAt: iso(CPI_AT + 14 * M) } },
    c: { trades: [{ openedAt: iso(CPI_AT - 5 * H), closedAt: iso(CPI_AT + 3 * H) }], open: { openedAt: iso(CPI_AT + 20 * M) } },
  };
  assert.deepEqual(paperAround(runs, CPI_AT), { entries: 2, openAt: 2 });
  assert.equal(paperAround({}, CPI_AT), null);
  assert.equal(paperLine({ entries: 2, openAt: 2 }), "Paper entries in the 30 min around the release: 2 · paper trades open at the release: 2");
  assert.equal(paperLine(null), "Paper runs: unread");
});

test("item lines: the actual and its neutral word, else 'actual not read yet'", () => {
  assert.equal(itemLine({ actual: "0.3%", forecast: "0.2%", previous: "0.4%" }), "0.3% · above forecast 0.2% · previous 0.4%");
  assert.equal(itemLine({ actual: null, forecast: "0.2%", previous: null }), `${NOT_READ} · forecast 0.2%`);
  assert.equal(itemLine({ actual: "4.4%", forecast: null, previous: "4.3%" }), "4.4% · previous 4.3%");
});

test("the released view: last 18h, newest first, stored + not-yet-recorded, one stable id a minute", () => {
  const now = CPI_AT + 2 * H;
  const stored = fillActuals(newRecord(clusterReleases([ev(CPI_AT, "CPI m/m"), ev(CPI_AT, "Core CPI m/m")])[0], CPI_AT), blsReply(BLS), CPI_AT + 5 * M);
  const old = newRecord(clusterReleases([ev(now - RELEASED_WINDOW_MS - M, "Retail Sales m/m")])[0], now);
  const view = releasedView({
    records: [stored, old],
    calendar: [ev(CPI_AT, "CPI y/y"), ev(now - H, "Core PCE Price Index m/m"), ev(now + H, "Not yet")],
    paperRuns: null, now,
  });
  assert.deepEqual(view.map((c) => c.id), [`macro-${now - H}`, `macro-${CPI_AT}`]);
  const cpi = view[1];
  assert.deepEqual(cpi.items.map((i) => [i.title, i.actual, i.vs]), [["CPI m/m", "0.3%", "above"], ["Core CPI m/m", "0.2%", "in_line"], ["CPI y/y", null, null]]);
  assert.deepEqual(cpi.sources.map((s) => s.name), ["BLS Consumer Price Index"]);
  assert.equal(cpi.paperLine, "Paper runs: unread");
  assert.equal(view[0].items[0].line, `${NOT_READ} · forecast 0.2% · previous 0.4%`);
  assert.equal(view[0].sources[0].name, "BEA");

  const rows = releasedRows(view);
  assert.deepEqual(rows.map((r) => [r.id, r.kind, r.t]), [[`macro-${now - H}`, "MACRO", now - H], [`macro-${CPI_AT}`, "MACRO", CPI_AT]]);
  assert.equal(rows[1].title, "CPI m/m · Core CPI m/m · CPI y/y");
  assert.equal(rows[1].detail, "CPI m/m 0.3% (above forecast 0.2%) · Core CPI m/m 0.2% (in line with forecast 0.2%) · BTC 15-min move: not read");
  assert.equal(rows[0].detail, `${NOT_READ} · BTC 15-min move: not read`);
  assert.equal(rows[1].graded, MACRO_LINE);
  assert.equal(rows[1].link, "https://www.bls.gov/news.release/cpi.toc.htm");
});

test("words: facts only, no direction, no cause, no money colours in the rules", () => {
  const src = readFileSync(new URL("./macroPrints.mjs", import.meta.url), "utf8");
  for (const w of [/\bbullish\b/i, /\bbearish\b/i, /\bbecause\b/i, /\bcaused\b/i, /\bbeat\b/i, /\bmiss(ed)?\b/i, /\bedge\b/i, /\bproven\b/i]) assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ""), w, String(w));
});
