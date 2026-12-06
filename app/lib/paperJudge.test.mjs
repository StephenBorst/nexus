// Run: node --test app/lib/paperJudge.test.mjs
// The 30-trade paper judgment (paperJudge.mjs), locked by docs/research/paper-judgment-level-reclaim.md.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PAPER_JUDGMENTS, HOUSE_JUDGED_RUNS, FINAL_VERDICTS, judgePaperRun, judgeWindow, judgedPrice, judgeTrade, judgmentLine, runRows } from "./paperJudge.mjs";
import { entryKey, exitKeyOf, TAPE_TOL_BPS } from "./paperTape.mjs";
import { PARITY_SETTLE_MS, PARITY_EARLY_MS } from "./paperParity.mjs";
import { PAPER_MIN_TRADES, registrationFor } from "./readPipeline.mjs";

const DOC = readFileSync(new URL("../../docs/research/paper-judgment-level-reclaim.md", import.meta.url), "utf8");
const RULE = PAPER_JUDGMENTS.level_reclaim;

// ── the page and the code say the same thing ─────────────────────────────────────────────────────
// The page as signed on 2026-11-13: everything above "## Results". A changed rule is a new dated page.
const SIGNED_PREFIX_SHA256 = "ef942d3e837e6f59a64351efa891cb23c285ec41cb5d629b37d4e2c7b259691e";
test("the rules above Results are exactly as signed", () => {
  const cut = DOC.indexOf("\n## Results");
  assert.ok(cut > 0, "the Results heading is missing");
  assert.equal(createHash("sha256").update(DOC.slice(0, cut)).digest("hex"), SIGNED_PREFIX_SHA256);
});

test("the page's numbers are the code's numbers", () => {
  assert.equal(RULE.doc, "docs/research/paper-judgment-level-reclaim.md");
  assert.equal(RULE.trades, PAPER_MIN_TRADES);
  assert.match(DOC, new RegExp(`The first ${RULE.trades} paper trades closed after the record start`));
  assert.match(DOC, new RegExp(`${RULE.feeBps} bps taker on the entry notional plus ${RULE.feeBps} bps on the exit notional`));
  assert.equal(RULE.tapeTolBps, TAPE_TOL_BPS);
  assert.match(DOC, new RegExp(`within ${RULE.tapeTolBps} bps of what traded`));
  assert.equal(RULE.paritySettleMs, PARITY_SETTLE_MS);
  assert.equal(RULE.paritySettleMs, 2 * 3600000);
  assert.match(DOC, /\(2 hours, parity's settle time\)/);
  assert.equal(RULE.parityEarlyMs, PARITY_EARLY_MS);
  assert.equal(RULE.parityEarlyMs, 10 * 60000);
  assert.match(DOC, /parity's\s+10-minute clock slack/);
  assert.equal(RULE.passAboveBps, 0);
  assert.match(DOC, /Mean net above 0 bps = PASS\. Mean net at or\s+below 0 = FAIL\./);
  assert.equal(RULE.signedAt, "2026-11-13T00:00:00Z");
  assert.match(DOC, /later than 2026-11-13T00:00:00Z/);
  assert.match(DOC, new RegExp(RULE.wallet));
  assert.equal(registrationFor("level_reclaim").paperWallet, RULE.wallet, "the read's registered paper wallet");
  assert.deepEqual([...FINAL_VERDICTS], ["PASS", "FAIL", "RESET"]);
});

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────
const H = 3600000;
const T0 = Date.UTC(2026, 10, 5, 6);
const bar = (h, l) => [0, l, h, l, l];
function row(i, over = {}) {
  const opened = T0 + i * 10 * H, closed = opened + 5 * H;
  return { id: `paper_${i}`, symbol: i % 2 ? "PERP_ETH_USDC" : "PERP_BTC_USDC", direction: "LONG", entry_price: 100, exit_price: 101,
    sl_percent: 1, reason: "TP", opened_at: new Date(opened).toISOString(), closed_at: new Date(closed).toISOString(), ...over };
}
function run(n = 30, over = () => ({})) {
  const rows = Array.from({ length: n }, (_, i) => row(i, over(i)));
  return { started_at: T0 - H, paper_trades: rows.slice().reverse(), paper_agg: { trades: n } };
}
/** Every fill ON_TAPE, unless `pick` says otherwise. */
function tapeFor(state, pick = () => null) {
  const checks = {};
  for (const t of state.paper_trades) {
    checks[entryKey(t.symbol, Date.parse(t.opened_at))] = pick(t, "entry") || { verdict: "ON_TAPE" };
    checks[exitKeyOf(t)] = pick(t, "exit") || { verdict: "ON_TAPE" };
  }
  return { checks };
}
const after = (state) => judgeWindow("level_reclaim", state).readableAt + 1;
const CLEAN = { verdict: "CLEAN" };
// The recorded hourly funding the judge reads (oi:hist rows), at a 0% rate over every hour the fixtures trade: funding is
// READ (borst's ruling 2026-12-06: never judged on missing funding) and moves no number the tests below assert.
const zeroFunding = () => Array.from({ length: 900 }, (_, k) => ({ t: T0 - 20 * H + k * H, funding: 0 }));
const FUND = { PERP_ETH_USDC: zeroFunding(), PERP_BTC_USDC: zeroFunding() };

// ── the run ──────────────────────────────────────────────────────────────────────────────────────
test("before 30 trades: a count and the rule, no net and no R", () => {
  const j = judgePaperRun("level_reclaim", { state: run(6) });
  assert.equal(j.verdict, "ACCRUING");
  assert.deepEqual([j.count, j.remaining, j.final], [6, 24, false]);
  assert.equal(j.meanNetBps, undefined);
  assert.equal(j.trades, undefined);
  assert.match(judgmentLine(j), /^Judged at 30 trades by rules locked 2026-11-13: after fees, parity clean/);
  assert.equal(judgmentLine(judgePaperRun("level_reclaim", { state: null })), null, "unread says nothing");
  assert.equal(judgePaperRun("not_a_read", { state: run(30) }), null);
});

test("30 trades at +100 bps, fees 2.5 a side, parity clean: PASS, judged on exactly the first 30", () => {
  const s = run(32);
  const j = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(s) });
  assert.equal(j.verdict, "PASS");
  assert.equal(j.final, true);
  assert.equal(j.trades.length, 30, "trades 31 and 32 never count");
  assert.equal(j.trades[29].id, "paper_29");
  // +100 bps move; fees = 2.5 × (1 + 101/100) = 5.03 bps; funding read at 0%
  assert.equal(j.trades[0].netBps, 95);
  assert.equal(j.meanNetBps, 95);
  assert.equal(j.fundingMissing, 0);
  assert.equal(j.fills.onTape, 60);
  assert.equal(judgmentLine(j), "Passed at 30 trades: +95 bps a trade after fees and funding, parity clean.");
});

test("a run that only covers its fees fails: mean net at 0 or below is FAIL", () => {
  // exit 100.05: +5 bps move, fees 2.5 × (1 + 1.0005) = 5.00125 → net −0.00125 bps: shown as 0, judged FAIL
  const s = run(30, () => ({ exit_price: 100.05 }));
  const j = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(s) });
  assert.equal(j.verdict, "FAIL");
  assert.equal(j.final, true);
  assert.ok(j.trades.every((t) => t.exactNetBps < 0 && t.netBps === 0), "rounds to 0, still below it");
  assert.match(judgmentLine(j), /^Failed at 30 trades: /);
});

test("funding paid while held is a cost; funding collected counts the other way", () => {
  const r = row(0);
  const h0 = Math.round(Date.parse(r.opened_at) / H);
  const fmap = new Map(Array.from({ length: 6 }, (_, k) => [h0 - 1 + k, 0.0008])); // +0.08% per 8h, paid by longs
  const long = judgeTrade(r, { checks: {}, fmap, feeBps: 2.5 });
  assert.equal(long.fundingBps, 5, "5h × 8 bps ÷ 8h");
  assert.equal(long.netBps, 90);
  const short = judgeTrade({ ...r, direction: "SHORT", exit_price: 99 }, { checks: {}, fmap, feeBps: 2.5 });
  assert.equal(short.moveBps, 100);
  assert.equal(short.fundingBps, -5, "a short collects it");
  assert.equal(short.netBps, 100, "100 − 4.975 + 5, shown to 0.1 bps");
  assert.ok(Math.abs(short.exactNetBps - 100.025) < 1e-9, "the verdict reads the unrounded net");
});

test("an OFF fill is judged at the worse of its price and the nearest traded edge: it can only hurt", () => {
  const off = (h, l) => ({ verdict: "OFF", bar: bar(h, l), bps: 50 });
  // A buy below everything that traded: judged at the low. Above everything: its own (worse) price stays.
  assert.equal(judgedPrice(99, off(100.5, 100), true), 100);
  assert.equal(judgedPrice(101, off(100.5, 100), true), 101);
  // A sell above everything that traded: judged at the high. Below: its own price.
  assert.equal(judgedPrice(102, off(101.5, 101), false), 101.5);
  assert.equal(judgedPrice(100, off(101.5, 101), false), 100);
  // ON_TAPE / NEAR / no bar: the paper price.
  assert.equal(judgedPrice(99, { verdict: "NEAR", bar: bar(100.5, 100) }, true), 99);
  assert.equal(judgedPrice(99, { verdict: "OFF" }, true), 99);
  assert.equal(judgedPrice(99, null, true), 99);

  // A run that passes on fantasy exits fails once they're re-priced to what traded.
  const s = run(30, () => ({ exit_price: 100.5 }));
  const fantasy = tapeFor(s, (t, kind) => (kind === "exit" ? off(100.04, 99.9) : null));
  const plain = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(s) });
  const j = judgePaperRun("level_reclaim", { state: s, tape: fantasy, parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(s) });
  assert.equal(plain.verdict, "PASS");
  assert.equal(j.verdict, "FAIL");
  assert.equal(j.repriced, 30);
  assert.deepEqual([j.trades[0].paper.exit, j.trades[0].judged.exit], [100.5, 100.04]);
  assert.equal(j.fills.off, 30);
});

test("NO_DATA and NO_TRADES fills are judged at the paper price and counted in the line", () => {
  const s = run(30);
  const tape = tapeFor(s, (t, kind) => (Number(t.id.split("_")[1]) < 4 && kind === "entry" ? { verdict: "NO_DATA" } : t.id === "paper_9" && kind === "exit" ? { verdict: "NO_TRADES" } : null));
  const j = judgePaperRun("level_reclaim", { state: s, tape, parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(s) });
  assert.equal(j.verdict, "PASS");
  assert.equal(j.fills.unchecked, 5);
  assert.equal(j.meanNetBps, 95, "same prices as the checked run");
  assert.match(judgmentLine(j), /· 5 of 60 fills had no tape to check\.$/);
});

test("a fill not checked yet, or parity not read yet, keeps it PENDING", () => {
  const s = run(30);
  const tape = tapeFor(s);
  delete tape.checks[exitKeyOf(runRows(s)[29])];
  const a = judgePaperRun("level_reclaim", { state: s, tape, parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(s) });
  assert.equal(a.verdict, "PENDING");
  assert.match(a.reason, /^1 of 60 fills not checked/);
  const w = judgeWindow("level_reclaim", s);
  const b = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, oiHistBySymbol: FUND, nowMs: w.readableAt - 1 });
  assert.equal(b.verdict, "PENDING", "too early to read parity");
  const c = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: null, oiHistBySymbol: FUND, nowMs: after(s) });
  assert.equal(c.verdict, "PENDING", "parity not read");
  assert.equal(c.final, false);
});

test("the parity window ends at the 30th entry + its clock slack, settled, and the 30th trade closed", () => {
  const s = run(31);
  const w = judgeWindow("level_reclaim", s);
  const r30 = runRows(s)[29];
  assert.equal(w.since, T0 - H);
  assert.equal(w.judgedTo, Date.parse(r30.opened_at) + 10 * 60000);
  assert.equal(w.parityUntil, w.judgedTo + 2 * H, "paperParity judges up to until − settle");
  assert.equal(w.readableAt, Math.max(w.parityUntil, Date.parse(r30.closed_at)));
  assert.equal(judgeWindow("level_reclaim", run(29)), null);
});

test("parity DRIFT or UNVERIFIABLE holds the verdict: not final, not a pass", () => {
  const s = run(30);
  for (const v of ["DRIFT", "UNVERIFIABLE"]) {
    const j = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: { verdict: v }, nowMs: after(s) });
    assert.deepEqual([j.verdict, j.final, j.parity], ["HELD", false, v]);
    assert.match(judgmentLine(j), /Held: Parity reads/);
  }
});

test("a reset after signing is RESET, final; one before signing just starts the run", () => {
  const late = { ...run(30), paper_reset_at: Date.parse(RULE.signedAt) + H };
  const j = judgePaperRun("level_reclaim", { state: late, tape: tapeFor(late), parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(run(30)) });
  assert.deepEqual([j.verdict, j.final], ["RESET", true]);
  const early = { ...run(30), paper_reset_at: T0 - 2 * H };
  assert.equal(judgePaperRun("level_reclaim", { state: early, tape: tapeFor(early), parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(early) }).verdict, "PASS");
});

test("trades from before the run started don't count; first trades lost from the window = LOST, not judged", () => {
  const s = run(30);
  s.paper_trades.push(row(-3, { id: "before", opened_at: new Date(T0 - 30 * H).toISOString(), closed_at: new Date(T0 - 25 * H).toISOString() }));
  assert.equal(runRows(s).length, 30);
  const lost = { ...run(30), paper_agg: { trades: 55 } };
  const j = judgePaperRun("level_reclaim", { state: lost, tape: tapeFor(lost), parity: CLEAN, oiHistBySymbol: FUND, nowMs: after(lost) });
  assert.deepEqual([j.verdict, j.final], ["LOST", false]);
});

// ── oi_div_reversal_4h: the same rules, drafted 2026-11-13 (docs/research/paper-judgment-oi-div-reversal-4h.md) ──────
const DOC_4H = readFileSync(new URL("../../docs/research/paper-judgment-oi-div-reversal-4h.md", import.meta.url), "utf8");
const RULE_4H = PAPER_JUDGMENTS.oi_div_reversal_4h;
const PREFIX_4H_SHA256 = "b0e0455bd8253ebd110a892e50dc060e0ee6f611b6dca074c11e228e27b62210";

test("oi_div_reversal_4h: the rules above Results are exactly as drafted", () => {
  const cut = DOC_4H.indexOf("\n## Results");
  assert.ok(cut > 0, "the Results heading is missing");
  assert.equal(createHash("sha256").update(DOC_4H.slice(0, cut)).digest("hex"), PREFIX_4H_SHA256);
});

test("oi_div_reversal_4h: its rules are level_reclaim's, word for word, except the read, wallet and config", () => {
  const rules = (d) => d.slice(d.indexOf("## The rules"), d.indexOf("\n## Results"));
  const norm = (d) => rules(d)
    .replace(/0x95e26E980e300C34360933b849457F42c6Bd7622|0xd446acE5934a0A337A9ee5F0D8ad37FdF8a1e2CD/g, "WALLET")
    .replace(/level_reclaim|oi_div_reversal_4h/g, "READ").replace(/LEVEL_RECLAIM_PAPER_CONFIG|OI_DIV_4H_PAPER_CONFIG/g, "CONFIG")
    .replace(/was signed|was written/g, "was DATED").replace(/day of signing|day of writing/g, "day of DATING")
    .replace(/\s+/g, " ");
  const a = norm(DOC), b = norm(DOC_4H);
  // rule 8's PASS line names level_reclaim's own plan; this read has none yet. Everything else is identical.
  const cut8 = (x) => x.slice(0, x.indexOf("8. **What a verdict licenses.**"));
  assert.equal(cut8(b), cut8(a));
  for (const k of ["trades", "feeBps", "tapeTolBps", "parityEarlyMs", "paritySettleMs", "passAboveBps", "signedAt"]) assert.equal(RULE_4H[k], RULE[k], k);
  assert.equal(RULE_4H.doc, "docs/research/paper-judgment-oi-div-reversal-4h.md");
  assert.match(DOC_4H, new RegExp(RULE_4H.wallet));
  assert.equal(registrationFor("oi_div_reversal_4h").paperWallet, RULE_4H.wallet, "the read's registered paper wallet");
});

test("oi_div_reversal_4h: signed under Results; a passing run is final", () => {
  assert.equal(RULE.signature, "signed");
  assert.equal(RULE_4H.signature, "signed");
  assert.match(DOC_4H.slice(DOC_4H.indexOf("\n## Results")), /Signed by borst on 2026-11-13/);
  const s = run(30);
  const j = judgePaperRun("oi_div_reversal_4h", { state: s, tape: tapeFor(s), parity: CLEAN, oiHistBySymbol: FUND, nowMs: judgeWindow("oi_div_reversal_4h", s).readableAt + 1 });
  assert.equal(j.verdict, "PASS");
  assert.equal(j.final, true);
  assert.equal(j.meanNetBps, 95);
  assert.equal(judgePaperRun("oi_div_reversal_4h", { state: run(4) }).verdict, "ACCRUING");
});

test("a rule entry whose signature is pending records no PASS or FAIL (the guard stays for the next page)", () => {
  const src = readFileSync(new URL("./paperJudge.mjs", import.meta.url), "utf8");
  assert.match(src, /if \(rule\.signature !== "signed"\) \{\s*return \{ \.\.\.base, verdict: "PENDING"/);
});

// ── The house paper runs: one page, the same rules, signed 2026-11-20 (docs/research/paper-judgment-house-runs.md) ─────
import { HOUSE_PAPER_IDS, housePaperConfig } from "./housePaper.mjs";
const DOC_HOUSE = readFileSync(new URL("../../docs/research/paper-judgment-house-runs.md", import.meta.url), "utf8");
const PREFIX_HOUSE_SHA256 = "f1aba54cec94221ad1fb1819a785b443e2588f1004be5634f71b05025e525fdc";

test("house runs: the rules above Results are exactly as signed", () => {
  const cut = DOC_HOUSE.indexOf("\n## Results");
  assert.ok(cut > 0, "the Results heading is missing");
  assert.equal(createHash("sha256").update(DOC_HOUSE.slice(0, cut)).digest("hex"), PREFIX_HOUSE_SHA256);
});

test("house runs: rules 2-7 are oi_div_reversal_4h's word for word (the read as <read>, the reset cut-off as dated)", () => {
  const items = (d) => d.slice(d.indexOf("## The rules"), d.indexOf("\n## Results")).split(/\n(?=\d\. )/).slice(1);
  const a = items(DOC_4H), b = items(DOC_HOUSE);
  assert.equal(b.length, 8);
  for (let i = 1; i <= 6; i++) {
    const want = a[i].replaceAll("oi_div_reversal_4h", "<read>").replace("2026-11-13T00:00:00Z", "2026-11-20T00:00:00Z");
    assert.equal(b[i].trim(), want.trim(), `rule ${i + 1}`);
  }
});

test("house runs: one code entry per run, the page's numbers, signed under Results", () => {
  assert.match(DOC_HOUSE.slice(DOC_HOUSE.indexOf("\n## Results")), /Signed by borst on 2026-11-20 \("signed"\)/);
  for (const [axis, wallet] of Object.entries(HOUSE_PAPER_IDS)) {
    if (!HOUSE_JUDGED_RUNS.includes(axis)) {
      // a run this page doesn't name is judged by its own later page (batch 6: paper-judgment-house-runs-batch6.md)
      assert.doesNotMatch(DOC_HOUSE, new RegExp(`\\| ${axis} \\|`));
      assert.notEqual(PAPER_JUDGMENTS[axis]?.doc, "docs/research/paper-judgment-house-runs.md", axis);
      continue;
    }
    const rule = PAPER_JUDGMENTS[axis];
    assert.ok(rule, `${axis} has no judgment entry`);
    // the page's table lists every house run with its id and its record start, judged or not
    assert.match(DOC_HOUSE, new RegExp(`\\| ${axis} \\| \`${wallet}\` \\| 2026-11-20T01:17:22Z \\|`));
    assert.equal(housePaperConfig(axis).mode, "PAPER");
    const own = registrationFor(axis)?.paperWallet;
    if (own) {
      // its own wallet reached the code: the judgment follows that wallet's own page (btc_lead_lag, 2026-11-27)
      assert.equal(rule.wallet.toLowerCase(), own.toLowerCase(), axis);
      assert.notEqual(rule.doc, "docs/research/paper-judgment-house-runs.md", axis);
      continue;
    }
    assert.equal(rule.doc, "docs/research/paper-judgment-house-runs.md");
    assert.equal(rule.wallet, wallet);
    assert.equal(rule.signedAt, "2026-11-20T00:00:00Z", "rule 3's reset cut-off");
    assert.equal(rule.signature, "signed");
    for (const k of ["trades", "feeBps", "tapeTolBps", "parityEarlyMs", "paritySettleMs", "passAboveBps"]) assert.equal(rule[k], RULE_4H[k], `${axis} ${k}`);
  }
  const rows = DOC_HOUSE.match(/^\| [a-z0-9_]+ \| `0x[0-9a-f]{40}` \|/gm) || [];
  assert.deepEqual(rows.map((r) => r.split("|")[1].trim()), [...HOUSE_JUDGED_RUNS], "the table lists exactly the judged house runs");
  for (const axis of HOUSE_JUDGED_RUNS) assert.ok(HOUSE_PAPER_IDS[axis], axis);
  // the hand-made pages keep their own entries
  assert.equal(PAPER_JUDGMENTS.level_reclaim.doc, "docs/research/paper-judgment-level-reclaim.md");
  assert.equal(PAPER_JUDGMENTS.oi_div_reversal_4h.doc, "docs/research/paper-judgment-oi-div-reversal-4h.md");
});

test("house runs: a run is judged on its own record, by the same judge", () => {
  const axis = "session_fade";
  const start = Date.parse("2026-11-20T01:17:22Z");
  const state = { started_at: start, paper_trades: Array.from({ length: 30 }, (_, i) => ({
    symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 100, exit_price: 101,
    opened_at: start + (i * 2 + 1) * H, closed_at: start + (i * 2 + 2) * H, pnl: 1, exit_reason: "TP",
  })), paper_agg: { trades: 30 } };
  const before = judgePaperRun(axis, { state: { ...state, paper_trades: state.paper_trades.slice(0, 12), paper_agg: { trades: 12 } } });
  assert.deepEqual([before.verdict, before.count, before.remaining], ["ACCRUING", 12, 18]);
  assert.equal(before.wallet, HOUSE_PAPER_IDS[axis]);
  const reset = judgePaperRun(axis, { state: { ...state, paper_reset_at: Date.parse("2026-11-21T00:00:00Z") } });
  assert.deepEqual([reset.verdict, reset.final], ["RESET", true]);
});

// ── borst's ruling 2026-12-06: funding is never judged as missing ─────────────────────────────────────────────────
test("unread funding: PENDING and retried for 6 hours, then HELD; never a verdict on missing funding", async () => {
  const { FUNDING_RETRY_MS } = await import("./paperJudge.mjs");
  assert.equal(FUNDING_RETRY_MS, 6 * H);
  const s = run(30);
  const now = after(s);
  // no recorded funding at all (a failed read of the series): no verdict, the wait starts now
  const a = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, nowMs: now });
  assert.equal(a.verdict, "PENDING");
  assert.equal(a.final, false);
  assert.equal(a.fundingMissing, 30);
  assert.deepEqual([a.fundingWait.since, a.fundingWait.until], [new Date(now).toISOString(), new Date(now + 6 * H).toISOString()]);
  assert.match(a.reason, /30 of 30 trades' funding couldn't be read yet\. The judge retries every hour until .* and never judges without it/);
  // 5h59 into the wait: still PENDING; at 6h: HELD (nothing final, nothing recorded)
  assert.equal(judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, nowMs: now + 6 * H - 1, fundingWaitSince: now }).verdict, "PENDING");
  const held = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, nowMs: now + 6 * H, fundingWaitSince: now });
  assert.deepEqual([held.verdict, held.heldFor, held.final], ["HELD", "funding_missing", false]);
  assert.match(held.reason, /still unread after 6 hours\. No verdict on missing funding data/);
  // ONE trade's hours missing from the series (a hole) is enough to wait: the trade is named
  const holeAt = Math.round(Date.parse(s.paper_trades.at(-1).opened_at) / H); // trade 1 (BTC)
  const holed = { ...FUND, PERP_BTC_USDC: FUND.PERP_BTC_USDC.filter((r) => Math.abs(Math.round(r.t / H) - holeAt) > 12) };
  const b = judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, oiHistBySymbol: holed, nowMs: now });
  assert.deepEqual([b.verdict, b.fundingMissing, b.fundingWait.trades], ["PENDING", 1, [1]]);
  // funding read (even after a long hold): judged as usual
  assert.equal(judgePaperRun("level_reclaim", { state: s, tape: tapeFor(s), parity: CLEAN, oiHistBySymbol: FUND, nowMs: now + 30 * H, fundingWaitSince: now }).verdict, "PASS");
});

test("borst's 2026-12-06 funding ruling sits under Results on every signed judgment page (above Results untouched)", async () => {
  const { readdirSync } = await import("node:fs");
  const dir = new URL("../../docs/research/", import.meta.url);
  const pages = readdirSync(dir).filter((f) => /^paper-judgment-.*\.md$/.test(f));
  assert.ok(pages.length >= 5);
  for (const f of pages) {
    const doc = readFileSync(new URL(f, dir), "utf8");
    const at = doc.indexOf("\n## Results");
    // A page written after the ruling states it in its own rule 4 (btc_lead_lag_short's house run, drafted 2026-12-06).
    if (at > 0 && /PENDING and the hourly judge retries for 6 hours[\s\S]*\(borst's ruling 2026-12-06\)/.test(doc.slice(0, at))) continue;
    const ruling = doc.indexOf("### 2026-12-06 · borst's ruling: funding is never judged as missing");
    assert.ok(at > 0 && ruling > at, `${f}: the ruling is appended under Results`);
    assert.match(doc.slice(ruling), /"If a trade's funding can't be read at the 30-trade verdict, the judge retries for up\nto 6 hours before judging\. Never judge on missing funding data\."/, f);
  }
});
