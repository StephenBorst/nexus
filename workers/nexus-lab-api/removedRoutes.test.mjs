// Three routes nothing in the repo called were removed 2026-12-23. Source check (index.js imports wasm, so node can't
// load it): the paths stay gone, and /signals answers only its exact path, so /signals/x402 can't fall into the list.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");

test("vault-deposit, /signals/x402 and /intel/quotient stay removed", () => {
  for (const gone of ['parts[1] === "vault-deposit"', 'parts[1] === "x402"', 'parts[1] === "quotient"']) {
    assert.ok(!src.includes(gone), gone);
  }
});

test("the /signals list answers /signals only, never a removed or unknown sub-path", () => {
  assert.ok(src.includes('if (parts[0] === "signals" && parts.length === 1) {'));
  assert.ok(!src.includes('if (parts[0] === "signals") {'));
});
