// btc_lead_lag_short: signed by borst in session 2026-12-06, registered, counting from 2026-12-07T00:00Z
// (docs/research/btc-lead-lag-short-prereg.md). The page is pinned above Results; the body is btc_lead_lag's own event
// filtered to SHORT through ONE shared run with the parent, and the parent's events don't move by one.
// Run: node --test workers/nexus-lab-api/btcLeadLagShort.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { EXPLORER_GENS, btcLeadLagEvents, btcLeadLagShortEvents } from "./explorerReads.mjs";
import { fingerprintTapes, readFingerprint } from "./readFingerprint.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "../../app/lib/housePaper.mjs";
import { OVERLAP_PAIRS } from "./axisbt.mjs";

const DOC = "docs/research/btc-lead-lag-short-prereg.md";
const page = readFileSync(new URL(`../../${DOC}`, import.meta.url), "utf8");

test("the page is signed and pinned above Results; the read counts from 2026-12-07T00:00Z", () => {
  const above = page.slice(0, page.indexOf("## Results"));
  assert.equal(createHash("sha256").update(above).digest("hex"), "bfec31117d79ec72526d7e8cd66b90fb5e8377f973af24d98f8f832ca300581f", `${DOC} changed above Results`);
  assert.match(page, /^# btc_lead_lag_short · one-sided read\n\n\*\*SIGNED · registered\.\*\*/);
  assert.match(page, /## Sign-off\n\nSigned: borst, in session, Dec 6, 2026/);
  const reg = REGISTERED_READS.find((r) => r.axis === "btc_lead_lag_short");
  assert.deepEqual({ ...reg }, { axis: "btc_lead_lag_short", side: "SHORT", registeredAt: "2026-12-07T00:00:00Z", doc: DOC, holdout: true, gradedExit: true, paperWallet: null, status: "running", live: false });
});

test("its events are exactly the parent's SHORT events, through the parent's shared run", () => {
  const gen = EXPLORER_GENS.btc_lead_lag_short;
  assert.equal(gen.source, btcLeadLagShortEvents, "the registry runs the exported rule");
  assert.equal(EXPLORER_GENS.btc_lead_lag.source, btcLeadLagEvents, "the parent's registry runs its own exported rule");
  let shorts = 0;
  for (const { cs, ctx } of fingerprintTapes()) {
    const parent = btcLeadLagEvents(cs, null, ctx);
    const short = gen(cs, null, ctx);
    assert.deepEqual(short, parent.filter((e) => e.side === "SHORT"), `${cs.coin}: the parent's shorts, nothing else`);
    assert.deepEqual(EXPLORER_GENS.btc_lead_lag(cs, null, ctx), parent, `${cs.coin}: the parent's events are unchanged`);
    assert.ok(short.every((e) => e.side === "SHORT"));
    shorts += short.length;
  }
  assert.ok(shorts > 0, "the tapes do fire it");
});

test("frozen: the parent's fingerprint is unchanged, the new read's is recorded", () => {
  assert.deepEqual(readFingerprint("btc_lead_lag"), { events: READ_FINGERPRINTS.btc_lead_lag.events, sha256: READ_FINGERPRINTS.btc_lead_lag.sha256 });
  assert.deepEqual(readFingerprint("btc_lead_lag_short"), { events: 171, sha256: "e95e04c7a9c9c550fc875f5524b7b4d2c798b8773e4348e9a87ab518bcfe015f" });
});

test("the shared run is keyed by the BTC series too: another BTC tape is never handed a cached run", () => {
  const [{ cs, ctx }] = fingerprintTapes();
  const flatBtc = new Map([...ctx.btcCandles].map(([h, c]) => [h, { ...c, o: 100, h: 100, l: 100, c: 100 }]));
  const first = EXPLORER_GENS.btc_lead_lag_short(cs, null, ctx);
  assert.ok(first.length > 0);
  assert.deepEqual(EXPLORER_GENS.btc_lead_lag_short(cs, null, { btcCandles: flatBtc }), [], "a flat BTC has no impulse");
  assert.deepEqual(EXPLORER_GENS.btc_lead_lag_short(cs, null, ctx), first);
});

test("one bet with its parent; the house run is wired by its signed judgment page (PR #566, signed 2026-12-07)", () => {
  assert.ok(OVERLAP_PAIRS.some(([a, b]) => a === "btc_lead_lag" && b === "btc_lead_lag_short"));
  assert.equal("btc_lead_lag_short" in HOUSE_PAPER_IDS, true);
  assert.equal(HOUSE_PAPER_SKIP.btc_lead_lag_short, undefined, "the signed page's PR removes the skip");
});
