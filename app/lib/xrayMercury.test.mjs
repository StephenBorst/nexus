// X-Ray Obsidian Mercury pass (borst 2026-12-21): the /analyze page's flat panels are .nx-obsidian + a sheen, the active
// tab and the starred Watch toggles wear .nx-pill-silver, header labels read at the fog tone. Source pins, like the
// Flow Map and Proof ones: they fail if the pass is undone, or if it grows past the controls it was meant for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Read an X-Ray page file.
 * @param {string} name file name under app/pages/analyze/
 * @returns {string} the file's source text
 */
const read = (name) => readFileSync(new URL(`../pages/analyze/${name}`, import.meta.url), "utf8");

/**
 * Count regex matches in a source string.
 * @param {string} s source text
 * @param {RegExp} re a global pattern
 * @returns {number} the number of matches
 */
const count = (s, re) => (s.match(re) || []).length;

const idx = read("index.tsx");
const pan = read("XrayPanels.tsx");
const ext = read("XrayExtras.tsx");
const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");

const SHEEN = /<span aria-hidden className="nx-sheen-panel" style=\{sheen\} \/>/g;

test("the classes this pass uses already exist: no stylesheet edit", () => {
  for (const c of [".nx-obsidian {", ".nx-pill-silver {", ".nx-sheen-panel {"]) assert.ok(css.includes(c), c);
});

test("obsidian panels: index/XrayPanels stay at four; XrayExtras holds seven (Box, accordion, strip, empty preview, preview, recent, compare)", () => {
  for (const [name, src, n] of [["index.tsx", idx, 4], ["XrayPanels.tsx", pan, 4], ["XrayExtras.tsx", ext, 7]]) {
    assert.equal(count(src, /className="nx-obsidian[ "]/g), n, `${name}: ${n} obsidian surfaces`);
    assert.equal(count(src, SHEEN), n, `${name}: one sheen under each`);
    assert.match(src, /const sheen: CSSProperties = \{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" \};/, `${name}: the sheen never catches a click`);
  }
});

test("the panels no longer paint their own flat surface", () => {
  assert.doesNotMatch(pan, /const card: CSSProperties = \{[^}]*(background|border:)/, "the shared card style leaves the fill and rim to .nx-obsidian");
  assert.doesNotMatch(idx, /background: SURFACE_ALT/);
  assert.doesNotMatch(ext, /background: C\.surfaceAlt, (overflow|padding)/);
  assert.doesNotMatch(pan + idx + ext, /\bSURFACE_ALT\b/, "the flat surface constant is gone with its last use");
});

test("silver: active window tab, two starred Watch toggles, and the preview card's Open full X-Ray CTA", () => {
  assert.equal(count(pan, /nx-pill-silver/g), 1, "XrayPanels: the active window tab");
  assert.match(pan, /role="tab" aria-selected=\{on\} onClick=\{\(\) => onPick\(k\)\} className=\{on \? "nx-pill-silver" : undefined\}/);
  assert.equal(count(idx, /nx-pill-silver/g), 2, "index: the page Watch and the per-venue Watch, silver only while watching");
  assert.match(idx, /className=\{watch\.includes\(address\) \? "nx-pill-silver nx-tap" : "nx-tap"\}/);
  assert.match(idx, /className=\{watch\.includes\(orderly\.address\) \? "nx-pill-silver" : undefined\}/);
  assert.equal(count(ext, /nx-pill-silver/g), 1, "XrayExtras: Open full X-Ray preview CTA");
  assert.equal(count(idx + pan + ext, /aria-pressed=\{watch\.includes/g), 2, "a toggle that is silver says so to a screen reader");
});

test("the idle chip keeps an outlined look; only the active one is silver", () => {
  assert.match(pan, /const pillOff: CSSProperties = \{ background: "none", border: `1px solid \$\{BORDER\}` \};/);
  assert.match(pan, /\.\.\.\(on \? null : pillOff\)/);
  assert.match(idx, /\.\.\.\(watch\.includes\(address\) \? null : pillOff\)/);
  assert.match(idx, /\.\.\.\(watch\.includes\(orderly\.address\) \? null : pillOff\)/);
  assert.doesNotMatch(pan, /background: on \? BONE/, "the flat chalk-filled active tab is gone");
});

test("header labels read at the fog tone, not muted", () => {
  assert.match(pan, /const label: CSSProperties = \{[^}]*color: FOG \}/);
  assert.match(idx, /const label: CSSProperties = \{[^}]*color: FOG \}/);
  assert.match(ext, /const eyebrow = \{[^}]*color: FOG,/);
  assert.match(idx, /letterSpacing: "0\.22em", color: FOG \}\}>\{title\}/, "the board sub-head");
  assert.match(idx, /color: FOG, marginBottom: 10 \}\}>CROSS-VERIFY/);
});

test("key numeric readouts are tabular", () => {
  assert.equal(count(pan, /fontVariantNumeric: "tabular-nums"/g), 3, "the grade stat grid, the realized PnL, the Orderly book grid");
  assert.equal(count(idx, /fontVariantNumeric: "tabular-nums"/g), 4, "the verdict net, the stat grid, the venue grid, the venue net");
});

test("no new colours, no new mono buttons, and the semantic colours stay", () => {
  const hex = (s) => new Set(s.match(/#[0-9a-fA-F]{3,8}\b/g) || []);
  for (const h of ["#ededf0", "#3ecf8e", "#f7525f", "#fbbf24", "#a1a1aa", "#71717a", "#52525b", "#f4f4f5", "#232327", "#141416", "#08080a", "#0a0a0b", "#0f0f11"]) void h;
  const known = new Set(["#ededf0", "#3ecf8e", "#f7525f", "#fbbf24", "#a1a1aa", "#71717a", "#52525b", "#f4f4f5", "#232327", "#141416", "#08080a", "#0a0a0b"]);
  for (const s of [idx, pan, ext]) for (const h of hex(s)) assert.ok(known.has(h.toLowerCase()), `${h} was already in these files`);
  assert.match(pan, /color: s\.c/, "the grade stats still colour by sign");
  assert.match(idx, /color: flat \? BRIGHT : good \? POS : NEG/, "the all-time verdict keeps its green/red, flat is ink");
  assert.match(idx, /const wColor = wFlat \? BRIGHT : wv\.tone === "pos" \? POS : NEG;/, "so does the since-first-read verdict");
  assert.match(pan, /color: WARN/, "the partial-tape warning keeps its amber");
});

test("copy and logic are untouched: the header strings, the grade and the gate still come from the lib", () => {
  assert.match(idx, /eyebrow=\{XRAY_EYEBROW\}\s*title=\{XRAY_TITLE\}\s*note=\{XRAY_NOTE\}/);
  assert.match(pan, /import \{ copyGateProgress, XRAY_WINDOWS, fmtPf, liqDistancePct, closedWord, closedText \} from "@\/lib\/xrayGrade\.mjs"/);
  assert.match(pan, /◆ THE RECORD · BY WINDOW/);
  assert.match(idx, /Build your own public record\./);
});
