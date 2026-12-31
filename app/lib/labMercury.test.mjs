// The Lab is monochrome (borst 2026-12-31): no soft amber and no emoji bolt.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const url = (p) => new URL(`../${p}`, import.meta.url);
const files = [...["pages/lab", "pages/intel"].flatMap((d) => readdirSync(url(d)).filter((f) => f.endsWith(".tsx")).map((f) => `${d}/${f}`))];

test("Lab pages take the mercury caution tokens, never amber or the emoji bolt", () => {
  for (const f of files) {
    const code = readFileSync(url(f), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).join("\n");
    for (const [imp] of code.matchAll(/import\s*\{[^}]*\}\s*from\s*"@\/config\/theme"/g)) assert.doesNotMatch(imp, /(?<!as )\b(SIGNAL|LINE)\b/, f);
    assert.doesNotMatch(code, /#e0a458|#f7931a|⚡ /i, f);
  }
});
