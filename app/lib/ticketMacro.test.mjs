// The Bracket Ticket's macro countdown (borst 2026-12-11, #5). Run: node --test app/lib/ticketMacro.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { macroSoon, macroLine, countdownWords, TICKET_MACRO_WINDOW_MIN } from "./ticketMacro.mjs";
import { ticketView } from "./bracketView.mjs";

const MIN = 60_000;
const NOW = Date.parse("2026-12-12T13:12:00Z");
const reg = (title, minsAway, extra = {}) => ({ ok: true, nextMacro: { title, at: NOW + minsAway * MIN }, macro: { state: "CLEAR", event: null }, ...extra });

test("inside 30 minutes: one plain line naming the release and the countdown", () => {
  assert.equal(macroLine(reg("CPI m/m", 18), NOW), "US CPI in 18m · scheduled high-impact release");
  assert.equal(macroLine(reg("Federal Funds Rate", 30), NOW), "FOMC in 30m · scheduled high-impact release", "30 minutes is in");
  assert.equal(macroLine(reg("Non-Farm Employment Change", 5), NOW), "US jobs report in 5m · scheduled high-impact release");
  assert.equal(macroLine(reg("Core PPI m/m", 1), NOW), "US PPI in 1m · scheduled high-impact release");
  assert.equal(TICKET_MACRO_WINDOW_MIN, 30);
});

test("the clock rounds DOWN and never reads later than it is", () => {
  assert.equal(countdownWords(18 * MIN + 59_000), "18m");
  assert.equal(countdownWords(59_000), "under 1m");
  assert.equal(macroLine({ nextMacro: { title: "CPI m/m", at: NOW + 20_000 } }, NOW), "US CPI in under 1m · scheduled high-impact release");
});

test("renders nothing otherwise: far off, already out, none, unread, junk", () => {
  assert.equal(macroLine(reg("CPI m/m", 31), NOW), null, "31 minutes is out");
  assert.equal(macroLine(reg("CPI m/m", 30, { nextMacro: { title: "CPI m/m", at: NOW + 30 * MIN + 1 } }), NOW), null);
  assert.equal(macroLine(reg("CPI m/m", 0), NOW), null, "out now");
  assert.equal(macroLine(reg("CPI m/m", -5), NOW), null, "already released: nothing, never a stale countdown");
  assert.equal(macroLine({ ok: true, nextMacro: null }, NOW), null);
  assert.equal(macroLine({ ok: false, error: "regime_unread" }, NOW), null);
  for (const bad of [undefined, null, 0, "x", [], { nextMacro: {} }, { nextMacro: { title: "CPI", at: "soon" } }, { nextMacro: { title: "CPI", at: NaN } }]) assert.equal(macroLine(bad, NOW), null);
  assert.equal(macroLine(reg("CPI m/m", 10), NaN), null);
  assert.equal(macroSoon(reg("CPI m/m", 10), NOW)?.ms, 10 * MIN);
});

test("a scheduled fact only: no direction, no volatility call, no liquidation, no flow, no advice", () => {
  const BAN = /\b(volatil\w*|liquidat\w*|squeeze\w*|flow\w*|bull\w*|bear\w*|up|down|long|short|buy|sell|avoid|wait|careful|risk\w*|expect\w*|likely|move\w*|spike\w*|dump\w*|pump\w*|edge|proven|signal|should)\b/i;
  for (const t of ["CPI m/m", "Federal Funds Rate", "Non-Farm Employment Change", "Unemployment Rate", "Core PCE Price Index m/m", "Something Unmapped"]) {
    const line = macroLine(reg(t, 12), NOW);
    assert.ok(line, t);
    assert.doesNotMatch(line, BAN, line);
    assert.doesNotMatch(line, /[a-z]_[a-z]/, "no snake_case");
    assert.doesNotMatch(line, /[+−-]\d|\$|%/, "no numbers beyond the countdown, no signs, no money");
  }
});

test("a release the names don't know prints the calendar's own title", () => {
  assert.equal(macroLine(reg("Something Unmapped", 9), NOW), "Something Unmapped in 9m · scheduled high-impact release");
});

// ticketView carries it, and a started ticket does not
const base = { coin: "BTC", symbol: "PERP_BTC_USDC", side: null, riskUsd: "10", leverage: 3, hourly: undefined, mark: null, rules: undefined, freeCollateral: null, rows: null, equity: null, account: {}, loading: {}, read: null, stale: [], now: NOW };
test("ticketView.macro: the line before a run, null once the ticket has started, null with no regime", () => {
  assert.equal(ticketView({ ...base, regime: reg("CPI m/m", 18) }).macro, "US CPI in 18m · scheduled high-impact release");
  assert.equal(ticketView({ ...base, regime: reg("CPI m/m", 18), started: true }).macro, null);
  assert.equal(ticketView({ ...base, regime: reg("CPI m/m", 18), inFlight: true }).macro !== undefined, true);
  assert.equal(ticketView({ ...base, regime: undefined }).macro, null);
  assert.equal(ticketView({ ...base, regime: reg("CPI m/m", 45) }).macro, null);
});

test("the ticket changes nothing else: the same view with and without a release in range", () => {
  const a = ticketView({ ...base, regime: reg("CPI m/m", 18) });
  const b = ticketView({ ...base, regime: reg("CPI m/m", 90) });
  assert.deepEqual({ ...a, macro: null }, b, "only `macro` differs: levels, size, button, blockers untouched (the line is not a gate)");
});

test("on screen: one conditional line, from the shared regime read, nothing else added", () => {
  const src = readFileSync(new URL("../components/BracketTicket.tsx", import.meta.url), "utf8");
  assert.match(src, /useRegime\(\)/, "the Lab's one regime read (no second source)");
  assert.match(src, /\{v\.macro && <div role="status"/, "renders only when the view carries a line");
  assert.equal((src.match(/v\.macro/g) || []).length, 2, "one conditional, one text");
  assert.doesNotMatch(src, /macroLine|macroSoon|countdownWords/, "the component formats nothing");
  const mod = readFileSync(new URL("./ticketMacro.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(mod.replace(/\/\/.*$/gm, ""), /fetch\(|liq|funding|flow|oi:hist/i, "the rule reads nothing of its own");
});
