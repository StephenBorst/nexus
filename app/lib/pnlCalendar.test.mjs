import { test } from "node:test";
import assert from "node:assert/strict";
import {
  closedTrades, groupByDay, toneOf, money, moneyShort, tradesWord, monthRows, monthCalendar,
  shiftMonth, isFutureMonth, calendarState, emptyMonthLine, capLine, shareCard, DAY_HEADS,
} from "./pnlCalendar.mjs";

// Local-time stamps, so the tests hold in any TZ (days are local, like the Lab's getDayKey).
const at = (y, m, d, h = 12) => new Date(y, m, d, h).getTime();
const NOW = at(2026, 11, 18); // Dec 18 2026

test("closedTrades keeps only closed rows with a close time", () => {
  const rows = [
    { position_status: "closed", realized_pnl: 12.5, close_timestamp: at(2026, 11, 1) },
    { position_status: "open", realized_pnl: 99, close_timestamp: at(2026, 11, 1) },
    { position_status: "closed", realized_pnl: 3, close_timestamp: 0 },
    { position_status: "closed", realized_pnl: "bad", close_timestamp: at(2026, 11, 2) },
    null,
  ];
  assert.deepEqual(closedTrades(rows), [
    { pnl: 12.5, ts: at(2026, 11, 1) },
    { pnl: 0, ts: at(2026, 11, 2) },
  ]);
  assert.deepEqual(closedTrades(undefined), []);
});

test("monthRows: Dec 2026 starts on a Tuesday and spans 5 rows; Aug 2026 spans 6", () => {
  const dec = monthRows(2026, 11);
  assert.equal(dec.length, 5);
  assert.deepEqual(dec[0], [null, null, 1, 2, 3, 4, 5]);
  assert.deepEqual(dec[4], [27, 28, 29, 30, 31, null, null]);
  assert.equal(monthRows(2026, 7).length, 6); // Aug 1 2026 = Saturday
  assert.equal(monthRows(2026, 1).length, 4); // Feb 2026 starts Sunday, 28 days
  assert.equal(DAY_HEADS[0], "SUN");
});

test("days, weeks and the month add up; green / red / flat counted apart", () => {
  const trades = [
    { pnl: 10, ts: at(2026, 11, 1, 9) },  // Tue Dec 1, week 1
    { pnl: -4, ts: at(2026, 11, 1, 15) }, // same day → +6, 2 trades, 1 win
    { pnl: -20, ts: at(2026, 11, 3) },    // Thu Dec 3, week 1, red
    { pnl: 0, ts: at(2026, 11, 8) },      // Tue Dec 8, week 2, flat
    { pnl: 50, ts: at(2026, 11, 31, 23) },// Thu Dec 31, week 5
    { pnl: 999, ts: at(2026, 10, 30) },   // Nov 30: another month, counted nowhere here
    { pnl: 7, ts: at(2027, 0, 1) },       // Jan 1: same grid row as Dec 31, not counted
  ];
  const cal = monthCalendar(trades, 2026, 11, { now: NOW });
  assert.equal(cal.title, "December 2026");
  assert.equal(cal.weeks.length, 5);

  const w1 = cal.weeks[0];
  assert.equal(w1.label, "WEEK 1");
  assert.equal(w1.cells[0].tone, "out");
  const dec1 = w1.cells[2];
  assert.equal(dec1.day, 1);
  assert.equal(dec1.tone, "pos");
  assert.equal(dec1.pnl, "+$6.00");
  assert.equal(dec1.tradesLabel, "2 trades");
  assert.equal(w1.cells[4].tone, "neg");
  assert.equal(w1.cells[3].tone, "none");
  assert.equal(w1.cells[3].pnl, null);
  assert.equal(w1.pnl, "−$14.00");
  assert.equal(w1.trades, 3);
  assert.equal(w1.tradesLabel, "3 trades");
  assert.equal(w1.tone, "neg");

  assert.equal(cal.weeks[1].cells[2].tone, "flat");
  assert.equal(cal.weeks[1].tone, "flat");
  assert.equal(cal.weeks[2].trades, 0);
  assert.equal(cal.weeks[2].pnl, null);
  assert.equal(cal.weeks[2].tradesLabel, "No trades");
  assert.equal(cal.weeks[2].tone, "none");

  const w5 = cal.weeks[4];
  assert.equal(w5.pnl, "+$50.00"); // Jan 1's +7 sits in this row's grid but not in December
  assert.equal(w5.trades, 1);
  assert.equal(w5.cells[5].tone, "out");

  const t = cal.totals;
  assert.equal(t.trades, 5);
  assert.equal(t.wins, 2);
  assert.equal(t.pnl, 36);
  assert.equal(t.days, 4);
  assert.equal(t.green, 2);
  assert.equal(t.red, 1);
  assert.equal(t.flat, 1);
  assert.equal(t.winPct, 40);
  assert.equal(cal.hasFlat, true);

  const sumWeeks = cal.weeks.reduce((s, w) => s + w.trades, 0);
  assert.equal(sumWeeks, t.trades, "every trade in the month sits in exactly one week");

  assert.deepEqual(cal.kpis.map((k) => [k.label, k.value]), [
    ["Month P&L", "+$36.00"], ["Win %", "40%"], ["Days", "4"], ["Green", "2"], ["Red", "1"],
  ]);
  assert.equal(cal.kpis[0].tone, "pos");
});

test("today is marked only in the current month", () => {
  const cal = monthCalendar([], 2026, 11, { now: NOW });
  const today = cal.weeks.flatMap((w) => w.cells).filter((c) => c.isToday);
  assert.deepEqual(today.map((c) => c.day), [18]);
  const nov = monthCalendar([], 2026, 10, { now: NOW });
  assert.equal(nov.weeks.flatMap((w) => w.cells).some((c) => c.isToday), false);
});

test("an empty month says so and claims no win rate", () => {
  const cal = monthCalendar([], 2026, 11, { now: NOW });
  assert.equal(cal.empty, true);
  assert.equal(cal.totals.winPct, null);
  assert.equal(cal.kpis[0].value, "—");
  assert.equal(cal.kpis[1].value, "—");
  assert.equal(emptyMonthLine(cal), "No closed trades in December 2026.");
  assert.equal(shareCard(cal), null);
});

test("tones follow the one win rule: > 0 green, < 0 red, 0 flat, nothing traded none", () => {
  assert.equal(toneOf(0.01, 1), "pos");
  assert.equal(toneOf(-0.01, 1), "neg");
  assert.equal(toneOf(0, 3), "flat");
  assert.equal(toneOf(0, 0), "none");
});

test("money always signed; short form for cells", () => {
  assert.equal(money(1234.5), "+$1,234.50");
  assert.equal(money(-12.3), "−$12.30");
  assert.equal(money(0), "$0.00");
  assert.equal(moneyShort(1234), "+$1.2K");
  assert.equal(moneyShort(-3_400_000), "−$3.4M");
  assert.equal(moneyShort(12.3), "+$12.30");
  assert.equal(moneyShort(-250, { bare: true }), "−250");
  assert.equal(moneyShort(1500, { bare: true }), "+1.5K");
  assert.equal(tradesWord(1), "1 trade");
  assert.equal(tradesWord(11), "11 trades");
});

test("month nav: wraps years, never past this month", () => {
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, month: 11 });
  assert.equal(isFutureMonth(2027, 0, NOW), true);
  assert.equal(isFutureMonth(2026, 11, NOW), false);
  assert.equal(isFutureMonth(2026, 5, NOW), false);
});

test("states: a failed read is never an empty month", () => {
  assert.equal(calendarState({ status: "connect" }).kind, "connect");
  assert.equal(calendarState({ status: "ready", error: new Error("x"), rows: [] }).kind, "error");
  assert.match(calendarState({ status: "ready", error: true }).line, /Nothing here is a \$0 month/);
  assert.equal(calendarState({ status: "loading" }).kind, "loading");
  assert.equal(calendarState({ status: "ready", rows: undefined }).kind, "loading");
  assert.equal(calendarState({ status: "ready", rows: [] }).kind, "ready");
  assert.equal(capLine(499), null);
  assert.match(capLine(500), /at most 500/);
});

test("share card: self-reported, signed P&L, one square per day", () => {
  const cal = monthCalendar([{ pnl: -5, ts: at(2026, 11, 2) }, { pnl: 8, ts: at(2026, 11, 2) }], 2026, 11, { now: NOW });
  const card = shareCard(cal);
  assert.equal(card.pnl, "+$3.00");
  assert.equal(card.tone, "pos");
  assert.match(card.note, /Not graded/);
  assert.equal(card.strip.length, 31);
  assert.equal(card.strip[1], "pos");
  assert.equal(card.fileName, "nexus-2026-12-trading-log.png");
  assert.deepEqual(card.stats[0], ["Win %", "50%"]);
  const words = JSON.stringify(card).toLowerCase();
  for (const bad of ["proven", "edge", "graded on", "guaranteed"]) assert.ok(!words.includes(bad), bad);
});
