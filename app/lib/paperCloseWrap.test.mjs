// Close post-mortem wraps (borst 2026-12-07, synthesis pass step 4). Run: node --test app/lib/paperCloseWrap.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { closeWrap, withCloseWraps, withCloseWrapsWire, holdWord, exitWordOf, volWord, VOL_WORDS, VOL_UNREAD_SOURCE } from "./paperCloseWrap.mjs";
import { heroTable, HERO_BANNED, EXIT_WORD } from "./heroTable.mjs";
import { coinHistory } from "./wirePipeline.mjs";

const NOW = Date.parse("2026-12-06T18:00:00Z");
const H = 3600_000;
const iso = (h) => new Date(NOW - h * H).toISOString();
const trade = (over = {}) => ({ coin: "ARB", side: "SHORT", openedAt: iso(6), closedAt: iso(2), reason: "SL", r: -1, ...over });
const vol = (v) => () => v;
const SHAPE = /^[A-Z][a-z ]+ [+−]\d+\.\d{2}R in \d+[mhd] · vol (LOW|NORMAL|EXTREME|unread)$/;
const STOP4H = (v) => `Stop −1.00R in 4h · vol ${v}`;

test("the wrap reads exit word · own R · hold · vol, in that order", () => {
  assert.equal(closeWrap(trade(), { volAt: vol("EXTREME") }).text, STOP4H("EXTREME"));
  assert.equal(closeWrap(trade({ reason: "TP", r: 1.5 }), { volAt: vol("NORMAL") }).text, "Target +1.50R in 4h · vol NORMAL");
});

test("exit words are the board's own vocabulary (EXIT_WORD), first letter up; nothing outside it gets a wrap", () => {
  for (const [reason, word] of Object.entries(EXIT_WORD)) {
    assert.equal(exitWordOf({ reason }), word.charAt(0).toUpperCase() + word.slice(1));
    assert.match(closeWrap(trade({ reason }), { volAt: vol("LOW") }).text, new RegExp(`^${word.charAt(0).toUpperCase() + word.slice(1)} `));
  }
  assert.equal(exitWordOf({ reason: "TIMEOUT" }), "Time stop");
  for (const reason of ["OTHER", "constructor", "", null, undefined]) assert.equal(closeWrap(trade({ reason }), { volAt: vol("LOW") }), null, String(reason));
});

test("R is the close's own: sign + 2 decimals + R, never a sum", () => {
  assert.match(closeWrap(trade({ r: -1 }), { volAt: vol("LOW") }).text, /Stop −1\.00R in/);
  assert.match(closeWrap(trade({ reason: "TP", r: 0.4 }), { volAt: vol("LOW") }).text, /Target \+0\.40R in/);
  const text = closeWrap(trade({ r: -1.1 }), { volAt: vol("LOW") }).text;
  assert.equal(text.match(/\d\.\d{2}R/g).length, 1, "one R per wrap");
  for (const r of [null, undefined, NaN, Infinity, "1.0"]) assert.equal(closeWrap(trade({ r }), { volAt: vol("LOW") }), null, String(r));
});

test("hold time formats as m / h / d with no seconds, from the close record's own two times", () => {
  const at = (min) => ({ openedAt: new Date(NOW - min * 60_000).toISOString(), closedAt: new Date(NOW).toISOString() });
  const word = (min) => holdWord(at(min).openedAt, at(min).closedAt);
  assert.equal(word(40), "40m");
  assert.equal(word(180), "3h");
  assert.equal(word(47 * 60), "47h");
  assert.equal(word(49 * 60), "2d");
  assert.equal(word(3 * 1440), "3d");
  for (const min of [1, 59, 60, 600, 2880, 7200]) assert.match(word(min), /^\d+[mhd]$/);
  assert.equal(holdWord(iso(1), iso(2)), null, "closed before opened: no duration");
  assert.equal(holdWord(null, iso(1)), null);
  assert.equal(holdWord(iso(1), "soon"), null);
});

test("vol buckets come only from the injected regime helper, at the close's own time", () => {
  assert.deepEqual([...VOL_WORDS], ["LOW", "NORMAL", "EXTREME"]);
  for (const v of VOL_WORDS) {
    const w = closeWrap(trade(), { volAt: vol(v) });
    assert.equal(w.text, STOP4H(v));
    assert.deepEqual(w.unread, []);
  }
  let seen = null;
  const t = trade();
  closeWrap(t, { volAt: (ms) => { seen = ms; return "LOW"; } });
  assert.equal(seen, Date.parse(t.closedAt), "asked at the close's own time, never now");
  assert.equal(volWord("low"), null, "a word outside the three is not a vol word");
});

test("vol unread: the segment says unread, the source is named, never n/a or a guess", () => {
  for (const volAt of [undefined, null, vol(null), vol(undefined), vol("HIGH"), vol("low"), () => { throw new Error("tape"); }]) {
    const w = closeWrap(trade(), { volAt });
    assert.equal(w.text, STOP4H("unread"));
    assert.deepEqual(w.unread, [VOL_UNREAD_SOURCE]);
    assert.doesNotMatch(w.text, /n\/a/i);
  }
});

test("a close missing its exit reason, R or duration has no wrap at all, no fallback copy", () => {
  const ctx = { volAt: vol("LOW") };
  assert.equal(closeWrap(trade({ reason: undefined }), ctx), null);
  assert.equal(closeWrap(trade({ r: undefined }), ctx), null);
  assert.equal(closeWrap(trade({ openedAt: undefined }), ctx), null);
  assert.equal(closeWrap(trade({ closedAt: undefined }), ctx), null);
  assert.equal(closeWrap(trade({ openedAt: iso(1), closedAt: iso(3) }), ctx), null);
  assert.equal(closeWrap(null, ctx), null);
  assert.equal(closeWrap({}, ctx), null);
});

// ---- placement on the real payloads ----
const openRun = (coin, side, h = 2) => ({ ok: true, count: 4, target: 30, open: { coin, side, openedAt: iso(h) }, trades: [] });
const closedRun = (trades) => ({ ok: true, count: 3, target: 30, open: null, trades });
const SC = { axes: [], pipeline: { reads: ["alpha", "beta"].map((axis) => ({ axis, stage: "REGISTERED", numbers: {} })) } };
const TABLE = { rows: [{ coin: "ARB" }], others: [], unread: [] };
const RUNS = { alpha: closedRun([trade()]), beta: openRun("ARB", "LONG") };
const build = (paperRuns) => heroTable({ table: TABLE, sc: SC, paperRuns, judgments: {}, locks: {}, now: NOW });

test("inspect fills: each close fill carries its own wrap; open fills, hero rows and other fields are untouched", () => {
  const built = build(RUNS);
  const out = withCloseWraps(built, { paperRuns: RUNS, volAt: vol("EXTREME") });
  const fills = out.inspect.ARB.fills;
  assert.deepEqual(fills.map((f) => f.kind).sort(), ["close", "open"]);
  assert.equal(fills.find((f) => f.kind === "close").wrap, STOP4H("EXTREME"));
  assert.ok(!("wrap" in fills.find((f) => f.kind === "open")), "an open trade has no R, so no wrap");
  assert.equal(out.hero, built.hero, "hero rows are not touched");
  assert.deepEqual(out.inspect.ARB.raw, built.inspect.ARB.raw);
  assert.deepEqual(out.unread, []);
  assert.ok(!("wrap" in built.inspect.ARB.fills.find((f) => f.kind === "close")), "the input payload is not mutated");
});

test("inspect fills: vol unread is named once; unread runs and cores-missing closes get no wrap", () => {
  const out = withCloseWraps(build(RUNS), { paperRuns: RUNS, volAt: null });
  assert.equal(out.inspect.ARB.fills.find((f) => f.kind === "close").wrap, STOP4H("unread"));
  assert.deepEqual(out.unread, [VOL_UNREAD_SOURCE]);
  const none = withCloseWraps(build(RUNS), { paperRuns: null, volAt: vol("LOW") });
  assert.ok(none.inspect.ARB.fills.every((f) => !("wrap" in f)));
  const noOpen = { alpha: closedRun([trade({ openedAt: undefined })]), beta: openRun("ARB", "LONG") };
  const bare = withCloseWraps(build(noOpen), { paperRuns: noOpen, volAt: vol("LOW") });
  assert.ok(bare.inspect.ARB.fills.every((f) => !("wrap" in f)), "no duration, no wrap");
  assert.deepEqual(bare.unread, []);
});

test("Wire coinHistory: each closed trade carries its hold, and its vol only when it wasn't normal", () => {
  const runs = { alpha: closedRun([trade(), trade({ reason: "TP", r: 1.5, openedAt: iso(30), closedAt: iso(26) })]), beta: closedRun([trade({ reason: "TIMEOUT", r: -0.4, openedAt: iso(20), closedAt: iso(16) })]) };
  const ch = coinHistory(SC, runs);
  const rows = (o) => [...o.coinHistory.ARB.trades, ...o.coinHistory.ARB.strategies.flatMap((s) => s.trades)];
  const at = (v) => withCloseWrapsWire(ch, { paperRuns: runs, volAt: vol(v) });
  assert.equal(rows(at("NORMAL")).length, 6, "three in the newest list, the same three under their strategies");
  for (const t of rows(at("NORMAL"))) assert.deepEqual([t.hold, "vol" in t, "wrap" in t], ["4h", false, false]);
  for (const v of ["LOW", "EXTREME"]) for (const t of rows(at(v))) assert.equal(t.vol, v);
  assert.equal(at("NORMAL").coinHistory.ARB.total, ch.ARB.total, "the count is the board's, untouched");
  assert.ok(!("hold" in ch.ARB.trades[0]), "the input is not mutated");
  assert.deepEqual(at("NORMAL").unread, []);
  assert.deepEqual(withCloseWrapsWire(null, { paperRuns: runs, volAt: null }), { coinHistory: null, unread: [] }, "an unread board = no history, never an empty one");
  const blind = withCloseWrapsWire(ch, { paperRuns: runs, volAt: null });
  assert.deepEqual(blind.unread, [VOL_UNREAD_SOURCE]);
  assert.ok(rows(blind).every((t) => t.vol === "unread"), "an unread vol never passes for a normal one");
});

// ---- copy ----
test("every computed string passes the hero banned list (arbitrage, free included) and carries no score, sum or tally", () => {
  assert.ok(HERO_BANNED.some((b) => b.test("arbitrage")) && HERO_BANNED.some((b) => b.test("free")), "the one list");
  const strings = [];
  for (const reason of Object.keys(EXIT_WORD)) for (const v of [...VOL_WORDS, null]) for (const r of [-1, 0.4, 2]) strings.push(closeWrap(trade({ reason, r }), { volAt: vol(v) }).text);
  strings.push(withCloseWraps(build(RUNS), { paperRuns: RUNS, volAt: vol("LOW") }).inspect.ARB.fills.find((f) => f.wrap).wrap);
  assert.ok(strings.length > 20 && strings.every((s) => typeof s === "string" && SHAPE.test(s)), "every wrap has the one shape");
  for (const s of strings) for (const b of HERO_BANNED) assert.doesNotMatch(s, b, s);
  for (const s of strings) assert.doesNotMatch(s, /\bedge\b|mixed|score|total|net|sum|\d+\s*\+\s*\d+|n\/a/i, s);
});

test("the renderers stay dumb: they draw f.wrap / t.line and compute nothing", () => {
  for (const [file, pat] of [["../components/InspectorSections.tsx", /\{f\.wrap && /], ["../components/CoinPaperRuns.tsx", /\{t\.line\}/]]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(src, pat, file);
    for (const line of src.split("\n").filter((l) => /\.wrap\b/.test(l))) assert.doesNotMatch(line, /Math\.|\.sort\(|\.filter\(|\.reduce\(|\.toFixed\(|\+ *"|`/, line);
    assert.doesNotMatch(src, /· vol |in the clear|Time stop −/, "the copy lives in lab-api");
  }
});
