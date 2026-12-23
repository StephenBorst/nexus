import { test } from "node:test";
import assert from "node:assert/strict";
import {
  closedTrades, toneOf, money, moneyShort, tradesWord, monthRows, monthCalendar,
  shiftMonth, isFutureMonth, calendarState, emptyMonthLine, capLine, shareCard, DAY_HEADS,
  processTrades, dayGroupsOf, dayKey, dayTarget, SHARE_NOTE, daySummary, listSummary, dayAmount, keyTime,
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
  // a phone cell holds ~5 characters: never "+12.0K" or "+9.50"
  assert.equal(moneyShort(9.5, { bare: true }), "+9.5");
  assert.equal(moneyShort(88, { bare: true }), "+88");
  assert.equal(moneyShort(-12000, { bare: true }), "−12K");
  assert.equal(moneyShort(-3_400_000, { bare: true }), "−3.4M");
  assert.equal(moneyShort(0, { bare: true }), "0");
  assert.equal(moneyShort(9999, { bare: true }), "+10K");
  assert.equal(moneyShort(999_999, { bare: true }), "+1.0M");
  assert.equal(moneyShort(9.99, { bare: true }), "+10");
  for (const v of [0.01, 9.99, 99.5, 999, 9999, 99_999, 999_999, -0.5, -999_999]) {
    assert.ok(moneyShort(v, { bare: true }).length <= 5, `${v} → ${moneyShort(v, { bare: true })}`);
  }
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
  assert.equal(card.headline, "+$3.00");
  assert.equal(card.hideMoney, false);
  assert.equal(card.tone, "pos");
  assert.match(card.note, /Not my public call record/);
  assert.equal(card.strip.length, 31);
  assert.equal(card.strip[1], "pos");
  assert.equal(card.fileName, "nexus-2026-12-trading-log.png");
  assert.deepEqual(card.stats, [["Win %", "50%"], ["Days", "1"], ["Green", "1"], ["Red", "0"]]);
  const words = JSON.stringify(card).toLowerCase();
  for (const bad of ["proven", "edge", "settled on", "guaranteed"]) assert.ok(!words.includes(bad), bad);
});

test("privacy: Hide $ leaves no dollar figure on the card, keeps the counts, tints and footer", () => {
  const trades = [
    { pnl: 1250.5, ts: at(2026, 11, 1) }, { pnl: -40, ts: at(2026, 11, 2) },
    { pnl: 9.5, ts: at(2026, 11, 4) }, { pnl: -12000, ts: at(2026, 11, 9) },
  ];
  const cal = monthCalendar(trades, 2026, 11, { now: NOW });
  const open = shareCard(cal);
  const priv = shareCard(cal, { hideMoney: true });
  assert.match(JSON.stringify(open), /\$/, "the normal card does show dollars");
  assert.doesNotMatch(JSON.stringify(priv), /\$|1,250|12,000|12\.0K|−\d/, "no dollar sign, amount or signed number");
  assert.equal(priv.hideMoney, true);
  assert.equal(priv.headline, "2 green · 2 red days");
  assert.equal(priv.tone, "none", "a hidden headline carries no money colour");
  assert.deepEqual(priv.stats, open.stats, "WIN %, DAYS, GREEN, RED are the same in both");
  assert.deepEqual(priv.stats.map(([k]) => k), ["Win %", "Days", "Green", "Red"]);
  assert.deepEqual(priv.strip, open.strip, "the green / red day tints stay");
  assert.equal(priv.note, SHARE_NOTE);
  assert.match(priv.note, /Self-reported.*Not my public call record/);
  assert.equal(priv.fileName, "nexus-2026-12-trading-log-private.png");
  assert.match(priv.headlineLabel, /DOLLARS HIDDEN/);
  const one = shareCard(monthCalendar([{ pnl: 5, ts: at(2026, 11, 3) }], 2026, 11, { now: NOW }), { hideMoney: true });
  assert.equal(one.headline, "1 green · 0 red day");
  assert.equal(shareCard(monthCalendar([], 2026, 11, { now: NOW }), { hideMoney: true }), null);
});

test("day selection: only a traded day opens, with the key the day view reads", () => {
  const rows = [
    { position_status: "closed", symbol: "PERP_ETH_USDC", side: "SHORT", realized_pnl: "12.5", closed_position_qty: "-2",
      avg_close_price: "-3000", avg_open_price: "-3050", close_timestamp: at(2026, 11, 4, 23), open_timestamp: at(2026, 11, 4, 20), leverage: "5" },
    { position_status: "closed", symbol: "PERP_BTC_USDC", side: "LONG", realized_pnl: -3, close_timestamp: at(2026, 11, 4, 1) },
    { position_status: "closed", symbol: "PERP_SOL_USDC", side: "LONG", realized_pnl: 1 }, // no close time: counted nowhere
    { position_status: "open", symbol: "PERP_SOL_USDC", realized_pnl: 9, close_timestamp: at(2026, 11, 4) },
  ];
  const processed = processTrades(rows);
  assert.equal(processed.length, 2, "the same rows as closedTrades");
  assert.equal(closedTrades(rows).length, processed.length);
  assert.deepEqual(
    { dir: processed[0].direction, qty: processed[0].qty, price: processed[0].price, entry: processed[0].entryPrice, lev: processed[0].leverage },
    { dir: "SHORT", qty: 2, price: 3000, entry: 3050, lev: 5 }, "prices are abs(): Orderly signs them by direction");

  const groups = dayGroupsOf(processed);
  const cal = monthCalendar(closedTrades(rows), 2026, 11, { now: NOW });
  const cells = cal.weeks.flatMap((w) => w.cells);
  const dec4 = cells.find((c) => c.day === 4);
  const target = dayTarget(dec4);
  assert.deepEqual(target, { key: dayKey(at(2026, 11, 4)), day: 4 });
  assert.equal(target.key, "2026-12-4", "the Lab's getDayKey format");
  assert.ok(groups[target.key], "the key opens a day group");
  assert.equal(groups[target.key].trades, dec4.trades);
  assert.equal(groups[target.key].wins, 1);
  assert.match(dec4.aria, /^December 4: \+\$9\.50, 2 trades\. Open the day\.$/);

  const empty = cells.find((c) => c.day === 5);
  assert.equal(dayTarget(empty), null, "an empty day opens nothing");
  assert.equal(empty.key, null);
  assert.equal(dayTarget(cells.find((c) => c.day == null)), null, "a padding square opens nothing");
  assert.equal(dayTarget(null), null);
  // a flat ($0) day traded, so it opens
  const flat = monthCalendar([{ pnl: 0, ts: at(2026, 11, 7) }], 2026, 11, { now: NOW }).weeks.flatMap((w) => w.cells).find((c) => c.day === 7);
  assert.deepEqual(dayTarget(flat), { key: "2026-12-7", day: 7 });
});

test("every traded cell's key is a day group and every day group in the month is a cell", () => {
  const trades = [];
  for (let i = 0; i < 60; i++) trades.push({ pnl: ((i * 37) % 11) - 5, ts: at(2026, 11, 1 + (i % 31), i % 24) });
  const groups = dayGroupsOf(trades.map((t) => ({ pnl: t.pnl, timestamp: t.ts })));
  const cal = monthCalendar(trades, 2026, 11, { now: NOW });
  const keys = cal.weeks.flatMap((w) => w.cells).map(dayTarget).filter(Boolean).map((t) => t.key);
  assert.deepEqual([...keys].sort(), Object.keys(groups).sort());
});

test("the shared component wires the tap, the keyboard and the privacy switch", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/PnlCalendar.tsx", import.meta.url), "utf8");
  assert.match(src, /dayTarget\(/);
  assert.match(src, /onKeyDown=\{pressKey\(/, "Enter / Space open a day");
  assert.match(src, /role=\{target \? "button"/);
  assert.match(src, /hideMoney/);
  assert.match(src, /<Pill size="sm" active=\{hideMoney\}/, "the switch is a Pill (aria-pressed)");
  const lab = readFileSync(new URL("../pages/lab/TradeLog.tsx", import.meta.url), "utf8");
  assert.match(lab, /<PnlCalendarView/, "the Lab renders the shared calendar");
  assert.doesNotMatch(lab, /function CalendarView/, "the old Lab calendar is gone");
  const portfolio = readFileSync(new URL("../components/PortfolioCalendar.tsx", import.meta.url), "utf8");
  assert.match(portfolio, /<PnlCalendarView/);
  assert.match(portfolio, /<TradeLogView/, "a tap on /portfolio opens the Lab's own day view");
});

// ── One summary for the Lab's list, the Lab's calendar and /portfolio (2026-12-18) ─────────────────────────────────
// Every test below feeds the SAME position_history rows down both paths the app takes: the Lab's list
// (processTrades → dayGroupsOf → listSummary) and the calendar (closedTrades → monthCalendar). They must agree.

const row = (pnl, ts, extra = {}) => ({ position_status: "closed", realized_pnl: pnl, close_timestamp: ts, symbol: "PERP_ETH_USDC", side: "LONG", ...extra });
// the list's day groups for ONE month (the list holds all time; the calendar shows one month)
const monthOf = (groups, y, m) => Object.fromEntries(Object.entries(groups).filter(([k]) => { const [ky, km] = k.split("-").map(Number); return ky === y && km - 1 === m; }));

test("list summary = calendar totals, month by month, on 400 seeded trade sets (incl. $0 days, wins, losses, flat trades)", () => {
  let s = 20261218;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  for (let set = 0; set < 400; set++) {
    const rows = [];
    const n = Math.floor(rnd() * 60);
    for (let i = 0; i < n; i++) {
      const m = 8 + Math.floor(rnd() * 4), d = 1 + Math.floor(rnd() * 28), h = Math.floor(rnd() * 24);
      const r = rnd();
      const pnl = r < 0.15 ? 0 : r < 0.2 ? "bad" : Math.round((rnd() - 0.45) * 50000) / 100; // flat, unreadable (= $0), win / loss
      rows.push(row(pnl, new Date(2026, m, d, h, Math.floor(rnd() * 60)).getTime()));
      if (rnd() < 0.1) { rows.push(row(-pnl, new Date(2026, m, d, h).getTime())); } // a day that nets to exactly $0
      if (rnd() < 0.05) rows.push(row(7, 0)); // closed with no close time: never counted anywhere
      if (rnd() < 0.05) rows.push({ ...row(9, new Date(2026, m, d).getTime()), position_status: "open" });
    }
    const groups = dayGroupsOf(processTrades(rows));
    const trades = closedTrades(rows);
    for (let m = 8; m < 12; m++) {
      const cal = monthCalendar(trades, 2026, m, { now: NOW });
      const list = listSummary(monthOf(groups, 2026, m));
      assert.deepEqual(list.totals, cal.totals, `set ${set} month ${m}`);
      // the shared KPIs read the same words and tones
      // (titles differ on purpose: the calendar says "this month", the list covers all time)
      const pick = (k) => k && { id: k.id, label: k.label, value: k.value, tone: k.tone };
      for (const id of ["win", "days", "green", "red"]) assert.deepEqual(pick(list.kpis.find((k) => k.id === id)), pick(cal.kpis.find((k) => k.id === id)), `${id} set ${set} month ${m}`);
      const lp = list.kpis.find((k) => k.id === "pnl"), cp = cal.kpis.find((k) => k.id === "pnl");
      assert.equal(lp.value, cp.value); assert.equal(lp.tone, cp.tone);
    }
    // all time: the list's totals are the months' totals added up (day counts exactly; P&L to the cent)
    const all = listSummary(groups).totals;
    const months = [8, 9, 10, 11].map((m) => monthCalendar(trades, 2026, m, { now: NOW }).totals);
    for (const k of ["trades", "wins", "days", "green", "red", "flat"]) assert.equal(all[k], months.reduce((a, t) => a + t[k], 0), `${k} set ${set}`);
    assert.equal(money(all.pnl), money(months.reduce((a, t) => a + t.pnl, 0)));
  }
});

test("a $0 day is flat in the list, the calendar and the day row: never green, never red", () => {
  const rows = [row(25, at(2026, 11, 3)), row(-25, at(2026, 11, 3, 15)), row(10, at(2026, 11, 4)), row(-4, at(2026, 11, 5))];
  const groups = dayGroupsOf(processTrades(rows));
  const list = listSummary(groups), cal = monthCalendar(closedTrades(rows), 2026, 11, { now: NOW });
  assert.deepEqual({ green: list.totals.green, red: list.totals.red, flat: list.totals.flat }, { green: 1, red: 1, flat: 1 });
  assert.deepEqual(list.totals, cal.totals);
  assert.deepEqual(dayAmount(groups["2026-12-3"]), { text: "$0.00", tone: "flat" });
  assert.deepEqual(dayAmount(groups["2026-12-4"]), { text: "+$10.00", tone: "pos" });
  assert.deepEqual(dayAmount(groups["2026-12-5"]), { text: "−$4.00", tone: "neg" });
  assert.ok(list.kpis.some((k) => k.id === "flat" && k.value === "1"), "the list names its flat days when it has any");
  // a whole log that nets to $0: "$0.00", no tone (not "+$0.00" in green)
  const even = listSummary(dayGroupsOf(processTrades([row(5, at(2026, 11, 1)), row(-5, at(2026, 11, 2))])));
  assert.deepEqual(even.kpis[0], { id: "pnl", label: "Total P&L", value: "$0.00", tone: "flat" });
  assert.equal(even.totals.winPct, 50);
});

test("a closed trade with no close time is never filed under today (or any day) on either path", () => {
  const rows = [row(50, 0), row(50, null), row(50, undefined), row(50, "x"), row(3, at(2026, 11, 18, 9))];
  const groups = dayGroupsOf(processTrades(rows));
  assert.deepEqual(Object.keys(groups), ["2026-12-18"]);
  assert.equal(listSummary(groups).totals.pnl, 3);
  const cal = monthCalendar(closedTrades(rows), 2026, 11, { now: NOW });
  assert.equal(cal.totals.pnl, 3);
  assert.equal(cal.weeks.flatMap((w) => w.cells).find((c) => c.isToday).pnl, "+$3.00");
});

test("an empty log claims nothing: no P&L, no win rate", () => {
  const e = listSummary({});
  assert.deepEqual(e.totals, { pnl: 0, trades: 0, wins: 0, days: 0, green: 0, red: 0, flat: 0, winPct: null, tone: "none" });
  assert.equal(e.kpis[0].value, "—"); assert.equal(e.kpis.find((k) => k.id === "win").value, "—");
  assert.ok(!e.kpis.some((k) => k.id === "flat"));
  assert.deepEqual(daySummary([{ pnl: 5, trades: 0, wins: 0 }]).days, 0, "a group with no trade counts nowhere");
  assert.ok(keyTime("2026-12-3") < keyTime("2026-12-10"), "keys sort by date, not as text");
});

test("the Lab's list view reads the shared summary and draws no P&L of its own", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../pages/lab/TradeLog.tsx", import.meta.url), "utf8");
  assert.match(src, /listSummary\(dayGroups\)/);
  assert.match(src, /summary\.kpis\.map/);
  assert.match(src, /dayAmount\(g\)/);
  assert.doesNotMatch(src, /pnl >= 0/, "no green for a $0 day or total");
  assert.doesNotMatch(src, /\.reduce\(\(s, \[, g\]\) => s \+ g\.(pnl|trades)/, "no summary math of its own");
  assert.doesNotMatch(src, /toFixed\(2\)/, "dollars come finished from pnlCalendar.mjs");
  const lib = readFileSync(new URL("./tradeLog.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(lib, /export function monthStats/, "the old second copy of the month's numbers stays gone");
});
