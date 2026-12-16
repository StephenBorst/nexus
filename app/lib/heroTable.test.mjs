// The Hero Table + Inspector payload (heroTable.mjs, borst 2026-12-06). Run: node --test app/lib/heroTable.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { heroTable, HERO_COLUMNS, HERO_BANNED, rawLines, coinFlags, shortAgo } from "./heroTable.mjs";
import { marketTable } from "./marketTable.mjs";
import { STAGE_NAME } from "./readPipeline.mjs";

const NOW = Date.parse("2026-12-06T18:00:00Z");
const iso = (h) => new Date(NOW - h * 3600_000).toISOString();
const FUT = [
  { symbol: "PERP_BTC_USDC", mark_price: 60_000, open_interest: 500, "24h_amount": 40_000_000, "24h_open": 61_000, last_funding_rate: 0.0001 },
  { symbol: "PERP_ARB_USDC", mark_price: 0.5, open_interest: 2_000_000, "24h_amount": 300_000, "24h_open": 0.5, last_funding_rate: 0.0012 },
  { symbol: "PERP_SOL_USDC", mark_price: 150, open_interest: 20_000, "24h_amount": 9_000_000, "24h_open": 149, last_funding_rate: 0.00005 },
  { symbol: "PERP_ETH_USDC", mark_price: 3000, open_interest: 3000, "24h_amount": 30_000_000, "24h_open": 3000, last_funding_rate: 0.0001 },
];
const SC = {
  axes: [{ name: "btc_lead_lag", label: "BTC lead-lag (alts)" }, { name: "level_reclaim", label: "Level reclaim" }, { name: "oi_coil_break", label: "OI coil break" }],
  pipeline: { reads: [
    { axis: "btc_lead_lag", stage: "LEAD", numbers: { events: 50 } },
    { axis: "level_reclaim", stage: "REGISTERED", numbers: { events: 120 }, failing: ["100-event check"] },
    { axis: "oi_coil_break", stage: "REGISTERED", numbers: { events: 20 } },
  ] },
};
const RUNS = {
  btc_lead_lag: { ok: true, count: 11, target: 30, open: { coin: "ARB", side: "SHORT", openedAt: iso(3), tape: { entry: "ON_TAPE" } },
    trades: [{ coin: "ARB", side: "LONG", reason: "TP", r: 1.5, openedAt: iso(50), closedAt: iso(40), maeR: 0.4, mfeR: 1.5, tape: { entry: "ON_TAPE", exit: "NEAR" } }] },
  level_reclaim: { ok: true, count: 34, target: 30, open: { coin: "ARB", side: "LONG", openedAt: iso(1) }, trades: [] },
  oi_coil_break: { ok: true, count: 4, target: 30, open: null, trades: [{ coin: "SOL", side: "LONG", reason: "SL", r: -1, openedAt: iso(10), closedAt: iso(2) }] },
};
const build = (o = {}) => {
  const table = marketTable({ futures: FUT, venues: { rows: [] }, smart: { consensus: {} }, forecasts: { markets: [] }, news: { items: [] }, paperRuns: o.runs === undefined ? RUNS : o.runs, now: NOW });
  return heroTable({ table, sc: o.sc === undefined ? SC : o.sc, paperRuns: o.runs === undefined ? RUNS : o.runs, judgments: {}, locks: {}, now: NOW });
};

test("exactly five columns, every cell a finished string", () => {
  const { hero } = build();
  assert.deepEqual(hero.columns, ["Asset / Engine", "Read", "Stage", "Paper", "Action"]);
  assert.equal(HERO_COLUMNS.length, 5);
  for (const r of hero.rows) {
    for (const k of ["key", "coin", "asset", "read", "stage", "paper", "action", "tone"]) assert.equal(typeof r[k], "string", `${r.key}.${k}`);
    assert.ok(r.engine === null || typeof r.engine === "string");
    assert.ok(["ink", "watch"].includes(r.tone));
    assert.equal(r.action, "Inspect");
  }
});

test("order: open runs first (board order, then newest), then 24h closes, then quiet coins by OI", () => {
  const { hero } = build();
  assert.deepEqual(hero.rows.map((r) => r.key), [
    "btc_lead_lag:ARB",     // LEAD before a failing Still testing read
    "level_reclaim:ARB",
    "oi_coil_break:SOL",    // closed 2h ago
    "coin:BTC", "coin:ETH", // quiet, by open interest ($30M, $9M)
  ]);
  assert.equal(hero.total, hero.rows.length);
});

test("an open trade never carries an R; the last close here is one trade's own R", () => {
  const { hero } = build();
  const a = hero.rows.find((r) => r.key === "btc_lead_lag:ARB");
  assert.equal(a.paper, "Open · no R yet · last close here +1.50R");
  assert.match(a.read, /^Paper short open 3h · 1 more read open here · Funding stretched long/);
  assert.equal(hero.rows.find((r) => r.key === "level_reclaim:ARB").paper, "Open · no R yet");
  assert.equal(hero.rows.find((r) => r.key === "oi_coil_break:SOL").paper, "Closed −1.00R · stop hit");
  for (const r of hero.rows) assert.doesNotMatch(r.paper, /total|sum|avg|average|win rate/i);
});

test("stage words come from the board's one set; quiet coins have none", () => {
  const { hero } = build();
  const words = new Set([...Object.values(STAGE_NAME), ...Object.values(STAGE_NAME).map((w) => `${w} · failing`), "CLEARED", "—", "unread"]);
  for (const r of hero.rows) assert.ok(words.has(r.stage), r.stage);
  assert.equal(hero.rows.find((r) => r.key === "btc_lead_lag:ARB").stage, "Lead");
  assert.equal(hero.rows.find((r) => r.key === "level_reclaim:ARB").stage, "Still testing · failing");
  assert.equal(hero.rows.find((r) => r.key === "coin:BTC").stage, "—");
  for (const r of hero.rows) assert.doesNotMatch(r.stage, /^[A-F][+-]?$/, "no letter grades");
});

test("a CLEARED word only through isCleared (recorded PASS that beat random)", () => {
  const sc = { ...SC, pipeline: { reads: [{ axis: "btc_lead_lag", stage: "PAPER", numbers: {} }] } };
  const table = marketTable({ futures: FUT, paperRuns: RUNS, now: NOW });
  const pass = { recorded: true, verdict: "PASS", random: "BEAT", randomPct: 95, randomUsable: 300 };
  const a = heroTable({ table, sc, paperRuns: RUNS, judgments: { btc_lead_lag: pass }, now: NOW }).hero.rows[0];
  assert.equal(a.stage, "CLEARED");
  const b = heroTable({ table, sc, paperRuns: RUNS, judgments: {}, now: NOW }).hero.rows[0];
  assert.equal(b.stage, "Paper");
});

test("no banned words anywhere a row speaks", () => {
  const { hero, inspect } = build();
  const text = [...hero.rows.flatMap((r) => [r.read, r.paper, r.stage]), ...Object.values(inspect).flatMap((i) => [...i.raw.map((x) => x.value), ...i.fills.map((f) => f.line), ...i.runs.map((r) => r.line)])];
  for (const t of text) for (const b of HERO_BANNED) assert.doesNotMatch(t, b, t);
});

test("the tone is watch only when a coin input is past its stated line", () => {
  const { hero } = build();
  assert.equal(hero.rows.find((r) => r.key === "coin:BTC").tone, "ink");
  assert.equal(hero.rows.find((r) => r.key === "btc_lead_lag:ARB").tone, "watch");
  assert.deepEqual(coinFlags({ fundingPast: null, oiVolPast: false }), []);
});

test("unread says unread: no scoreboard, no paper runs", () => {
  const noSc = build({ sc: null }).hero.rows.find((r) => r.key === "btc_lead_lag:ARB");
  assert.equal(noSc.stage, "unread");
  const noRuns = build({ runs: null }).hero;
  assert.ok(noRuns.rows.every((r) => r.key.startsWith("coin:")));
  assert.ok(noRuns.rows.every((r) => r.paper === "unread" && /unread/.test(r.read) || r.tone === "watch"));
  const emptyRuns = build({ runs: {} }).hero;
  assert.ok(emptyRuns.rows.every((r) => r.paper === "unread"), "an empty reply is a failed read, never 'no trades'");
});

test("inspect: raw numbers as finished pairs, the reads on the coin, fills newest first with their own R", () => {
  const { inspect } = build();
  const arb = inspect.ARB;
  assert.equal(arb.raw[0].label, "Crowd fee (8h)");
  assert.match(arb.raw[0].value, /stretched long/);
  assert.equal(arb.raw[0].past, true);
  assert.deepEqual(arb.runs.map((r) => r.axis), ["level_reclaim", "btc_lead_lag"]);
  assert.equal(arb.runs[0].stage, "Still testing · failing");
  assert.deepEqual(arb.fills.map((f) => f.kind), ["open", "open", "close"]);
  assert.match(arb.fills[0].line, /no R until it closes/);
  assert.equal(arb.fills[2].line, "Closed long · target +1.50R");
  assert.match(arb.fills[2].path, /0\.40R against · 1\.50R for/);
  assert.equal(arb.fills[2].tape, "entry on tape · exit near tape");
  assert.match(arb.contract, /1\.2× the 4h ATR.*1\.5R.*168h/);
  for (const v of Object.values(inspect)) for (const x of v.raw) assert.equal(typeof x.value, "string");
});

test("raw lines name an unread source", () => {
  const t = marketTable({ futures: FUT, now: NOW });
  const lines = rawLines(t.rows[0], t.unread);
  assert.equal(lines.find((x) => x.label === "Exchange gap").value, "unread");
  assert.equal(lines.find((x) => x.label === "Top wallets").value, "unread");
  assert.equal(rawLines(null)[0].label, "Market");
});

test("short ages", () => {
  assert.equal(shortAgo(iso(0.5), NOW), "30m");
  assert.equal(shortAgo(iso(3), NOW), "3h");
  assert.equal(shortAgo(iso(72), NOW), "3d");
  assert.equal(shortAgo("nope", NOW), null);
});

test("Runs pills: Active / Leads / All N as row indexes into the served order; the page picks, never filters", async () => {
  const { HERO_VIEW_EMPTY } = await import("./heroTable.mjs");
  const { hero } = build();
  assert.deepEqual(hero.views.map((v) => v.id), ["active", "leads", "all"]);
  assert.deepEqual(hero.views.map((v) => v.label), ["Active", "Leads", `All ${hero.rows.length}`]);
  const by = Object.fromEntries(hero.views.map((v) => [v.id, v]));
  assert.deepEqual(by.active.idx.map((i) => hero.rows[i].key), ["btc_lead_lag:ARB", "level_reclaim:ARB", "oi_coil_break:SOL"], "open runs + 24h closes");
  const leads = by.leads.idx.map((i) => hero.rows[i].key);
  assert.ok(leads.includes("btc_lead_lag:ARB"), "a Lead read's row");
  assert.ok(!leads.includes("level_reclaim:ARB"), "a Still testing read is not a Lead");
  assert.ok(by.leads.idx.every((i) => by.active.idx.includes(i)), "Leads is a slice of Active");
  assert.deepEqual(by.all.idx, hero.rows.map((_, i) => i));
  for (const v of hero.views) assert.equal(v.count, v.idx.length);
  assert.equal(hero.defaultView, "active");
  // nothing open anywhere = the page opens on All, and the Active view says why it is empty
  const quiet = build({ runs: {} });
  assert.equal(quiet.hero.defaultView, "all");
  assert.equal(quiet.hero.views[0].empty, HERO_VIEW_EMPTY.runsUnread, "unread runs are never 'nothing active'");
  const noBoard = build({ sc: null });
  assert.equal(noBoard.hero.views[1].empty, HERO_VIEW_EMPTY.leadsUnread);
  assert.equal(noBoard.hero.views[1].count, 0, "no board = no row is called a Lead");
});

test("a card says each fact once: paperShort drops what the read line already says", () => {
  const { hero } = build();
  const open = hero.rows.find((r) => r.key === "btc_lead_lag:ARB");
  assert.match(open.read, /^Paper (long|short) open/);
  assert.doesNotMatch(open.paperShort, /^Open/);
  const closed = hero.rows.find((r) => r.key === "oi_coil_break:SOL");
  assert.match(closed.read, /closed/);
  assert.ok(closed.paperShort === null || /^[+−]\d+\.\d{2}R( · [a-z ]+)?$/.test(closed.paperShort));
  assert.doesNotMatch(closed.read, /stop|target/, "the exit is said once, in the paper cell");
  assert.equal(hero.rows.find((r) => r.key === "coin:BTC").paperShort, null, "a quiet coin adds nothing on line three");
  assert.equal(hero.rows.find((r) => r.key === "coin:BTC").cardLine, null, "a quiet card is two lines");
  assert.equal(open.cardLine, `${open.stage} · ${open.paperShort}`);
});

test("By coin (2026-12-13): one group per market, the open split stated as facts, the furthest stage, the latest close's own R", () => {
  const { hero } = build();
  assert.deepEqual(hero.groupColumns, ["Asset", "Open reads", "Highest stage", "Paper", "Action"]);
  const all = hero.views.find((v) => v.id === "all");
  const coins = all.groups.map((g) => g.coin);
  assert.equal(new Set(coins).size, coins.length, "no market appears twice");
  assert.equal(all.groupCount, all.groups.length);
  const arb = all.groups.find((g) => g.coin === "ARB");
  assert.equal(arb.n, 2);
  assert.equal(arb.reads, "1 long · 1 short", "the open sides side by side, no consensus word");
  assert.equal(arb.axis, null, "several reads: no read is pinned");
  assert.match(arb.stage, /^Lead · 2 open$|^Lead$|^.+ · 2 open$/, "the furthest stage any read on it has reached + the open count");
  assert.match(arb.paper, /^Open · no R yet · last close here \+1\.50R$/, "the latest close's own R, never a sum");
  assert.deepEqual(arb.idx.map((i) => hero.rows[i].coin), ["ARB", "ARB"]);
  const sol = all.groups.find((g) => g.coin === "SOL");
  assert.equal(sol.n, 1);
  assert.equal(sol.axis, "oi_coil_break");
  const quiet = all.groups.find((g) => g.coin === "BTC");
  assert.equal(quiet.stage, "—");
  for (const g of all.groups) for (const t of [g.reads, g.stage, g.paper, g.detail || ""]) for (const b of HERO_BANNED) assert.doesNotMatch(t, b, t);
  // every row appears in exactly one group of the view, in the view's order
  assert.deepEqual(all.groups.flatMap((g) => g.idx).sort((a, b) => a - b), all.idx);
  assert.equal(hero.firstGroups, 12);
});
