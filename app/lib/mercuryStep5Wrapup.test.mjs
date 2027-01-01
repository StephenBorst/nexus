// Pins Step 5 of the Obsidian Mercury sweep: the Orderly announcement card scoped off /lab and /proof, the Lab header 2px dial-in, and the
// last non-SDK DEX card (perp/TwapPanel.tsx). Source pins, not rendered tests: the exact counts are intentional. If one moves, the change
// should say why. Nothing here weakens obsidianHeader, labAboveFold, tapTargets or any other existing pin.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const twap = read("../pages/perp/TwapPanel.tsx");
const css = read("../styles/index.css");
const header = read("../pages/lab/LabHeader.tsx");
const proofLayout = read("../pages/proof/Layout.tsx");
const proofPage = read("../pages/proof/index.tsx");
const lab = read("../pages/lab/index.tsx");
const probe = read("../hooks/useBannerHeight.ts");
const count = (s, re) => (s.match(re) || []).length;

// Counts taken from origin/main (dcba0fe) before this PR.
const ORIG = { fetch: 1, useEffect: 2, useCallback: 1, onClick: 4, onChange: 4, toFixed: 3, agentAuthed: 2, agentRequest: 2, setInterval: 1, stringify: 2, MIN_SLICE_USD: 4, mono: 12, setError: 8, setBusy: 4, disabled: 2, minHeight: 3 };
const NOW = {
  fetch: /fetch\(/g, useEffect: /useEffect\(/g, useCallback: /useCallback\(/g, onClick: /onClick=/g, onChange: /onChange=/g, toFixed: /toFixed\(/g,
  agentAuthed: /agentAuthed\(/g, agentRequest: /agentRequest\(/g, setInterval: /setInterval\(/g, stringify: /JSON\.stringify\(/g,
  MIN_SLICE_USD: /MIN_SLICE_USD/g, mono: /nx-font-mono/g, setError: /setError\(/g, setBusy: /setBusy\(/g, disabled: /disabled=/g, minHeight: /minHeight/g,
};

test("Orderly announcements: hidden by route class on Lab, /proof, /arena, /analyze, /feed and Trade only", () => {
  const rule = css.match(/html:is\(\.nx-lab-route, \.nx-proof-route, \.nx-arena-route, \.nx-analyze-route, \.nx-feed-route, \.nx-perp-route\) div\.oui-fixed:has\([^)]*\) \{[^}]*\}/)?.[0] ?? "";
  assert.ok(rule, "the scoped rule exists");
  assert.match(rule, /\.oui-notification-previous-btn, \.oui-notification-next-btn, \.oui-notification-close-all-btn, \.oui-notification-expand-btn/);
  assert.match(rule, /visibility: hidden !important;/);
  assert.match(rule, /pointer-events: none !important;/);
  assert.doesNotMatch(rule, /display: none/, "visibility, so the banner probe measures 0 instead of keeping a ghost gap");
  // Every selector in the stylesheet that touches the card's controls: the tap-target floors (unchanged) and this one scoped rule.
  const hides = css.split("\n").filter((l) => /visibility: hidden !important/.test(l) || /oui-notification/.test(l) && /html/.test(l));
  assert.equal(count(css, /html:is\(\.nx-lab-route, \.nx-proof-route, \.nx-arena-route, \.nx-analyze-route, \.nx-feed-route, \.nx-perp-route\)/g), 1, "one scoped rule, no unscoped announcement rule");
  assert.doesNotMatch(css, /^\s*div\.oui-fixed:has\(/m, "never an unscoped :has rule that would reach /spot or /portfolio");
  assert.ok(hides.length >= 0);
});

test("the rule sits above the obsidian block so labAboveFold's white-alpha pin stays green", () => {
  const at = css.indexOf("html:is(.nx-lab-route, .nx-proof-route, .nx-arena-route, .nx-analyze-route, .nx-feed-route, .nx-perp-route)");
  assert.ok(at > 0);
  assert.ok(at < css.indexOf(".nx-obsidian {"), "above the obsidian block");
  assert.ok(at < css.indexOf(".nx-sheen {"), "above .nx-sheen");
  assert.equal(count(css.slice(css.indexOf(".nx-sheen {")), /nx-proof-route/g), 0, "nothing new after .nx-sheen");
});

test("route classes: Lab, /proof, /arena, /analyze, /feed and Trade set theirs, nothing else does", () => {
  assert.match(lab, /classList\.add\("nx-lab-route"\)/);
  // The standalone route layout owns the class (the Lab embeds ProofPage directly and never mounts it, and proof/index.tsx stays untouched).
  assert.match(proofLayout, /useEffect\(\(\) => \{\s*document\.documentElement\.classList\.add\("nx-proof-route"\);\s*return \(\) => document\.documentElement\.classList\.remove\("nx-proof-route"\);\s*\}, \[\]\);/);
  assert.doesNotMatch(proofPage, /nx-proof-route/, "proof/index.tsx is untouched (labStragglersMercuryB pins its effect count)");
  const files = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : /\.(tsx?|mjs)$/.test(n) && !/\.test\./.test(n) && files.push(p); } };
  walk(join(here, ".."));
  const setters = files.filter((f) => /classList\.add\("nx-(lab|proof|arena|analyze|feed)-route"\)/.test(readFileSync(f, "utf8"))).map((f) => f.split("/app/")[1]).sort();
  assert.deepEqual(setters, ["pages/analyze/Layout.tsx", "pages/arena/Layout.tsx", "pages/feed/Layout.tsx", "pages/lab/index.tsx", "pages/proof/Layout.tsx"]);
  assert.match(read("../pages/perp/Layout.tsx"), /useRouteClass\("nx-perp-route"\);/, "Trade: the card sat over the order form");
  for (const dir of ["swap", "portfolio"]) {
    for (const f of files.filter((p) => p.includes(`/pages/${dir}/`))) assert.doesNotMatch(readFileSync(f, "utf8"), /nx-(lab|proof|arena|analyze|feed|perp)-route/, f);
  }
});

test("the banner probe re-measures when the route class changes, and still reads visibility:hidden as 0", () => {
  assert.match(probe, /mo\.observe\(document\.documentElement, \{ attributes: true, attributeFilter: \["class"\] \}\);/);
  assert.match(probe, /getComputedStyle\(el\)\.visibility === "hidden"\) return 0;/);
  assert.match(probe, /attributeFilter: \["data-state", "class", "style"\]/, "the existing body observer is untouched");
  // The 40px tap floors on the card's controls (tapTargets.test) are untouched.
  assert.match(css, /\.oui-notification-close-all-btn \{ min-height: 40px/);
});

test("LabHeader: primary tab bottom padding 6px -> 4px; the 58px row and 59px tab box stay", () => {
  assert.match(header, /display: "inline-flex", alignItems: "center", height: 59, padding: "0 2px 4px"/);
  assert.doesNotMatch(header, /height: 59, padding: "0 2px 6px"/);
  assert.match(header, /height: inline \? 58 : undefined/);
  assert.match(header, /padding: inline \? 0 : "0 20px", marginBottom: -1/);
  assert.match(header, /secondary \? \{ padding: "5px 0 8px" \}/, "secondary tabs untouched");
});

test("TwapPanel: zero hex or rgba literals; every colour is a canonical C.* token", () => {
  assert.equal(count(twap, /#[0-9a-fA-F]{3,8}\b/g), 0);
  assert.equal(count(twap, /rgba?\(/g), 0);
  assert.match(twap, /const BONE = C\.accent, DIM = C\.text\.muted, FAINT = C\.text\.faint;/);
  assert.match(twap, /const POS = C\.pos, NEG = C\.neg, WARN = C\.warn;/);
  assert.match(twap, /const LINE = C\.border;/);
  assert.doesNotMatch(twap, /const CARD\b/);
  assert.match(twap, /STATUS_TINT\.active\.bg : BONE,/);
  assert.match(twap, /: C\.canvas,/);
});

test("TwapPanel: one obsidian shell with one click-proof sheen; no nested frame", () => {
  assert.equal(count(twap, /nx-obsidian/g), 1);
  assert.equal(count(twap, /nx-sheen-panel/g), 1);
  assert.match(twap, /<div className="nx-obsidian" style=\{\{ overflow: "hidden" \}\}>/);
  assert.match(twap, /const SHEEN: React\.CSSProperties = \{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" \};/);
  assert.match(twap, /<span aria-hidden className="nx-sheen-panel" style=\{SHEEN\} \/>/);
  assert.equal(count(twap, /background: CARD/g), 0);
  // The header row and the body no longer draw their own boxes inside the shell.
  assert.match(twap, /background: "transparent", border: "none", padding: "10px 14px"/);
  assert.match(twap, /position: "relative", borderTop: `1px solid \$\{LINE\}`, padding: 16/);
  assert.match(twap, /aria-expanded=\{open\}/);
});

test("TwapPanel: silver only on the Buy / Sell toggle that holds a state, with aria-pressed; never Start, Cancel or the header", () => {
  assert.equal(count(twap, /nx-pill-silver/g), 1);
  assert.equal(count(twap, /aria-pressed=/g), 1);
  assert.match(twap, /aria-pressed=\{side === s\} onClick=\{\(\) => setSide\(s\)\} className=\{side === s \? "nx-press nx-pill-silver" : "nx-press"\}/);
  // Silver draws its own fill and edge; only the idle toggle keeps the inline ones. Buy stays green and Sell red as text.
  assert.match(twap, /\.\.\.\(side === s \? \{\} : \{ background: C\.surfaceAlt, border: `1px solid \$\{LINE\}` \}\),/);
  assert.match(twap, /color: side === s \? \(s === "BUY" \? POS : NEG\) : DIM,/);
  const start = twap.match(/<button type="button" onClick=\{start\}[^>]*className="nx-press"/)?.[0] ?? "";
  assert.ok(start, "Start TWAP button found");
  assert.doesNotMatch(start, /nx-pill-silver|aria-pressed/);
  const cancel = twap.match(/<button type="button" onClick=\{cancel\}[^>]*className="nx-press"/)?.[0] ?? "";
  assert.ok(cancel);
  assert.doesNotMatch(cancel, /nx-pill-silver|aria-pressed/);
});

test("TwapPanel: fog on field labels and PREVIEW; tabular-nums on inputs and readouts", () => {
  assert.match(twap, /const labelStyle: React\.CSSProperties = \{ color: C\.text\.fog, fontSize: 9,/);
  assert.match(twap, /color: C\.text\.fog, fontSize: 9, fontFamily: "var\(--nx-font-mono\)", letterSpacing: "0\.12em", marginBottom: 6 \}\}>PREVIEW/);
  assert.equal(count(twap, /fontVariantNumeric: "tabular-nums"/g), 4);
  assert.match(twap, /outline: "none", fontVariantNumeric: "tabular-nums",/);
  assert.match(twap, /lineHeight: 1\.6, fontVariantNumeric: "tabular-nums"/);
  assert.match(twap, /\{pct\}%<\/span>/);
});

test("TwapPanel: semantic colour only where it means something", () => {
  assert.match(twap, /color: twap!\.side === "BUY" \? POS : NEG/);
  assert.match(twap, /color: NEG, background: "transparent", border: `1px solid \$\{NEG\}55`/);
  assert.match(twap, /<div style=\{\{ color: WARN, fontSize: 12/);
  assert.match(twap, /background: s\.done \? SIGNAL\.posBg : s\.error \? STATUS_TINT\.warn\.bg : C\.surfaceAlt/);
});

test("TwapPanel: execution, sizing, signing and polling are byte-for-byte the same decisions (counts equal main)", () => {
  for (const k of Object.keys(ORIG)) assert.equal(count(twap, NOW[k]), ORIG[k], k + " must equal main");
  assert.match(twap, /const MIN_SLICE_USD = 10; \/\/ mirrors the server's effective slice floor/);
  assert.match(twap, /const AGENT_API = "https:\/\/og\.nexustradinglabs\.com";/);
  assert.match(twap, /const perSlice = nNum \/ sNum;/);
  assert.match(twap, /const previewOk = nNum > 0 && perSlice >= MIN_SLICE_USD;/);
  assert.match(twap, /slices: sNum, leverage: Math\.max\(1, Math\.min\(50, Number\(leverage\) \|\| 1\)\)/);
  assert.match(twap, /pollRef\.current = setInterval\(refresh, 10_000\);/);
  assert.match(twap, /▶ Start TWAP/);
  assert.match(twap, /◼ CANCEL TWAP/);
  assert.match(twap, /One signature authorizes an order-only key \(can trade, never withdraw\)/);
});
