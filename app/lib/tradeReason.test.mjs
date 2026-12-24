import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PARKED_REASONS, REASON_FALLBACK, parkReason, restoreReason } from "./tradeReason.mjs";
import { FORCED_CLOSE_REASON } from "./autoPause.mjs";
import { EXIT_WORDS } from "./agentStory.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("parked, then read back: the same row, for every word and every strategy label exec stamps", () => {
  for (const reason of PARKED_REASONS) for (const strategy of ["DAY · CONFLUENCE", "SWING · FUNDING_ONLY · DCA", "DIRECTIVE · LONG", "DAY · CONFLUENCE · adopted", null]) {
    const row = { id: 1, pnl: -2, reason, strategy };
    assert.equal(parkReason(row).reason, REASON_FALLBACK);
    assert.deepEqual(restoreReason(parkReason(row)), row);
  }
});

test("an ordinary stop stays an ordinary stop, and a row that was stored whole is untouched", () => {
  for (const row of [{ reason: "SL", strategy: "DAY · CONFLUENCE" }, { reason: "SL", strategy: null }, { reason: "SL" }, { reason: "NO_STOP", strategy: "DAY · CONFLUENCE" }, { reason: "TP", strategy: "X · NO_STOP" }, null]) {
    assert.equal(restoreReason(row), row);
  }
});

test("no word the agent can book is missing from the list", () => {
  const exec = read("workers/nexus-agent-exec/index.js");
  const booked = [...exec.matchAll(/closePosition\(address, state, \w+, env, "([A-Z_]+)"/g)].map((m) => m[1]);
  assert.ok(booked.length >= 8);
  for (const w of [...booked, FORCED_CLOSE_REASON, ...Object.keys(EXIT_WORDS)]) assert.ok(w === REASON_FALLBACK || PARKED_REASONS.includes(w), w);
});

test("both screens that show live close reasons put the real one back; the hashed ledger serves the stored word", () => {
  assert.match(read("workers/nexus-lab-api/index.js"), /trades = \(await tradesRes\.json\(\)\)\.map\(restoreReason\)/);
  assert.match(read("workers/nexus-lab-api/routes-arena.mjs"), /liveRows = \(await r\.json\(\)\)\.map\(restoreReason\)/);
  assert.doesNotMatch(read("workers/nexus-lab-api/routes-agents.mjs"), /restoreReason/); // its hash covers the row as stored
});
