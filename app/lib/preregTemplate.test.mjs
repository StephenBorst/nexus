// The read pre-registration template (docs/research/prereg-template.md, borst 2026-12-18, after the four-FAIL cross-read):
// every NEW read pre-registration states what each side is expected to EARN after fees, not only what it should beat.
// Pages that existed before the template are left exactly as signed (never edited to fit it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const RESEARCH = resolve(ROOT, "docs/research");
const TEMPLATE = resolve(RESEARCH, "prereg-template.md");
const SECTION = "## Expected after fees, each side";

// Every *-prereg.md in docs/research when the template landed (2026-12-18). Frozen: never add to this list.
export const LEGACY_PREREG_PAGES = [
  "batch10-relative-reversal-prereg.md",
  "batch6-alt-solo-spike-fade-prereg.md",
  "batch6-eth-lead-lag-prereg.md",
  "batch6-funding-flip-prereg.md",
  "batch6-oi-trend-confirm-prereg.md",
  "batch6-or-squeeze-break-prereg.md",
  "batch6-volume-climax-fade-prereg.md",
  "batch7-smart-quiet-build-prereg.md",
  "batch7-smart-vs-crowd-prereg.md",
  "batch7-spot-buys-crowded-perp-prereg.md",
  "batch7-spot-lead-basis-prereg.md",
  "batch7-trend-aligned-breakout-prereg.md",
  "batch7-trend-pullback-reclaim-prereg.md",
  "batch8-session-momentum-down-extreme-prereg.md",
  "batch9-session-fade-up-normal-prereg.md",
  "btc-lead-lag-prereg.md",
  "btc-lead-lag-short-prereg.md",
  "engine-ab-prereg.md",
  "exit-wide-stop-prereg.md",
  "explorers-prereg.md",
  "funding-basis-split-prereg.md",
  "graded-exit-prereg.md",
  "graded-exit-regime-prereg.md",
  "holdout-universe-prereg.md",
  "lens-reads-prereg.md",
  "level-reclaim-tight-prereg.md",
  "macro-weekend-prereg.md",
  "oi-coil-break-prereg.md",
  "oi-coil-break-v2-prereg.md",
  "oi-div-reversal-4h-prereg.md",
  "one-sided-reads-prereg.md",
  "rsi-reset-deep-prereg.md",
  "scanner-reads-prereg.md",
  "session-fade-prereg.md",
  "spot-absorb-prereg.md",
  "stress-hours-prereg.md",
  "structure-house-fade-prereg.md",
  "trend-gate-prereg.md",
  "wave1-disbelief-squeeze-long-prereg.md",
  "wave1-liquidation-flush-absorb-prereg.md",
  "wave1-sfp-oi-trap-prereg.md",
];

const templateText = () => readFileSync(TEMPLATE, "utf8");
const pageOf = (text) => text.slice(text.indexOf("\n---\n") + 5);

// The section's body, up to the next "## " heading.
function sectionBody(text) {
  const at = text.indexOf(`\n${SECTION}\n`);
  if (at < 0) return null;
  const rest = text.slice(at + SECTION.length + 2);
  const end = rest.search(/\n## /);
  return end < 0 ? rest : rest.slice(0, end);
}

test("the template exists and keeps the page's headings in order, the new section before Cost", () => {
  assert.ok(existsSync(TEMPLATE));
  const page = pageOf(templateText());
  const order = ["## Why this read exists", "## Shared terms", "## The rule", "## The contract", "## Overlap",
    "## Count-only power check", SECTION, "## Cost", "## What the registration PR must also do", "## Sign-off", "## Results"];
  let last = -1;
  for (const h of order) {
    const i = page.indexOf(`\n${h}`);
    assert.ok(i > last, `${h} is present, after the one before it`);
    last = i;
  }
  assert.match(page, /\(Append below\. Never edit above this line\.\)/);
});

test("the new section asks each side what it earns after fees, the cost hurdle, and what beat-random-but-lost means", () => {
  const body = sectionBody(pageOf(templateText()));
  assert.ok(body, "the section is in the page part of the template");
  assert.match(body, /^- \*\*Long:\*\* expected to earn/m);
  assert.match(body, /^- \*\*Short:\*\* expected to earn/m);
  assert.match(body, /not traded/, "a one-sided read says which side it doesn't trade");
  assert.match(body, /2\.5 bps taker on entry \+ 2\.5 bps on exit/, "the paper verdict's fee, the same number");
  assert.match(body, /net = move − fees − funding/, "the paper verdict's net, word for word");
  assert.match(body, /\*\*Cost hurdle \(count-only\):\*\*/);
  assert.match(body, /beat random entries, lost money after costs/);
  assert.match(body, /license nothing, change no bar and are never a gate/);
});

test("the template is marked for borst's sign-off and re-opens no signed page", () => {
  const t = templateText();
  assert.match(t, /Ready for sign-off by borst \(2026-12-18\)\. Not signed yet\./);
  assert.match(t, /nothing here re-opens a signed page, a rule, a bar or a stage/);
});

test("the template is not itself a pre-registration page (the *-prereg.md glob never picks it up)", () => {
  assert.ok(!/-prereg\.md$/.test("prereg-template.md"));
});

test("every pre-registration written after the template carries the after-fees section with both sides", () => {
  const pages = readdirSync(RESEARCH).filter((f) => f.endsWith("-prereg.md"));
  for (const f of pages) {
    if (LEGACY_PREREG_PAGES.includes(f)) continue;
    const body = sectionBody(readFileSync(resolve(RESEARCH, f), "utf8"));
    assert.ok(body, `${f}: has "${SECTION}" (docs/research/prereg-template.md)`);
    assert.match(body, /^- \*\*Long:\*\* /m, `${f}: states the long side (or "not traded")`);
    assert.match(body, /^- \*\*Short:\*\* /m, `${f}: states the short side (or "not traded")`);
    assert.doesNotMatch(body, /<[^>]+>/, `${f}: every <…> placeholder is filled`);
  }
});

test("the legacy list is frozen: sorted, no duplicates, every page still there", () => {
  assert.deepEqual([...LEGACY_PREREG_PAGES].sort(), LEGACY_PREREG_PAGES);
  assert.equal(new Set(LEGACY_PREREG_PAGES).size, LEGACY_PREREG_PAGES.length);
  assert.equal(LEGACY_PREREG_PAGES.length, 41);
  for (const f of LEGACY_PREREG_PAGES) assert.ok(existsSync(resolve(RESEARCH, f)), `${f} exists`);
});
