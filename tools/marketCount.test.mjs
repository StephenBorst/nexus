// One market-count claim, everywhere we state it (borst 2026-12-16): the store listings, the marketing copy,
// public/llms.txt and the app's own onboarding copy must all say the SAME number. The landing repo
// (StephenBorst/nexus-landing) pins the same string in its own tests/marketCount.test.mjs; tests never touch the
// network, so a bump = change MARKET_COUNT_CLAIM in BOTH repos in the same sitting.
// `#stat-mkts` on the landing stays live from Orderly: this is only the hardcoded "N+" marketing figure.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export const MARKET_COUNT_CLAIM = "140+";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

// Files that MUST carry the claim (the surfaces a visitor or a store reviewer reads).
const MUST_STATE = [
  "public/llms.txt",
  "marketing/play-store/listing.md",
  "marketing/solana-dapp-store/listing.md",
  "marketing/distribution-kit.md",
  "marketing/assets/nexus-onepager.html",
  "app/components/OnboardingModal.jsx",
];

// "N+ markets" / "N+ perp markets" / "N+ perps", also across tags ("140+</div><div>perp markets").
const CLAIM = /\b(\d{2,3}\+)\s*(?:perp\s+)?(?:markets|perps)\b/gi;
const plain = (s) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&middot;/g, " ").replace(/\s+/g, " ");
const claimsIn = (text) => [...plain(text).matchAll(CLAIM)].map((m) => m[1]);

function walk(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

const SWEEP = [
  ...walk(join(ROOT, "marketing"), [".md", ".html", ".txt"]),
  ...walk(join(ROOT, "app"), [".jsx", ".tsx", ".ts"]).filter((p) => !/\.test\./.test(p)),
  join(ROOT, "public/llms.txt"),
  join(ROOT, "tools/brand/previews.html"),
];

test("every surface that must state the market count states exactly one claim, and it is the pinned one", () => {
  for (const rel of MUST_STATE) {
    const found = claimsIn(read(rel));
    assert.ok(found.length > 0, `${rel} no longer states the market count (${MARKET_COUNT_CLAIM})`);
    assert.deepEqual([...new Set(found)], [MARKET_COUNT_CLAIM], `${rel} says ${[...new Set(found)].join(", ")}, expected ${MARKET_COUNT_CLAIM}`);
  }
});

test("no file under marketing/, app/, public/llms.txt or the brand previews states a different 'N+ markets'", () => {
  const wrong = [];
  for (const p of SWEEP) {
    for (const c of claimsIn(readFileSync(p, "utf8"))) {
      if (c !== MARKET_COUNT_CLAIM) wrong.push(`${relative(ROOT, p)}: ${c}`);
    }
  }
  assert.deepEqual(wrong, [], `stale market-count claims (expected ${MARKET_COUNT_CLAIM}):\n${wrong.join("\n")}`);
});

test("the claim is written the way the landing writes it (digits + plus)", () => {
  assert.match(MARKET_COUNT_CLAIM, /^\d{2,3}\+$/);
});
