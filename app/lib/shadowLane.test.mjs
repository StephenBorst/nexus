// The "In shadow" lane + the autopsy page (shadowLane.mjs, A4; rules docs/research/autopsy-rules.md §4–§5).
// Run: node --test app/lib/shadowLane.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  shadowLane, laneRow, groupCells, autopsyView, laneStrings, autopsyStrings, autopsyHref,
  LANE_EMPTY, LANE_UNREAD, LANE_LOADING, SHADOW_LINE,
} from "./shadowLane.mjs";
import { autopsy } from "./autopsy.mjs";
import { countCandidate, shadowBlock } from "../../workers/nexus-lab-api/shadowCount.mjs";

const H = 3600000, DAY = 86400000;
const START = Date.UTC(2026, 11, 13);
const cand = (over = {}) => ({
  id: "made_up_read:side:long", parent: "made_up_read", parentName: "Made Up Read", split: "side", keep: "long",
  name: "Made Up Read, only longs", startsAt: new Date(START).toISOString(),
  closesBy: new Date(START + 120 * DAY).toISOString(), keptEventsMax: 60, ...over,
});
function pools() {
  const hs = [], L = [], S = [];
  for (let h = Date.UTC(2026, 11, 1) / H; h < Date.UTC(2027, 4, 1) / H; h++) { hs.push(h); L.push(-0.1); S.push(0.1); }
  return new Map([["ETH", { LONG: { hs, rs: L }, SHORT: { hs: [...hs], rs: S } }]]);
}
const ev = (t, side = "LONG", r = 0.5) => ({ t, coin: "ETH", side, r });
const counted = (over = {}, events = [ev(START + H), ev(START + 2 * H, "SHORT", -1)], now = START + 30 * DAY) =>
  countCandidate(cand(over), events, () => null, pools(), { now });

// Synthetic 30-trade FAIL with a with/against-trend gap, never a real run (as autopsy.test.mjs).
function made() {
  const T0 = Date.UTC(2026, 10, 1);
  const trades = [], ctx = new Map();
  for (let i = 0; i < 30; i++) {
    const w = i % 2 === 0, net = w ? 120 : -150, o = T0 + i * DAY + 9 * H;
    const t = { n: i + 1, symbol: "PERP_ETH_USDC", side: "LONG", reason: w ? "TP" : "SL", openedAt: new Date(o).toISOString(),
      closedAt: new Date(o + 10 * H).toISOString(), moveBps: net + 5, feesBps: 5, fundingBps: 0, netBps: net, exactNetBps: net, r: net / 250 };
    trades.push(t);
    ctx.set(t.n, { trend: w ? "UP" : "DOWN", volPct: null, fundingRate: null, maeR: 0.3, mfeR: w ? 1.5 : 0.6 });
  }
  const j = { axis: "made_up_read", verdict: "FAIL", trades, meanNetBps: trades.reduce((a, t) => a + t.netBps, 0) / trades.length };
  return autopsy(j, (t) => ctx.get(t.n), { name: "Made Up Read", recordedAt: Date.UTC(2026, 11, 10, 15, 30) });
}

// The words rule: plain English only. No ids, no snake_case, no empty values, no verdict words.
const BANNED = /\b(undefined|null|NaN|Infinity|proven|provably|edge|guaranteed|winner|works|profitable|better|worse)\b/i;
function plain(strings, where) {
  for (const s of strings) {
    assert.equal(typeof s, "string", `${where}: a non-string reached the page: ${s}`);
    assert.ok(s.trim().length, `${where}: an empty string`);
    assert.ok(!/[a-z0-9]_[a-z0-9]/i.test(s), `${where}: snake_case in "${s}"`);
    assert.ok(!BANNED.test(s), `${where}: banned word in "${s}"`);
  }
}

test("loading, unread and empty each say something: never a silent empty box", () => {
  assert.equal(shadowLane(null).state, "loading");
  assert.equal(shadowLane(null).message, LANE_LOADING);
  for (const sc of [{ axes: [], failed: true }, { axes: [] }, { axes: [], shadow: { error: "candidates_unread", candidates: null } }, { axes: [], shadow: { candidates: "x" } }]) {
    const l = shadowLane(sc);
    assert.equal(l.state, "unread");
    assert.equal(l.message, LANE_UNREAD);
    plain(laneStrings(l), "unread");
  }
  const e = shadowLane({ axes: [], shadow: { candidates: [] } });
  assert.equal(e.state, "empty");
  assert.equal(e.message, LANE_EMPTY);
  for (const l of [shadowLane(null), e]) { assert.equal(l.line, SHADOW_LINE); plain(laneStrings(l), l.state); }
});

test("the lane carries the exact shadow line, word for word", () => {
  assert.equal(SHADOW_LINE, "Counted forward only. Not live, not traded.");
  const l = shadowLane({ axes: [], shadow: { candidates: [counted()] } });
  assert.equal(l.line, SHADOW_LINE);
  assert.equal(l.rows[0].line, SHADOW_LINE);
});

test("a counting row: plain name, its source autopsy, the start date, kept and left out side by side", () => {
  const sc = { axes: [], shadow: shadowBlock({ candidates: [cand()], finals: new Map() }, { mainSets: [], pools: pools(), now: START + 30 * DAY }) };
  // shadowBlock needs the parent on the scoreboard; a made-up parent isn't, so feed the counted row directly too
  assert.equal(sc.shadow.candidates[0].error, "parent_not_on_scoreboard");
  const r = laneRow(counted());
  assert.equal(r.name, "Made Up Read, only longs");
  assert.equal(r.from, "Found in the autopsy of Made Up Read");
  assert.equal(r.autopsyHref, "/proof/paper/made_up_read/autopsy");
  assert.equal(r.started, "Counted from Dec 13");
  assert.equal(r.status, "Counting");
  assert.equal(r.check, "Side");
  assert.equal(r.kept.title, "Longs");
  assert.equal(r.removed.title, "Shorts");
  assert.deepEqual([r.kept.events, r.kept.avgR, r.kept.bets, r.kept.beat], ["1", "+0.50R", "1", "Too few"]); // under 30 separate bets: never a %
  assert.deepEqual([r.removed.events, r.removed.avgR], ["1", "−1.00R"]);
  plain(laneStrings({ rows: [r] }), "counting row");
});

test("a waiting row says when it starts and shows dashes, never 0R or NaN", () => {
  const r = laneRow(counted({}, [ev(START + H)], START - H));
  assert.equal(r.state, "waiting");
  assert.equal(r.started, "Counts from Dec 13");
  assert.equal(r.status, "Starts soon");
  assert.deepEqual([r.kept.events, r.kept.avgR, r.kept.beat], ["0", "—", "—"]);
  plain(laneStrings({ rows: [r] }), "waiting row");
});

test("events still inside their 168h are named; a group too small beside random says so", () => {
  const now = START + 2 * DAY;
  const c = countCandidate(cand(), [ev(START + H, "LONG", null)], () => null, pools(), { now });
  const g = groupCells(c.kept);
  assert.equal(g.events, "1");
  assert.equal(g.avgR, "—");
  assert.equal(g.note, "1 event still open");
  const cell = (o) => { const x = groupCells({ events: 40, settled: 40, pending: 0, avgR: 0.2, beatPct: 97, ...o }); return [x.bets, x.beat]; };
  assert.deepEqual(cell({ bets: { days: 29, pct: null } }), ["29", "Too few"]);
  assert.deepEqual(cell({ bets: { days: 30, pct: 61.4 } }), ["30", "61%"]);
  assert.deepEqual(cell({}), ["—", "—"], "a record frozen before separate bets never prints its old share");
  assert.deepEqual(groupCells(undefined), { events: "unread", avgR: "—", bets: "—", beat: "—", note: null });
});

test("error rows (frozen record unread, parent off the board, bad entry) each say what happened", () => {
  for (const error of ["final_unread", "parent_not_on_scoreboard", "bad_candidate"]) {
    const r = laneRow({ id: "made_up_read:side:long", parent: "made_up_read", name: "Made Up Read, only longs", error });
    assert.equal(r.state, "unread");
    assert.equal(r.status, "Unread");
    assert.ok(r.message.length > 10);
    plain(laneStrings({ rows: [r] }), error);
  }
  // a name that is an id is never printed
  const r = laneRow({ id: "x", name: "made_up_read", error: "bad_candidate" });
  assert.equal(r.name, "A shadow pattern");
});

test("autopsy page: loading, missing, bad name and unread all say so", () => {
  assert.equal(autopsyView(null).state, "loading");
  const miss = autopsyView({ status: 404, body: { error: "no_autopsy" } });
  assert.equal(miss.state, "missing");
  assert.match(miss.message, /No autopsy was written for this one/);
  assert.equal(autopsyView({ status: 400, body: { error: "bad_read" } }).state, "missing");
  for (const reply of [{ status: 503, body: { error: "store_unread" } }, { status: null, body: null }, { status: 200, body: {} }, { status: 404, body: null }]) {
    const v = autopsyView(reply);
    assert.equal(v.state, "unread");
    assert.match(v.message, /couldn’t be read/);
  }
  for (const v of [autopsyView(null), miss]) plain(autopsyStrings(v), v.state);
});

test("autopsy page from a real autopsy record: plain sections, the checks as cards, the candidate named", () => {
  const a = made();
  const v = autopsyView({ status: 200, body: { autopsy: { ...a, sha256: "a".repeat(64) } } });
  assert.equal(v.state, "ok");
  assert.equal(v.name, "Made Up Read");
  assert.equal(v.kicker, "30 paper trades · failed · recorded Dec 10");
  assert.equal(v.checks.length, 5);
  const trend = v.checks.find((c) => c.title === "BTC's 4h trend");
  assert.ok(trend.moved, "the with/against gap moved to shadow");
  assert.deepEqual(trend.groups.map((g) => [g.label, g.trades, g.avg]), [["With it", "15 trades", "+120 bps"], ["Against it", "15 trades", "−150 bps"]]);
  assert.equal(v.candidates[0].name, "Made Up Read, only with BTC's 4h trend");
  assert.equal(v.candidates[0].started, "Counted from Dec 11");
  assert.equal(v.line, SHADOW_LINE);
  assert.equal(v.sha, "aaaaaaaa…aaaaaa");
  plain(autopsyStrings(v), "autopsy page");
});

test("a check with no trades on one side reads as too few to reshuffle, never a blank", () => {
  const v = autopsyView({ status: 200, body: { autopsy: { name: "Made Up Read", trades: 30, verdict: "PASS", splits: [{ title: "Side", groups: [{ label: "longs", trades: 30, avgNetBps: 12 }, { label: "shorts", trades: 0, avgNetBps: null }], unread: 0, shuffleSharePct: null }], candidates: [] } } });
  assert.equal(v.checks[0].shuffleLine, "Too few trades on one side to reshuffle.");
  assert.equal(v.checks[0].groups[1].avg, "—");
  assert.equal(v.candidatesLine, "No check met the bar for a shadow test.");
  plain(autopsyStrings(v), "one-sided");
});

test("the autopsy path sits under the read's paper page, and both are routed", () => {
  assert.equal(autopsyHref("level_reclaim"), "/proof/paper/level_reclaim/autopsy");
  const main = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");
  assert.match(main, /path: 'paper\/:axis\/autopsy'/);
  const lane = readFileSync(new URL("../pages/proof/ShadowLane.tsx", import.meta.url), "utf8");
  assert.match(lane, /shadowLane\(/);
  const proof = readFileSync(new URL("../pages/proof/index.tsx", import.meta.url), "utf8");
  assert.match(proof, /<ShadowLane /);
  const run = readFileSync(new URL("../pages/proof/PaperRun.tsx", import.meta.url), "utf8");
  assert.match(run, /autopsyHref\(/);
});

test("the pages render only the shaped strings: no Math, no toFixed in the components", () => {
  for (const f of ["../pages/proof/ShadowLane.tsx", "../pages/proof/Autopsy.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(!/Math\.|toFixed\(/.test(src), `${f} formats nothing itself`);
  }
});

test("with 30 separate bets the share of random tries beaten prints as a percent", () => {
  const evs = Array.from({ length: 30 }, (_, i) => ev(START + i * DAY, "LONG", 0.5));
  const r = laneRow(counted({}, evs, START + 60 * DAY));
  assert.deepEqual([r.kept.events, r.kept.bets], ["30", "30"]);
  assert.match(r.kept.beat, /^\d{1,3}%$/);
});
