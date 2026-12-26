import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  closedInWindow, windowComplete, gradeWindow, gradeAllWindows, defaultWindow, decayRow,
  edgeGate, copyGateProgress, watchedWindow, liqDistancePct, fmtPf, hlCoinToOrderly, xraySummary, closedText, countNote,
} from "./xrayGrade.mjs";
import { closedPositions } from "./hlPositions.mjs";

const DAY = 86400000;
const NOW = Date.UTC(2026, 8, 25, 12);
const tr = (daysAgo, pnl) => ({ timestamp: NOW - daysAgo * DAY, pnl });
const many = (n, daysAgo, pnl) => Array.from({ length: n }, () => tr(daysAgo, pnl));

test("closedInWindow filters by close time; ALL keeps everything", () => {
  const t = [tr(0.5, 1), tr(3, 1), tr(20, 1), tr(90, 1)];
  assert.equal(closedInWindow(t, "24H", NOW).length, 1);
  assert.equal(closedInWindow(t, "7D", NOW).length, 2);
  assert.equal(closedInWindow(t, "30D", NOW).length, 3);
  assert.equal(closedInWindow(t, "ALL", NOW).length, 4);
});

test("below the minimum a window is ACCRUING — no grade fields at all", () => {
  const g = gradeWindow(many(3, 0.1, 50), "24H");
  assert.equal(g.status, "ACCRUING");
  assert.equal(g.need, 2);
  assert.equal(g.pf, undefined);
  assert.equal(g.winRate, undefined);
  // minimums: 5 / 10 / 20 / 20
  assert.equal(gradeWindow(many(5, 0, 1), "24H").status, "GRADED");
  assert.equal(gradeWindow(many(9, 0, 1), "7D").status, "ACCRUING");
  assert.equal(gradeWindow(many(10, 0, 1), "7D").status, "GRADED");
  assert.equal(gradeWindow(many(19, 0, 1), "30D").status, "ACCRUING");
  assert.equal(gradeWindow(many(19, 0, 1), "ALL").status, "ACCRUING");
});

test("graded window components: win rate, PF, expectancy", () => {
  const g = gradeWindow([...many(12, 1, 30), ...many(8, 1, -15)], "30D");
  assert.equal(g.status, "GRADED");
  assert.equal(g.closed, 20);
  assert.equal(g.winRate, 60);
  assert.equal(g.pf, 360 / 120);
  assert.equal(g.net, 240);
  assert.equal(g.expectancy, 12);
  assert.equal(fmtPf(gradeWindow(many(20, 1, 5), "30D").pf), "∞");
});

test("zero-pnl positions count as losses (same rule as the Lab)", () => {
  const g = gradeWindow([...many(10, 1, 10), ...many(10, 1, 0)], "30D");
  assert.equal(g.wins, 10);
  assert.equal(g.losses, 10);
});

test("default window: 30D when graded, ALL fallback, else 30D accruing", () => {
  const recent = many(25, 2, 5);
  assert.deepEqual(defaultWindow(gradeAllWindows(recent, NOW)), { key: "30D", fellBack: false });
  const old = many(25, 60, 5);
  assert.deepEqual(defaultWindow(gradeAllWindows(old, NOW)), { key: "ALL", fellBack: true });
  assert.deepEqual(defaultWindow(gradeAllWindows(many(3, 60, 5), NOW)), { key: "30D", fellBack: false });
});

test("decay row reads ALL → 30D → 7D, accruing windows carry no PF", () => {
  const t = [...many(30, 60, 10), ...many(20, 10, -5), ...many(5, 1, 1)];
  const row = decayRow(gradeAllWindows(t, NOW));
  assert.deepEqual(row.map((r) => r.key), ["ALL", "30D", "7D"]);
  assert.equal(row[0].status, "GRADED");
  assert.equal(row[1].status, "GRADED");
  assert.equal(row[2].status, "ACCRUING");
  assert.equal(row[2].pf, null);
  assert.ok(row[0].pf > row[1].pf);
});

test("windowComplete: a truncated tape only covers windows it reaches back to", () => {
  assert.equal(windowComplete("30D", NOW, { truncated: false }), true);
  assert.equal(windowComplete("ALL", NOW, { truncated: true, oldestTs: NOW - 400 * DAY }), false);
  assert.equal(windowComplete("30D", NOW, { truncated: true, oldestTs: NOW - 10 * DAY }), false);
  assert.equal(windowComplete("7D", NOW, { truncated: true, oldestTs: NOW - 10 * DAY }), true);
});

const g30 = (wins, losses, w = 30, l = -15) => gradeWindow([...many(wins, 1, w), ...many(losses, 1, l)], "30D");

test("gate: passes on a positive graded 30D HL window", () => {
  const gate = edgeGate({ hl30: g30(14, 8) });
  assert.equal(gate.pass, true);
  assert.equal(gate.evidence[0].source, "HL30");
  assert.deepEqual(gate.reasons, []);
});

test("gate: an accruing 30D window never passes on its own", () => {
  const gate = edgeGate({ hl30: gradeWindow(many(3, 1, 500), "30D") });
  assert.equal(gate.pass, false);
  assert.match(gate.reasons[0], /^Hyperliquid 30D: 3 closed positions, 20 needed$/);
});

test("gate: negative or PF<=1 graded 30D is a veto", () => {
  const neg = edgeGate({ hl30: g30(5, 15), watched: { netRealized: 5000, gradedWindows: 40, daysTracked: 40 } });
  assert.equal(neg.pass, false, "a good watched record does not outvote a losing 30D");
  assert.match(neg.reasons.join(" "), /net negative/);
});

test("gate: watched Orderly record can carry an Orderly-only wallet", () => {
  assert.equal(edgeGate({ watched: { netRealized: 900, netWatched: 900, gradedWindows: 25, daysTracked: 26 } }).pass, true);
  const short = edgeGate({ watched: { netRealized: 900, gradedWindows: 6, daysTracked: 6 } });
  assert.equal(short.pass, false);
  assert.match(short.reasons[0], /6 watched days, needs 20/);
  const under = edgeGate({ hl30: g30(14, 8), watched: { netRealized: -1, gradedWindows: 3, daysTracked: 3 } });
  assert.equal(under.pass, false, "watched record underwater is a veto even when HL passes");
});

test("gate: nothing to grade → locked with a reason", () => {
  const gate = edgeGate({});
  assert.equal(gate.pass, false);
  assert.equal(gate.reasons.length, 1);
  assert.equal(edgeGate({ watched: { building: true, points: 1 } }).pass, false);
});

test("watchedWindow needs a baseline at/before the window start", () => {
  const series = Array.from({ length: 10 }, (_, i) => ({ t: NOW - (9 - i) * DAY, realized: i * 100 }));
  const w7 = watchedWindow(series, "7D", NOW);
  assert.equal(w7.covered, true);
  assert.equal(w7.net, 700);
  const w24 = watchedWindow(series, "24H", NOW);
  assert.equal(w24.covered, true);
  assert.equal(w24.net, 100);
  const w30 = watchedWindow(series, "30D", NOW);
  assert.equal(w30.covered, false, "9 days watched can't speak for 30");
  assert.equal(Math.round(w30.coveredDays), 9);
  assert.equal(watchedWindow(series, "ALL", NOW).net, 900);
  assert.equal(watchedWindow(series, "7D", NOW + 5 * DAY).stale, true);
  assert.equal(watchedWindow([], "7D", NOW).covered, false);
});

test("liqDistancePct: only from a reported liq price, by side", () => {
  assert.equal(liqDistancePct("LONG", 100, 80), 20);
  assert.equal(liqDistancePct("SHORT", 100, 125), 25);
  assert.equal(liqDistancePct("LONG", 100, null), null);
  assert.equal(liqDistancePct("LONG", 100, 0), null);
  assert.equal(liqDistancePct("LONG", 0, 80), null);
  assert.equal(liqDistancePct("LONG", 79, 80), 0, "past liq clamps to 0, never negative");
});

test("hlCoinToOrderly mirrors the worker mapping", () => {
  assert.equal(hlCoinToOrderly("BTC"), "BTC");
  assert.equal(hlCoinToOrderly("kPEPE"), "1000PEPE");
  assert.equal(hlCoinToOrderly("xyz:TSLA"), null);
  assert.equal(hlCoinToOrderly(""), null);
});


test("xraySummary composes exactly what the page composes", () => {
  const fill = (daysAgo, pnl, i) => ({ tid: i, coin: "BTC", px: "1", sz: "1", side: "A", time: NOW - daysAgo * DAY, startPosition: "1", dir: "Close Long", closedPnl: String(pnl), fee: "0" });
  const fills = [...Array.from({ length: 30 }, (_, i) => fill(40 + i, 20, i)), ...Array.from({ length: 22 }, (_, i) => fill(2, i % 3 ? 30 : -15, 100 + i))];
  const track = { building: false, netRealized: 500, netWatched: 500, gradedWindows: 25, daysTracked: 26 };
  const s = xraySummary({ fills, completeFrom: NOW - 20 * DAY, track, now: NOW });
  const { positions, booked } = closedPositions(fills);
  const grades = gradeAllWindows(positions, NOW, booked);
  assert.deepEqual(s.grades, grades);
  assert.deepEqual(s.gate, edgeGate({ hl30: grades["30D"], watched: track, hl30CoveredDays: 20 }));
  assert.equal(s.gate.pass, true);
  assert.deepEqual(s.defaultWindow, { key: "30D", fellBack: false });
  assert.deepEqual(s.partialWindows, ["30D", "ALL"], "tape complete from 20d ago can't cover 30D or ALL");
  assert.equal(s.decay.length, 3);
});

test("xraySummary with no tape: no grades, gate falls to the watched record", () => {
  const s = xraySummary({ fills: [], track: { building: false, netRealized: -5, gradedWindows: 30 }, now: NOW });
  assert.equal(s.grades, null);
  assert.equal(s.decay, null);
  assert.deepEqual(s.partialWindows, []);
  assert.equal(s.gate.pass, false, "an underwater watched record locks copy");
});

test("a partial 30D window is not a 30-day record: positive isn't evidence, negative still vetoes", () => {
  const good = { key: "30D", status: "GRADED", closed: 16932, min: 20, net: 5.8e6, pf: 17.3, winRate: 82 };
  const part = edgeGate({ hl30: good, hl30CoveredDays: 5.2 });
  assert.equal(part.pass, false);
  assert.match(part.reasons[0], /covers only the last 5 days of 30/);
  assert.equal(edgeGate({ hl30: good, hl30CoveredDays: 30 }).pass, true, "a full window still clears");
  assert.equal(edgeGate({ hl30: good }).pass, true, "unknown coverage keeps the old rule");
  const bad = { ...good, net: -10, pf: 0.9 };
  assert.equal(edgeGate({ hl30: bad, hl30CoveredDays: 5, watched: { netRealized: 900, netWatched: 900, gradedWindows: 25, daysTracked: 26 } }).pass, false, "a partial loss still vetoes");
  assert.equal(edgeGate({ hl30: good, hl30CoveredDays: 5, watched: { netRealized: 900, netWatched: 900, gradedWindows: 25, daysTracked: 26 } }).pass, true, "a 20-day watched record can still clear it");
  const s = xraySummary({ fills: [], now: NOW });
  assert.equal(s.gate.pass, false);
});

test("the copy lock's progress line: the real watched-day count, or unread, never a stand-in", () => {
  const line = (watched) => copyGateProgress(edgeGate({ watched }));
  assert.deepEqual(line({ netRealized: 50, netWatched: 50, gradedWindows: 13 }), { text: "13 / 20 WATCHED DAYS (65%)", pct: 65 });
  assert.deepEqual(line({ netRealized: 50, netWatched: 50, gradedWindows: 0 }), { text: "0 / 20 WATCHED DAYS (0%)", pct: 0 }, "a real zero is a count");
  // locked for a reason that names no day count: these used to print 5 / 20
  assert.equal(line({ netRealized: -900, gradedWindows: 12, daysTracked: 12 }).text, "12 / 20 WATCHED DAYS (60%)");
  assert.equal(line({ netRealized: -900, gradedWindows: 40, daysTracked: 40 }).text, "20 / 20 WATCHED DAYS (100%)");
  // nothing to count
  const unread = { text: "WATCHED DAYS: UNREAD", pct: null };
  for (const w of [null, undefined, { building: true, gradedWindows: 1 }, { netRealized: 50 }]) assert.deepEqual(line(w), unread);
  assert.deepEqual(copyGateProgress({}), unread);
  assert.deepEqual(copyGateProgress(null), unread);
  const src = readFileSync(new URL("../pages/analyze/XrayPanels.tsx", import.meta.url), "utf8");
  assert.match(src, /copyGateProgress\(gate\)/);
  assert.match(src, /progress\.pct != null && \(/, "no bar without a count");
  assert.doesNotMatch(src, /reasonText|: 5;/, "the panel works no count out of a sentence");
});

// ── The copy lock counts closed positions (borst 2026-12-26) ──
const pieces = (coin, n, pnl, t, start = n) => Array.from({ length: n }, (_, i) => ({ tid: `${coin}${t}${i}`, coin, px: "10", sz: "1", side: "A", time: t + i * 1000, startPosition: String(start - i), dir: "Close Long", closedPnl: String(pnl), fee: "0.1" }));

test("400 partial closes of one position are one closed position: the copy stays locked and says why", () => {
  const s = xraySummary({ fills: pieces("BTC", 400, 5, NOW - DAY), completeFrom: NOW - 90 * DAY, now: NOW });
  assert.equal(s.grades["30D"].closed, 1);
  assert.equal(s.gate.pass, false);
  assert.deepEqual(s.gate.reasons, ["Hyperliquid 30D: 1 closed position from 400 closing fills, 20 needed"]);
  assert.equal(closedText({ closed: 20, fills: 20 }), "20 closed positions", "nothing to explain when each closed in one fill");
});

test("money lost on positions still open locks a copy that the closed ones alone would clear", () => {
  const wins = Array.from({ length: 25 }, (_, i) => pieces(`W${i}`, 1, 10, NOW - 5 * DAY + i * 1000)[0]);
  const ok = xraySummary({ fills: wins, completeFrom: NOW - 90 * DAY, now: NOW });
  assert.equal(ok.gate.pass, true);
  const bleeding = xraySummary({ fills: [...wins, ...pieces("ETH", 10, -100, NOW - DAY, 50)], completeFrom: NOW - 90 * DAY, now: NOW });
  assert.equal(bleeding.grades["30D"].net > 0, true, "the closed positions still read positive");
  assert.equal(Math.round(bleeding.grades["30D"].openNet), -1001);
  assert.equal(bleeding.gate.pass, false);
  assert.match(bleeding.gate.reasons[0], /net negative once positions still open are counted/);
});

test("a loss booked in many pieces still vetoes a good watched record, as it did when pieces were counted", () => {
  const watched = { netRealized: 900, netWatched: 900, gradedWindows: 25, daysTracked: 26 };
  const s = (pnl) => xraySummary({ fills: pieces("BTC", 40, pnl, NOW - DAY), completeFrom: NOW - 90 * DAY, track: watched, now: NOW }).gate;
  assert.equal(s(-5).pass, false);
  assert.match(s(-5).reasons[0], /, and net negative$/);
  assert.equal(s(5).pass, true, "too few closed positions is no evidence against it");
});

test("never looser: on 400 seeded tapes every copy the new count clears, the old fill count cleared too", () => {
  let seed = 7, cleared = 0, tightened = 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 400; k++) {
    const fills = [], tilt = rnd() * 1.2 - 0.4, chunk = 1 + Math.floor(rnd() * 6), count = 10 + Math.floor(rnd() * 36);
    let t = NOW - 29 * DAY;
    for (let i = 0; i < count; i++) {
      const long = rnd() < 0.5, n = 1 + Math.floor(rnd() * chunk), coin = `C${i % 7}`, open = i > count - 7 && rnd() < 0.5;
      const sign = long ? 1 : -1, held = n + (open ? 1 : 0), coinTag = open ? `${coin}o${i}` : coin;
      fills.push({ tid: `o${i}`, coin: coinTag, px: "10", sz: String(held), side: long ? "B" : "A", time: t += 60000, startPosition: "0", dir: long ? "Open Long" : "Open Short", closedPnl: "0", fee: "0.2" });
      for (let j = 0; j < n; j++) fills.push({ tid: `c${i}-${j}`, coin: coinTag, px: "10", sz: "1", side: long ? "A" : "B", time: t += 60000, startPosition: String(sign * (held - j)), dir: long ? "Close Long" : "Close Short", closedPnl: String((rnd() - 0.5 + tilt) * 10), fee: "0.1" });
    }
    const closing = fills.filter((f) => /^Close/.test(f.dir)).map((f) => +f.closedPnl - +f.fee); // the old count: one row a closing fill
    const old = closing.length >= 20 && closing.reduce((a, b) => a + b, 0) > 0;
    const now = xraySummary({ fills, now: NOW }).gate.pass;
    if (now) { cleared++; assert.ok(old, `tape ${k}`); } else if (old) tightened++;
  }
  assert.ok(cleared > 50 && tightened > 5, `${cleared} cleared, ${tightened} tightened`);
});

test("what the count leaves out is said", () => {
  assert.equal(countNote({ unmatched: 0, gaps: 0 }), null);
  assert.match(countNote({ unmatched: 0, gaps: 1343 }), /skips some of this wallet’s fills \(1,343 gaps\)/);
  assert.match(countNote({ unmatched: 1, gaps: 0 }), /^1 older closing fill left out/);
});
