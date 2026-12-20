// PR 1a (borst 2026-12-20, ui/obsidian-mercury-header): the obsidian / mercury surface utilities and the Lab header lockup.
// Source-text pins, like labDesktopFit / labDesktopPolish: they hold the rules that keep the ratchets green and the header's
// existing assertions true (DOM text "The Lab", the tab row's inset and 1 px overlap).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const css = src("../styles/index.css");
const header = src("../pages/lab/LabHeader.tsx");

const from = css.indexOf("/* ═══ Obsidian / mercury surfaces");
const to = css.indexOf("/* Brand sheen (2026-12-06)");
const block = css.slice(from, to);

test("the obsidian block exists and sits before .nx-sheen (labAboveFold pins every white alpha after it at 7%)", () => {
  assert.ok(from > 0 && to > from, "block present, ahead of the sheen");
  assert.ok(css.indexOf(".nx-sheen {") > to);
});

test("surface utilities: obsidian glass, silver pill, diagonal sheen, chrome tab", () => {
  for (const cls of [".nx-obsidian {", ".nx-pill-silver {", ".nx-pill-silver::after", ".nx-sheen-panel {", ".nx-labtab::after", ".nx-labtab::before"]) {
    assert.ok(block.includes(cls), `${cls} defined`);
  }
  assert.match(block, /\.nx-obsidian \{[^}]*inset 0 1px 0 rgba\(255,255,255,0\.10\)/, "glass has a 1px top-edge specular");
  assert.match(block, /\.nx-pill-silver \{[^}]*inset 0 -1px 0 rgba\(255,255,255,/, "pill has a lower-edge rim");
});

test("no raw hex, no hue: tokens and white / black alpha only", () => {
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, "no hex literal");
  for (const m of block.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
    const [r, g, b] = [+m[1], +m[2], +m[3]];
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 7, `grayscale only: ${m[0]}`);
  }
});

test("the diagonal sheen is 4 to 7% white; the glow is a soft shadow, not a neon blur", () => {
  const panel = block.slice(block.indexOf(".nx-sheen-panel {"), block.indexOf(".nx-labtab {"));
  const alphas = [...panel.matchAll(/rgba\(255,255,255,(0?\.\d+)\)/g)].map((m) => Number(m[1])).filter((a) => a > 0);
  assert.ok(alphas.length > 0 && Math.max(...alphas) <= 0.07 && Math.min(...alphas) >= 0.02, "sheen alphas stay in 2-7%");
  for (const m of block.matchAll(/box-shadow:[^;]*?(\d+)px (\d+)px (\d+)px/g)) assert.ok(Number(m[3]) <= 10, `blur <= 10px: ${m[0]}`);
});

test("hover transitions are switched off under prefers-reduced-motion", () => {
  const mq = block.slice(block.indexOf("@media (prefers-reduced-motion: reduce)"));
  for (const cls of [".nx-obsidian", ".nx-pill-silver", ".nx-labtab::before", ".nx-labtab::after"]) assert.ok(mq.includes(cls), `${cls} in the reduced-motion rule`);
  assert.match(mq, /transition: none/);
});

test("header: sans, tracked, uppercase by CSS; the DOM text stays \"The Lab\"; no serif", () => {
  assert.match(header, /<h1[^>]*>\s*The Lab\s*<\/h1>/);
  assert.match(header, /<h1 style=\{\{[^}]*fontFamily: UI[^}]*textTransform: "uppercase"/);
  assert.match(header, /<h1 style=\{\{[^}]*letterSpacing: "0\.18em"/);
  assert.doesNotMatch(header, /SERIF/);
  assert.doesNotMatch(header, /THE LAB/, "the uppercase is CSS, not typed");
});

test("header: one fixed 58px row, a hairline divider between the title and the tabs", () => {
  assert.match(header, /height: inline \? 58 : undefined/);
  assert.match(header, /padding: isMobile \? "14px 14px 10px" : inline \? "0 20px" : "18px 20px 12px"/);
  assert.match(header, /\{inline && <span aria-hidden="true" style=\{\{[^}]*width: 1, height: 24/);
});

test("tabs: primary wears the chrome bar, secondary steps down, the old pins hold", () => {
  assert.match(header, /className=\{secondary \? undefined : "nx-labtab"\}/);
  assert.match(header, /display: "inline-flex", alignItems: "center", height: 59/);
  assert.match(header, /borderBottom: secondary \? `1px solid \$\{active \? C\.text\.fog : "transparent"\}` : "none"/);
  assert.match(header, /fontSize: secondary \? 12 : 15\.5/);
  assert.match(header, /padding: inline \? 0 : "0 20px", marginBottom: -1/, "labDesktopFit pin: the row sits 1px over the rule");
  assert.match(header, /const inline = !isMobile && !!tabs;/);
});

test("phone: the active pill wears the silver pill class and keeps its 34px height", () => {
  assert.match(header, /className=\{active \? "nx-pill-silver" : undefined\}/);
  assert.match(header, /height: 34, padding: "0 13px", borderRadius: 17/);
});
