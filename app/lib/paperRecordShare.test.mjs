// The paper record share card (paperRecordShare in app/lib/paperGraduation.mjs) and its wiring on the Agent tab.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paperRecordShare, paperDrawdown, dailyStopText, PAPER_SHARE_FOOTER } from "./paperGraduation.mjs";

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const row = (i, pnl) => ({ pnl, closed_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() });
const GOOD = { lifetimeTrades: 60, costs: { trades: 50, netUsd: 12.5, grossUsd: 20 }, trades: [row(1, 5), row(2, -3), row(3, -2), row(4, 4)], stop: { maxDailyLossR: 3 }, now: NOW };
const all = (c) => [c.brand, c.title, c.slice, c.status, ...c.stats.flat(), ...c.footer];

test("eligible: 30+ trades and a positive net after fees and funding", () => {
  const c = paperRecordShare(GOOD);
  assert.equal(c.title, "Paper record");
  assert.equal(c.asOf, "2026-12-20");
  assert.equal(c.fileName, "nexus-paper-record.png");
  assert.deepEqual(c.stats, [
    ["Closed trades", "60"],
    ["Net after fees and funding", "+$12.50"],
    ["Max drawdown, last 4 trades", "−$5.00"],
    ["Daily stop setting", "3R"],
  ]);
  assert.equal(c.status, "After fees and funding, the last 50 of 60 trades come to +$12.50.");
  assert.equal(c.netTone, "pos");
  assert.deepEqual(c.footer, [...PAPER_SHARE_FOOTER]);
  assert.equal(paperRecordShare({ ...GOOD, lifetimeTrades: 30, costs: { trades: 30, netUsd: 0.01, grossUsd: 1 } }).status, "After fees and funding, 30 trades come to +$0.01.");
});

test("too few trades: no card (5 fee-free wins used to say ready)", () => {
  assert.equal(paperRecordShare({ ...GOOD, lifetimeTrades: 5, costs: { trades: 5, netUsd: 40, grossUsd: 42 } }), null);
  assert.equal(paperRecordShare({ ...GOOD, lifetimeTrades: 29 }), null);
  assert.equal(paperRecordShare({ ...GOOD, lifetimeTrades: 0 }), null);
  assert.equal(paperRecordShare({ ...GOOD, lifetimeTrades: null }), null);
});

test("negative or zero net after costs: no card, even when the price move alone was positive", () => {
  assert.equal(paperRecordShare({ ...GOOD, costs: { trades: 50, netUsd: -3.2, grossUsd: 6 } }), null);
  assert.equal(paperRecordShare({ ...GOOD, costs: { trades: 50, netUsd: 0, grossUsd: 4 } }), null);
});

test("after-costs read missing or malformed: no card, nothing guessed from the paper P&L", () => {
  assert.equal(paperRecordShare({ ...GOOD, costs: null }), null);
  assert.equal(paperRecordShare({ ...GOOD, costs: { trades: 0, netUsd: 9, grossUsd: 9 } }), null);
  assert.equal(paperRecordShare({ ...GOOD, costs: { trades: 50, netUsd: NaN, grossUsd: 9 } }), null);
});

test("drawdown: the deepest fall of the running total, in close order, from the rows given", () => {
  assert.deepEqual(paperDrawdown([row(3, -2), row(1, 5), row(2, -3), row(4, 4)]), { n: 4, usd: 5 }, "newest-first input is re-ordered by close time");
  assert.deepEqual(paperDrawdown([row(1, -4), row(2, 10)]), { n: 2, usd: 4 }, "a fall from the start counts");
  assert.deepEqual(paperDrawdown([row(1, 1), row(2, 1)]), { n: 2, usd: 0 });
  assert.equal(paperDrawdown([]), null);
  assert.equal(paperDrawdown(null), null);
  assert.deepEqual(paperDrawdown([row(1, 2), { pnl: "x", closed_at: "nope" }, { pnl: 1 }]), { n: 1, usd: 0 }, "malformed rows are skipped");
});

test("drawdown label names the window it covers, and says so when there is none", () => {
  assert.equal(paperRecordShare({ ...GOOD, trades: [] }).stats[2].join(" | "), "Max drawdown | Not read");
  assert.equal(paperRecordShare({ ...GOOD, trades: [row(1, 2)] }).stats[2].join(" | "), "Max drawdown, last trade | $0.00");
  const fifty = Array.from({ length: 50 }, (_, i) => row(i, i % 2 ? -1 : 1.5));
  assert.equal(paperRecordShare({ ...GOOD, trades: fifty }).stats[2][0], "Max drawdown, last 50 trades");
});

test("daily stop is a setting: R when set, else dollars, else not set; never a count", () => {
  assert.equal(dailyStopText({ maxDailyLossR: 3 }), "3R");
  assert.equal(dailyStopText({ maxDailyLossR: 0.5, maxDailyLossUsdc: 5 }), "0.5R");
  assert.equal(dailyStopText({ maxDailyLossUsdc: 5 }), "$5");
  assert.equal(dailyStopText({ maxDailyLossR: 0, maxDailyLossUsdc: 0 }), "Not set");
  assert.equal(dailyStopText(null), "Not set");
  assert.equal(paperRecordShare({ ...GOOD, stop: { maxDailyLossUsdc: 5 } }).stats[3][1], "$5");
  assert.doesNotMatch(all(paperRecordShare(GOOD)).join(" "), /breach/i);
});

test("plain English: no snake_case or enum names, no hype, no graduation wording, disclaimer present", () => {
  const text = all(paperRecordShare(GOOD)).join("\n");
  assert.doesNotMatch(text, /[a-z]+_[a-z]+/, "no snake_case");
  assert.doesNotMatch(text, /\b[A-Z]{2,}_[A-Z_]+\b/, "no enum names");
  assert.doesNotMatch(text, /graduat|proven|provably|guarantee|edge|autonomous|go live|ready|profit|win/i);
  assert.match(text, /Paper fills at the mark with no slippage\. This says nothing about live results\./);
  assert.match(text, /not a count of times it triggered/);
  assert.equal(paperRecordShare(GOOD).brand, "NEXUS TRADING LABS");
});

test("the Agent tab: the button renders only through paperRecordShare, and the mark + canvas path are the handle card's", () => {
  const panels = readFileSync(new URL("../pages/lab/AgentPanels.tsx", import.meta.url), "utf8");
  const card = panels.slice(panels.indexOf("export function PaperRecordCard"), panels.indexOf("export function PaperCostLine"));
  assert.match(card, /const share = paperRecordShare\(\{ lifetimeTrades, costs: read \? c : null, trades: trades \?\? \[\], stop: stop \?\? null \}\);/);
  assert.match(card, /\{share && <div[^>]*><PaperRecordShareButton card=\{share\} \/><\/div>\}/);
  assert.equal((card.match(/PaperRecordShareButton/g) || []).length, 1);
  const view = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
  assert.match(view, /trades=\{agentState\?\.paper_trades \?\? \[\]\}\n\s+stop=\{config\}/);
  const btn = readFileSync(new URL("../components/PaperRecordShareButton.tsx", import.meta.url), "utf8");
  assert.match(btn, /import \{ loadMark, fitText \} from "@\/components\/XHandleShareCard";/);
  assert.match(btn, /toBlob\(res, "image\/png"\)/);
  assert.doesNotMatch(btn, /fetch\(|sharedJson|#[0-9a-fA-F]{3,8}\b/, "no new request, no raw colours");
  const x = readFileSync(new URL("../components/XHandleShareCard.tsx", import.meta.url), "utf8");
  assert.match(x, /export function loadMark\(\)/);
  assert.match(x, /export function fitText\(/);
});
