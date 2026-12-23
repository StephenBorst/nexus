// Mobile view layouts (borst 2026-12-21): Arena two-line phone rows, Flow Map compact empty quadrants + a filter row that wraps cleanly,
// the Tools pill row's active-pill scroll + fade cue, and Smart Money's pre-load guard. Source pins, like the Mercury ones: they fail if
// the pass is undone, or if it grows past what it was meant for. Run: node --test app/lib/mobileViewLayouts.test.mjs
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

const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const arena = read("pages/arena/index.tsx");
const flow = read("pages/lab/FlowMap.tsx");
const pills = read("pages/lab/BoardPills.tsx");
const lab = read("pages/lab/index.tsx");
const smart = read("pages/lab/SmartMoneyView.tsx");

test("arena: the phone drops the 760px floor and the column header; desktop keeps both byte-for-byte", () => {
  assert.match(arena, /<div style=\{\{ minWidth: isMobile \? 0 : 760 \}\}>/);
  assert.match(arena, /\{!isMobile && <div style=\{\{ display: "grid", gridTemplateColumns: "34px 1\.6fr 1fr 90px 1\.1fr 1\.1fr", gap: 10, padding: "10px 4px 6px"/);
  assert.match(arena, /gridTemplateColumns: isMobile \? "26px minmax\(0, 1fr\)" : "34px 1\.6fr 1fr 90px 1\.1fr 1\.1fr", gap: isMobile \? "6px 10px" : 10, alignItems: isMobile \? "start" : "center"/);
});

test("arena: two lines on a phone; the wrappers are display: contents on desktop so the six cells stay direct grid children", () => {
  assert.match(arena, /const cellsWrap: React\.CSSProperties = isMobile \? \{ gridColumn: 2, display: "flex", flexWrap: "wrap"[^}]*\} : \{ display: "contents" \};/);
  assert.match(arena, /const cellBox: React\.CSSProperties = isMobile \? \{ display: "flex", flexDirection: "column"[^}]*\} : \{ display: "contents" \};/);
  assert.equal(count(arena, /<div style=\{cellsWrap\}>/g), 1, "one wrapper around position / tier / paper / live");
  assert.equal(count(arena, /<div style=\{cellBox\}>/g), 2, "paper and live");
  assert.match(arena, /\{isMobile && <span style=\{label\}>PAPER RECORD<\/span>\}<PaperCell /);
  assert.match(arena, /\{isMobile && <span style=\{label\}>LIVE RECORD<\/span>\}<StatCell s=\{a\.live\} \/>/);
});

test("arena: the cells are the same expressions, so scoring, fetching and the Mercury counts do not move", () => {
  assert.equal(count(arena, /<PaperCell /g), 1);
  assert.equal(count(arena, /<StatCell s=\{a\.live\} \/>/g), 1);
  assert.equal(count(arena, /\.toFixed\(/g), 2);
  assert.equal(count(arena, /fetch\(/g), 2);
  assert.equal(count(arena, /useEffect\(/g), 2);
  assert.equal(count(arena, /fontVariantNumeric: "tabular-nums"/g), 6);
  assert.equal(count(arena, HEX), 0);
  assert.equal(count(arena, /rgba?\(/g), 0);
  assert.match(arena, /\{a\.live \? "⛓ LIVE" : a\.mode === "PAPER" \? "PAPER" : a\.mode\}/, "tier copy unchanged");
  assert.match(arena, /: "flat"\}/, "the flat state is the same string");
});

test("flow map: an empty quadrant is one short line on a phone, and the 2x2 no longer stretches rows to match", () => {
  assert.match(flow, /const compact = useIsMobile\(\) && g\.coins\.length === 0;/);
  assert.match(flow, /padding: compact \? "8px 12px" : "10px 12px", minWidth: 0, \.\.\.\(compact \? \{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 8px" \} : \{\}\)/);
  assert.match(flow, /marginTop: compact \? 0 : 6 \}\}>/);
  assert.match(flow, /gap: 8, alignItems: isMobile \? "start" : undefined \}\}>\n\s+\{flow\.grid\.map/);
  assert.equal(count(flow, /No markets here right now/g), 2, "empty quadrants say what fills them");
});

test("flow map: the last filter pill only floats right on desktop; the silver and handoff pins stay exact", () => {
  const row = flow.slice(flow.indexOf('aria-label="Filter the markets"'), flow.indexOf("{TRAPS_LABEL}"));
  assert.ok(row.length > 200);
  assert.match(row, /marginLeft: isMobile \? 0 : "auto"/);
  assert.doesNotMatch(row, /marginLeft: "auto"/);
  assert.match(row, /background: traps \? SIGNAL\.watch : "transparent"/, "Traps stays the amber warning filter");
  assert.equal(count(flow, /nx-pill-silver/g), 3, "silver only on active filter + Bracket handoff + comment (view/window use .nx-seg)");
  assert.equal(count(flow, HEX), 2);
  assert.equal(count(flow, /rgba\(/g), 1);
  assert.equal(count(flow, /useEffect\(/g), 4);
  assert.equal(count(flow, /fetch\(/g), 0);
});

test("tools pills: BoardPills centres the active pill inside its own scroller (never the page) and fades the right edge while more is off-screen", () => {
  assert.match(pills, /row\.scrollLeft \+= b\.left - r\.left - \(r\.width - b\.width\) \/ 2;/);
  assert.doesNotMatch(pills, /scrollIntoView/, "the page never jumps");
  assert.match(pills, /\[data-board="\$\{pick\}"\]/);
  assert.match(pills, /\}, \[pick, isMobile, pills\.length\]\);/);
  assert.match(pills, /const FADE_RIGHT = "linear-gradient\(to right, black calc\(100% - 28px\), transparent 100%\)";/);
  assert.match(pills, /const fade = isMobile && more \? FADE_RIGHT : undefined;/);
  assert.match(pills, /maskImage: fade, WebkitMaskImage: fade/);
  assert.match(pills, /row\.scrollWidth - row\.clientWidth - row\.scrollLeft > 4/);
  assert.match(pills, /removeEventListener\("scroll", measure\)/);
});

test("tools pills: same group, same toggle semantics, one silver site; the Lab keeps its registry-driven row", () => {
  assert.match(pills, /role="group" aria-label="Market boards"/);
  assert.match(pills, /aria-pressed=\{on\} className=\{on \? "nx-pill-silver" : undefined\}/);
  assert.equal(count(pills, /nx-pill-silver/g), 1);
  assert.equal(count(pills, HEX), 0);
  assert.equal(count(pills, /rgba\(/g), 0);
  assert.match(pills, /minHeight: isMobile \? 30 : 36/);
  assert.match(lab, /import \{ BoardPills \} from "\.\/BoardPills";/);
  assert.match(lab, /<BoardPills pills=\{boardPills\(\)\} pick=\{pick\} onPick=\{\(id\) => setDeepBoard\(id\)\} isMobile=\{isMobile\} \/>/);
  assert.equal(count(lab, /aria-label="Market boards"/g), 0, "the row lives in one place");
  assert.equal(count(lab, /useEffect\(/g), 10, "the Lab page gained no effect");
  assert.ok(count(lab, HEX) <= 1 && count(lab, /rgba\(/g) <= 1);
});

test("smart money: the empty state waits for the first read to settle; the indexing line holds until then", () => {
  assert.match(smart, /const \[settled, setSettled\] = useState\(false\);/);
  assert.match(smart, /\} finally \{ clearTimeout\(paintDeadline\); clearTimeout\(abortCap\); setLoading\(false\); setSettled\(true\); \}/);
  assert.match(smart, /\{\(loading \|\| !settled\) && !board && !events && \(/);
  assert.match(smart, /\{settled && !loading && !board\?\.length && !events\?\.length && \(/);
  assert.match(smart, /const paintDeadline = setTimeout\(\(\) => setLoading\(false\), 2000\);/, "the watchdog is still there");
  assert.match(smart, /const abortCap = setTimeout\(\(\) => ctl\.abort\(\), 8000\);/, "and so is the abort cap that bounds the wait");
  assert.match(smart, /No wallets yet\./, "the real empty state is intact once loaded");
});

test("smart money: fetching, effects and colour literals do not grow past main", () => {
  assert.equal(count(smart, /\bfetch\(/g), 8);
  assert.equal(count(smart, /useEffect\(/g), 7);
  assert.ok(count(smart, HEX) <= 168, "hex");
  assert.ok(count(smart, /rgba\(/g) <= 2, "rgba");
  assert.equal(count(smart, /nx-pill-silver/g), 2);
});
