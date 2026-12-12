// The wide stop's paper runs (exit-wide-stop-prereg.md Part 2, signed by borst 2026-12-11): ids, configs, guards, tape
// coverage and the judge under its own keys. Fake KV only, no network.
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
import { WIDE_JUDGMENTS, PAPER_JUDGMENTS, judgmentsFor } from "../../app/lib/paperJudge.mjs";
import { registeredReadRefusal } from "./registeredReadLive.mjs";
import { proofPaperWallets } from "./paperTape.mjs";
import { runPaperJudge, handlePaperJudgeWide, PJUDGE_WIDE_KEY, FUNDWAIT_WIDE_KEY, PJUDGE_KEY } from "./paperJudge.mjs";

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

test("the judge's entries: the house runs' rules, the page's signing day, the wide contract, never a read's judged run", () => {
  assert.deepEqual(Object.keys(WIDE_JUDGMENTS), [...WIDE_STOP_READS]);
  const house = PAPER_JUDGMENTS.rsi_reset_deep;
  for (const [read, j] of Object.entries(WIDE_JUDGMENTS)) {
    assert.equal(j.wallet, HOUSE_PAPER_WIDE_IDS[read]);
    assert.equal(j.doc, WIDE_STOP_DOC);
    assert.equal(j.signedAt, "2026-12-11T00:00:00Z");
    assert.equal(j.signature, "signed");
    assert.equal(j.contract, "R_CONTRACT_WIDE");
    for (const k of ["trades", "feeBps", "tapeTolBps", "parityEarlyMs", "paritySettleMs", "passAboveBps"]) assert.equal(j[k], house[k], `${read} ${k}`);
  }
  const wide = new Set(Object.values(HOUSE_PAPER_WIDE_IDS));
  for (const j of Object.values(judgmentsFor({}))) assert.ok(!wide.has(String(j.wallet).toLowerCase()), j.wallet);
  // their keys never fall under the house verdicts' prefixes
  assert.ok(!PJUDGE_WIDE_KEY("x").startsWith("pjudge:"));
  assert.ok(!FUNDWAIT_WIDE_KEY("x").startsWith("pfundwait:"));
});

function fakeKV(init = {}) {
  const m = new Map(Object.entries(init));
  const puts = [];
  return { m, puts, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { puts.push(k); m.set(k, v); },
    list: async ({ prefix = "" } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) };
}

test("rule 3 + 7: a reset after signing records RESET once, under pjudgewide:<read>, never pjudge:<read>", async () => {
  const id = HOUSE_PAPER_WIDE_IDS.level_reclaim;
  const agent = fakeKV({ [`agent:state:${id}`]: JSON.stringify({ started_at: Date.UTC(2026, 11, 12), paper_reset_at: "2026-12-12T06:00:00Z", paper_trades: [] }) });
  const lab = fakeKV();
  const env = { NEXUS_AGENT: agent, LAB_STORE: lab };
  const now = Date.UTC(2026, 11, 13);
  const out = await runPaperJudge(env, { wide: true, nowMs: () => now, eventsFor: async () => [] });
  assert.equal(out.level_reclaim.verdict, "RESET");
  const rec = JSON.parse(lab.m.get(PJUDGE_WIDE_KEY("level_reclaim")));
  assert.equal(rec.verdict, "RESET");
  assert.equal(rec.contract, "R_CONTRACT_WIDE");
  assert.equal(rec.wallet, id);
  assert.ok(lab.puts.every((k) => k.startsWith("pjudgewide:")), lab.puts.join());
  assert.equal(lab.m.has(PJUDGE_KEY("level_reclaim")), false);
  // the other 26 have no state yet: nothing recorded
  assert.equal(lab.puts.length, 1);
  // a second run never rewrites it
  await runPaperJudge(env, { wide: true, nowMs: () => now + 3600000, eventsFor: async () => [] });
  assert.equal(lab.puts.length, 1);
  // served on its own route; an unknown read is a 404
  const res = await handlePaperJudgeWide(["signals", "paper-judge-wide", "level_reclaim"], new Request("https://x/"), env, { nowMs: now });
  const body = await res.json();
  assert.equal(body.recorded, true);
  assert.equal(body.verdict, "RESET");
  assert.equal(body.contract, "R_CONTRACT_WIDE");
  assert.equal((await handlePaperJudgeWide(["signals", "paper-judge-wide", "made_up"], new Request("https://x/"), env)).status, 404);
  assert.equal(await handlePaperJudgeWide(["signals", "paper-judge", "level_reclaim"], new Request("https://x/"), env), null);
});

test("the house judge is unchanged by the wide one: it reads the claims and writes pjudge: only", async () => {
  const lab = fakeKV({ "pipeline:paperwallets:v1": "{}" });
  const env = { NEXUS_AGENT: fakeKV(), LAB_STORE: lab };
  const out = await runPaperJudge(env, { nowMs: () => Date.UTC(2026, 11, 13), eventsFor: async () => [] });
  for (const read of Object.keys(out)) assert.ok(!(read in WIDE_JUDGMENTS) || PAPER_JUDGMENTS[read], read);
  assert.ok(lab.puts.every((k) => !k.startsWith("pjudgewide:")));
});

test("the hourly job runs the wide judge after the house one, and the route is served", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /runPaperJudge\(env\); console\.log\(`\[judge\][\s\S]{0,400}runPaperJudge\(env, \{ wide: true \}\)/);
  assert.match(src, /handlePaperJudgeWide\(parts, request, env\)/);
});
