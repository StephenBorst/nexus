// Run: node --test app/lib/labStats.test.mjs
// The Lab header's side of POST /lab/:address/stats: what it shows for each answer the worker can give, the one narrow
// signature, and that index.tsx works out none of the three numbers itself. Real secp256k1 signatures against the worker
// are in workers/nexus-lab-api/labStats.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  labStatsMessage, verifyLabStats, computeLabStats, parseLabStats, labHeaderNumbers, mapLabStatsResponse, labStatsNote,
  signLabStats, LAB_REGISTER_KEY_URL, LAB_STATS_MAX_AGE_MS, LAB_STATS_REUSE_MS, LAB_STATS_LIMIT, LAB_STATS_PATH,
} from "./labStats.mjs";

const T0 = 1_790_000_000_000;
const A = "0x" + "a".repeat(40);

// ── what the header shows ───────────────────────────────────────────────────────────────────────
test("the header renders the returned values: finished, win rate, locked in", () => {
  const nums = labHeaderNumbers({ finished: 136, winRate: 41.5, totalPnl: -812.25 });
  assert.deepEqual(nums, { finished: 136, winRate: 41.5, lockedIn: -812.25 });
});

test("no finished trades: FINISHED TRADES reads 0, WIN RATE and LOCKED IN are dashes (as before)", () => {
  assert.deepEqual(labHeaderNumbers({ finished: 0, winRate: 0, totalPnl: 0 }), { finished: 0, winRate: null, lockedIn: null });
});

test("no worker answer: three dashes, no fallback number", () => {
  assert.deepEqual(labHeaderNumbers(null), { finished: null, winRate: null, lockedIn: null });
});

test("409 key_required: dashes plus a prompt that says why; with no registration page to send them to, no link", () => {
  const m = mapLabStatsResponse(409, { error: "key_required" });
  assert.deepEqual(m, { state: "key_required" });
  assert.deepEqual(labHeaderNumbers(null), { finished: null, winRate: null, lockedIn: null });
  const note = labStatsNote(m.state);
  assert.match(note.text, /trading key/);
  assert.equal(note.action, null);
  assert.equal(note.href, null, "no dead link");
  assert.equal(LAB_REGISTER_KEY_URL, null, "set once the v2 registration page is live: /register-orderly-key serves the v1 flow until AUTH_V1_REGISTER_OFF flips, and the v1 flow writes user:{addr}, not v2key:{addr}");
  // once it is set, the prompt links to it
  assert.equal(labStatsNote("key_required", "https://example.test/register").href, "https://example.test/register");
  assert.equal(labStatsNote("key_expired", "https://example.test/register").href, "https://example.test/register");
});

test("each answer maps to one state; only the prompt for a missing signature has a button", () => {
  assert.deepEqual(mapLabStatsResponse(200, { ok: true, finished: 3, winRate: 66.6, totalPnl: 8 }), { state: "ok", stats: { finished: 3, winRate: 66.6, totalPnl: 8 } });
  assert.deepEqual(mapLabStatsResponse(401, { error: "sign_to_read_stats" }), { state: "needs_sign", clearSig: true });
  assert.deepEqual(mapLabStatsResponse(409, { error: "key_expired" }), { state: "key_expired" });
  assert.deepEqual(mapLabStatsResponse(400, { error: "evm_only" }), { state: "none" });
  for (const [s, b] of [[502, { ok: false, error: "orderly_error" }], [500, null], [409, { error: "something_else" }], [200, { ok: true, finished: "3" }], [200, null]]) {
    assert.equal(mapLabStatsResponse(s, b).state, "unavailable", `${s}`);
  }
  assert.equal(labStatsNote("needs_sign").action, "sign");
  for (const s of ["ok", "idle", "loading", "none"]) assert.equal(labStatsNote(s), null, s);
  assert.equal(labStatsNote("unavailable").action, null);
});

test("parseLabStats refuses a body that isn't exactly the three numbers", () => {
  assert.equal(parseLabStats({ ok: false, finished: 1, winRate: 1, totalPnl: 1 }), null);
  assert.equal(parseLabStats({ ok: true, finished: 1.5, winRate: 1, totalPnl: 1 }), null);
  assert.equal(parseLabStats({ ok: true, finished: -1, winRate: 1, totalPnl: 1 }), null);
  assert.equal(parseLabStats({ ok: true, finished: 1, winRate: null, totalPnl: 1 }), null);
  assert.deepEqual(parseLabStats({ ok: true, finished: 1, winRate: 100, totalPnl: -2, fetchedAt: 5 }), { finished: 1, winRate: 100, totalPnl: -2 });
});

// ── the math: the same answer the browser used to give ─────────────────────────────────────────
// The two memos index.tsx used to hold, verbatim (a ProcessedTrade's pnl = parseFloat(String(realized_pnl ?? 0))).
const browserStats = (rows) => {
  const pt = rows.filter((o) => o.position_status === "closed").map((o) => ({ pnl: parseFloat(String(o.realized_pnl ?? 0)) }));
  const totalPnl = pt.reduce((s, t) => s + t.pnl, 0);
  const w = pt.filter((t) => t.pnl > 0).length;
  return { finished: pt.length, winRate: pt.length ? (w / pt.length) * 100 : 0, totalPnl };
};

test("computeLabStats matches what the browser computed, on mixed rows", () => {
  const rows = [
    { position_status: "closed", realized_pnl: 12.5 },
    { position_status: "closed", realized_pnl: "-3.25" },
    { position_status: "closed", realized_pnl: 0 },
    { position_status: "closed" },
    { position_status: "closed", realized_pnl: "0.1" },
    { position_status: "open", realized_pnl: 500 },
    { position_status: "partially_closed", realized_pnl: 7 },
    null,
  ];
  assert.deepEqual(computeLabStats(rows), browserStats(rows.filter(Boolean)));
  assert.equal(computeLabStats(rows).finished, 5);
  for (const empty of [[], null, undefined, "x", {}]) assert.deepEqual(computeLabStats(empty), { finished: 0, winRate: 0, totalPnl: 0 });
  const wins = [{ position_status: "closed", realized_pnl: 1 }, { position_status: "closed", realized_pnl: 2 }];
  assert.deepEqual(computeLabStats(wins), browserStats(wins));
  assert.equal(computeLabStats(wins).winRate, 100);
});

test("the one deliberate difference: a pnl that isn't a number is 0 (the browser showed NaN, which JSON can't carry)", () => {
  assert.equal(computeLabStats([{ position_status: "closed", realized_pnl: "abc" }, { position_status: "closed", realized_pnl: 2 }]).totalPnl, 2);
  assert.ok(Number.isNaN(browserStats([{ position_status: "closed", realized_pnl: "abc" }]).totalPnl));
});

test("same endpoint and limit as the page's own read", () => {
  assert.equal(LAB_STATS_LIMIT, 500);
  assert.equal(LAB_STATS_PATH, "/v1/position_history?limit=500");
  assert.match(readFileSync(new URL("../pages/lab/index.tsx", import.meta.url), "utf8"), /usePrivateQuery\("\/v1\/position_history\?limit=500"\)/);
});

// ── the signature ───────────────────────────────────────────────────────────────────────────────
test("the message names the read and the wallet, and says it is read only", () => {
  const m = labStatsMessage("0x" + "A".repeat(40), T0);
  assert.match(m, /^Nexus Lab: read my stats for 0xa{40}\n/);
  assert.match(m, /win rate and total P&L/);
  assert.match(m, new RegExp(`Timestamp: ${T0}\\n`));
  assert.match(m, /Read only\. No funds move\. No trades\. Valid 24 hours\.$/);
  assert.match(m, /^[\x00-\x7F]*$/, "ASCII only");
});

test("verifyLabStats: owner ok; another signer, expired, future, malformed, non-EVM refused", () => {
  const recoverAs = (who) => (message) => (message === labStatsMessage(A, T0) ? who : "0x" + "f".repeat(40));
  assert.deepEqual(verifyLabStats({ address: A, auth: { ts: T0, sig: "0xab" }, now: T0, recoverEvm: recoverAs(A) }), { ok: true, signer: A });
  assert.equal(verifyLabStats({ address: A, auth: { ts: T0, sig: "0xab" }, now: T0, recoverEvm: recoverAs("0x" + "b".repeat(40)) }).reason, "wrong_signer");
  assert.equal(verifyLabStats({ address: A, auth: { ts: T0, sig: "0xab" }, now: T0, recoverEvm: () => { throw new Error("x"); } }).reason, "wrong_signer");
  assert.equal(verifyLabStats({ address: A, auth: { ts: T0, sig: "0xab" }, now: T0 + LAB_STATS_MAX_AGE_MS + 1, recoverEvm: recoverAs(A) }).reason, "expired");
  assert.equal(verifyLabStats({ address: A, auth: { ts: T0, sig: "0xab" }, now: T0 - 10 * 60_000, recoverEvm: recoverAs(A) }).reason, "future");
  assert.equal(verifyLabStats({ address: A, auth: { ts: T0, sig: "zz" }, now: T0, recoverEvm: recoverAs(A) }).reason, "malformed");
  assert.equal(verifyLabStats({ address: A, auth: null, now: T0, recoverEvm: recoverAs(A) }).reason, "missing");
  assert.equal(verifyLabStats({ address: "4T2xEqLuNZHmSEyAyeqauj8wFnDhto42z8TrQiq27BFm", auth: { ts: T0, sig: "0xab" }, now: T0, recoverEvm: recoverAs(A) }).reason, "evm_only");
});

test("signLabStats: personal_sign over the hex of the message, with the wallet's own account", async () => {
  const calls = [];
  const provider = { async request({ method, params }) { calls.push({ method, params }); return method === "eth_accounts" ? [A.toUpperCase().replace("0X", "0x")] : "0x" + "ab".repeat(65); } };
  const out = await signLabStats(A, { provider, address: null }, { now: T0 });
  assert.deepEqual(out, { ts: T0, sig: "0x" + "ab".repeat(65) });
  const sign = calls.find((c) => c.method === "personal_sign");
  const hex = sign.params[0];
  assert.equal(new TextDecoder().decode(Uint8Array.from(hex.slice(2).match(/../g), (h) => parseInt(h, 16))), labStatsMessage(A, T0));
  await assert.rejects(signLabStats(A, { provider: { request: async () => [] }, address: null }), /Switch your wallet/);
  await assert.rejects(signLabStats(A, null), /Connect your wallet/);
  await assert.rejects(signLabStats("4T2xEqLuNZHmSEyAyeqauj8wFnDhto42z8TrQiq27BFm", { provider }), /EVM/);
});

test("the browser keeps the signature for the session only, and re-signs an hour early", () => {
  assert.ok(LAB_STATS_REUSE_MS < LAB_STATS_MAX_AGE_MS);
  const hook = readFileSync(new URL("../hooks/useLabStats.ts", import.meta.url), "utf8");
  assert.match(hook, /sessionStorage\.setItem/);
  assert.doesNotMatch(hook, /localStorage/);
  assert.doesNotMatch(hook, /signLabAuth|getLabAuth|labAuth/, "not the Lab signature");
  assert.doesNotMatch(hook, /session:\s*\{|trading session/i, "no trading session from the client");
});

// ── index.tsx does no trade math for the header ─────────────────────────────────────────────────
test("index.tsx: the header row renders the worker's numbers and no memo computes win rate or P&L from trades", () => {
  const src = readFileSync(new URL("../pages/lab/index.tsx", import.meta.url), "utf8");
  assert.match(src, /useLabStats\(rootWalletAddress, processedTrades\.length\)/);
  assert.match(src, /label: "FINISHED TRADES", num: headerNums\.finished/);
  assert.match(src, /label: "WIN RATE", num: headerNums\.winRate/);
  assert.match(src, /label: "LOCKED IN", num: headerNums\.lockedIn/);
  assert.match(src, /<LabStatsNote note=\{statsNote\}/);
  // the two memos are gone: nothing sums or counts wins over processedTrades for the header
  assert.doesNotMatch(src, /processedTrades\.reduce\(/);
  assert.doesNotMatch(src, /processedTrades\.filter\(\(t\) => t\.pnl > 0\)/);
  assert.doesNotMatch(src, /num: processedTrades\.length/);
  // AnalyticsView / NexusBriefing still take winRate + totalPnl as props, now the header's null-ruled values
  assert.match(src, /<AnalyticsView orders=\{processedTrades\} totalPnl=\{headerNums\.lockedIn\} winRate=\{headerNums\.winRate\}/);
  assert.match(src, /<NexusBriefing[\s\S]*winRate=\{headerNums\.winRate\}[\s\S]*totalPnl=\{headerNums\.lockedIn\}/);
  assert.doesNotMatch(src, /labStatsValues\?\.(totalPnl|winRate) \?\? 0/, "no 0 as a stand-in for no answer");
  // the other header stats are as they were
  assert.match(src, /label: "OPEN TRADES", num: openCount/);
  assert.match(src, /label: "STILL RUNNING", num: openCount > 0 \? unrealizedPnl : null/);
  assert.match(src, /label: "CASH AVAILABLE", num: availableBalance != null/);
});

// ── no answer is a dash everywhere, never 0 ─────────────────────────────────────────────────────
test("no worker values: the props AnalyticsView and the Briefing get are null, for every state without stats", () => {
  for (const [status, body] of [[409, { error: "key_required" }], [409, { error: "key_expired" }], [401, {}], [502, { ok: false }], [500, null]]) {
    const m = mapLabStatsResponse(status, body);
    assert.equal(m.stats, undefined, `${status} carries no stats`);
    // the hook holds stats = null in each of these states, whatever the browser's own trade list holds
    const nums = labHeaderNumbers(null);
    assert.equal(nums.winRate, null);
    assert.equal(nums.lockedIn, null);
  }
  // the worker answered, but nothing finished: the same rule
  const none = labHeaderNumbers({ finished: 0, winRate: 0, totalPnl: 0 });
  assert.equal(none.winRate, null);
  assert.equal(none.lockedIn, null);
  // real values pass through untouched, including a real 0% and a real 0 P&L
  assert.deepEqual(labHeaderNumbers({ finished: 2, winRate: 0, totalPnl: 0 }), { finished: 2, winRate: 0, lockedIn: 0 });
  const src = readFileSync(new URL("../pages/lab/index.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\?\? 0;/, "index.tsx: no ?? 0 default left on the stats props");
});

test("AnalyticsView: TOTAL PNL and WIN RATE show a dash when the value is null, so a no-key wallet WITH trades shows a dash, not 0", () => {
  const src = readFileSync(new URL("../pages/lab/AnalyticsView.tsx", import.meta.url), "utf8");
  assert.match(src, /totalPnl: number \| null; winRate: number \| null;/);
  assert.match(src, /\{orders\.length && totalPnl != null \? <CountUp value=\{totalPnl\} format=\{formatPnlCompact\} \/> : "—"\}/);
  assert.match(src, /\{orders\.length && winRate != null \? <CountUp value=\{winRate\}/);
  assert.match(src, /totalPnl == null \|\| !orders\.length \? "#71717a"/);
});

test("Briefing: the record line shows a dash for a null value, the after-loss read and the agent nudge need a real value", () => {
  const src = readFileSync(new URL("../pages/lab/briefing.ts", import.meta.url), "utf8");
  assert.match(src, /winRate: number \| null;/);
  assert.match(src, /totalPnl: number \| null;/);
  assert.match(src, /title: `Your record: \$\{n\} trades · \$\{winRate == null \? "—" : `\$\{winRate\.toFixed\(0\)\}%`\} won · \$\{totalPnl == null \? "—" : money\(totalPnl\)\}`/);
  assert.match(src, /if \(winRate != null && winRate - alWr >= 12\) \{/);
  assert.match(src, /agent && !agent\.active && n >= 10 && winRate != null && totalPnl != null && winRate >= 50 && totalPnl > 0/);
  const nb = readFileSync(new URL("../pages/lab/NexusBriefing.tsx", import.meta.url), "utf8");
  assert.match(nb, /winRate: number \| null;\n  totalPnl: number \| null;/);
});
