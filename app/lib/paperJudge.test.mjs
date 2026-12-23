// Run: node --test app/lib/paperJudge.test.mjs
// The signed paper-judgment pages, unedited, and the table that says which wallet each names (paperJudge.mjs). Nothing
// judges a run any more (docs/research/open-testing-2026-12-23.md): the pages stay as signed history.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PAPER_JUDGMENTS, HOUSE_JUDGED_RUNS } from "./paperJudge.mjs";
import { TAPE_TOL_BPS } from "./paperTape.mjs";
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

test("oi_div_reversal_4h: signed under Results", () => {
  assert.equal(RULE.signature, "signed");
  assert.equal(RULE_4H.signature, "signed");
  assert.match(DOC_4H.slice(DOC_4H.indexOf("\n## Results")), /Signed by borst on 2026-11-13/);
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
