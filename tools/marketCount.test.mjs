// Guard against hardcoded market-count claims ("140+ markets", "140+ perp markets", "140+ perps")
// on live product & store surfaces. Counts come from Orderly dynamically; static copy says
// "Perp markets, USDC-settled." (synced with StephenBorst/nexus-landing).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

// "N+ markets" / "N+ perp markets" / "N+ perps", also across tags ("140+</div><div>perp markets").
const CLAIM = /\b(\d{2,3}\+)\s*(?:perp\s+)?(?:markets|perps)\b/gi;
const plain = (s) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&middot;/g, " ").replace(/\s+/g, " ");
const claimsIn = (text) => [...plain(text).matchAll(CLAIM)].map((m) => m[0]);

function walk(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

const GUARDED = [
  "public/llms.txt",
  "marketing/play-store/listing.md",
];

const APP_FILES = walk(join(ROOT, "app"), [".jsx", ".tsx", ".ts"]).filter((p) => !/\.test\./.test(p));

test("llms.txt and Play Store listing carry no hardcoded market-count claim", () => {
  for (const rel of GUARDED) {
    const found = claimsIn(read(rel));
    assert.deepEqual(found, [], `${rel} still contains hardcoded market count: ${found.join(", ")}`);
  }
  assert.match(read("public/llms.txt"), /Perp markets, USDC-settled\./);
  assert.match(read("marketing/play-store/listing.md"), /perp markets, USDC-settled\./);
});

test("no app source file under app/ hardcodes an 'N+ markets' / 'N+ perps' count", () => {
  const hits = [];
  for (const p of APP_FILES) {
    const found = claimsIn(readFileSync(p, "utf8"));
    if (found.length) hits.push(`${relative(ROOT, p)}: ${found.join(", ")}`);
  }
  assert.deepEqual(hits, [], `hardcoded market-count claims found:\n${hits.join("\n")}`);
});
