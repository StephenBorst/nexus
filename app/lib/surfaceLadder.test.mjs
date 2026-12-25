// The Lab + Feed surface ladder (borst 2026-12-25): canvas → recessed → raised, one set of values, no grey box round a table.
// Run: node --test app/lib/surfaceLadder.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const theme = read("../config/theme.ts"), css = read("../styles/index.css");
const step = (k) => new RegExp(`${k}: "(#[0-9a-f]{6})"`).exec(theme.slice(theme.indexOf("export const SURFACE")))[1];

test("three steps, the same in theme.ts and in the CSS both routes read", () => {
  assert.deepEqual([step("canvas"), step("recessed"), step("raised")], ["#08090b", "#121417", "#181b20"]);
  const vars = css.slice(css.indexOf("html:is(.nx-lab-route, .nx-feed-route) {"));
  const v = (k) => new RegExp(`${k}: (#[0-9a-f]{6})`).exec(vars)[1];
  assert.equal(v("--nx-canvas"), step("canvas"));
  assert.equal(v("--nx-surface"), step("canvas"), "a card is the page's own black with a hairline");
  assert.equal(v("--nx-surface-alt"), step("canvas"));
  assert.equal(v("--nx-inset"), step("recessed"));
  assert.equal(v("--nx-raised"), step("raised"));
  assert.match(theme, /export const L = \{ \.\.\.C, canvas: SURFACE\.canvas, surface: SURFACE\.canvas, surfaceAlt: SURFACE\.canvas, inset: SURFACE\.recessed \}/);
});

test("every Lab and Feed screen takes its surfaces from the ladder; none paints pure black behind a scroll", () => {
  const files = ["lab", "feed"].flatMap((d) => readdirSync(new URL(`../pages/${d}/`, import.meta.url)).filter((f) => /\.tsx?$/.test(f)).map((f) => `../pages/${d}/${f}`));
  assert.ok(files.length > 40);
  for (const f of files.filter((x) => !x.endsWith("SharePoster.tsx"))) { // the poster is an exported picture with its own colours
    const s = read(f);
    assert.doesNotMatch(s, /import \{[^}]*(?<!as )\bC\b[^}]*\} from "@\/config\/theme"/, `${f}: import { L as C }`);
    assert.doesNotMatch(s, /background: ?"#0{3}(0{3})?"/, `${f}: no literal black background`);
    assert.doesNotMatch(s, /#0a0a0b|#0f0f11|#141416/i, `${f}: no off-ladder grey`);
  }
});

test("Crowd and Every market sit on the page with hairlines: no box round either table", () => {
  const crowd = read("../pages/lab/CrowdBoard.tsx"), table = read("../pages/lab/MarketTable.tsx");
  assert.doesNotMatch(crowd, /nx-obsidian/);
  assert.match(table, /<div ref=\{setBox\} style=/, "the scroll box carries no card class");
});

test("what floats is raised: the Crowd sheet, the trader dialog, the toasts", () => {
  assert.match(css, /:is\(\.nx-obsidian\[role="dialog"\], \.nx-raised\) \{ background: var\(--nx-raised\)/);
  assert.match(read("../pages/lab/CrowdSheet.tsx"), /role="dialog" aria-modal="true"[^>]*className="nx-obsidian"/);
  for (const f of ["PaperToasts", "TraderDetail", "SimCreditsBadge"]) assert.match(read(`../pages/lab/${f}.tsx`), /background: SURFACE\.raised/, f);
});
