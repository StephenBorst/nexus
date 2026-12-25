import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// The build peaks near 5.9 GB of heap (2026-12-25). At 6144 a deploy died on it with most of the runner's memory free.
test("every place that builds the app gives it the same room", () => {
  const dir = new URL("../.github/workflows/", import.meta.url);
  const files = readdirSync(dir).map((f) => [f, readFileSync(new URL(f, dir), "utf8")]).filter(([, s]) => s.includes("yarn vite build"));
  files.push(["package.json", readFileSync(new URL("../package.json", import.meta.url), "utf8")]);
  assert.equal(files.length, 4);
  for (const [f, s] of files) for (const [, mb] of s.matchAll(/max-old-space-size=(\d+)/g)) assert.equal(mb, "8192", f);
  for (const [f, s] of files) assert.match(s, /max-old-space-size=/, f);
});
