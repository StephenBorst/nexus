// Live-vs-graded parity: paper entries ↔ the scoreboard's graded events.
// Run: node --test app/lib/paperParity.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paperParity, axisForConfig, entriesFromPaperTrades, unsimulatedFilters, PARITY_SETTLE_MS, PARITY_MATCH_SLACK_MS, PARITY_PRESTART_MS, ONE_ENTRY_PER_READ_LIVE_MS } from "./paperParity.mjs";

const H = 3600000;
const T0 = Date.parse("2026-09-25T08:00:00Z");
const CFG = { signalMode: "BASIS_FADE", basisConfirm: "CVD", symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"], maxTradesPerDay: 3, maxDailyLossUsdc: 10, maxHoldHours: 12 };
const iso = (t) => new Date(t).toISOString();
const row = (id, sym, side, open, close, pnl = 1, extra = {}) => ({ id, symbol: `PERP_${sym}_USDC`, direction: side, opened_at: iso(open), closed_at: iso(close), pnl, ...extra });
const until = T0 + 72 * H;
const run = (trades, events, cfg = CFG) => paperParity({ trades, events, config: cfg, since: T0, until });

test("axisForConfig maps the exact rule; inverted / non-basis configs trade no axis", () => {
  assert.equal(axisForConfig({ signalMode: "BASIS_FADE" }), "basis_extreme");
  assert.equal(axisForConfig(CFG), "basis_x_cvd");
  assert.equal(axisForConfig({ signalMode: "BASIS_FADE", basisConfirm: "SMART" }), "basis_x_smart");
  assert.equal(axisForConfig({ signalMode: "BASIS_FADE", basisConfirm: "LIQ" }), "basis_x_liqflush");
  assert.equal(axisForConfig({ ...CFG, invertSignal: true }), null);
  assert.equal(axisForConfig({ signalMode: "CONFLUENCE" }), null);
  assert.equal(axisForConfig(null), null);
});

test("scale-out slices collapse to one entry (first open, last close, summed P&L)", () => {
  const e = entriesFromPaperTrades([
    row("a1", "ETH", "LONG", T0, T0 + 3 * H, 1, { parent_id: "P" }),
    row("a2", "ETH", "LONG", T0, T0 + 6 * H, 2, { parent_id: "P" }),
  ]);
  assert.equal(e.length, 1);
  assert.equal(e[0].closedAt, T0 + 6 * H);
  assert.equal(e[0].pnl, 3);
  assert.equal(e[0].coin, "ETH");
});

test("CLEAN: every entry follows a same-market same-side event, every free event was taken", () => {
  const events = [{ coin: "ETH", t: T0 + 1 * H, side: "LONG" }, { coin: "SOL", t: T0 + 20 * H, side: "SHORT" }];
  const trades = [row("1", "ETH", "LONG", T0 + 1 * H + 7 * 60000, T0 + 13 * H), row("2", "SOL", "SHORT", T0 + 20 * H + 4 * 60000, T0 + 25 * H)];
  const p = run(trades, events);
  assert.equal(p.verdict, "CLEAN");
  assert.equal(p.counts.matched, 2);
  assert.equal(p.matched[0].lagMin, 7);
});

test("DRIFT: an entry with no graded event is flagged; the other side is named when that's what was graded", () => {
  const p = run([row("1", "BTC", "LONG", T0 + 5 * H, T0 + 9 * H)], []);
  assert.equal(p.verdict, "DRIFT");
  assert.match(p.unmatchedTrades[0].reason, /no recorded event/);
  const q = run([row("1", "BTC", "LONG", T0 + 5 * H, T0 + 9 * H)], [{ coin: "BTC", t: T0 + 5 * H - 20 * 60000, side: "SHORT" }]);
  assert.match(q.unmatchedTrades[0].reason, /OTHER side \(SHORT\)/);
  // the SHORT event is free (agent wasn't in a position before 5h) — also unexplained? No:
  // the agent opened the LONG inside its window, so it was BUSY — explained.
  assert.equal(q.counts.missedUnexplained, 0);
});

test("an entry too long after its event (> 3h) does not match — the brain would not have traded that reading", () => {
  const p = run([row("1", "ETH", "LONG", T0 + 5 * H, T0 + 8 * H)], [{ coin: "ETH", t: T0 + 1 * H, side: "LONG" }]);
  assert.equal(p.counts.matched, 0);
  assert.equal(p.counts.unmatchedTrades, 1);
  assert.equal(p.counts.missedUnexplained, 1);
  assert.equal(p.verdict, "DRIFT");
});

test("misses the agent's own rules explain are listed, not called drift", () => {
  const events = [
    { coin: "ETH", t: T0 + 1 * H, side: "LONG" },   // taken
    { coin: "ETH", t: T0 + 3 * H, side: "LONG" },   // still holding that ETH long → HOLDING
    { coin: "SOL", t: T0 + 4 * H, side: "SHORT" },  // holding ETH → BUSY (one position at a time)
  ];
  const trades = [row("1", "ETH", "LONG", T0 + 1 * H + 60000, T0 + 13 * H)];
  const p = run(trades, events);
  assert.equal(p.verdict, "CLEAN");
  assert.deepEqual(p.missed.explained.map((m) => m.code), ["HOLDING", "BUSY"]);
});

test("daily trade cap and daily loss cap explain a miss (trailing 24h, labelled likely)", () => {
  const trades = [0, 3, 6].map((h, i) => row(String(i), "BTC", "LONG", T0 + h * H + 60000, T0 + (h + 2) * H, -1));
  const events = [0, 3, 6].map((h) => ({ coin: "BTC", t: T0 + h * H, side: "LONG" })).concat([{ coin: "ETH", t: T0 + 10 * H, side: "SHORT" }]);
  const p = run(trades, events);
  assert.equal(p.verdict, "CLEAN");
  assert.equal(p.missed.explained[0].code, "DAILY_TRADES");
  assert.match(p.missed.explained[0].text, /likely/);
  const loss = run([row("1", "BTC", "LONG", T0 + 60000, T0 + 2 * H, -12)], [{ coin: "BTC", t: T0, side: "LONG" }, { coin: "ETH", t: T0 + 5 * H, side: "LONG" }], { ...CFG, maxTradesPerDay: 9 });
  assert.equal(loss.missed.explained[0].code, "DAILY_LOSS");
});

test("daily-loss cap is judged on the wallet's own day (last_reset), not the trailing 24h (Oct 22 2026, 0x325D…)", () => {
  // The real shape: the day resets at 18:31. A +6.28 win closed at 15:11 the day before (before the reset),
  // then two stops inside the day (−5.00 at 02:20, −5.07 at 08:15) = −10.07 ≥ the $10 cap.
  const D = Date.parse("2026-10-21T00:00:00Z"), m = 60000;
  const reset = D + 18 * H + 31 * m;                  // Oct 21 18:31: the day the misses fall in starts here
  const stamp = reset + 24 * H;                       // state.last_reset as read later (Oct 22 18:31)
  const cfg = { ...CFG, symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC", "PERP_AVAX_USDC"], maxTradesPerDay: 3 };
  const trades = [
    row("1", "SOL", "LONG", D - 8 * H, D + 15 * H + 11 * m, 6.28),
    row("2", "ETH", "LONG", D + 20 * H + 20 * m, D + 26 * H + 20 * m, -5.0),
    row("3", "AVAX", "LONG", D + 26 * H + 30 * m, D + 32 * H + 15 * m, -5.07),
  ];
  const events = [
    { coin: "SOL", t: D - 8 * H - 5 * m, side: "LONG" }, { coin: "ETH", t: D + 20 * H + 17 * m, side: "LONG" },
    { coin: "AVAX", t: D + 26 * H + 17 * m, side: "LONG" },
    { coin: "AVAX", t: D + 32 * H + 17 * m, side: "LONG" }, { coin: "BTC", t: D + 33 * H + 17 * m, side: "LONG" },
  ];
  const args = { trades, events, config: cfg, since: D - 9 * H, until: D + 48 * H };
  // Trailing 24h pulls in the 15:11 win (−3.79) → reads as drift. That was the false alarm.
  const trailing = paperParity(args);
  assert.equal(trailing.verdict, "DRIFT");
  assert.equal(trailing.missed.unexplained.length, 2);
  // The wallet's own day: −10.07 since the 18:31 reset → both misses are the daily-loss stop.
  const own = paperParity({ ...args, lastReset: stamp });
  assert.equal(own.verdict, "CLEAN");
  assert.deepEqual(own.missed.explained.map((x) => x.code), ["DAILY_LOSS", "DAILY_LOSS"]);
  assert.match(own.missed.explained[0].text, /since the day's reset/);
});

test("a daily cap that lifts at the reset inside the action window doesn't explain the miss", () => {
  const stamp = T0 + 24 * H;
  // −12 closed before the event, and the day ends 30 min after it: the agent was free for the last half hour.
  const trades = [row("1", "BTC", "LONG", T0 + 18 * H, T0 + 20 * H, -12)];
  const events = [{ coin: "BTC", t: T0 + 18 * H - 5 * 60000, side: "LONG" }, { coin: "ETH", t: T0 + 23 * H + 30 * 60000, side: "LONG" }];
  const p = paperParity({ trades, events, config: { ...CFG, maxTradesPerDay: 9 }, since: T0, until, lastReset: stamp });
  assert.equal(p.missed.unexplained.length, 1);
  const held = paperParity({ trades, events: [events[0], { coin: "ETH", t: T0 + 21 * H, side: "LONG" }], config: { ...CFG, maxTradesPerDay: 9 }, since: T0, until, lastReset: stamp });
  assert.equal(held.missed.explained[0].code, "DAILY_LOSS");
});

test("cooldown: a window covered by position + cooldown is explained; one that closes early leaves a gap = drift", () => {
  const trades = [row("1", "BTC", "LONG", T0 + 60000, T0 + 2 * H - 50 * 60000)];
  // position to 1h10 + cooldown to 1h25 covers an event at 0h20 (window to 1h20) end to end.
  const inside = run(trades, [{ coin: "BTC", t: T0, side: "LONG" }, { coin: "ETH", t: T0 + 20 * 60000, side: "LONG" }]);
  assert.equal(inside.missed.explained[0].code, "BUSY"); // first blocker in the walk is the open position
  assert.equal(inside.verdict, "CLEAN");
  const after = run(trades, [{ coin: "BTC", t: T0, side: "LONG" }, { coin: "ETH", t: T0 + 3 * H, side: "LONG" }]);
  assert.equal(after.verdict, "DRIFT");
  assert.equal(after.counts.missedUnexplained, 1);
  // a position that closes EARLY in the event's hour leaves the agent free for the rest of it
  const early = run([row("1", "BTC", "LONG", T0 + 60000, T0 + H + 5 * 60000)], [{ coin: "BTC", t: T0, side: "LONG" }, { coin: "ETH", t: T0 + H, side: "LONG" }]);
  assert.equal(early.counts.missedUnexplained, 1, "free from 1h20 to 2h with the reading live → should have entered");
});

test("window: events before `since`, off-watchlist markets, and unsettled recent events are not judged", () => {
  const events = [
    { coin: "ETH", t: T0 - 5 * H, side: "LONG" },               // before since
    { coin: "DOGE", t: T0 + 5 * H, side: "LONG" },              // not in config.symbols
    { coin: "ETH", t: until - PARITY_SETTLE_MS + H, side: "LONG" }, // too recent
  ];
  const p = run([], events);
  assert.equal(p.verdict, "NO_DATA");
  assert.equal(p.counts.events, 0);
});

test("duplicate events in the same hour count once", () => {
  const events = [{ coin: "ETH", t: T0 + H, side: "LONG" }, { coin: "ETH", t: T0 + H + 5 * 60000, side: "LONG" }];
  const p = run([row("1", "ETH", "LONG", T0 + H + 10 * 60000, T0 + 5 * H)], events);
  assert.equal(p.counts.events, 1);
  assert.equal(p.verdict, "CLEAN");
});

test("unsimulated filters make free misses UNVERIFIABLE rather than drift; an unmatched ENTRY is still drift", () => {
  const cfg = { ...CFG, tradeSessions: ["US"] };
  assert.deepEqual(unsimulatedFilters(cfg), ["session"]);
  // inert on BASIS_FADE / latency-only → not a reason to call a miss unverifiable
  assert.deepEqual(unsimulatedFilters({ ...CFG, fundingPercentileMin: 95, maxSignalAgeSec: 180 }), []);
  assert.equal(run([], [{ coin: "ETH", t: T0 + H, side: "LONG" }], cfg).verdict, "UNVERIFIABLE");
  assert.equal(run([row("1", "BTC", "LONG", T0 + 5 * H, T0 + 9 * H)], [], cfg).verdict, "DRIFT");
});

test("a window that starts inside the cooldown and ends inside it is COOLDOWN", () => {
  // BTC closes at 1h → cooldown to 1h15; SOL opens at 1h14 and holds. An ETH event at 1h02 is
  // blocked first by the cooldown, then by the SOL position — no free moment.
  const trades = [row("1", "BTC", "LONG", T0 + 60000, T0 + H), row("2", "SOL", "SHORT", T0 + H + 14 * 60000, T0 + 9 * H)];
  const p = run(trades, [{ coin: "BTC", t: T0, side: "LONG" }, { coin: "SOL", t: T0 + H + 10 * 60000, side: "SHORT" }, { coin: "ETH", t: T0 + H + 2 * 60000, side: "LONG" }]);
  const eth = p.missed.explained.find((m) => m.event.coin === "ETH");
  assert.equal(eth.code, "COOLDOWN");
});

test("another market winning the brain's single signal explains a miss", () => {
  // both fire the same hour; the brain picks one market per wallet
  const p = run([row("1", "ETH", "LONG", T0 + 5 * 60000, T0 + 30 * 60000)], [{ coin: "ETH", t: T0, side: "LONG" }, { coin: "SOL", t: T0, side: "SHORT" }]);
  // ETH won the tick; even with a free gap later in the hour, the brain keeps handing this wallet
  // its best market, so the SOL miss is the brain's one-signal rule, not drift.
  assert.equal(p.missed.explained[0].code, "OTHER_MARKET");
  assert.equal(p.verdict, "CLEAN");
});

// ── The open position (Sept-26 LINK false alarm) ────────────────────────────────────────────
// The ledger only holds CLOSED rows. The trade the agent is in right now must count as an entry,
// or the event it is trading reads as an unexplained miss.
test("the open position matches its graded event — not a miss (the Sept-26 LINK case, real numbers)", () => {
  const cfg = { ...CFG, symbols: ["PERP_AVAX_USDC", "PERP_LINK_USDC"], maxHoldHours: 24 };
  const avaxEv = 1790399862996, linkEv = 1790439445765;
  const trades = [row("paper_1790422596597", "AVAX", "LONG", 1790400095018, 1790422596597, 6.4)];
  const events = [{ coin: "AVAX", t: avaxEv, side: "LONG" }, { coin: "LINK", t: linkEv, side: "LONG" }];
  const openPosition = { symbol: "PERP_LINK_USDC", direction: "LONG", opened_at: 1790439678488, paper: true };
  const args = { trades, events, config: cfg, since: 1790381056000, until: linkEv + 6 * H };

  const before = paperParity(args); // what the route did before: closed rows only
  assert.equal(before.counts.missedUnexplained, 1);
  assert.equal(before.verdict, "DRIFT");

  const r = paperParity({ ...args, openPosition });
  assert.equal(r.verdict, "CLEAN");
  assert.equal(r.counts.matched, 2);
  assert.equal(r.counts.missedUnexplained, 0);
  const link = r.matched.find((m) => m.entry.coin === "LINK");
  assert.equal(link.entry.open, true);
  assert.equal(link.entry.closedAt, null);
  assert.equal(link.lagMin, 4);
});

test("an event while the open position occupies the agent is explained, not drift", () => {
  const openPosition = { symbol: "PERP_ETH_USDC", direction: "LONG", opened_at: T0 + H, paper: true };
  const events = [{ coin: "ETH", t: T0 + H - 60000, side: "LONG" }, { coin: "BTC", t: T0 + 3 * H, side: "SHORT" }];
  const r = paperParity({ trades: [], events, config: CFG, since: T0, until, openPosition });
  assert.equal(r.counts.matched, 1);
  assert.equal(r.counts.missedUnexplained, 0);
  assert.equal(r.missed.explained[0].code, "BUSY");
});

test("paper scale-out: slices WITHOUT parent_id and a final close WITH one collapse to one position", () => {
  // exec's paper TP_PARTIAL rows carry no parent_id; the laddered final close does.
  const e = entriesFromPaperTrades([
    row("paper_1", "SOL", "LONG", T0, T0 + 2 * H, 1, { reason: "TP_PARTIAL" }),
    row("paper_2", "SOL", "LONG", T0, T0 + 5 * H, 2, { parent_id: "agent_abc_1" }),
  ]);
  assert.equal(e.length, 1);
  assert.equal(e[0].pnl, 3);
  assert.equal(e[0].closedAt, T0 + 5 * H);
});

test("an open position with a slice already closed stays OPEN (slices merge into it)", () => {
  const e = entriesFromPaperTrades(
    [row("paper_1", "BTC", "SHORT", T0, T0 + 2 * H, 1.5, { reason: "TP_PARTIAL" })],
    { symbol: "PERP_BTC_USDC", direction: "SHORT", opened_at: T0, paper: true },
  );
  assert.equal(e.length, 1);
  assert.equal(e[0].closedAt, null);
  assert.equal(e[0].open, true);
  assert.equal(e[0].pnl, 1.5);
});

test("no open position (or a malformed one) changes nothing", () => {
  const trades = [row("a", "ETH", "LONG", T0, T0 + H)];
  assert.deepEqual(entriesFromPaperTrades(trades, null), entriesFromPaperTrades(trades));
  assert.deepEqual(entriesFromPaperTrades(trades, { symbol: "PERP_ETH_USDC", direction: "FLAT", opened_at: T0 }), entriesFromPaperTrades(trades));
});

// The Oct 29 SOL rows on the graded-exit wallet 0x9A30…cB28, as stored (price-spine-drift-2026-10-29.md).
const SOL_EV = { coin: "SOL", t: Date.parse("2026-10-29T20:17:00Z"), side: "LONG" };
const SOL_ROWS = [
  row("1", "SOL", "LONG", Date.parse("2026-10-29T20:30:41Z"), Date.parse("2026-10-29T20:42:40Z"), -5), // entered, stopped 12 min later
  row("2", "SOL", "LONG", Date.parse("2026-10-29T20:46:40Z"), Date.parse("2026-10-30T00:46:40Z"), -6), // same read again
];
const runAt = (trades, events, since, cfg = CFG) => paperParity({ trades, events, config: cfg, since, until: since + 7 * 24 * H });

test("the fix's live time is the deploy run's finish, pinned to the doc", () => {
  assert.equal(new Date(ONE_ENTRY_PER_READ_LIVE_MS).toISOString(), "2026-10-30T17:14:41.000Z");
  const doc = readFileSync(new URL("../../docs/research/price-spine-drift-2026-10-29.md", import.meta.url), "utf8");
  assert.match(doc, /2026-10-30T17:14:41Z/);
  assert.match(doc, /41096092141/);
});

test("a second entry on one read BEFORE the fix is explained, not DRIFT (Oct 29 SOL)", () => {
  const p = runAt(SOL_ROWS, [SOL_EV], Date.parse("2026-10-27T00:00:00Z"));
  assert.equal(p.verdict, "CLEAN");
  assert.equal(p.counts.matched, 1);
  assert.equal(p.counts.unmatchedTrades, 0);
  assert.equal(p.counts.explainedTrades, 1);
  assert.equal(p.explainedTrades[0].code, "PRE_FIX_REENTRY");
  assert.equal(p.explainedTrades[0].entry.openedAt, Date.parse("2026-10-29T20:46:40Z"));
  assert.match(p.explainedTrades[0].reason, /before exec took each read once/);
});

test("the same second entry AFTER the fix is DRIFT: the fix didn't hold", () => {
  const shift = ONE_ENTRY_PER_READ_LIVE_MS + H - SOL_EV.t;
  const ev = { ...SOL_EV, t: SOL_EV.t + shift };
  const rows = SOL_ROWS.map((r) => ({ ...r, opened_at: iso(Date.parse(r.opened_at) + shift), closed_at: iso(Date.parse(r.closed_at) + shift) }));
  const p = runAt(rows, [ev], ONE_ENTRY_PER_READ_LIVE_MS);
  assert.equal(p.verdict, "DRIFT");
  assert.equal(p.counts.matched, 1);
  assert.equal(p.counts.explainedTrades, 0);
  assert.match(p.unmatchedTrades[0].reason, /second entry on a read already traded/);
});

test("before the fix, only a re-entry is explained: the other side or no event is still DRIFT", () => {
  const since = Date.parse("2026-10-27T00:00:00Z");
  const opp = runAt([row("x", "SOL", "SHORT", SOL_EV.t + 13 * 60000, SOL_EV.t + H)], [SOL_EV], since);
  assert.equal(opp.verdict, "DRIFT");
  assert.equal(opp.counts.explainedTrades, 0);
  const none = runAt([row("y", "ETH", "LONG", SOL_EV.t + 13 * 60000, SOL_EV.t + H)], [], since);
  assert.equal(none.verdict, "DRIFT");
  assert.equal(none.counts.explainedTrades, 0);
});

// ── Window start (2026-11-05): a fresh wallet is judged from when its record began ──
test("window start: a fresh wallet with no trades starts at its activation, not 24h back", async () => {
  const { parityWindowStart } = await import("./paperParity.mjs");
  const now = Date.parse("2026-11-05T06:00:00Z"), started = now - 2 * 3600000;
  assert.deepEqual(parityWindowStart({ started_at: started, paper_trades: [] }, now), [started, "started"]);
  assert.deepEqual(parityWindowStart({}, now), [now - 86400000, "last_24h"], "no stamp, no trades = the old 24h fallback");
  assert.deepEqual(parityWindowStart(null, now), [now - 86400000, "last_24h"]);
});

test("window start: the later of start and reset wins; a future or bad stamp is ignored", async () => {
  const { parityWindowStart } = await import("./paperParity.mjs");
  const now = Date.parse("2026-11-05T06:00:00Z");
  assert.deepEqual(parityWindowStart({ started_at: now - 9e6, paper_reset_at: now - 3e6 }, now), [now - 3e6, "paper_reset"]);
  assert.deepEqual(parityWindowStart({ started_at: now - 3e6, paper_reset_at: now - 9e6 }, now), [now - 3e6, "started"]);
  assert.deepEqual(parityWindowStart({ started_at: now + 1e6, paper_reset_at: "x" }, now), [now - 86400000, "last_24h"]);
});

test("window start: older wallets keep their behaviour; a full ledger starts at its oldest retained row", async () => {
  const { parityWindowStart, PAPER_LEDGER_ROWS } = await import("./paperParity.mjs");
  const now = Date.parse("2026-11-05T06:00:00Z");
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ opened_at: new Date(now - (i + 1) * 3600000).toISOString() }));
  const few = rows(3), full = rows(PAPER_LEDGER_ROWS);
  const oldestFew = now - 3 * 3600000, oldestFull = now - PAPER_LEDGER_ROWS * 3600000;
  assert.deepEqual(parityWindowStart({ paper_trades: few }, now), [oldestFew, "oldest_retained_entry"], "no stamp: the oldest entry, as before");
  assert.deepEqual(parityWindowStart({ paper_reset_at: now - 9e8, paper_trades: few }, now), [now - 9e8, "paper_reset"], "a ledger that isn't full still holds every entry since the reset");
  assert.deepEqual(parityWindowStart({ paper_reset_at: now - 9e8, paper_trades: full }, now), [oldestFull, "oldest_retained_entry"], "a full ledger lost what came before its oldest row");
});

test("every route that creates an agent's state stamps started_at", async () => {
  const { readFileSync } = await import("node:fs");
  const lits = (f) => readFileSync(new URL(`../../workers/nexus-lab-api/${f}`, import.meta.url), "utf8").match(/\{ active: true, daily_pnl: 0, trades_today: 0,[^}]*\}/g) || [];
  const fresh = lits("agentSwitch.mjs"); // switchOn: the one place a new record is made (2026-12-26)
  assert.equal(fresh.length, 1); assert.match(fresh[0], /started_at:/);
  for (const f of ["index.js", "routes-arena.mjs"]) assert.deepEqual(lits(f), [], `${f} makes one of its own`);
});

// ── Measurement change 2026-12-11: an event that fired just before the record began ──
// The house runs' record started 2026-11-20T01:17:22.152Z (the hourly setup job). Three reads had fired at
// 01:00 and their runs took the event on the first tick, 01:21. The window used to drop the 01:00 event, so
// each run's first entry read as DRIFT and funding_basis_split's 30-trade verdict was HELD. Real numbers,
// read live 2026-12-11 from GET /agent/:a/parity (and ?since=2026-11-19T20:00Z, which paired each at 22 min).
const HOUSE_START = Date.parse("2026-11-20T01:17:22.152Z");
const HOUSE_CFG = { signalMode: "REGISTERED_READ", read: "x", symbols: ["PERP_XRP_USDC", "PERP_SOL_USDC", "PERP_WLD_USDC", "PERP_ETH_USDC"], maxTradesPerDay: 6, maxDailyLossUsdc: 1000, maxHoldHours: 168 };
const HOUSE_CASES = [
  { read: "funding_basis_split", coin: "XRP", side: "LONG", event: "2026-11-20T01:00:07.880Z", open: "2026-11-20T01:21:45.242Z", close: "2026-11-20T13:12:41.278Z" },
  { read: "spot_absorb", coin: "SOL", side: "SHORT", event: "2026-11-20T01:00:06.642Z", open: "2026-11-20T01:21:45.277Z", close: "2026-11-20T09:00:00.000Z" },
  { read: "bb_rsi_momentum", coin: "WLD", side: "SHORT", event: "2026-11-20T01:00:00.000Z", open: "2026-11-20T01:21:47.361Z", close: "2026-11-20T09:00:00.000Z" },
];
const houseRun = (trades, events, extra = {}) => paperParity({ trades, events, config: HOUSE_CFG, since: HOUSE_START, until: HOUSE_START + 48 * H, ...extra });

test("the pre-start slack is the match slack (3h), nothing wider", () => {
  assert.equal(PARITY_PRESTART_MS, PARITY_MATCH_SLACK_MS);
  assert.equal(PARITY_PRESTART_MS, 3 * H);
});

for (const c of HOUSE_CASES) {
  test(`${c.read}: the first entry pairs with the event that fired 17 min before the record began (CLEAN, 22 min)`, () => {
    const trades = [row("p1", c.coin, c.side, Date.parse(c.open), Date.parse(c.close), -1)];
    const events = [{ coin: c.coin, t: Date.parse(c.event), side: c.side }];
    const p = houseRun(trades, events);
    assert.equal(p.verdict, "CLEAN");
    assert.equal(p.counts.unmatchedTrades, 0);
    assert.equal(p.counts.matched, 1);
    assert.equal(p.counts.matchedBeforeStart, 1);
    assert.equal(p.counts.events, 0, "the pre-start event is not counted as one of the window's events");
    assert.equal(p.matched[0].beforeStart, true);
    assert.equal(p.matched[0].lagMin, 22);
    assert.equal(p.missed.explained.length + p.missed.unexplained.length, 0);
  });
}

test("all three cases in one run: each pairs with its own pre-start event; a later entry pairs in-window as before", () => {
  const trades = HOUSE_CASES.map((c, i) => row(`p${i}`, c.coin, c.side, Date.parse(c.open) + i * 30 * 60000, Date.parse(c.open) + (i + 1) * 30 * 60000 - 60000, -1));
  const events = HOUSE_CASES.map((c) => ({ coin: c.coin, t: Date.parse(c.event), side: c.side }));
  trades.push(row("later", "ETH", "LONG", HOUSE_START + 10 * H + 5 * 60000, HOUSE_START + 12 * H));
  events.push({ coin: "ETH", t: HOUSE_START + 10 * H, side: "LONG" });
  const p = houseRun(trades, events);
  assert.equal(p.verdict, "CLEAN");
  assert.equal(p.counts.matched, 4);
  assert.equal(p.counts.matchedBeforeStart, 3, "each run's first entry pairs with its own pre-start event");
  assert.equal(p.counts.events, 1, "only the in-window event is one of the window's events");
  assert.equal(p.matched.find((m) => m.entry.coin === "ETH").beforeStart, undefined);
});

test("a pre-start event nobody took is never a miss (it wasn't the run's to take)", () => {
  const events = [{ coin: "XRP", t: HOUSE_START - 20 * 60000, side: "LONG" }];
  const p = houseRun([], events);
  assert.equal(p.verdict, "NO_DATA");
  assert.equal(p.counts.events, 0);
  assert.equal(p.missed.unexplained.length, 0);
});

test("an event more than 3h before the entry still doesn't pair, before the start or not", () => {
  const open = HOUSE_START + 10 * 60000;
  const p = houseRun([row("p1", "XRP", "LONG", open, open + 5 * H)], [{ coin: "XRP", t: open - 3 * H - 60000, side: "LONG" }]);
  assert.equal(p.verdict, "DRIFT");
  assert.equal(p.counts.unmatchedTrades, 1);
  assert.equal(p.counts.matchedBeforeStart, 0);
});

test("a pre-start event of the OTHER side or another coin doesn't pair", () => {
  const c = HOUSE_CASES[0];
  const trades = [row("p1", c.coin, c.side, Date.parse(c.open), Date.parse(c.close))];
  assert.equal(houseRun(trades, [{ coin: c.coin, t: Date.parse(c.event), side: "SHORT" }]).verdict, "DRIFT");
  assert.equal(houseRun(trades, [{ coin: "SOL", t: Date.parse(c.event), side: c.side }]).verdict, "DRIFT");
});

test("an in-window event wins over a pre-start one; a pre-start event pairs once", () => {
  const open = HOUSE_START + 50 * 60000;
  const events = [{ coin: "XRP", t: HOUSE_START - 15 * 60000, side: "LONG" }, { coin: "XRP", t: HOUSE_START + 40 * 60000, side: "LONG" }];
  const p = houseRun([row("p1", "XRP", "LONG", open, open + H)], events);
  assert.equal(p.verdict, "CLEAN");
  assert.equal(p.counts.matchedBeforeStart, 0);
  // two entries, one pre-start event: the second has nothing to pair with
  const two = houseRun([
    row("a", "XRP", "LONG", HOUSE_START + 5 * 60000, HOUSE_START + 20 * 60000),
    row("b", "XRP", "LONG", HOUSE_START + 40 * 60000, HOUSE_START + 70 * 60000),
  ], [{ coin: "XRP", t: HOUSE_START - 15 * 60000, side: "LONG" }]);
  assert.equal(two.counts.matchedBeforeStart, 1);
  assert.equal(two.counts.unmatchedTrades, 1);
  assert.equal(two.verdict, "DRIFT");
});

test("an entry before the window is still not judged, whatever events precede it", () => {
  const p = houseRun([row("old", "XRP", "LONG", HOUSE_START - 5 * 60000, HOUSE_START + H)], [{ coin: "XRP", t: HOUSE_START - 20 * 60000, side: "LONG" }]);
  assert.equal(p.counts.entries, 0);
  assert.equal(p.verdict, "NO_DATA");
});

// ── The user's circuit breakers (agentGuardrails.mjs, 2026-12-13) ─────────────────────────────────────────────────
test("a missed event inside the user's losing-streak pause is explained (LOSS_STREAK), not DRIFT", () => {
  const cfg = { ...CFG, maxTradesPerDay: 20, maxDailyLossUsdc: 999, maxConsecutiveLosses: 3, cooldownHours: 12 };
  const ev = (coin, t, side = "LONG") => ({ coin, t, side });
  const events = [ev("ETH", T0 + 1 * H), ev("SOL", T0 + 3 * H), ev("BTC", T0 + 5 * H), ev("ETH", T0 + 8 * H)];
  const trades = [
    row("1", "ETH", "LONG", T0 + 1 * H + 5 * 60000, T0 + 2 * H, -1),
    row("2", "SOL", "LONG", T0 + 3 * H + 5 * 60000, T0 + 4 * H, -1),
    row("3", "BTC", "LONG", T0 + 5 * H + 5 * 60000, T0 + 6 * H, -1), // 3rd loss: paused 06:00 → 18:00
  ];
  const p = run(trades, events, cfg);
  assert.equal(p.verdict, "CLEAN");
  assert.equal(p.missed.explained[0].code, "LOSS_STREAK");
  assert.match(p.missed.explained[0].text, /3 losing closes in a row/);
  // the same ledger with the breaker off: that free event is DRIFT
  const off = run(trades, events, { ...cfg, maxConsecutiveLosses: undefined });
  assert.equal(off.verdict, "DRIFT");
  // a pause that lifts inside the action window explains nothing (the agent was free after it)
  const short = run(trades, events, { ...cfg, cooldownHours: 2 });
  assert.equal(short.verdict, "DRIFT");
});

test("the pause exec recorded explains a miss even when its losses fell out of the 50-row window", () => {
  const cfg = { ...CFG, maxTradesPerDay: 20, maxDailyLossUsdc: 999, maxConsecutiveLosses: 3, cooldownHours: 12 };
  const events = [{ coin: "ETH", t: T0 + 2 * H, side: "LONG" }];
  const guard = { from: T0, until: T0 + 12 * H, losses: 3 };
  const p = paperParity({ trades: [], events, config: cfg, since: T0, until, guard });
  assert.equal(p.verdict, "CLEAN");
  assert.equal(p.missed.explained[0].code, "LOSS_STREAK");
});

test("a missed event after the day's closes reached the user's R stop is explained (DAILY_LOSS_R)", () => {
  const cfg = { ...CFG, maxTradesPerDay: 20, maxDailyLossUsdc: 999, riskPerTradeUsd: 10, maxDailyLossR: 2 };
  const events = [{ coin: "ETH", t: T0 + 1 * H, side: "LONG" }, { coin: "SOL", t: T0 + 3 * H, side: "LONG" }, { coin: "BTC", t: T0 + 6 * H, side: "LONG" }];
  const trades = [
    row("1", "ETH", "LONG", T0 + 1 * H + 5 * 60000, T0 + 2 * H, -10, { risk_usd: 10 }),
    row("2", "SOL", "LONG", T0 + 3 * H + 5 * 60000, T0 + 4 * H, -12, { risk_usd: 10 }), // −2.2R: stopped for the day
  ];
  const p = paperParity({ trades, events, config: cfg, since: T0, until, lastReset: T0 });
  assert.equal(p.verdict, "CLEAN");
  assert.equal(p.missed.explained[0].code, "DAILY_LOSS_R");
  // rows without a known risk add no R: nothing to explain the miss
  const noRisk = trades.map((t) => ({ ...t, risk_usd: undefined }));
  assert.equal(paperParity({ trades: noRisk, events, config: cfg, since: T0, until, lastReset: T0 }).verdict, "DRIFT");
});

test("entriesFromPaperTrades carries each position's risk in dollars", () => {
  const e = entriesFromPaperTrades([row("a", "ETH", "LONG", T0, T0 + H, -10, { risk_usd: 10 }), row("b", "SOL", "LONG", T0 + 2 * H, T0 + 3 * H, 1)]);
  assert.deepEqual(e.map((x) => x.riskUsd), [10, null]);
});
