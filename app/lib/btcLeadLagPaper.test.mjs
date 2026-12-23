// btc_lead_lag's own paper wallet (borst 2026-11-27, option (a)): the preset is the house run's config exactly, the
// setup link loads it, and once a wallet is claimed the judgment follows THAT wallet, never the house run.
// Run: node --test app/lib/btcLeadLagPaper.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BTC_LEAD_LAG_PAPER_CONFIG, BTC_LEAD_LAG_DEPLOY } from "./btcLeadLagPaper.mjs";
import { housePaperConfig, HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "./housePaper.mjs";
import { PAPER_SETUPS, paperConfigMismatch, claimRefusal } from "./paperClaim.mjs";
import { PAPER_JUDGMENTS, judgmentsFor } from "./paperJudge.mjs";
import { paperRun } from "./paperRun.mjs";
import { renderJudgmentPage } from "./paperJudgePage.mjs";
import { registrationFor } from "./readPipeline.mjs";

const HOUSE = "0x97371cec6dc63aa0e9c0747110e5e3042b6217a5";
const PW = "0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb";
const CLAIMS = { btc_lead_lag: { axis: "btc_lead_lag", wallet: PW, at: "2026-11-28T00:00:00Z", startedAt: "2026-11-27T23:00:00Z" } };

test("the preset is the house run's config, field for field", () => {
  assert.equal(HOUSE_PAPER_IDS.btc_lead_lag, HOUSE);
  assert.deepEqual({ ...BTC_LEAD_LAG_PAPER_CONFIG, symbols: [...BTC_LEAD_LAG_PAPER_CONFIG.symbols], takeProfits: [] }, housePaperConfig("btc_lead_lag"));
  assert.deepEqual(paperConfigMismatch(housePaperConfig("btc_lead_lag"), BTC_LEAD_LAG_PAPER_CONFIG), []);
});

test("the preset, as borst stated it", () => {
  const c = BTC_LEAD_LAG_PAPER_CONFIG;
  assert.ok(Object.isFrozen(c));
  assert.equal(c.mode, "PAPER");
  assert.equal(c.signalMode, "REGISTERED_READ");
  assert.equal(c.read, "btc_lead_lag");
  assert.equal(c.exitContract, "R_CONTRACT");
  assert.equal(c.maxHoldHours, 168);
  assert.deepEqual(c.symbols, ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "WLD"].map((x) => `PERP_${x}_USDC`));
  assert.equal(c.leverage, 3);
  assert.equal(c.capitalPerTrade, 50);
  assert.equal(c.maxTradesPerDay, 24);
  assert.equal(c.maxDailyLossUsdc, 1000);
  assert.deepEqual(c.takeProfits, []);
  for (const k of ["trailingStopPct", "breakevenTriggerPct", "maxSignalAgeSec"]) assert.equal(c[k], 0, k);
  for (const k of ["dcaEnabled", "volScaledStops", "invertSignal", "respectRegime", "respectSmartMoney"]) assert.equal(c[k], false, k);
  for (const k of ["riskPerTradeUsd", "volTargetPct", "basisConfirm", "tradeSessions", "autocopy"]) assert.ok(!(k in c), `${k} stays unset`);
});

test("PAPER_SETUPS carries it with the hidden deploy link, and the Lab loads that link", () => {
  assert.equal(BTC_LEAD_LAG_DEPLOY, "btc-lead-lag-paper");
  const s = PAPER_SETUPS.btc_lead_lag;
  assert.equal(s.config, BTC_LEAD_LAG_PAPER_CONFIG);
  assert.equal(s.configName, "BTC_LEAD_LAG_PAPER_CONFIG");
  assert.equal(s.deploy, BTC_LEAD_LAG_DEPLOY);
  const lab = readFileSync(new URL("../pages/lab/index.tsx", import.meta.url), "utf8");
  assert.match(lab, /setupForDeploy\(searchParams\.get\("deploy"\)\)/);
  assert.match(lab, /deployToAgent\(\{ \.\.\.s\.config, symbols: \[\.\.\.s\.config\.symbols\], takeProfits: \[\] \},[^]*?replaceFilters: true \}\)/);
});

test("recorded: the claim is in code now, so the read can't be claimed again by any wallet", () => {
  // The /ops claim (2026-11-27) was copied into git by the watcher (pipelineRecords.mjs PAPER_WALLET_RECORDS).
  const fresh = { started_at: "2026-11-27T23:00:00Z", paper_agg: { trades: 0 }, paper_trades: [] };
  const base = { axis: "btc_lead_lag", wallet: PW, stage: "TRADEABLE", claims: {}, config: { ...BTC_LEAD_LAG_PAPER_CONFIG }, state: fresh };
  const r = claimRefusal(base);
  assert.equal(r.error, "already_registered");
  assert.match(r.detail, new RegExp(PW));
  assert.equal(claimRefusal({ ...base, wallet: "0x" + "7".repeat(40) }).error, "already_registered");
  assert.equal(claimRefusal({ ...base, wallet: HOUSE }).error, "already_registered");
});

test("recorded: the code wallet is the claimed one, judged on its own signed page, never the house run", () => {
  assert.equal(registrationFor("btc_lead_lag")?.paperWallet, PW);
  const rule = PAPER_JUDGMENTS.btc_lead_lag;
  assert.equal(rule.wallet, PW);
  assert.equal(rule.doc, "docs/research/paper-judgment-btc-lead-lag.md");
  assert.equal(rule.signature, "signed");
  assert.notEqual(rule.wallet, HOUSE);
  assert.deepEqual(judgmentsFor({}).btc_lead_lag, rule);
});

test("a stored claim changes nothing once the wallet is in code: the same page, every other read untouched", () => {
  const j = judgmentsFor(CLAIMS);
  assert.deepEqual(j.btc_lead_lag, PAPER_JUDGMENTS.btc_lead_lag);
  assert.equal(judgmentsFor({ btc_lead_lag: { ...CLAIMS.btc_lead_lag, wallet: "0x" + "7".repeat(40) } }).btc_lead_lag.wallet, PW, "code wins over a claim");
  for (const [axis, rule] of Object.entries(PAPER_JUDGMENTS)) assert.deepEqual(j[axis], rule, axis);
  // the reads with their own wallets in code keep their own pages
  assert.equal(j.level_reclaim.wallet, "0x95e26E980e300C34360933b849457F42c6Bd7622");
  assert.equal(j.oi_div_reversal_4h.wallet, "0xd446acE5934a0A337A9ee5F0D8ad37FdF8a1e2CD");
});

test("no read with its own wallet in code is ever judged on a house run", () => {
  for (const axis of Object.keys(HOUSE_PAPER_IDS)) {
    if (registrationFor(axis)?.paperWallet) assert.notEqual(PAPER_JUDGMENTS[axis]?.wallet?.toLowerCase(), HOUSE_PAPER_IDS[axis], axis);
  }
  assert.ok(!("btc_lead_lag" in HOUSE_PAPER_SKIP), "the house run keeps running as data");
});

test("recorded: /proof's run is the code wallet, not the house run, with or without the claim", () => {
  for (const opts of [{ wallet: PW }, {}, { wallet: "0x" + "7".repeat(40) }]) {
    const run = paperRun("btc_lead_lag", null, null, opts);
    assert.equal(String(run.wallet).toLowerCase(), PW);
    assert.equal(run.house, false);
  }
});

test("claimed: its judgment page drafts from the claim, naming the preset", () => {
  const page = renderJudgmentPage(CLAIMS.btc_lead_lag);
  assert.ok(page);
  assert.match(page, /`0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb`, the btc_lead_lag paper wallet/);
  assert.match(page, /`BTC_LEAD_LAG_PAPER_CONFIG` \(graded exit, 11 main coins, fixed \$50 margin at 3×\)/);
});
