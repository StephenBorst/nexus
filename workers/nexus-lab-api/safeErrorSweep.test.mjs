// Run: node --test workers/nexus-lab-api/safeErrorSweep.test.mjs
// index.js routes must not copy a caught error into a reply (String(e), e.message, e.stack): that is what safeError.mjs is for.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./index.js", import.meta.url), "utf8").split("\n");
const LEAK = /String\(\s*e(?:rr)?\s*\)|String\(\(e && e\.message\) \|\| e\)|String\(e\??\.message \|\| e\)|e\?\.stack|e\.stack/;
// Logging and the house-run record (a KV row, not a reply) may keep the error text.
const ALLOWED = /console\.(error|warn)|recordHouseRun/;

test("no route reply carries a caught error's text or stack", () => {
  const leaks = src.map((l, i) => [i + 1, l]).filter(([, l]) => LEAK.test(l) && !ALLOWED.test(l)).map(([i, l]) => i + ": " + l.trim().slice(0, 120));
  assert.deepEqual(leaks, []);
});

test("the sweep keeps the response contracts the client reads", () => {
  const all = src.join("\n");
  // simOutcome.mjs matches the "simulation error:" prefix on the wargame reply.
  assert.match(all, /error: `simulation error: \$\{logError\("wargame", e\)\}`/);
  assert.match(all, /return json\(\{ error: "verify failed" \}, request, 500\)/);
  assert.doesNotMatch(all, /detail: String\(/);
});
