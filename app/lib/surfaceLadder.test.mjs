// The Lab + Feed surface ladder (borst 2026-12-25): canvas → recessed → raised, one set of values, no grey box round a table.
// Run: node --test app/lib/surfaceLadder.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const theme = read("../config/theme.ts"), css = read("../styles/index.css");
const step = (k) => new RegExp(`${k}: "(#[0-9a-f]{6})"`).exec(theme.slice(theme.indexOf("export const SURFACE")))[1];

test("three steps, the same in theme.ts and in the CSS both routes read", () => {
  assert.deepEqual([step("canvas"), step("recessed"), step("raised")], ["#050608", "#121417", "#181b20"]);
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
    assert.doesNotMatch(s, /#0a0a0b|#08090b|#0f0f11|#141416/i, `${f}: no off-ladder grey`);
  }
});

test("Every market: bare rows on a phone and tablet; one 18px hairline card on the shared rails on a desktop, on the page's own black", () => {
  const table = read("../pages/lab/MarketTable.tsx");
  assert.doesNotMatch(table, /nx-obsidian|nx-recessed|SURFACE\./, "no strip or raised fill");
  const at = css.indexOf(".nx-mkt-card {"), media = css.lastIndexOf("@media", at);
  assert.ok(css.slice(media, at).startsWith("@media (min-width: 1024px)"), "desktop only");
  assert.equal(css.split(".nx-mkt-card {").length, 2, "and nowhere else");
  assert.doesNotMatch(css, /\.nx-mkt \{[^}]*max-width/, "the shared page rails set the width");
  const card = css.slice(at, css.indexOf("}", at));
  assert.match(card, /border: 1px solid var\(--nx-border\); border-radius: 18px;/);
  assert.doesNotMatch(card, /background|shadow/, "no fill, no gloss");
});

test("the Lab header's grain and sheen are backgrounds only: nothing to lay out, stack or fetch", () => {
  const at = css.indexOf(".nx-lab-head {"), head = css.slice(at, css.indexOf("\n}", at));
  assert.match(read("../pages/lab/index.tsx"), /<header className="nx-lab-head"/);
  assert.match(head, /url\("data:image\/svg\+xml,/);
  assert.match(head, /linear-gradient\(112deg/);
  assert.doesNotMatch(head, /position|isolation|filter:|animation|url\("?(https?:)?\//);
  const alphas = [...head.matchAll(/rgba\(255,255,255,([\d.]+)\)/g)].map((m) => Number(m[1]));
  assert.ok(Math.max(...alphas) <= 0.03, "matte: never over 3% white");
  assert.ok(!css.includes(".nx-lab-head::"), "no pseudo-element");
});

test("what floats is raised: the Crowd sheet, the trader dialog, the toasts", () => {
  assert.match(css, /:is\(\.nx-obsidian\[role="dialog"\], \.nx-raised\) \{ background: var\(--nx-raised\)/);
  assert.match(read("../pages/lab/CrowdSheet.tsx"), /role="dialog" aria-modal="true"[^>]*className="nx-obsidian"/);
  for (const f of ["PaperToasts", "TraderDetail", "SimCreditsBadge"]) assert.match(read(`../pages/lab/${f}.tsx`), /background: SURFACE\.raised/, f);
});
