import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");

test("preset rows are desktop only", () => {
  const off = ".nx-preset-hint { display: none; }";
  const at = css.indexOf(off);
  assert.ok(at > 0);
  assert.ok(css.slice(at + off.length).trim().startsWith("@media (min-width: 1024px)"));
  assert.ok(css.indexOf(".nx-agent-presets") > at);
});

test("the phone market row's arrow column fits its 14px arrow", () => {
  assert.ok(css.includes("minmax(0, 1fr) 108px 62px 14px;"));
});
