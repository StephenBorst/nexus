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

test("a phone market row has no arrow (the coin gets the room); from 768px its column fits the 14px arrow", () => {
  assert.match(css, /\.nx-mkt-row \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 96px 68px;/);
  assert.match(css, /\.nx-mkt-row \.nx-mkt-chev \{ display: none; \}/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*\.nx-mkt-row \{ grid-template-columns:[^;]* 14px;/);
});
