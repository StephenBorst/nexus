// The Lab's colour and verdict rules (borst 2026-12-28, Lab audit leftovers): no gold or bronze, no teaching blue or
// indigo, no hand-typed amber (tokens only: SIGNAL.watch for caution, C.warn for danger), and a walk-forward prints its
// own numbers, never a ROBUST / FRAGILE label.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const lab = new URL("../pages/lab/", import.meta.url);
const files = [
  ...readdirSync(lab).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, new URL(f, lab)]),
  ["HoldersRoom.tsx", new URL("../components/HoldersRoom.tsx", import.meta.url)],
];
const src = (url) => readFileSync(url, "utf8");

test("no gold, bronze, teaching blue, indigo or typed amber in the Lab", () => {
  assert.ok(files.length > 30, "found the Lab's files");
  for (const [name, url] of files) {
    assert.deepEqual(src(url).match(/#(ffd700|cd7f32|6cb6ff|818cf8|fbbf24|2a1a00|4a3a00)/gi) || [], [], name);
  }
});

test("a walk-forward shows numbers, not a verdict word", () => {
  for (const name of ["AgentStrategyLibrary.tsx", "AgentBacktestCard.tsx"]) {
    const s = src(new URL(name, lab));
    assert.doesNotMatch(s, /ROBUST|FRAGILE|\.verdict === "ROBUST"/, name);
    assert.match(s, /foldConsistency/, `${name} still prints the fold number`);
    assert.match(s, /posSymbols\}\/\{/, `${name} still prints the market count`);
  }
});
