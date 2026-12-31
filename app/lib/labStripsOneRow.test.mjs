import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const css = read("../styles/index.css");
const pills = read("../pages/lab/BoardPills.tsx");

// Regression (#1154): a phone-wide "chip rows wrap" rule caught both Lab Boards strips and stacked them.
test("Lab Boards strips: no stylesheet rule wraps the board pills or the market filter tabs", () => {
  for (const [, selectors] of css.matchAll(/([^{}]+)\{[^{}]*flex-wrap:\s*wrap[^{}]*\}/g)) {
    assert.doesNotMatch(selectors.replace(/\/\*[\s\S]*?\*\//g, ""), /Market boards|nx-mkt-tabs(?!\))|\.nx-chip-rail(\[aria-label="Filter the markets"\])?\s*(,|$)/);
  }
  assert.match(css, /\.nx-chip-rail\[aria-label="Filter the markets"\]:not\(\.nx-mkt-tabs\),/);
  assert.match(pills, /flexWrap: "nowrap", overflowX: "auto"/);
  assert.match(pills, /flexShrink: 0, whiteSpace: "nowrap"/);
});
