import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const css = read("styles/index.css");

test("one desktop container, desktop only", () => {
  assert.match(css, /--nx-page-w: 1400px; --nx-page-x: 24px;/);
  assert.match(css, /@media \(min-width: 1024px\) \{\s*\.nx-page \{/);
  assert.equal(css.match(/^\s*\.nx-page \{/gm).length, 1);
});

test("every top-level page sits on it", () => {
  for (const p of ["pages/lab/index.tsx", "pages/feed/index.tsx", "pages/proof/index.tsx", "pages/token/Index.tsx", "pages/analyze/index.tsx", "pages/arena/index.tsx"]) assert.match(read(p), /nx-page\b/, p);
});

test("the market board has no narrower cap of its own", () => {
  assert.doesNotMatch(css, /\.nx-mkt \{[^}]*max-width/);
});
