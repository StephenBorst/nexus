// The Bracket Ticket on screen (PR 2): what it shows from what it read. PR 3's place button + run: bracketExec.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  hourlyFromTv, rulesFromInfo, atrRead, leverageChoices, markOf, accountReads, positionQty, tickPrice,
  frameRead, ticketHeading, ticketView, atrUrl, rulesUrl, LIVE_LINE, SIDE_PROMPT, ATR_LOOKBACK_H,
} from "./bracketView.mjs";
import { TICKET_SOURCES, CONTRACT_LINE } from "./bracketTicket.mjs";
import { openBracket, takePendingTicket, BRACKET_EVENT, MARKET_EVENT } from "./marketDrawerEvent.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const T0 = 1_700_000_000;
const TV = { s: "ok", t: [], o: [], h: [], l: [], c: [] };
for (let i = 0; i < 100; i++) { TV.t.push(T0 + i * 3600); TV.o.push(100); TV.h.push(101); TV.l.push(99); TV.c.push(100 + (i % 2 ? 0.2 : -0.2)); }
const HOURLY = hourlyFromTv(TV);
const RULES = rulesFromInfo({ success: true, data: { symbol: "PERP_ETH_USDC", base_tick: 0.001, quote_tick: 0.01, base_min: 0.001, min_notional: 10, base_imr: 0.05 } });
const READ_ALL = { balance: true, positions: true, note: null };
const base = {
  coin: "ETH", symbol: "PERP_ETH_USDC", side: "LONG", riskUsd: "10", leverage: 3, hourly: HOURLY, mark: 100, rules: RULES,
  freeCollateral: 1000, rows: [], equity: 1000, account: READ_ALL, read: null, now: Date.UTC(2026, 11, 11, 3, 20),
};

test("Orderly's replies: hourly bars stay in seconds (the ATR ruler's unit); a bad reply is null, never empty data", () => {
  assert.equal(HOURLY.length, 100);
  assert.equal(HOURLY[0].t, T0, "seconds, as h4Atr14Frac reads them");
  assert.equal(hourlyFromTv({ s: "error" }), null);
  assert.equal(hourlyFromTv(null), null);
  assert.deepEqual(hourlyFromTv({ s: "no_data" }), []);
  assert.equal(atrRead(HOURLY), true);
  assert.equal(atrRead([]), false, "too few bars = the ATR is unread");
  assert.equal(atrRead(null), false);
  assert.deepEqual(RULES, { base_tick: 0.001, quote_tick: 0.01, base_min: 0.001, min_notional: 10, maxLeverage: 20, base_imr: 0.05, base_mmr: null, imr_factor: null });
  assert.equal(rulesFromInfo({ success: false }), null);
  assert.equal(rulesFromInfo({ data: { base_tick: 0, quote_tick: 0.01 } }), null, "no step = unread rules");
  assert.match(atrUrl("PERP_ETH_USDC", T0), new RegExp(`resolution=60&from=${T0 - ATR_LOOKBACK_H * 3600}&to=${T0}$`));
  assert.equal(rulesUrl("PERP_ETH_USDC"), "https://api-evm.orderly.org/v1/public/info/PERP_ETH_USDC");
  assert.deepEqual(leverageChoices(3), [1, 2, 3]);
  assert.deepEqual(leverageChoices(null), [1, 2, 3, 5, 10]);
  assert.equal(markOf({ PERP_ETH_USDC: { mark_price: 100 } }, "PERP_ETH_USDC"), 100);
  assert.equal(markOf({}, "PERP_ETH_USDC"), null);
  assert.equal(markOf({ PERP_ETH_USDC: { mark_price: 0 } }, "PERP_ETH_USDC"), null, "a zero mark is unread");
  assert.equal(positionQty([{ symbol: "PERP_ETH_USDC", position_qty: -0.5 }], "PERP_ETH_USDC"), -0.5);
  assert.equal(tickPrice(1234.5, 0.01), "$1,234.50");
  assert.equal(tickPrice(0.123456, 0.00001), "$0.12346");
});

test("the account: a balance the SDK hasn't loaded is never read as $0", () => {
  assert.deepEqual(accountReads({ status: 0 }).balance, false);
  assert.match(accountReads({ status: 0 }).note, /Connect a wallet/);
  assert.match(accountReads({ status: 3 }).note, /enable trading/);
  const loading = accountReads({ status: 5, holdingsLoading: true, holdings: undefined, positionsLoading: true, rows: [] });
  assert.equal(loading.balance, false);
  assert.equal(loading.positions, false);
  assert.deepEqual(loading.loading, { balance: true, positions: true });
  const ok = accountReads({ status: 5, holdingsLoading: false, holdings: [], positionsLoading: false, rows: [] });
  assert.equal(ok.balance, true);
  assert.equal(ok.positions, true);
  assert.equal(ok.note, null);
});

test("every source read: levels, size, the book after; the place button on", () => {
  const v = ticketView(base);
  assert.equal(v.sidePrompt, null);
  assert.deepEqual(v.levels.map((r) => r.label), ["Entry", "Stop", "Target", "Time stop"]);
  assert.equal(v.levels[0].value, "$100.00");
  assert.deepEqual(v.size.map((r) => r.label), ["Size", "Notional", "Margin at 3×", "Loss at the stop"]);
  assert.ok(v.impact && v.impact.lines.length >= 3, "the book after, by the risk desk's math");
  assert.equal(v.unread, null);
  assert.deepEqual(v.blockers, []);
  assert.equal(v.ready, true);
  assert.deepEqual(v.button, { enabled: true, label: "Place bracket" });
  assert.equal(v.live, LIVE_LINE);
  assert.equal(v.plan.qty, v.size.length ? Number(v.size[0].value.split(" ")[0]) : null, "the plan runs the size shown");
  assert.match(v.timeStop, /Orderly has no time stop/);
  assert.equal(v.heading.title, "House contract");
  assert.equal(v.heading.line, CONTRACT_LINE);
});

test("no side picked: no levels, a prompt, the ticket never picks one", () => {
  const v = ticketView({ ...base, side: null });
  assert.equal(v.sidePrompt, SIDE_PROMPT);
  assert.deepEqual(v.levels, []);
  assert.deepEqual(v.size, []);
  assert.equal(v.ready, false);
  assert.deepEqual(v.button, { enabled: false, label: "Pick a side first" });
});

test("each unread source is named in words; nothing shows a made-up number", () => {
  const cases = [
    [{ hourly: null }, "atr"], [{ hourly: [] }, "atr"], [{ mark: null }, "mark"], [{ rules: null }, "rules"],
    [{ account: { ...READ_ALL, balance: false } }, "balance"], [{ account: { ...READ_ALL, positions: false } }, "positions"],
  ];
  for (const [patch, key] of cases) {
    const v = ticketView({ ...base, ...patch });
    assert.ok(v.unread && v.unread.includes(TICKET_SOURCES[key]), `${key} named`);
    assert.match(v.unread, /^Can’t submit: couldn’t read /);
    assert.equal(v.ready, false);
    assert.equal(v.button.enabled, false);
    const shown = JSON.stringify([v.levels, v.size, v.impact]);
    assert.doesNotMatch(shown, /\$0\.00\b|"\$0"/, `${key}: no $0 stands in for an unread source`);
  }
  // no ATR or mark = no levels; no rules or balance = no size; no positions = no book line (said why)
  assert.deepEqual(ticketView({ ...base, hourly: null }).levels, []);
  assert.deepEqual(ticketView({ ...base, rules: null }).size, []);
  assert.equal(ticketView({ ...base, account: { ...READ_ALL, positions: false } }).impact, null);
  assert.match(ticketView({ ...base, account: { ...READ_ALL, positions: false } }).impactNote, /positions read/);
});

test("still loading says Reading …, not couldn’t read", () => {
  const v = ticketView({ ...base, hourly: undefined, rules: undefined, loading: { atr: true, rules: true } });
  assert.match(v.reading, /^Reading /);
  assert.ok(v.reading.includes(TICKET_SOURCES.atr) && v.reading.includes(TICKET_SOURCES.rules));
  assert.equal(v.unread, null);
  assert.equal(v.ready, false);
  const acct = ticketView({ ...base, account: { balance: false, positions: false, note: null, loading: { balance: true, positions: true } } });
  assert.ok(acct.reading.includes(TICKET_SOURCES.balance));
  assert.equal(acct.unread, null);
});

test("blockers: a venue market, a position already open, a risk too small or one the margin can’t carry", () => {
  assert.ok(ticketView({ ...base, symbol: "PERP_NATGAS_USDC_mythos" }).blockers.some((b) => /plain USDC perps/.test(b)));
  assert.ok(ticketView({ ...base, rows: [{ symbol: "PERP_ETH_USDC", position_qty: 1, mark_price: 100 }] }).blockers.some((b) => /already hold a position/.test(b)));
  assert.ok(ticketView({ ...base, riskUsd: "5000" }).blockers.some((b) => /of margin at 3×/.test(b)), "too big = the 95% margin check, not a cap");
  assert.ok(ticketView({ ...base, riskUsd: "" }).blockers.some((b) => /Enter the dollars/.test(b)));
});

test("a read is named only when CLEARED; an unread stage is said, never named", () => {
  const cleared = frameRead("btc_lead_lag", { kind: "read", stageWord: "Paper", cleared: true }, { btc_lead_lag: "BTC lead-lag" });
  assert.equal(ticketHeading(cleared).title, "BTC lead-lag");
  assert.equal(ticketHeading(cleared).chip, "CLEARED");
  const testing = frameRead("btc_lead_lag", { kind: "read", stageWord: "Still testing", cleared: false }, { btc_lead_lag: "BTC lead-lag" });
  const h = ticketHeading(testing);
  assert.equal(h.title, "House contract");
  assert.doesNotMatch(h.line, /BTC lead-lag/);
  assert.match(h.line, /Its stage: Still testing\./);
  const unread = ticketHeading(frameRead("btc_lead_lag", undefined, {}));
  assert.equal(unread.title, "House contract");
  assert.match(unread.line, /stage couldn’t be read right now/);
  assert.equal(frameRead(null, undefined, {}), null);
  assert.equal(frameRead("x_read", { kind: "none" }, {}), null);
});

test("plain words: no code names, no verdicts on the ticket", () => {
  const vs = [ticketView(base), ticketView({ ...base, side: null, hourly: null, mark: null, rules: null, account: { balance: false, positions: false, note: "Connect a wallet so the ticket can read your balance and positions." } })];
  const text = JSON.stringify(vs.map((v) => ({ ...v, sources: undefined, plan: undefined, previewPlan: undefined }))); // the plan is order data, never shown
  assert.doesNotMatch(text, /[a-z]+_[a-z]+|\bedge\b|proven|guarantee|should|\bbuy now\b|\bPR\b/i);
});

test("one tap: openBracket parks the coin, opens the panel, and the panel takes it once", () => {
  const seen = [];
  const w = { CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } }, dispatchEvent: (e) => seen.push(e.type) };
  assert.equal(openBracket("PERP_ETH_USDC", "btc_lead_lag", w), "ETH");
  assert.deepEqual(seen, [MARKET_EVENT, BRACKET_EVENT]);
  assert.equal(takePendingTicket("SOL", w), false, "another coin doesn't take it");
  assert.equal(takePendingTicket("ETH", w), true);
  assert.equal(takePendingTicket("ETH", w), false, "taken once");
  assert.equal(openBracket("", null, w), "");
});

test("wiring: the Hero Table and the coin panel open it; the ticket formats nothing", () => {
  const hero = src("pages/lab/HeroTable.tsx");
  assert.match(hero, /openBracket\(r\.coin, r\.axis\)/);
  assert.match(hero, /e\.stopPropagation\(\); openBracket/, "the row's own tap doesn't fire too");
  const panel = src("components/MarketDrawer.tsx");
  assert.match(panel, /<BracketTicket coin=\{coin\}/);
  assert.match(panel, /takePendingTicket\(coin\)/);
  const ui = src("components/BracketTicket.tsx");
  assert.doesNotMatch(ui, /Math\.|toFixed|toLocaleString/, "the component formats nothing");
  assert.match(ui, /disabled=\{!v\.button\.enabled\}/, "the place button follows the gate");
  assert.doesNotMatch(ui, /useMutation|useOrderEntry|\/v1\/order|algo\/order|fetch\(/, "no Orderly call of its own (useBracketExec.ts holds them)");
  assert.doesNotMatch(ui, /C\.pos|C\.neg|SIGNAL|#[0-9a-f]{3,6}\b/i, "ink only: theme tokens, no green / red / amber");
  const hook = src("hooks/useBracketTicket.ts");
  assert.doesNotMatch(hook, /useMutation|useOrderEntry|submit\(|\/v1\/order|algo\/order|method:\s*"POST"/, "the reads place nothing");
});

test("ticketView: provides previewPlan even when balance is $0 or account is disconnected, while submission stays disabled", () => {
  const zeroBalanceView = ticketView({
    ...base,
    freeCollateral: 0,
  });
  assert.equal(zeroBalanceView.ready, false);
  assert.equal(zeroBalanceView.button.enabled, false);
  assert.equal(zeroBalanceView.plan, null);
  assert.ok(zeroBalanceView.previewPlan);
  assert.equal(zeroBalanceView.previewPlan.side, "LONG");
  assert.equal(zeroBalanceView.previewPlan.symbol, "PERP_ETH_USDC");

  const disconnectedView = ticketView({
    ...base,
    account: { balance: false, positions: false, note: "Connect a wallet" },
    freeCollateral: 0,
  });
  assert.equal(disconnectedView.ready, false);
  assert.equal(disconnectedView.button.enabled, false);
  assert.equal(disconnectedView.plan, null);
  assert.ok(disconnectedView.previewPlan);
});

test("risk warning: two tiers, never a blocker; the unread-source gate is unchanged", () => {
  assert.equal(ticketView({ ...base, riskUsd: "10" }).riskWarn.tier, 0);
  assert.equal(ticketView({ ...base, riskUsd: "100" }).riskWarn.tier, 0, "exactly 10% of free collateral is not over it");
  const t1 = ticketView({ ...base, riskUsd: "150" });
  assert.equal(t1.riskWarn.tier, 1);
  assert.match(t1.riskWarn.text, /15% of your \$1,000 free collateral/);
  assert.equal(t1.riskWarn.ackLabel, null);
  const t2 = ticketView({ ...base, riskUsd: "300" });
  assert.equal(t2.riskWarn.tier, 2);
  assert.match(t2.riskWarn.ackLabel, /30% of my free collateral/);
  assert.ok(!t1.blockers.some((b) => /Heavy risk/.test(b)), "a warning is not a blocker");
  const unread = ticketView({ ...base, riskUsd: "1500", account: { ...READ_ALL, balance: false } });
  assert.equal(unread.riskWarn.tier, 1, "balance unread: only the dollar line can fire");
  assert.match(unread.riskWarn.text, /more than \$1,000 on one trade/);
  assert.equal(unread.ready, false, "and an unread balance still fails closed");
  assert.equal(unread.button.enabled, false);
  assert.equal(ticketView({ ...base, leverage: 0 }).ready, false, "no usable leverage, no plan");
  assert.equal(ticketView({ ...base, leverage: 0 }).plan, null);
});

test("wiring: typable leverage, the soft-amber risk warning and the extra tick live in the ticket", () => {
  const ui = src("components/BracketTicket.tsx");
  assert.match(ui, /clampLeverage\(levText/);
  assert.match(ui, /aria-label="Leverage, whole number"/);
  assert.match(ui, /needAck/);
  assert.match(ui, /<RiskWarning warn=\{v\.riskWarn\} \/>/);
  assert.match(src("components/RiskWarning.tsx"), /SIGNAL\.watch/, "the one soft amber lives in its own file");
  assert.doesNotMatch(ui, /SIGNAL/, "BracketTicket.tsx itself stays ink only");
  assert.doesNotMatch(ui, /riskCap|capped at/);
});
