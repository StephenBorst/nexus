// The wide stop's paper runs (exit-wide-stop-prereg.md Part 2, signed by borst 2026-12-11): ids, configs, guards and tape
// coverage. No network.
// Run: node --test workers/nexus-lab-api/housePaperWide.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS, HOUSE_PAPER_WIDE_TAG, housePaperWideConfig, readPaperConfig, isHousePaper,
  isHousePaperWide, housePaperPlan,
} from "../../app/lib/housePaper.mjs";
import { WIDE_STOP_READS, WIDE_STOP_DOC } from "../../app/lib/wideStop.mjs";
import { gradedExitRefusal, gradedContractOf } from "../../app/lib/gradedExit.mjs";
import { R_CONTRACT_WIDE } from "../../app/lib/rContract.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { registeredReadRefusal } from "./registeredReadLive.mjs";
import { proofPaperWallets } from "./paperTape.mjs";

const page = readFileSync(new URL(`../../${WIDE_STOP_DOC}`, import.meta.url), "utf8");

test("27 runs, one per read the page names, each id = sha256 of the tag + read, as the page's table lists it", () => {
  assert.deepEqual(Object.keys(HOUSE_PAPER_WIDE_IDS), [...WIDE_STOP_READS]);
  for (const [read, id] of Object.entries(HOUSE_PAPER_WIDE_IDS)) {
    assert.equal(id, "0x" + createHash("sha256").update(HOUSE_PAPER_WIDE_TAG + read).digest("hex").slice(0, 40), read);
    assert.ok(page.includes(`| ${read} | \`${id}\` |`), read);
  }
  // never another run's wallet: not a house-contract id, not a read's own paper wallet
  const others = new Set([...Object.values(HOUSE_PAPER_IDS), ...REGISTERED_READS.map((r) => String(r.paperWallet || "").toLowerCase())]);
  for (const id of Object.values(HOUSE_PAPER_WIDE_IDS)) assert.ok(!others.has(id), id);
});

test("each run trades its read's house config with ONE field changed: the exit contract", () => {
  for (const read of WIDE_STOP_READS) {
    const c = housePaperWideConfig(read), base = readPaperConfig(read);
    assert.equal(c.exitContract, "R_CONTRACT_WIDE");
    assert.equal(gradedContractOf(c), R_CONTRACT_WIDE);
    const diff = Object.keys({ ...c, ...base }).filter((k) => JSON.stringify(c[k]) !== JSON.stringify(base[k]));
    assert.deepEqual(diff, ["exitContract"], read);
    // the page: 11 main coins, fixed $50 margin at 3×, REGISTERED_READ, paper
    assert.equal(c.symbols.length, 11);
    assert.equal(c.capitalPerTrade, 50);
    assert.equal(c.leverage, 3);
    assert.equal(c.signalMode, "REGISTERED_READ");
    assert.equal(c.read, read);
    assert.equal(c.mode, "PAPER");
    // the brain runs it on paper; the graded exit lets it trade only on paper
    assert.equal(registeredReadRefusal(c), null, read);
    assert.equal(gradedExitRefusal(c, true), null);
    assert.ok(gradedExitRefusal(c, false));
    assert.ok(gradedExitRefusal(c, false, { liveLift: true }));
  }
  assert.throws(() => housePaperWideConfig("made_up"));
  // the setup job's plan: create, keep the same config, report (never rewrite) another
  assert.equal(housePaperPlan("level_reclaim", null, { wide: true }).action, "create");
  assert.equal(housePaperPlan("level_reclaim", housePaperWideConfig("level_reclaim"), { wide: true }).action, "keep");
  assert.equal(housePaperPlan("btc_lead_lag", readPaperConfig("btc_lead_lag"), { wide: true }).action, "mismatch");
});

test("read-only by construction: every agent route and exec treat a wide run as a house run", () => {
  for (const id of Object.values(HOUSE_PAPER_WIDE_IDS)) {
    assert.equal(isHousePaper(id), true);
    assert.equal(isHousePaper(id.toUpperCase().replace("0X", "0x")), true);
    assert.equal(isHousePaperWide(id), true);
  }
  for (const id of Object.values(HOUSE_PAPER_IDS)) { assert.equal(isHousePaper(id), true); assert.equal(isHousePaperWide(id), false); }
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /if \(isHousePaper\(address\) && request\.method !== "GET"/);
  const exec = readFileSync(new URL("../nexus-agent-exec/index.js", import.meta.url), "utf8");
  assert.match(exec, /if \(isHousePaper\(address\) && !paper\)/);
});

test("rule 5: every wide run's fills are checked against the public tape", () => {
  const w = new Set(proofPaperWallets({}));
  for (const id of Object.values(HOUSE_PAPER_WIDE_IDS)) assert.ok(w.has(id), id);
});
