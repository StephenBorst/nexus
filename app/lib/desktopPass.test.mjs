import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
test("desktop pass fixes are desktop only", () => {
  const at = css.indexOf("Desktop pass (borst 2026-12-29)");
  assert.ok(at > 0);
  const block = css.slice(at);
  assert.ok(block.includes(".nx-mkt-reserve { display: none; }"));
  assert.ok(block.includes("@media (min-width: 1024px)"));
  for (const s of [".nx-agent-hero-x", ".nx-xray-home", ".nx-simple-book", ".nx-proof-pair", ".nx-feed-levels"]) assert.ok(block.includes(s), s);
});
