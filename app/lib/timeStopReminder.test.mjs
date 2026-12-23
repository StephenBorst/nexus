// The Bracket Ticket's 168h time-stop reminder (PR 4). No network: the call list and the positions are plain objects.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  timeStopReminders, timeStopDueAt, bracketCalls, matchPosition, isHidden, hideUntil, APPROACH_H, MATCH_PCT, HIDE_MS,
} from "./timeStopReminder.mjs";
import { TICKET_SOURCE } from "./bracketTicket.mjs";
import { closeOrder } from "./bracketExec.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const H = 3_600_000;
const POSTED = Date.UTC(2026, 11, 11, 7, 20); // bar 0 = 07:00, the time stop = the close of hour 168 = 08:00 on Dec 18
const DUE = Date.UTC(2026, 11, 18, 8, 0);
const row = (over = {}) => ({
  id: "bracket_1", symbol: "ETH", direction: "LONG", entryPrice: 100.05, stopLoss: 96.4, takeProfit1: 105.4,
  timeStopH: 168, startedFrom: TICKET_SOURCE, postedAt: POSTED, filledAt: POSTED, state: "OPEN", graded: null, exitReason: null, ...over,
});
const status = (calls = [row()], recent = []) => ({ calls, recent, expired: [] });
const POS = [{ symbol: "PERP_ETH_USDC", position_qty: 0.5, average_open_price: 100.05 }];
const PLAIN = /[a-z]+_[a-z]+|\bedge\b|proven|guarantee|should|\bPR\b|undefined|NaN|\[object/i;

test("the clock is the grader's: bar 0 = the posting hour (the fill hour for a resting entry), due = hour 168's close", () => {
  assert.equal(timeStopDueAt(row()), DUE);
  assert.equal(timeStopDueAt(row({ filledAt: POSTED + 5 * H })), DUE + 5 * H, "a resting entry counts from its fill");
  assert.equal(timeStopDueAt(row({ timeStopH: null })), null);
  assert.equal(timeStopDueAt(row({ postedAt: null })), null);
});

test("APPROACHING: inside the last 24h, matched to the open position → a reminder naming coin, side, time and a close", () => {
  const now = DUE - 5 * H;
  const out = timeStopReminders({ status: status(), positions: POS, now });
  assert.equal(out.reminders.length, 1);
  assert.deepEqual(out.notes, []);
  const r = out.reminders[0];
  assert.equal(r.phase, "approaching");
  assert.equal(r.title, "ETH long: 168h time stop in 5h");
  assert.match(r.lines[0], /^Opened 163h \(6d 19h\) ago from the bracket ticket\. 0\.5 ETH is still open on Orderly\.$/);
  assert.match(r.lines[1], /At Dec 18, 08:00 UTC the call is settled\. Orderly has no time stop, so the position stays open until you close it\./);
  assert.equal(r.closeLabel, "Close 0.5 ETH (market, reduce-only)");
  assert.equal(r.confirmLabel, "Tap again to close 0.5 ETH at market");
  assert.equal(r.tradeHref, "/perp/PERP_ETH_USDC");
  assert.deepEqual(closeOrder({ symbol: r.symbol, side: "LONG", qty: r.qty }).reduce_only, true, "the close is reduce-only, exactly the position");
  // earlier than 24h out: nothing yet
  assert.deepEqual(timeStopReminders({ status: status(), positions: POS, now: DUE - (APPROACH_H + 1) * H }).reminders, []);
});

test("EXPIRED: past the time stop, still open → said as past, open or already graded at the time stop", () => {
  const now = DUE + 3 * H;
  const open = timeStopReminders({ status: status(), positions: POS, now }).reminders[0];
  assert.equal(open.phase, "due");
  assert.equal(open.title, "ETH long: past its 168h time stop");
  assert.match(open.lines[0], /^Opened 171h \(7d 3h\) ago/);
  assert.match(open.lines[1], /settled at the time stop on the next hourly pass \(Dec 18, 08:00 UTC\)/);
  const graded = row({ state: "WIN", graded: { outcome: "WIN", r: 0.4 }, exitReason: "TIME" });
  const g = timeStopReminders({ status: status([], [graded]), positions: POS, now }).reminders[0];
  assert.match(g.lines[1], /^Its call was settled at the time stop/);
  // a short works the same way
  const short = timeStopReminders({ status: status([row({ direction: "SHORT" })]), positions: [{ symbol: "PERP_ETH_USDC", position_qty: -0.5, average_open_price: 100.05 }], now });
  assert.equal(short.reminders[0].title, "ETH short: past its 168h time stop");
});

test("ALREADY CLOSED: no open position matching the call = no reminder, never a guess", () => {
  const now = DUE + 3 * H;
  const cases = [
    [[], "flat"],
    [[{ symbol: "PERP_ETH_USDC", position_qty: 0, average_open_price: 100.05 }], "a zero row"],
    [[{ symbol: "PERP_ETH_USDC", position_qty: -0.5, average_open_price: 100.05 }], "the other side"],
    [[{ symbol: "PERP_ETH_USDC", position_qty: 0.5, average_open_price: 100.05 * (1 + (MATCH_PCT + 0.1) / 100) }], "opened at another price"],
    [[{ symbol: "PERP_BTC_USDC", position_qty: 0.5, average_open_price: 100.05 }], "another market"],
  ];
  for (const [positions, why] of cases) {
    const out = timeStopReminders({ status: status(), positions, now });
    assert.deepEqual(out, { reminders: [], notes: [] }, why);
  }
  // a call graded at its stop or target: the bracket closed it, the clock has nothing to say, even with a position
  const stopped = row({ state: "LOSS", graded: { outcome: "LOSS", r: -1 }, exitReason: null });
  assert.deepEqual(timeStopReminders({ status: status([], [stopped]), positions: POS, now }).reminders, []);
  // not from the ticket, no time stop, invalid or never filled: never
  for (const r of [row({ startedFrom: "thesis-engine" }), row({ startedFrom: null }), row({ timeStopH: null }), row({ state: "INVALID" }), row({ state: "WORKING" })]) {
    assert.deepEqual(bracketCalls(status([r])), []);
  }
});

test("UNREAD SOURCES: said in words, no reminder fires", () => {
  const now = DUE - 2 * H;
  // positions unread (no live connection / the account can't trade)
  const p = timeStopReminders({ status: status(), positions: null, now });
  assert.deepEqual(p.reminders, []);
  assert.deepEqual(p.notes, ["Your ETH long call from the bracket ticket reaches its 168h time stop in 2h. Your Orderly positions couldn’t be read, so this can’t tell if the position is still open."]);
  // calls unread: said only when a position is open (it could be a bracket's)
  const c = timeStopReminders({ status: null, positions: POS, now });
  assert.deepEqual(c.reminders, []);
  assert.match(c.notes[0], /your calls couldn’t be read/);
  assert.deepEqual(timeStopReminders({ status: null, positions: [], now }), { reminders: [], notes: [] }, "nothing open, nothing to say");
  // still reading: nothing yet
  assert.deepEqual(timeStopReminders({ status: undefined, positions: POS, now }), { reminders: [], notes: [] });
  assert.deepEqual(timeStopReminders({ status: status(), positions: undefined, now }), { reminders: [], notes: [] });
});

test("matching + hiding", () => {
  assert.deepEqual(matchPosition(row(), POS), { symbol: "PERP_ETH_USDC", qty: 0.5, avg: 100.05 });
  assert.equal(matchPosition(row({ symbol: "PERP_ETH_USDC" }), POS).qty, 0.5, "a call stored with the full symbol matches too");
  assert.equal(matchPosition(row(), [{ symbol: "PERP_ETH_USDC_mythos", position_qty: 0.5, average_open_price: 100.05 }]), null, "a venue market is not the call's");
  const now = DUE;
  const hidden = hideUntil({}, "bracket_1", now);
  assert.equal(hidden.bracket_1, now + HIDE_MS);
  assert.equal(isHidden(hidden, "bracket_1", now + 1), true);
  assert.deepEqual(timeStopReminders({ status: status(), positions: POS, now, hidden }).reminders, []);
  assert.equal(timeStopReminders({ status: status(), positions: POS, now: now + HIDE_MS + 1, hidden }).reminders.length, 1, "it comes back");
});

test("plain words everywhere", () => {
  const outs = [
    timeStopReminders({ status: status(), positions: POS, now: DUE - 5 * H }),
    timeStopReminders({ status: status(), positions: POS, now: DUE + 30 * H }),
    timeStopReminders({ status: status(), positions: null, now: DUE + H }),
    timeStopReminders({ status: null, positions: POS, now: DUE }),
  ];
  const text = outs.map((o) => [...o.notes, ...o.reminders.flatMap((r) => [r.title, ...r.lines, r.closeLabel, r.confirmLabel])].join(" ")).join(" ");
  assert.doesNotMatch(text, PLAIN);
});

test("wiring: one component, on the Lab and the Trade page; it formats nothing, ink only, a two-tap reduce-only close", () => {
  const ui = src("components/TimeStopReminder.tsx");
  assert.match(ui, /timeStopReminders\(/);
  assert.doesNotMatch(ui, /Math\.|toFixed|toLocaleString/, "the component formats nothing");
  assert.doesNotMatch(ui, /C\.pos|C\.neg|C\.warn|SIGNAL|#[0-9a-f]{3,6}\b/i, "ink only");
  assert.match(ui, /closeOrder\(/, "the close is bracketExec's reduce-only body");
  assert.match(ui, /armed === r\.id/, "the first tap only arms the close");
  assert.match(ui, /useWsStatus\(\)/, "no live connection = positions unread");
  for (const f of ["TimeStopReminder", "PortfolioCalendar"]) {
    assert.match(src(`components/${f}.tsx`), /canTrade = tradingOn\(/, `${f}: a phone linked by QR (status −1) trades and reads its account too`);
    assert.doesNotMatch(src(`components/${f}.tsx`), /TRADING_ENABLED/, f);
  }
  assert.match(src("pages/lab/index.tsx"), /<TimeStopReminder \/>/);
  for (const view of ["ProView", "SimpleView"]) {
    assert.match(src(`pages/perp/${view}.tsx`), /<TimeStopSlot \/>/, `both Trade views carry it: ${view}`);
    assert.doesNotMatch(src(`pages/perp/${view}.tsx`), /components\/TimeStopReminder/, "it loads on its own: it brings the whole Bracket Ticket with it");
  }
  assert.match(src("pages/perp/TimeStopSlot.tsx"), /address \? <Suspense[^>]*><TimeStopReminder \/>/, "Trade loads it as soon as a wallet is connected");
  assert.match(src("pages/perp/views.ts"), /TimeStopReminder = lazy\(\(\) => import\("@\/components\/TimeStopReminder"\)\)/);
});
