// The strategy list's contract: its exact fields, only running registered strategies, plain names, no hype, and /proof's own
// numbers. Run: node --test app/lib/strategyList.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { strategyList, ruleLine, RULE_LINES, RECORD_FIELDS } from "./strategyList.mjs";
import { AXIS_BLURB } from "./signalCard.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { marketStory } from "./marketStory.mjs";
import { readRows } from "./readTable.mjs";
import { YARDSTICK_IDS } from "./housePaper.mjs";
import { SEALED_READS } from "./sealedReads.mjs";
import { MIN_SEPARATE_BETS } from "./separateBets.mjs";

const H = 3_600_000, NOW = Date.UTC(2026, 11, 26, 12), SYM = "PERP_ETH_USDC";
const iso = (t) => new Date(t).toISOString();
const trade = (n, exit) => ({ symbol: SYM, direction: "LONG", entry_price: 100, exit_price: exit, sl_percent: 2, opened_at: iso(NOW - (n + 1) * 30 * H), closed_at: iso(NOW - (n * 30 + 5) * H) });
const TRADES = { rsi_reset_deep: [103, 98, 98, 103, 98, 103, 98].map((x, i) => trade(i, x)), oi_coil_break: [trade(1, 103)] };
const bots = REGISTERED_READS.map((r) => ({ axis: r.axis, name: `Board name of ${r.axis.replaceAll("_", " ")}`, direction: r.side, status: r.status, live: r.live, since: NOW - 40 * 24 * H, rows: TRADES[r.axis] || [], open: r.axis === "oi_coil_break" ? { coin: SYM, side: "SHORT" } : null, ...(r.axis === "level_reclaim" ? { unread: true } : {}) }));
const fundingBySymbol = { [SYM]: new Map(Array.from({ length: 1200 }, (_, i) => [Math.round(NOW / H) - i, 0])) };
const story = marketStory({ bots, fundingBySymbol, feeBps: 2.5, pairs: [], now: NOW });
const board = { pipeline: { reads: [{ axis: "rsi_reset_deep", numbers: { beatsRandomPct: 100, bets: { days: 43, pct: 71.6 } } },
  // a percentage that should never have been served beside 29 bets: the gate still holds
  { axis: "oi_coil_break", numbers: { beatsRandomPct: 98, bets: { days: 29, pct: 98 } } }, { axis: "session_fade", numbers: { beatsRandomPct: 100, bets: { days: 0, pct: null } } }] } };
const LISTED = Object.fromEntries("BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE".split(" ").map((c) => [`PERP_${c}_USDC`, 8]));
const list = strategyList(story, board, { listed: LISTED });
const get = (id, l = list) => l.strategies.find((s) => s.id === id);

test("CONTRACT: the exact fields, on every strategy", () => {
  assert.deepEqual(Object.keys(list), ["v", "builtAt", "note", "counts", "unread", "luckCheck", "recordFields", "strategies"]);
  for (const s of list.strategies) {
    assert.deepEqual(Object.keys(s), ["id", "name", "fullName", "style", "status", "paperOnly", "label", "setup", "record", "recordUnread", "page", "runOnPaper"], s.id);
    assert.deepEqual(Object.keys(s.setup), ["summary", "direction", "coinsWatched", "coinsNotListedNow", "exit", "stopAtrMultiple", "targetR", "maxHoldHours"], s.id);
    if (s.record) assert.deepEqual(Object.keys(s.record), ["since", "daysRunning", "closedTrades", "winRatePct", "breakEvenWinRatePct", "averageR", "netUsd", "net7dUsd", "net30dUsd", "maxDrawdownUsd", "vsRandomPct", "separateBets", "vsRandom", "openTrade", "leftOut", "summary"], s.id);
    assert.deepEqual([s.status, s.paperOnly, s.label], ["Running", true, "Paper only"], s.id);
  }
  const rec = get("rsi_reset_deep").record;
  for (const k of Object.keys(RECORD_FIELDS)) assert.ok(k in rec, `${k} is explained but not served`);
  assert.match(list.note, /^Paper trading only: .*no real money/);
});

test("exactly the registry's running strategies: no stopped one, no yardstick, no old preset", () => {
  assert.deepEqual(list.strategies.map((s) => s.id), REGISTERED_READS.filter((r) => r.status === "running").map((r) => r.axis));
  assert.deepEqual(list.counts, { running: list.strategies.length, stopped: REGISTERED_READS.filter((r) => r.status === "stopped").length, unread: 1 });
  const ids = new Set(list.strategies.map((s) => s.id)), said = JSON.stringify(list).toLowerCase();
  for (const y of Object.keys(YARDSTICK_IDS)) assert.ok(!ids.has(y), y);
  // Our sealed in-house signal is an engine CALLER on /proof (#1033), not a registered strategy: it posts calls, it has no paper run.
  for (const r of SEALED_READS) assert.ok(!ids.has(r.name) && !said.includes(r.wallet.toLowerCase()), r.name);
  const presets = readFileSync(new URL("../config/strategyPresets.ts", import.meta.url), "utf8");
  const found = [...presets.matchAll(/^\s+id: "([^"]+)",\s*\n\s+name: "([^"]+)"/gm)];
  assert.ok(found.length >= 8, "the preset file still reads as id + name");
  for (const [, id, name] of found) { assert.ok(!said.includes(id), id); assert.ok(!list.strategies.some((s) => s.name.toLowerCase() === name.toLowerCase()), name); }
  for (const f of ["./strategyList.mjs", "../../workers/nexus-lab-api/routes-strategies.mjs"]) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /strategyPresets/);
});

test("a strategy stopped in the registry is gone at once, whatever a stored story still says", () => {
  const reads = REGISTERED_READS.map((r) => (r.axis === "rsi_reset_deep" ? { ...r, status: "stopped" } : r));
  const l = strategyList(story, board, { listed: LISTED, reads });
  assert.equal(get("rsi_reset_deep", l), undefined);
  assert.equal(l.counts.stopped, list.counts.stopped + 1);
});

test("plain words: no snake_case and no hype in anything a person reads", () => {
  const words = [];
  const walk = (v, k) => { if (typeof v === "string") { if (!["id", "page", "runOnPaper"].includes(k)) words.push(v.replace(/`[^`]*`/g, "")); } else if (Array.isArray(v)) v.forEach((x) => walk(x, k)); else if (v && typeof v === "object") for (const [k2, x] of Object.entries(v)) walk(x, k2); };
  walk({ ...list, recordFields: Object.values(RECORD_FIELDS) });
  for (const w of words) {
    assert.doesNotMatch(w, /[a-z0-9]_[a-z0-9]/i, w);
    assert.doesNotMatch(w, /\b(proven|edge|guarantee\w*|profitable|validated|verdict|graded?|bots?|live trading|alpha)\b/i, w);
  }
});

test("every registered strategy has one rule line, written in one place", () => {
  for (const { axis } of REGISTERED_READS) assert.ok(ruleLine(axis), `${axis}: add its line to RULE_LINES`);
  for (const axis of Object.keys(RULE_LINES)) { assert.ok(!Object.hasOwn(AXIS_BLURB, axis), `${axis} has two lines`); assert.ok(REGISTERED_READS.some((r) => r.axis === axis), `${axis} is not registered`); }
});

test("the record is /proof's own row, field by field", () => {
  const rows = new Map(readRows(story, board).map((r) => [r.axis, r])), close = (a, b, d) => (b == null ? assert.equal(a, null) : assert.ok(Math.abs(a - b) <= 0.5 * 10 ** -d + 1e-9, `${a} vs ${b}`));
  for (const s of list.strategies) {
    const r = rows.get(s.id);
    if (r.unread) { assert.deepEqual([s.record, s.recordUnread], [null, true]); continue; }
    assert.equal(s.record.closedTrades, r.closed);
    assert.equal(s.record.openTrade, r.open);
    close(s.record.winRatePct, r.hero.winPct, 1); close(s.record.breakEvenWinRatePct, r.sort.need, 1); close(s.record.averageR, r.hero.expR, 2);
    close(s.record.netUsd, r.sort.all, 0); close(s.record.net7dUsd, r.sort.d7, 0); close(s.record.net30dUsd, r.sort.d30, 0);
    close(s.record.maxDrawdownUsd, r.sort.dd, 0); close(s.record.vsRandomPct, r.sort.random, 0);
    assert.equal(s.record.vsRandom, r.randomLine);
  }
  const rsi = get("rsi_reset_deep").record;
  assert.equal(rsi.closedTrades, 7);
  assert.equal(rsi.winRatePct, 42.9);
  assert.deepEqual([rsi.vsRandomPct, rsi.separateBets], [72, 43]);
  assert.match(rsi.summary, /^7 closed paper trades: 43% won · needed \d+%\. Net .\$\d+, \$100 risked per trade, after fees and funding\.$/);
});

test("Vs random: no percentage anywhere under 30 separate bets, whatever the board served", () => {
  const vs = (id, l = list) => { const { vsRandomPct, separateBets, vsRandom } = get(id, l).record; return [vsRandomPct, separateBets, vsRandom]; };
  assert.deepEqual(vs("rsi_reset_deep"), [72, 43, "Vs random 72% · 43 separate bets"]);
  assert.deepEqual(vs("oi_coil_break"), [null, 29, "Vs random: too few to say, 29 separate bets so far"]);
  assert.deepEqual(vs("session_fade"), [null, 0, "Vs random: no signals yet"]);
  for (const s of list.strategies) if (s.record && !(s.record.separateBets >= MIN_SEPARATE_BETS)) { assert.equal(s.record.vsRandomPct, null, s.id); assert.doesNotMatch(s.record.vsRandom, /%/, s.id); }
  assert.doesNotMatch(JSON.stringify(list), /beatsRandomPct/, "the older score, which counted every signal as its own bet, is not served");
  const old = strategyList(story, { pipeline: { reads: [{ axis: "rsi_reset_deep", numbers: { beatsRandomPct: 100 } }] } }, { listed: LISTED });
  assert.deepEqual([vs("rsi_reset_deep", old), old.unread], [[null, null, "Vs random —"], ["vsRandom"]], "a board from before the count is unread, never the old score");
});

test("too few trades, none, or unread: null and said, never 0", () => {
  assert.deepEqual([get("oi_coil_break").record.winRatePct, get("oi_coil_break").record.averageR, get("oi_coil_break").record.openTrade], [null, null, "ETH short"]);
  assert.match(get("oi_coil_break").record.summary, /^1 closed paper trade: too few to say\./);
  assert.deepEqual([get("session_fade").record.netUsd, get("session_fade").record.summary], [null, "No closed paper trades yet."]);
  const blind = strategyList(story, null);
  assert.deepEqual(blind.unread, ["vsRandom", "coinsNotListedNow"]);
  assert.equal(get("rsi_reset_deep", blind).setup.coinsNotListedNow, null);
  assert.equal(strategyList({}, board), null, "a story with no table serves nothing");
});

test("the setup is the one the paper run trades", () => {
  assert.deepEqual(get("rsi_reset_deep").setup.coinsNotListedNow, ["WLD"], "delisted: named, not listed as traded");
  assert.ok(!get("rsi_reset_deep").setup.coinsWatched.includes("WLD"));
  assert.deepEqual(get("quiet_reclaim").setup.coinsWatched, ["BTC", "ETH", "SOL"]);
  const { targetR, maxHoldHours, exit } = get("oi_flush_snap").setup;
  assert.deepEqual([targetR, maxHoldHours, exit], [0.75, 24, "Stop at 1.2× the coin’s 4h ATR, target at 0.75× the stop distance, closed after 24 hours at the latest."]);
});
