// Plain-fact confluence on the Hero Table (borst 2026-12-07, synthesis pass step 3). Run: node --test app/lib/heroConfluence.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { confluenceLine, withConfluence, CONFLUENCE_MIN } from "./heroConfluence.mjs";
import { heroTable, HERO_BANNED } from "./heroTable.mjs";
import { OVERLAP_PAIRS } from "../../workers/nexus-lab-api/axisbt.mjs";

const NOW = Date.parse("2026-12-06T18:00:00Z");
const iso = (h) => new Date(NOW - h * 3600_000).toISOString();
const rd = (axis, side) => ({ axis, side });
const DOWN = { stale: false, trend: { state: "DOWN" } };
const UP = { stale: false, trend: { state: "UP" } };
const LINE2 = "2 reads short · 4h regime DOWN";

test("two independent reads on one side = one finished line with the regime", () => {
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT"), rd("b", "SHORT")], regime: DOWN }), LINE2);
  assert.equal(confluenceLine({ reads: [rd("a", "LONG"), rd("b", "long"), rd("c", "LONG")], regime: UP }), "3 reads long · 4h regime UP");
  assert.equal(CONFLUENCE_MIN, 2);
});

test("under 2 reads = no line (null), never fallback copy", () => {
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT")], regime: DOWN }), null);
  assert.equal(confluenceLine({ reads: [], regime: DOWN }), null);
  assert.equal(confluenceLine({ reads: null, regime: DOWN }), null);
});

test("independence is by axis id: the same axis twice is one read", () => {
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT"), rd("a", "SHORT")], regime: DOWN }), null);
});

test("a read and its paired variant are one bet, chained pairs included", () => {
  const pairs = [["p", "p_short"], ["p_short", "p_x"]];
  assert.equal(confluenceLine({ reads: [rd("p", "SHORT"), rd("p_short", "SHORT")], regime: DOWN, pairs }), null);
  assert.equal(confluenceLine({ reads: [rd("p", "SHORT"), rd("p_short", "SHORT"), rd("p_x", "SHORT")], regime: DOWN, pairs }), null, "chained: p - p_short - p_x is one bet");
  assert.equal(confluenceLine({ reads: [rd("p", "SHORT"), rd("p_x", "SHORT")], regime: DOWN, pairs }), LINE2, "a pair joins only axes that both hold a trade: p and p_x are not declared together");
  assert.equal(confluenceLine({ reads: [rd("p", "SHORT"), rd("p_short", "SHORT"), rd("q", "SHORT")], regime: DOWN, pairs }), LINE2, "the pair counts once, q once");
  assert.equal(confluenceLine({ reads: [rd("btc_lead_lag", "SHORT"), rd("btc_lead_lag_short", "SHORT")], regime: DOWN, pairs: OVERLAP_PAIRS }), null, "the real declared pairs");
});

test("conflicts emit nothing: 2 short + 2 long, no side picked, no 'mixed'", () => {
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT"), rd("b", "SHORT"), rd("c", "LONG"), rd("d", "LONG")], regime: DOWN }), null);
});

test("exactly one side with 2+ emits that side even with a lone opposite read", () => {
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT"), rd("b", "SHORT"), rd("c", "LONG")], regime: DOWN }), LINE2);
});

test("an axis that holds both sides on the coin votes for neither", () => {
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT"), rd("a", "LONG"), rd("b", "SHORT")], regime: DOWN }), null);
});

test("the regime is a line, not a read: it never makes a lone read a confluence, and unread/stale is left off", () => {
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT")], regime: DOWN }), null);
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT"), rd("b", "SHORT")], regime: null }), "2 reads short");
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT"), rd("b", "SHORT")], regime: { ...DOWN, stale: true } }), "2 reads short");
  assert.equal(confluenceLine({ reads: [rd("a", "SHORT"), rd("b", "SHORT")], regime: { stale: false, trend: { state: "FLAT" } } }), "2 reads short", "only a named UP / DOWN is printed");
});

test("junk reads are ignored", () => {
  assert.equal(confluenceLine({ reads: [null, {}, rd("", "SHORT"), rd("a", "SIDEWAYS"), rd("b", "SHORT")], regime: DOWN }), null);
});

// ---- placement on the real hero payload ----
const openRun = (coin, side, h = 2) => ({ ok: true, count: 4, target: 30, open: { coin, side, openedAt: iso(h) }, trades: [] });
const SC = { axes: [], pipeline: { reads: ["alpha", "beta", "gamma"].map((axis) => ({ axis, stage: "REGISTERED", numbers: {} })) } };
const TABLE = { rows: [{ coin: "BTC" }, { coin: "ARB" }], others: [], unread: [] };
const build = (paperRuns) => heroTable({ table: TABLE, sc: SC, paperRuns, judgments: {}, locks: {}, now: NOW });
const RUNS = { alpha: openRun("ARB", "SHORT"), beta: openRun("ARB", "SHORT"), gamma: openRun("BTC", "LONG") };

test("withConfluence: the line rides a coin's FIRST hero row and its inspect entry; other coins carry no key", () => {
  const built = build(RUNS);
  assert.equal(built.hero.rows.filter((r) => r.coin === "ARB").length, 2, "two reads open on ARB = two rows");
  const out = withConfluence(built, { sc: SC, paperRuns: RUNS, regime: DOWN, pairs: [], now: NOW });
  const arb = out.hero.rows.filter((r) => r.coin === "ARB");
  assert.equal(arb[0].confluence, LINE2);
  assert.ok(!("confluence" in arb[1]), "first row only");
  assert.equal(out.inspect.ARB.confluence, LINE2);
  assert.ok(!("confluence" in out.hero.rows.find((r) => r.coin === "BTC")));
  assert.ok(!("confluence" in out.inspect.BTC));
  assert.deepEqual(out.hero.rows.map((r) => r.key), built.hero.rows.map((r) => r.key), "order untouched");
});

test("withConfluence: a paired variant on the same coin gives no line; unread runs give the payload back untouched", () => {
  const runs = { alpha: openRun("ARB", "SHORT"), beta: openRun("ARB", "SHORT") };
  const built = build(runs);
  assert.equal(withConfluence(built, { sc: SC, paperRuns: runs, regime: DOWN, pairs: [["alpha", "beta"]], now: NOW }), built, "nothing to add = the same object");
  assert.equal(withConfluence(built, { sc: SC, paperRuns: null, regime: DOWN, pairs: [], now: NOW }), built);
  assert.equal(withConfluence(built, { sc: SC, paperRuns: {}, regime: DOWN, pairs: [], now: NOW }), built);
});

test("withConfluence: closed trades are not reads; only open ones count", () => {
  const closed = { ok: true, count: 5, target: 30, open: null, trades: [{ coin: "ARB", side: "SHORT", closedAt: iso(1), exit: "target", r: 1 }] };
  const runs = { alpha: closed, beta: closed };
  const built = build(runs);
  assert.equal(withConfluence(built, { sc: SC, paperRuns: runs, regime: DOWN, pairs: [], now: NOW }), built);
});

// ---- copy ----
test("every computed string passes the hero banned list (now with arbitrage and free)", () => {
  assert.ok(HERO_BANNED.some((b) => b.test("arbitrage")) && HERO_BANNED.some((b) => b.test("free")), "both words are in the one list");
  const strings = [
    confluenceLine({ reads: [rd("a", "SHORT"), rd("b", "SHORT")], regime: DOWN }),
    confluenceLine({ reads: [rd("a", "LONG"), rd("b", "LONG"), rd("c", "LONG")], regime: UP }),
    confluenceLine({ reads: [rd("a", "SHORT"), rd("b", "SHORT")], regime: null }),
    withConfluence(build(RUNS), { sc: SC, paperRuns: RUNS, regime: DOWN, pairs: [], now: NOW }).hero.rows.find((r) => r.confluence)?.confluence,
  ];
  assert.ok(strings.every((s) => typeof s === "string" && s.length));
  for (const s of strings) for (const b of HERO_BANNED) assert.doesNotMatch(s, b, s);
  for (const s of strings) assert.doesNotMatch(s, /mixed|no confluence|score|\bedge\b|\d+\s*\+\s*\d+/i, "no fallback copy, score or sum");
});

test("HeroTable.tsx stays a dumb renderer: it draws r.confluence and computes nothing", () => {
  const src = readFileSync(new URL("../pages/lab/HeroTable.tsx", import.meta.url), "utf8");
  assert.match(src, /r\.confluence &&/);
  assert.doesNotMatch(src, /Math\./);
  assert.doesNotMatch(src, /\.sort\(|\.filter\(|\.reduce\(/);
  assert.doesNotMatch(src, /reads (short|long)/i, "the copy lives in lab-api");
});
