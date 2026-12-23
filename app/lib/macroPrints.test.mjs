// Macro prints, released (app/lib/macroPrints.mjs). Run: node --test app/lib/macroPrints.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MACRO_SERIES, seriesFor, sourceFor, expectedPeriod, blsReply, readPrint, formatPrint, parseFigure, versusForecast,
  clusterReleases, newRecord, mergeItems, pendingSeries, fillActuals, btcMove, btcDue, btcLine, paperAround, paperLine,
  itemLine, releasedView, releasedRows, NOT_READ, MACRO_LINE, RELEASED_WINDOW_MS, RESOLVE_MAX_MS, VS_WORDS,
  briefText, briefReady, nextBrief, briefKey, revisionOf, BRIEF_ACTUAL_WAIT_MS, BTC_GIVEUP_MS,
  FOMC_ACTUAL_TITLE, fedFundsActual, meetingDateOf, pendingFed, fillFedActual,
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
  assert.equal(sourceFor("Unemployment Claims").name, "US Department of Labor");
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
  assert.equal(paperLine({ entries: 2, openAt: 2 }), "Paper entries in the 30 min around release: 2 · open paper trades: 2");
  assert.equal(paperLine(null), "Paper runs: unread");
});

test("item lines: the actual and its neutral word, else 'actual not read yet'", () => {
  assert.equal(itemLine({ actual: "0.3%", forecast: "0.2%", previous: "0.4%" }), "0.3% · above forecast 0.2% · previous 0.4%");
  assert.equal(itemLine({ title: "CPI m/m", actual: null, forecast: "0.2%", previous: null }), `${NOT_READ} · forecast 0.2%`);
  assert.equal(itemLine({ title: "ISM Services PMI", actual: null, forecast: "52" }), "actual not read here · forecast 52", "a title we never read doesn’t say yet");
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

// ── The brief (PR 2) ──
const nfpCluster = () => clusterReleases([
  { kind: "MACRO", at: NFP_AT, title: "Non-Farm Employment Change", impact: "High", forecast: "50K", previous: "-32K" },
  { kind: "MACRO", at: NFP_AT, title: "Unemployment Rate", impact: "High", forecast: "4.4%", previous: "4.3%" },
  { kind: "MACRO", at: NFP_AT, title: "Average Hourly Earnings m/m", impact: "High", forecast: "0.3%", previous: "0.2%" },
])[0];

test("brief: NFP + unemployment + earnings at 08:30 ET = ONE cluster, one brief; neutral words, revision, BTC as measured", () => {
  const c = nfpCluster();
  assert.equal(c.items.length, 3);
  const rec = { ...fillActuals(newRecord(c, NFP_AT), blsReply(BLS), NFP_AT + 5 * M), btc: { from: 98_120, to: 98_532, pct: 0.42 } };
  const text = briefText(rec);
  assert.equal(text,
    "Non-Farm Employment Change printed 119K, above forecast 50K (previous -32K); Unemployment Rate printed 4.4%, in line with forecast 4.4% (previous 4.3%). "
    + "Not read yet from the publisher: Average Hourly Earnings m/m (forecast 0.3%, previous 0.2%). "
    + "BTC +0.42% in the 15 min after (98,120 → 98,532).");
  assert.doesNotMatch(text, /revised/, "BLS's prior month (-32K) = the calendar's previous: no revision line");
  const sentences = text.split(/(?<=\.) (?=[A-Z])/);
  assert.ok(sentences.length >= 2 && sentences.length <= 4, `2–3 sentences (+ the not-read line): ${sentences.length}`);
});

test("brief: a prior month the publisher now shows differently is named; the same figure is not a revision", () => {
  assert.deepEqual(revisionOf({ actual: "119K", prior: "-40K", previous: "-32K" }), { now: "-40K", was: "-32K" });
  assert.equal(revisionOf({ actual: "119K", prior: "-32K", previous: "-32K" }), null);
  assert.equal(revisionOf({ actual: "0.3%", prior: "0.20%", previous: "0.2%" }), null, "same number, finer print");
  assert.equal(revisionOf({ actual: null, prior: "-40K", previous: "-32K" }), null, "no actual, no revision line");
  assert.equal(revisionOf({ actual: "1", prior: "4%", previous: "4K" }), null, "units differ: no claim");
  const rec = { at: NFP_AT, btc: null, items: [{ title: "Non-Farm Employment Change", actual: "119K", forecast: "119K", previous: "-32K", prior: "-40K" }] };
  assert.equal(briefText(rec), "Non-Farm Employment Change printed 119K, in line with forecast 119K (previous -32K). Prior month revised: Non-Farm Employment Change now -40K (was -32K). BTC’s 15-min move after it was not read.");
});

test("brief: the template fallback when nothing is read; no forecast = no comparison word; a long cluster says 'and N more'", () => {
  const unread = { at: NFP_AT, btc: null, items: [{ title: "Initial Jobless Claims", actual: null, forecast: "220K", previous: "218K" }] };
  assert.equal(briefText(unread), "Actual not read here: Initial Jobless Claims (forecast 220K, previous 218K). BTC’s 15-min move after it was not read.");
  assert.equal(briefText({ at: 1, btc: { from: 100, to: 99.5, pct: -0.5 }, items: [{ title: "X", actual: "1.2%", forecast: null, previous: null }] }),
    "X printed 1.2%. BTC -0.50% in the 15 min after (100 → 99.5).");
  assert.equal(briefText({ at: 1, btc: null, items: [{ title: "X", actual: "1.2%", forecast: "1.2K", previous: null }] }).startsWith("X printed 1.2% (forecast 1.2K)."), true, "units differ: no above/below");
  const many = { at: 1, btc: null, items: ["A", "B", "C", "D", "E", "F"].map((t) => ({ title: t, actual: "1%", forecast: null, previous: null })) };
  assert.match(briefText(many), /A printed 1%; B printed 1%; C printed 1%; D printed 1%; and 2 more\./);
  assert.equal(briefText({ at: 1, items: [] }), null);
  assert.equal(briefText(null), null);
});

test("brief: written once the actuals and BTC's move are in (or their wait ran out), again only when an input fills", () => {
  const c = nfpCluster();
  let rec = newRecord(c, NFP_AT);
  assert.equal(briefReady(rec, NFP_AT + 5 * M), false, "BTC's move isn't read yet");
  rec = { ...rec, btc: { from: 1, to: 1, pct: 0 } };
  assert.equal(briefReady(rec, NFP_AT + 20 * M), false, "mapped actuals still unread inside their wait");
  assert.equal(briefReady(rec, NFP_AT + BRIEF_ACTUAL_WAIT_MS + M), true, "the wait ran out: written without them");
  rec = fillActuals(rec, blsReply(BLS), NFP_AT + 5 * M);
  const b1 = nextBrief(rec, NFP_AT + BRIEF_ACTUAL_WAIT_MS + M);
  assert.equal(b1.by, "template");
  assert.equal(b1.key, briefKey(rec));
  rec = { ...rec, brief: b1 };
  assert.equal(nextBrief(rec, NFP_AT + 3 * H), null, "same inputs: the stored brief stays, nothing is rebuilt");
  const filled = { ...rec, items: rec.items.map((i) => i.actual ? i : { ...i, actual: "0.4%", prior: "0.2%" }) };
  const b2 = nextBrief(filled, NFP_AT + 4 * H);
  assert.notEqual(b2.text, b1.text, "a late actual rewrites it");
  assert.match(b2.text, /Average Hourly Earnings m\/m printed 0\.4%, above forecast 0\.3%/);
  const noBtc = { ...newRecord(clusterReleases([{ kind: "MACRO", at: NFP_AT, title: "ISM Services PMI" }])[0], NFP_AT) };
  assert.equal(briefReady(noBtc, NFP_AT + BTC_GIVEUP_MS - M), false);
  assert.equal(briefReady(noBtc, NFP_AT + BTC_GIVEUP_MS + M), true, "unmapped print: ready once BTC's give-up passes");
});

test("brief in the view: served only as stored (never built per request); the stream row shows it in place", () => {
  const rec = { ...newRecord(nfpCluster(), NFP_AT), btc: { from: 1, to: 1, pct: 0 } };
  const v0 = releasedView({ records: [rec], now: NFP_AT + 20 * M });
  assert.equal(v0[0].summary, null, "no stored brief = none served");
  const stored = { ...rec, brief: { text: "Stored text.", v: 1, by: "template", key: "k", at: 0 } };
  const v1 = releasedView({ records: [stored], now: NFP_AT + 20 * M });
  assert.equal(v1[0].summary, "Stored text.");
  assert.equal(v1[0].id, v0[0].id);
  assert.equal(releasedRows(v1)[0].detail, "Stored text.");
});

test("brief words: every sentence the template can write is neutral (no cause, no direction, no rule, no money word)", () => {
  const BANNED = [/\bcaus/i, /\bbecause\b/i, /\bdue to\b/i, /\bdriv/i, /\bsparked\b/i, /\btriggered\b/i, /\breact/i, /\bsent\b/i,
    /\bpushed\b/i, /\bbullish\b/i, /\bbearish\b/i, /\bhawkish\b/i, /\bdovish\b/i, /\bbeat\b/i, /\bmiss/i, /\bstand[- ]?down\b/i,
    /\bedge\b/i, /\bsignal\b/i, /\brally\b/i, /\bdump/i, /\bsurprise/i, /\bstrong\b/i, /\bweak\b/i, /\bhot\b/i, /\bcool/i, /\bso\b/i, /\bafter the print\b/i];
  const recs = [];
  for (const btc of [null, { from: 1, to: 1.01, pct: 1 }, { from: 1, to: 0.99, pct: -1 }])
    for (const actual of [null, "0.1%", "0.3%", "0.5%"])
      recs.push({ at: 1, btc, items: [{ title: "CPI m/m", actual, forecast: "0.3%", previous: "0.2%", prior: "0.1%" }, { title: "Other", actual: null, forecast: null, previous: null }] });
  for (const r of recs) for (const w of BANNED) assert.doesNotMatch(briefText(r), w, `${w} in: ${briefText(r)}`);
});

// ── The FOMC actual (FRED DFEDTARU) ──
const FOMC_AT = Date.parse("2026-12-09T19:00:00Z"); // Dec 9 FOMC, 14:00 ET
// DFEDTARU, as FRED's observations parse it: the morning of the meeting already holds the old rate.
const FED_OBS = [
  { date: "2026-12-08", value: 4.00 },
  { date: "2026-12-09", value: 4.00 },
  { date: "2026-12-10", value: 3.75 },
];

test("FOMC actual: only an observation strictly after the meeting day counts (the morning of the meeting holds the old rate)", () => {
  assert.equal(FOMC_ACTUAL_TITLE, "Federal Funds Rate");
  assert.deepEqual(fedFundsActual(FED_OBS, "2026-12-09"), { actual: "3.75%", value: 3.75, period: "2026-12-09", prior: "4.00%" });
  assert.equal(fedFundsActual(FED_OBS.slice(0, 2), "2026-12-09"), null, "Dec 9's own observation is the pre-meeting rate, not the actual");
  assert.equal(fedFundsActual(FED_OBS.slice(0, 1), "2026-12-09"), null, "nothing after the meeting day yet");
  assert.equal(fedFundsActual([], "2026-12-09"), null);
  assert.equal(fedFundsActual(null, "2026-12-09"), null);
  assert.equal(fedFundsActual(FED_OBS, "bad-date"), null);
  const twoAfter = [...FED_OBS, { date: "2026-12-11", value: 3.75 }];
  assert.equal(fedFundsActual(twoAfter, "2026-12-09").actual, "3.75%", "the earliest post-meeting observation is the decision");
  const hold = [{ date: "2026-12-08", value: 4.00 }, { date: "2026-12-10", value: 4.00 }];
  assert.deepEqual(fedFundsActual(hold, "2026-12-09"), { actual: "4.00%", value: 4.00, period: "2026-12-09", prior: "4.00%" }, "a hold still prints the rate in force");
  assert.equal(meetingDateOf(FOMC_AT), "2026-12-09", "14:00 ET shares its UTC date");
  assert.equal(meetingDateOf(NFP_AT), "2026-12-04");
  assert.equal(meetingDateOf(null), null);
});

test("FOMC actual: pending while FRED hasn't published the next day, filled once, never rewritten", () => {
  const [c] = clusterReleases([
    { kind: "MACRO", at: FOMC_AT, title: "Federal Funds Rate", impact: "High", forecast: "4.25%", previous: "4.00%" },
    { kind: "MACRO", at: FOMC_AT, title: "FOMC Statement", impact: "High", forecast: null, previous: null },
  ]);
  const r0 = newRecord(c, FOMC_AT);
  assert.equal(pendingFed(r0, FOMC_AT - M), false, "not before the release");
  assert.equal(pendingFed(r0, FOMC_AT + 5 * M), true);
  assert.equal(pendingFed(r0, FOMC_AT + RESOLVE_MAX_MS + M), false, "given up after 48h");
  assert.equal(fillFedActual(r0, FED_OBS.slice(0, 2), FOMC_AT + 5 * M), r0, "same-date observation: still not read");
  const r1 = fillFedActual(r0, FED_OBS, FOMC_AT + 5 * M);
  assert.equal(r1.items[0].actual, "3.75%");
  assert.equal(r1.items[0].prior, "4.00%");
  assert.equal(r1.items[0].readAt, FOMC_AT + 5 * M);
  assert.equal(r1.items[1].actual, null, "the statement stays unread");
  assert.equal(pendingFed(r1, FOMC_AT + 6 * M), false, "filled: no longer pending");
  assert.equal(fillFedActual(r1, [{ date: "2026-12-10", value: 9.99 }], FOMC_AT + H), r1, "a later read never rewrites a filled actual");
  assert.equal(fillFedActual(r0, [], FOMC_AT + 5 * M), r0, "nothing read = the same record");
});

test("FOMC actual: the brief is written without it, then rewritten when it fills", () => {
  const [c] = clusterReleases([{ kind: "MACRO", at: FOMC_AT, title: "Federal Funds Rate", impact: "High", forecast: "4.25%", previous: "4.00%" }]);
  const rec = { ...newRecord(c, FOMC_AT), btc: { from: 98_120, to: 98_532, pct: 0.42 } };
  const b1 = nextBrief(rec, FOMC_AT + 30 * M);
  assert.match(b1.text, /Actual not read yet from the publisher: Federal Funds Rate \(forecast 4\.25%, previous 4\.00%\)/);
  const filled = fillFedActual(rec, FED_OBS, FOMC_AT + 5 * M);
  assert.notEqual(briefKey(filled), briefKey(rec), "the actual is part of the brief's key");
  const b2 = nextBrief({ ...filled, brief: b1 }, FOMC_AT + 30 * M);
  assert.notEqual(b2.text, b1.text);
  assert.match(b2.text, /Federal Funds Rate printed 3\.75%, below forecast 4\.25% \(previous 4\.00%\)/);
  assert.match(b2.text, /BTC \+0\.42% in the 15 min after/);
});

// borst 2026-12-11: the Lab card reads in 3 seconds at 360 px. Each fact once; tone strictly actual vs forecast.
test("the Lab card: a name + tone header, one table of prints, one BTC line, one paper + publisher line", async () => {
  const { releaseCard, releaseName, releaseTone, btcCardLine, paperCardLine, sourceShort } = await import("./macroPrints.mjs");
  const AT = Date.parse("2026-12-10T13:30:00Z"), NOW = AT + 9 * H;
  const cpi = (a, f, p) => ({ actual: a, forecast: f, previous: p });
  const served = {
    id: `macro-${AT}`, at: AT,
    items: [
      { title: "CPI m/m", ...cpi("-0.1%", "-0.1%", "0.4%") }, { title: "Core CPI m/m", ...cpi("0.2%", "0.2%", "0.3%") },
      { title: "CPI y/y", ...cpi("3.7%", "3.7%", "3.7%") }, { title: "Core CPI y/y", ...cpi("2.9%", "2.9%", "2.6%") },
    ].map((i) => ({ ...i, vs: versusForecast(i.actual, i.forecast) })),
    btc: { from: 48_478, to: 48_036, pct: -0.91 }, paper: { entries: 1, openAt: 17 },
    sources: [{ name: "BLS Consumer Price Index", url: "https://www.bls.gov/news.release/cpi.toc.htm" }],
    summary: "the stored brief",
  };
  const card = releaseCard(served, NOW);
  assert.equal(card.title, "US CPI · In line");
  assert.deepEqual(card.columns, ["Metric", "Actual", "Est", "Prev"]);
  assert.deepEqual(card.rows.map((r) => [r.metric, r.actual, r.est, r.prev]),
    [["CPI m/m", "-0.1%", "-0.1%", "0.4%"], ["Core CPI m/m", "0.2%", "0.2%", "0.3%"], ["CPI y/y", "3.7%", "3.7%", "3.7%"], ["Core CPI y/y", "2.9%", "2.9%", "2.6%"]]);
  assert.equal(card.btcLine, "BTC 15m after: -0.91% (48,478 → 48,036)");
  assert.equal(card.paperLine, "1 paper entry around release · 17 open");
  assert.deepEqual(card.sources.map((s) => s.name), ["BLS"]);
  assert.ok(!JSON.stringify(card).includes("the stored brief"), "the brief is never repeated in the card");

  // Tone: strictly actual vs forecast, never an economic adjective.
  const tone = (pairs) => releaseTone(pairs.map(([a, f]) => ({ actual: a, forecast: f })));
  assert.equal(tone([["0.4%", "0.2%"], ["3.9%", "3.7%"]]), "Above forecast");
  assert.equal(tone([["0.1%", "0.2%"]]), "Below forecast");
  assert.equal(tone([["0.4%", "0.2%"], ["0.2%", "0.2%"]]), "Mixed vs forecast");
  assert.equal(tone([["0.4%", null]]), "No forecast");
  assert.equal(tone([[null, "0.2%"]]), "Not read here");
  assert.equal(tone([["0.2%", "0.2%"], [null, "0.3%"]]), "In line · 1 not read");
  for (const t of ["Above forecast", "Below forecast", "Mixed vs forecast", "In line", "No forecast", "Not read here"]) {
    assert.doesNotMatch(t, /hot|cool|strong|weak|bull|bear|good|bad/i, t);
  }

  // Unread stays unread: an actual not read is said, never filled; an unlisted forecast / previous is "—".
  const half = releaseCard({ ...served, items: [{ title: "Unemployment Rate", actual: null, forecast: "4.4%", previous: null }], btc: null, paper: null }, AT + 5 * M);
  assert.equal(half.title, "US jobs report · Not read yet");
  assert.deepEqual([half.rows[0].actual, half.rows[0].est, half.rows[0].prev, half.rows[0].read], ["not read", "4.4%", "—", false]);
  assert.equal(half.btcLine, "BTC 15m after: read once the 15 min close");
  assert.equal(btcCardLine(null, AT, AT + 7 * H), "BTC 15m after: not read");
  assert.equal(half.paperLine, "Paper runs unread");
  assert.equal(paperCardLine({ entries: 3, openAt: 0 }), "3 paper entries around release · 0 open");

  assert.equal(releaseName([{ title: "Non-Farm Employment Change" }, { title: "Average Hourly Earnings m/m" }]), "US jobs report");
  assert.equal(releaseName([{ title: "Something Else" }]), "Something Else");
  assert.equal(releaseCard({ items: [{ title: "Non-Farm Employment Change", actual: "119K", forecast: "50K" }] }, NOW).rows[0].metric, "Payrolls");
  assert.deepEqual(["BLS Employment Situation", "BEA", "Federal Reserve", "US Department of Labor", "ForexFactory calendar"].map(sourceShort), ["BLS", "BEA", "Fed", "DOL", "ForexFactory"]);
  assert.equal(releaseCard({ ...served, sources: [{ name: "x", url: "javascript:alert(1)" }] }, NOW).sources.length, 0, "only http(s) links");
});

// ── BEA: core PCE and GDP (borst 2026-12-23) ─────────────────────────────────────────────────────────────────────
const { beaKind, coveredTitle, gdpQuarters, gdpAdvanceActual, gdpVintageActual, pendingBea, fillBeaActuals } = await import("./macroPrints.mjs");
const { fredVintages } = await import("./officialCalendar.mjs");
const FINAL_AT = Date.parse("2026-12-23T13:30:00Z"); // third estimate of Q3
const vint = (rows) => fredVintages({ observations: rows.map(([date, value, realtime_start, realtime_end = "9999-12-31"]) => ({ date, value, realtime_start, realtime_end })) });
// Q2 24,000.000 → Q3 24,241.2 is 4.08% annualized (the second estimate); 24,254.3 is 4.3% (the third).
const STALE = [["2026-04-01", "24000.000", "2026-12-22"], ["2026-07-01", "24241.200", "2026-12-22"]];
const LANDED = [["2026-04-01", "24000.000", "2026-12-22"], ["2026-07-01", "24241.200", "2026-12-22", "2026-12-22"], ["2026-07-01", "24254.300", "2026-12-23"]];

test("covered titles: the seven BLS prints, the fed rate, core PCE and every GDP estimate; nothing else ever pends", () => {
  for (const t of [...Object.keys(MACRO_SERIES), "Federal Funds Rate", "Core PCE Price Index m/m", "Advance GDP q/q", "Prelim GDP q/q", "Final GDP q/q", "GDP q/q"]) assert.ok(coveredTitle(t), t);
  for (const t of ["ISM Services PMI", "Personal Income m/m", "PCE Price Index y/y", "constructor", "", null]) assert.equal(coveredTitle(t), false, String(t));
  assert.equal(beaKind("Advance GDP q/q"), "gdpAdvance");
  assert.equal(beaKind("GDP q/q"), "gdpVintage", "an unnamed estimate takes the gate");
});

test("GDP: the quarter before the release's own; January is about Q4 of the year before", () => {
  assert.deepEqual(gdpQuarters(FINAL_AT), { quarter: { key: "2026Q3", start: "2026-07-01" }, before: { key: "2026Q2", start: "2026-04-01" } });
  assert.deepEqual(gdpQuarters(Date.parse("2027-01-28T13:30:00Z")), { quarter: { key: "2026Q4", start: "2026-10-01" }, before: { key: "2026Q3", start: "2026-07-01" } });
  const adv = Date.parse("2026-10-29T12:30:00Z");
  assert.equal(gdpAdvanceActual({ "2026Q2": 3.8 }, adv), null, "the quarter isn't out yet");
  assert.deepEqual(gdpAdvanceActual({ "2026Q2": 3.8, "2026Q3": 4 }, adv), { actual: "4.0%", value: 4, period: "2026Q3", prior: null });
});

test("GDP vintage gate: the prior estimate is refused until a value new on the release day exists", () => {
  assert.equal(gdpVintageActual(vint(STALE), FINAL_AT), null, "the second estimate is not the final print");
  assert.deepEqual(gdpVintageActual(vint(LANDED), FINAL_AT), { actual: "4.3%", value: 4.3, period: "2026Q3", prior: null });
  assert.equal(gdpVintageActual(vint([LANDED[2]]), FINAL_AT), null, "no base quarter = no figure");
  assert.equal(gdpVintageActual(vint([["2026-04-01", "24010", "2026-12-23"], STALE[1]]), FINAL_AT), null, "another quarter's revision proves nothing");
  assert.equal(gdpVintageActual(vint([LANDED[0], ["2026-07-01", "24254.300", "2027-01-05"]]), FINAL_AT), null, "a value from long after the release isn't it");
  assert.equal(gdpVintageActual(null, FINAL_AT), null);
  // An annual update moves the base quarter in the same vintage: the growth uses the base as of that vintage.
  const annual = vint([["2026-04-01", "24000", "2026-12-22", "2026-12-22"], ["2026-04-01", "24100", "2026-12-23"], LANDED[1], ["2026-07-01", "24340.850", "2026-12-23"]]);
  assert.equal(gdpVintageActual(annual, FINAL_AT).actual, "4.1%");
  assert.equal(fredVintages({ error_message: "x" }), null);
});

test("BEA fills: write-once, each title from its own source only; the brief waits for them, then goes without", () => {
  const item = (title) => ({ title, impact: "High", forecast: "4.3%", previous: "4.1%", series: null, actual: null });
  const rec = { at: FINAL_AT, btc: { pct: 0.1, from: 1, to: 2 }, items: [item("Final GDP q/q"), item("Core PCE Price Index m/m")] };
  const now = FINAL_AT + 20 * 60_000;
  assert.deepEqual(pendingBea(rec, now), ["gdpVintage", "corePce"]);
  assert.deepEqual(pendingBea(rec, FINAL_AT - 1), []);
  assert.deepEqual(pendingBea(rec, FINAL_AT + 49 * 3_600_000), []);
  // BEA's table already shows Q3: that alone never fills the final estimate.
  assert.equal(fillBeaActuals(rec, { gdp: { "2026Q3": 4.1 }, corePce: { "2026-10": 126 }, vintages: { gdpVintage: vint(STALE) } }, now), rec, "nothing landed = the same record");
  assert.equal(briefReady(rec, now), false);
  assert.equal(briefReady(rec, FINAL_AT + 3 * 3_600_000), true);
  const full = fillBeaActuals(rec, { corePce: { "2026-09": 125.6, "2026-10": 126, "2026-11": 126.25 }, vintages: { gdpVintage: vint(LANDED) } }, now);
  assert.deepEqual(full.items.map((i) => i.actual), ["4.3%", "0.2%"]);
  assert.equal(full.items[1].prior, "0.3%");
  assert.equal(briefReady(full, now), true);
  assert.equal(fillBeaActuals(full, { corePce: { "2026-10": 1, "2026-11": 9 } }, now), full, "filled = never rewritten");
});

const { claimsActual, releaseName: nameOf, releaseTone: toneOf } = await import("./macroPrints.mjs");

test("jobless claims: the week ending the Saturday before the release, or nothing; never last week's figure", () => {
  const thu = Date.parse("2026-12-31T13:30:00Z"), wed = Date.parse("2026-12-23T13:30:00Z");
  const old = { date: "2026-12-19", value: 224000 };
  assert.equal(claimsActual([old], thu), null, "the week isn't posted yet");
  assert.deepEqual(claimsActual([{ date: "2026-12-26", value: 219400 }, old], thu), { actual: "219K", value: 219, period: "2026-12-26", prior: null });
  assert.equal(claimsActual([old], wed).actual, "224K", "a holiday week's Wednesday release");
  assert.equal(claimsActual([{ date: "2026-12-26", value: null }], thu), null);
  assert.equal(claimsActual(null, thu), null);
  assert.equal(nameOf([{ title: "Unemployment Claims" }]), "US jobless claims");
  assert.equal(toneOf([{ title: "Unemployment Claims", actual: null }]), "Not read yet");
  assert.equal(toneOf([{ title: "ISM Services PMI", actual: null }]), "Not read here");
});

test("GDP and its price index fill from their own vintages, never each other's; the brief keeps 'yet' for what we read", () => {
  const item = (title) => ({ title, impact: "Medium", forecast: null, previous: null, series: null, actual: null });
  const rec = { at: FINAL_AT, btc: null, items: [item("Final GDP q/q"), item("Final GDP Price Index q/q"), item("ISM Services PMI")] };
  const now = FINAL_AT + 60_000;
  assert.deepEqual(pendingBea(rec, now), ["gdpVintage", "gdpPrice"]);
  assert.deepEqual(fillBeaActuals(rec, { vintages: { gdpVintage: vint(LANDED) } }, now).items.map((i) => i.actual), ["4.3%", null, null]);
  assert.deepEqual(fillBeaActuals(rec, { vintages: { gdpPrice: vint(LANDED) } }, now).items.map((i) => i.actual), [null, "4.3%", null]);
  assert.match(briefText(rec), /^Actual not read yet from the publisher: Final GDP q\/q; Final GDP Price Index q\/q\. Actual not read here: ISM Services PMI\./);
});
