import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  closedTrades, groupByDay, toneOf, money, moneyShort, tradesWord, monthRows, monthCalendar,
  shiftMonth, isFutureMonth, calendarState, emptyMonthLine, capLine, shareCard, DAY_HEADS,
  monthDirection, DIRECTION_TONE, CARD_SQUARE_ALPHA,
  processTrades, dayGroupsOf, dayKey, dayTarget, SHARE_NOTE,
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
  assert.match(card.note, /Not graded/);
  assert.equal(card.strip.length, 31);
  assert.equal(card.strip[1], "pos");
  assert.equal(card.fileName, "nexus-2026-12-trading-log.png");
  assert.deepEqual(card.stats, [["Win %", "50%"], ["Days", "1"], ["Green", "1"], ["Red", "0"]]);
  const words = JSON.stringify(card).toLowerCase();
  for (const bad of ["proven", "edge", "graded on", "guaranteed"]) assert.ok(!words.includes(bad), bad);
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
  assert.equal(priv.headline, "Month: down", "−$10,780.00 net: the direction, never the size");
  assert.equal(priv.direction, "down");
  assert.equal(priv.tone, "neg");
  assert.deepEqual(priv.stats, open.stats, "WIN %, DAYS, GREEN, RED are the same in both");
  assert.deepEqual(priv.stats.map(([k]) => k), ["Win %", "Days", "Green", "Red"]);
  assert.deepEqual(priv.strip, open.strip, "the green / red day tints stay");
  assert.equal(priv.note, SHARE_NOTE);
  assert.match(priv.note, /Self-reported.*Not graded/);
  assert.equal(priv.fileName, "nexus-2026-12-trading-log-private.png");
  assert.match(priv.headlineLabel, /DOLLARS HIDDEN/);
  assert.match(priv.headlineLabel, /DIRECTION ONLY/);
  const one = shareCard(monthCalendar([{ pnl: 5, ts: at(2026, 11, 3) }], 2026, 11, { now: NOW }), { hideMoney: true });
  assert.equal(one.headline, "Month: up");
  assert.equal(open.direction, null, "the normal card has its dollars, no direction line");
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


test("month direction: up / down / flat from the sign of realized P&L, at the cent", () => {
  assert.equal(monthDirection(12.5), "up");
  assert.equal(monthDirection(-0.01), "down");
  assert.equal(monthDirection(0), "flat");
  assert.equal(monthDirection(0.004), "flat", "under a cent prints $0.00: flat, never up");
  assert.equal(monthDirection(-0.0000001), "flat", "a float crumb is flat");
  assert.equal(monthDirection(0.005), "up");
  assert.equal(monthDirection(undefined), "flat");
  assert.deepEqual(DIRECTION_TONE, { up: "pos", down: "neg", flat: "none" });
});

test("private card: more green days but a net-red month says Month: down, with no dollar anywhere", () => {
  // 5 green days of +$100, 1 red day of −$2,000: 5 green · 1 red, 83% of days green, the month is down $1,500
  const trades = [1, 2, 3, 4, 5].map((d) => ({ pnl: 100, ts: at(2026, 11, d) })).concat([{ pnl: -2000, ts: at(2026, 11, 8) }]);
  const cal = monthCalendar(trades, 2026, 11, { now: NOW });
  assert.ok(cal.totals.green > cal.totals.red, "green days are the majority");
  const priv = shareCard(cal, { hideMoney: true });
  assert.equal(priv.headline, "Month: down");
  assert.equal(priv.tone, "neg");
  assert.deepEqual(priv.stats, [["Win %", "83%"], ["Days", "6"], ["Green", "5"], ["Red", "1"]]);
  // every string drawn on the image (the file name isn't drawn)
  const drawn = [priv.brand, priv.title, priv.headline, priv.headlineLabel, priv.note, ...priv.stats.flat()].join(" | ");
  assert.doesNotMatch(drawn, /\$|1,500|1\.5K|2,000|2\.0K|[+−-]\d/, "no dollar sign, amount or signed number");
  assert.match(priv.note, /^Self-reported.*Not graded\.$/);
  // and the mirror: more red days, net green = Month: up
  const up = shareCard(monthCalendar([1, 2, 3].map((d) => ({ pnl: -10, ts: at(2026, 11, d) })).concat([{ pnl: 500, ts: at(2026, 11, 9) }]), 2026, 11, { now: NOW }), { hideMoney: true });
  assert.equal(up.headline, "Month: up");
  // a month that nets exactly zero is flat, in ink
  const flat = shareCard(monthCalendar([{ pnl: 40, ts: at(2026, 11, 2) }, { pnl: -40, ts: at(2026, 11, 3) }], 2026, 11, { now: NOW }), { hideMoney: true });
  assert.equal(flat.headline, "Month: flat");
  assert.equal(flat.tone, "none");
});

test("private card: every string on it is dollar-free across 200 seeded months", () => {
  let seed = 20261218;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 200; i++) {
    const trades = Array.from({ length: 1 + Math.floor(rand() * 40) }, () => ({
      pnl: Math.round((rand() - 0.5) * 10 ** (1 + rand() * 5) * 100) / 100, ts: at(2026, 11, 1 + Math.floor(rand() * 31)),
    }));
    const card = shareCard(monthCalendar(trades, 2026, 11, { now: NOW }), { hideMoney: true });
    const strings = [card.brand, card.headline, card.headlineLabel, card.note, card.title, ...card.stats.flat()];
    for (const str of strings) assert.doesNotMatch(str, /\$|[+−]\d|\d[.,]\d{2}\b|\d(\.\d)?[KM]\b/, `leak: ${str}`);
    assert.match(card.headline, /^Month: (up|down|flat)$/);
  }
});

test("card squares are brighter than the screen tints; the screen tints are unchanged", async () => {
  const theme = await readFile(new URL("../config/theme.ts", import.meta.url), "utf8");
  const hex = (re) => theme.match(re)[1];
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const over = (fg, a, bg) => fg.map((c, i) => Math.round(c * a + bg[i] * (1 - a)));
  const canvas = rgb(hex(/canvas:\s*"(#[0-9a-f]{6})"/));
  const pos = rgb(hex(/\bpos:\s*"(#[0-9a-f]{6})"/)), neg = rgb(hex(/\bneg:\s*"(#[0-9a-f]{6})"/));
  const screenPos = rgb(hex(/posBg:\s*"(#[0-9a-f]{6})"/)), screenNeg = rgb(hex(/neg:\s*\{\s*color:\s*C\.neg,\s*bg:\s*"(#[0-9a-f]{6})"/));
  const cardPos = over(pos, CARD_SQUARE_ALPHA.pos, canvas), cardNeg = over(neg, CARD_SQUARE_ALPHA.neg, canvas);
  assert.ok(contrast(cardPos, canvas) >= 3, `card green vs black ${contrast(cardPos, canvas).toFixed(2)}`);
  assert.ok(contrast(cardNeg, canvas) >= 3, `card red vs black ${contrast(cardNeg, canvas).toFixed(2)}`);
  assert.ok(contrast(cardPos, canvas) > 2 * contrast(screenPos, canvas), "card green is well past the screen tint");
  assert.ok(contrast(cardNeg, canvas) > 2 * contrast(screenNeg, canvas), "card red is well past the screen tint");
  const src = await readFile(new URL("../components/PnlCalendar.tsx", import.meta.url), "utf8");
  assert.match(src, /pos:\s+\{ bg: SIGNAL\.posBg, border: LINE\.pos, ink: C\.pos \}/, "screen green tint unchanged");
  assert.match(src, /neg:\s+\{ bg: STATUS_TINT\.neg\.bg, border: LINE\.neg, ink: C\.neg \}/, "screen red tint unchanged");
  assert.match(src, /CARD_SQUARE_ALPHA\[/, "the canvas reads the card alphas");
});
