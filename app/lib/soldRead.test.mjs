// The paid feed's gate (borst 2026-12-23): a registered read is sold only while the registry says `live: true` for it.
// Run: node --test app/lib/soldRead.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { soldReadGate, soldGrade, soldRows, SOLD_READS, SOLD_COINS } from "./soldRead.mjs";
import { HOLDOUT_COINS } from "./recordedUniverse.mjs";

const reg = (over = {}) => ({ axis: "btc_lead_lag", numbers: { events: 150, meanR: 0.45, beatsRandomPct: 96.8 }, ...over });
const board = (r = reg()) => ({ asOf: "2026-12-30T00:00:00Z", pipeline: { reads: [r] } });
const live = () => true;
// The gate itself is tested on a made-up list: the real one is empty (borst 2027-01-01).
const sold = ["btc_lead_lag"];

test("nothing is on sale: btc_lead_lag is off the list, and no switch or record puts a read back on it", () => {
  assert.deepEqual([...SOLD_READS], []);
  for (const axis of ["btc_lead_lag", "level_reclaim", "quiet_reclaim"]) {
    const g = soldReadGate({ axis, scoreboard: board(reg({ axis, live: true })), live });
    assert.deepEqual([g.ok, g.status, g.error], [false, 404, "not_sold"], axis);
  }
});

test("a listed read sells on the 11 main coins, never a holdout coin, and only if it is the one listed", () => {
  assert.deepEqual([...SOLD_COINS], ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "WLD"]);
  for (const c of HOLDOUT_COINS) assert.ok(!SOLD_COINS.includes(c), c);
  assert.equal(soldReadGate({ axis: "level_reclaim", scoreboard: board(), live, sold }).error, "not_sold", "live alone doesn't put a read on sale");
});

test("not switched live = refused, by default and whatever the record or the served row says", () => {
  for (const r of [reg(), reg({ live: true }), reg({ stage: "PAPER", live: true, numbers: { events: 900, meanR: 2, beatsRandomPct: 100 } })]) {
    const g = soldReadGate({ axis: "btc_lead_lag", scoreboard: board(r), sold });
    assert.deepEqual([g.ok, g.status, g.error], [false, 403, "not_live"]);
    assert.match(g.line, /not switched live/);
  }
  for (const v of [1, "true", {}, null, undefined]) assert.equal(soldReadGate({ axis: "btc_lead_lag", scoreboard: board(), live: () => v, sold }).ok, false, "only true opens it");
});

test("an unread board sells nothing, live or not", () => {
  for (const scoreboard of [null, undefined, {}, { pipeline: { reads: [] } }]) assert.equal(soldReadGate({ axis: "btc_lead_lag", scoreboard, live, sold }).status, 503);
});

test("live = sold, with the record from the scoreboard's own row; `cleared` stays for the deployed Bankr handler", () => {
  const g = soldReadGate({ axis: "btc_lead_lag", scoreboard: board(), live, sold });
  assert.equal(g.ok, true);
  const grade = soldGrade("btc_lead_lag", g.reg, "2026-12-30T00:00:00Z");
  assert.deepEqual([grade.live, grade.cleared, grade.events, grade.meanR, grade.beatsRandomPct], [true, true, 150, 0.45, 96.8]);
  assert.equal(grade.proof, "https://trade.nexustradinglabs.com/proof/paper/btc_lead_lag");
});

test("rows: one per sold coin; unread or uncomputed says so, never a side", () => {
  const rows = soldRows({ ETH: { side: "LONG", t: Date.UTC(2026, 11, 30, 5), reason: "btc_lead_lag · x" }, SOL: { side: null, t: null, reason: "no event" } }, ["XRP"]);
  assert.equal(rows.length, SOLD_COINS.length);
  assert.deepEqual(rows.find((r) => r.symbol === "ETH"), { symbol: "ETH", side: "LONG", event_at: "2026-12-30T05:00:00.000Z", reason: "btc_lead_lag · x" });
  assert.equal(rows.find((r) => r.symbol === "SOL").side, null);
  assert.deepEqual(rows.find((r) => r.symbol === "XRP"), { symbol: "XRP", side: null, event_at: null, reason: "history read failed" });
  assert.equal(rows.find((r) => r.symbol === "BTC").reason, "not computed");
});
