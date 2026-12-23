// Arena Obsidian Mercury pass (borst 2026-12-21): /arena's flat panels are .nx-obsidian + a sheen, the palette comes from the
// shared theme instead of a local copy, header labels read at the fog tone and the numeric columns are tabular. Source pins,
// like the X-Ray, Flow Map and Proof ones: they fail if the pass is undone, or if it grows past what it was meant for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Read a source file relative to app/.
 * @param {string} rel path under app/, e.g. "pages/arena/index.tsx"
 * @returns {string} the file's source text
 */
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

/**
 * Count regex matches in a source string.
 * @param {string} s source text
 * @param {RegExp} re a global pattern
 * @returns {number} the number of matches
 */
const count = (s, re) => (s.match(re) || []).length;

const src = read("pages/arena/index.tsx");
const css = read("styles/index.css");

test("the classes this pass uses already exist: no stylesheet edit", () => {
  for (const c of [".nx-obsidian {", ".nx-pill-silver {", ".nx-sheen-panel {"]) assert.ok(css.includes(c), c);
});

test("obsidian panels: exactly four, each with one click-proof sheen", () => {
  assert.equal(count(src, /className="nx-obsidian[ "]/g), 4, "credentials, register form, three-step cards, builder quickstart");
  assert.equal(count(src, /<span aria-hidden className="nx-sheen-panel" style=\{sheen\} \/>/g), 4, "one sheen under each");
  assert.match(src, /const sheen: React\.CSSProperties = \{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" \};/, "the sheen never catches a click");
  assert.equal(count(src, /background: C\.surface(Alt)?\b/g), 0, "no flat surface fill is left on a panel");
});

test("silver: Arena has no tab, filter chip or selected pill, so it wears none (the register button stays .nx-btn-primary)", () => {
  assert.equal(count(src, /nx-pill-silver/g), 0);
  assert.equal(count(src, /className="nx-btn nx-btn-primary"/g), 2, "register CTA + submit are untouched");
});

test("the palette is the shared theme: no local palette constants, no hex literal in the page", () => {
  assert.match(src, /import \{ C, SIGNAL \} from "@\/config\/theme";/);
  assert.equal(count(src, /#[0-9a-fA-F]{6}\b/g), 0, "no hex literal");
  assert.equal(count(src, /rgba?\(/g), 0, "no ad-hoc rgba");
  assert.equal(count(src, /^const (BONE|POS|NEG|FOG|MUTED|FAINT|BRIGHT|BORDER|SURFACE|SURFACE_ALT)\b/gm), 0, "no redeclared palette constant");
});

test("colour still carries meaning: PnL and the registered marker stay on the shared pos / neg tokens", () => {
  assert.match(src, /s\.netPnl >= 0 \? C\.pos : C\.neg/, "StatCell PnL");
  assert.match(src, /t\.pnl >= 0 \? C\.pos : C\.neg/, "recent trades PnL");
  assert.match(src, /m\.paperNet >= 0 \? C\.pos : C\.neg/, "operator member PnL");
  assert.match(src, /borderLeft: `3px solid \$\{C\.accent\}`/, "registered marker stays monochrome (green is for money/PnL only)");
  assert.match(src, /SIGNAL\.watch/, "tape off-tape warning");
});

test("header labels read at the fog tone", () => {
  assert.match(src, /const label: React\.CSSProperties = \{[^}]*color: C\.text\.fog \}/);
  assert.match(src, /color: C\.text\.fog \}\}>THE BOARD/);
  assert.match(src, /color: C\.text\.fog, marginBottom: 10 \}\}>BUILDER QUICKSTART/);
  assert.match(src, /color: C\.text\.fog, marginBottom: 6 \}\}>\{t\}/);
});

test("numeric readouts are tabular: rank, records, qualify + tape lines, operator and trade rows (six, no more)", () => {
  assert.equal(count(src, /fontVariantNumeric: "tabular-nums"/g), 6);
});

test("scope: scoring, fetching and copy are not touched", () => {
  assert.equal(count(src, /\.toFixed\(/g), 2, "usd() only");
  assert.equal(count(src, /fetch\(/g), 2, "the board read and the detail read");
  assert.match(src, /The venue’s engine\s+grades every close/);
  assert.match(src, /THE BOARD · RANKED BY GRADED RECORD/);
  assert.equal(count(src, /window\.ethereum|\.ethereum\b/g), 1, "the pin agentSession / agentSig already hold");
});
