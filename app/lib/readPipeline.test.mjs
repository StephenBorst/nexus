// The read registry: registrations, the two hand-set switches, and the plain numbers served beside them.
// Run: node --test app/lib/readPipeline.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { REGISTERED_READS, READ_STATUSES, registrationFor, registeredMs, readStats } from "./readPipeline.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("registrations: future-dated when written, one per axis, each with a doc that names its date", () => {
  const seen = new Set();
  for (const r of REGISTERED_READS) {
    assert.ok(!seen.has(r.axis), `${r.axis} registered twice`); seen.add(r.axis);
    assert.ok(Number.isFinite(registeredMs(r)));
    assert.ok(["LONG", "SHORT", "BOTH"].includes(r.side));
    const doc = readFileSync(join(ROOT, r.doc), "utf8");
    assert.ok(doc.includes(r.registeredAt), `${r.doc} must name ${r.registeredAt}`);
    assert.ok(doc.includes(r.axis));
  }
  assert.equal(registrationFor("rsi_reset_deep").registeredAt, "2026-10-17T00:00:00Z");
  assert.equal(registrationFor("nope"), null);
});

test("every read carries a status and a live switch, both plain values", () => {
  assert.deepEqual([...READ_STATUSES], ["running", "stopped"]);
  for (const r of REGISTERED_READS) {
    assert.ok(READ_STATUSES.includes(r.status), r.axis);
    assert.equal(typeof r.live, "boolean", r.axis);
    for (const k of ["stage", "failing", "gates", "next"]) assert.equal(k in r, false, `${r.axis}: no ${k}`);
  }
});

test("readStats: the served numbers as they are, no bar, no stage; a missing number is null, never 0", () => {
  const oos = { r: { samples: 40, meanR: -0.05, hitRate: 38 }, random: { pooled: { pctBeaten: 12 }, bySide: { LONG: { pctBeaten: 71 } } }, exitGraded: { samples: 33, netBps: -4 } };
  const both = readStats({ side: "BOTH" }, oos, { r: { samples: 9, meanR: 0.2 }, random: { pooled: { pctBeaten: 60 } } });
  assert.deepEqual(both, { events: 40, meanR: -0.05, hitRate: 38, beatsRandomPct: 12, holdoutEvents: 9, holdoutMeanR: 0.2, holdoutBeatsRandomPct: 60, exitTrades: 33, exitNetBps: -4, bets: null });
  assert.equal(readStats({ side: "LONG" }, oos, null).beatsRandomPct, 71, "a one-sided read reads its own side");
  const none = readStats({ side: "BOTH" }, null, null);
  assert.deepEqual([none.events, none.hitRate, none.beatsRandomPct, none.exitNetBps], [0, null, null, null]);
});
