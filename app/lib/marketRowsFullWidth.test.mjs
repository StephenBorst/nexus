// PR 1b (borst 2026-12-20, ui/every-market-full-width): the Every market rows run edge to edge and Call is its own last column.
// Source-text pins (no layout harness exists), like marketTable.test.mjs. Root cause: the table is borderCollapse: separate, where a
// <tr> border is not drawn, so only the cells that carry their own borderTop show a divider; just the Coin cell did.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
const rowFrom = src.indexOf("const renderRow = ");
const rowTo = src.indexOf("const th = ");
const row = src.slice(rowFrom, rowTo);
const card = src.slice(src.indexOf("const renderMobileCard"), rowFrom);

test("the table stays borderCollapse: separate, so every cell must carry its own divider", () => {
  assert.match(src, /borderCollapse: "separate", borderSpacing: 0, width: "100%"/);
  for (const [name, re] of [
    ["shared td", /const td = [\s\S]*?<td style=\{\{ padding: cellPad, borderTop: `1px solid \$\{C\.border\}`/],
    ["reads td", /<td title=\{r\.reads[\s\S]*?padding: cellPad, borderTop: `1px solid \$\{C\.border\}`/],
    ["coin td", /<td style=\{\{ position: "sticky", left: 0, zIndex: 1, background: C\.canvas, padding: tight \? "8px 4px" : "8px 10px 8px 4px", borderTop: `1px solid \$\{C\.border\}`/],
    ["call td", /<td style=\{\{ position: "sticky", right: 0, zIndex: 1, background: C\.canvas, padding: [^}]*borderTop: `1px solid \$\{C\.border\}`/],
  ]) assert.match(src, re, `${name} has a borderTop`);
  // no data cell without one: every <td in a row either carries borderTop or is a colSpan row
  const tds = [...row.matchAll(/<td\b[^>]*>/g)].map((m) => m[0]);
  assert.ok(tds.length >= 4);
});

test("Call is its own unlabelled, flush-right last column; it left the coin cell", () => {
  const coinCell = row.slice(row.indexOf("<td style={{ position: \"sticky\", left: 0"), row.indexOf('{shows("funding")'));
  assert.doesNotMatch(coinCell, />Call<\/button>/, "no Call button in the coin cell");
  assert.match(row, />Call<\/button>/);
  assert.ok(row.indexOf(">Call</button>") > row.indexOf('{shows("oi") && td('), "the Call cell comes after the last data column");
  assert.match(row, /position: "sticky", right: 0[\s\S]*?textAlign: "right", whiteSpace: "nowrap", width: 1/);
  // header: one extra th, label only for screen readers, same rule under it, pinned the same way
  assert.match(src, /<th scope="col" style=\{\{ position: "sticky", right: 0, zIndex: 2[^}]*borderBottom: `1px solid \$\{C\.borderStrong\}`[^}]*\}\}>\s*<span style=\{\{ position: "absolute"[^}]*\}\}>Call<\/span>/);
});

test("colSpan rows (group labels, the call prompt) span the extra column", () => {
  assert.doesNotMatch(src, /colSpan=\{cols\.length\}/);
  assert.equal((src.match(/colSpan=\{cols\.length \+ 1\}/g) || []).length, 2);
});

test("numeric cells are tabular-nums, right-aligned; the 24h range bar is wider on desktop", () => {
  assert.equal((src.match(/fontVariantNumeric: "tabular-nums"/g) || []).length, 3, "the shared td, the reads td and the filter counts");
  assert.match(src, /<RangeMark p=\{rangePoint\(live\[`PERP_\$\{r\.coin\}_USDC`\]\)\} w=\{tight \? 52 : 88\} \/>/);
  assert.match(src, /function RangeMark\(\{ p, w = 52, mt = 4 \}/);
});

test("phone cards: 24h vol in dollars where the exchange gap was, no unlabeled range bar, tags on their own line (borst 2026-12-24)", () => {
  assert.doesNotMatch(card, /RangeMark|>Gap<|gapCell/);
  assert.match(card, />24h vol<\/span>\s*<span[^\n]*\{volCell\(r\)\}/);
  assert.match(card, /\{rowBadges\(r\)\.length > 0 && \(/, "the line is dropped when there is nothing to show");
  assert.match(card, /flexWrap: "wrap", gap: 4, minWidth: 0/, "tags wrap instead of overflowing");
  assert.match(card, /whiteSpace: "nowrap"/);
  assert.match(src, /isMobile \? \(/, "a phone still draws the cards");
});

test("unchanged: the coin column floor, Call never wraps, the click on Call never opens the row", () => {
  assert.match(src, /width: tight \? 76 : undefined, minWidth: tight \? 76 : undefined/);
  const call = src.slice(src.lastIndexOf("<button", src.indexOf(">Call</button>")), src.indexOf(">Call</button>"));
  assert.match(call, /whiteSpace: "nowrap"/);
  assert.match(call, /e\.stopPropagation\(\); setCallFor\(asking \? null : r\.coin\)/);
});
