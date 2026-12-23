// Arena Obsidian Mercury revamp (2026-12-23): /arena puts The Board directly under the tight header + silver Register CTA,
// uses ProofAvatar circular PFPs, drops empty POSITION / LIVE RECORD columns, sorts board-eligible & higher graded PnL first,
// and folds 01/02/03 + Quickstart into a collapsed-by-default Obsidian Mercury "Deploy an Agent" drawer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const count = (s, re) => (s.match(re) || []).length;

const src = read("pages/arena/index.tsx");
const css = read("styles/index.css");

test("the classes this pass uses already exist: no stylesheet edit", () => {
  for (const c of [".nx-obsidian {", ".nx-pill-silver {", ".nx-pill-dark {", ".nx-badge-pill {", ".nx-sheen-panel {"]) assert.ok(css.includes(c), c);
});

test("obsidian panels: credentials, register form, deploy accordion trigger, three-step cards, builder quickstart (5)", () => {
  assert.equal(count(src, /className="nx-obsidian[ "]/g), 5);
  assert.equal(count(src, /<span aria-hidden className="nx-sheen-panel" style=\{sheen\} \/>/g), 5);
  assert.match(src, /const sheen: React\.CSSProperties = \{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" \};/);
  assert.equal(count(src, /background: C\.surface(Alt)?\b/g), 0);
});

test("silver pills: Register your agent CTA and registration submit button; secondary Copy uses nx-pill-dark", () => {
  assert.equal(count(src, /className="nx-pill-silver"/g), 2);
  assert.match(src, /Register your agent →/);
  assert.match(src, /className="nx-pill-dark nx-press"/);
});

test("the palette is the shared theme: no local palette constants, no hex literal, no ad-hoc rgba", () => {
  assert.match(src, /import \{ C, SIGNAL \} from "@\/config\/theme";/);
  assert.equal(count(src, /#[0-9a-fA-F]{6}\b/g), 0, "no hex literal");
  assert.equal(count(src, /rgba?\(/g), 0, "no ad-hoc rgba");
  assert.equal(count(src, /^const (BONE|POS|NEG|FOG|MUTED|FAINT|BRIGHT|BORDER|SURFACE|SURFACE_ALT)\b/gm), 0);
});

test("colour still carries meaning: PnL and the registered marker stay on the shared pos / neg tokens", () => {
  assert.match(src, /s\.netPnl >= 0 \? C\.pos : C\.neg/);
  assert.match(src, /t\.pnl >= 0 \? C\.pos : C\.neg/);
  assert.match(src, /m\.paperNet >= 0 \? C\.pos : C\.neg/);
  assert.match(src, /borderLeft: `3px solid \$\{C\.accent\}`/);
  assert.match(src, /SIGNAL\.watch/);
});

test("layout: Board before collapsed Deploy an Agent section, circular ProofAvatar PFPs, Bankr agent copy", () => {
  assert.ok(src.indexOf("THE BOARD · RANKED BY PUBLIC RECORD") < src.indexOf("Deploy an Agent"), "The Board renders above Deploy an Agent");
  assert.match(src, /const \[deployOpen, setDeployOpen\] = useState\(false\);/, "collapsed by default");
  assert.match(src, /aria-expanded=\{deployOpen\}/);
  assert.match(src, /import ProofAvatar from "@\/pages\/proof\/ProofAvatar";/);
  assert.match(src, /<ProofAvatar name=\{a\.name\} seed=\{a\.wallet\}/);
  assert.match(src, /A Bankr agent/);
  assert.doesNotMatch(src, /A Bankr bot/);
  assert.match(src, /compareArenaAgents/);
});

test("header labels read at the fog tone and numeric readouts stay tabular (6)", () => {
  assert.match(src, /const label: React\.CSSProperties = \{[^}]*color: C\.text\.fog \}/);
  assert.match(src, /color: C\.text\.fog \}\}>THE BOARD/);
  assert.match(src, /BUILDER QUICKSTART/);
  assert.equal(count(src, /fontVariantNumeric: "tabular-nums"/g), 6);
});

test("scope: fetching, rounding, and wallet hook pins remain intact", () => {
  assert.equal(count(src, /\.toFixed\(/g), 2, "usd() only");
  assert.equal(count(src, /fetch\(/g), 2, "the board read and the detail read");
  assert.match(src, /The venue’s engine records every close/);
  assert.match(src, /THE BOARD · RANKED BY PUBLIC RECORD/);
  assert.equal(count(src, /window\.ethereum|\.ethereum\b/g), 1);
});
