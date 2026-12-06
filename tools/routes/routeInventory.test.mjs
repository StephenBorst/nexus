// Guards the lab-api index.js split (borst 2026-12-06): every route condition stays somewhere, and every route handler
// stays wired. Run: node --test tools/routes/routeInventory.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inventory, unwired, handlers, routeLines, SNAPSHOT } from "./routeInventory.mjs";

test("every lab-api route condition is where some source file still has it (a move keeps them; a drop fails)", () => {
  const pinned = JSON.parse(readFileSync(SNAPSHOT, "utf8")).routes;
  const now = inventory();
  const missing = Object.keys(pinned).filter((k) => (now[k] || 0) < pinned[k]);
  const added = Object.keys(now).filter((k) => (pinned[k] || 0) < now[k]);
  assert.deepEqual(missing, [], `route conditions gone (a dropped route?): ${missing.join(" | ")}`);
  assert.deepEqual(added, [], `new route conditions: if deliberate, run node tools/routes/routeInventory.mjs --write`);
  assert.ok(Object.keys(pinned).length > 200, "the snapshot holds the whole worker");
});

test("every exported route handler is called from another source file", () => {
  assert.ok(handlers().length > 50);
  assert.deepEqual(unwired().map((h) => `${h.name} (${h.file})`), []);
});

test("the scanner reads a route condition and ignores everything else", () => {
  assert.deepEqual(routeLines(`  if (parts[0] === "agent"   && parts[1] === "x") { // note\n  const a = parts[0];\n`), ['if (parts[0] === "agent" && parts[1] === "x")']);
});
