// Pins the Obsidian Mercury pass on the remaining Lab tool views and page-owned overlays (Step 4b): the go-live dialog,
// the X import dialog, the trader sheet, the command palette, the Shelf (strategy library + community board), the Contrarians
// readouts and the /proof plain-words legend. Source pins, not rendered tests: the exact counts are intentional. If one moves,
// the change should say why. Nothing here weakens any existing pin; other suites keep owning their own files.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const S = {
  arming: read("../pages/lab/LiveArmingConfirm.tsx"), ximport: read("../components/XImportDialog.tsx"), trader: read("../pages/lab/TraderDetail.tsx"),
  palette: read("../pages/lab/CommandPalette.tsx"), shelf: read("../pages/lab/AgentStrategyLibrary.tsx"), contra: read("../pages/feed/Contrarians.tsx"), proof: read("../pages/proof/index.tsx"),
};
const count = (s, re) => (s.match(re) || []).length;
// Counts taken from origin/main before this PR (the tarball the branch was cut from).
const ORIG = {
  "arming": {
    "hex": 0,
    "rgba": 1,
    "fetch": 0,
    "effect": 2,
    "toFixed": 0,
    "minH": 3,
    "onClick": 4,
    "onKeyDown": 0,
    "mono": 3
  },
  "ximport": {
    "hex": 0,
    "rgba": 1,
    "fetch": 1,
    "effect": 2,
    "toFixed": 0,
    "minH": 0,
    "onClick": 9,
    "onKeyDown": 1,
    "mono": 11
  },
  "trader": {
    "hex": 33,
    "rgba": 1,
    "fetch": 1,
    "effect": 1,
    "toFixed": 4,
    "minH": 0,
    "onClick": 2,
    "onKeyDown": 0,
    "mono": 15
  },
  "palette": {
    "hex": 24,
    "rgba": 2,
    "fetch": 0,
    "effect": 3,
    "toFixed": 0,
    "minH": 0,
    "onClick": 3,
    "onKeyDown": 2,
    "mono": 6
  },
  "shelf": {
    "hex": 38,
    "rgba": 0,
    "fetch": 0,
    "effect": 0,
    "toFixed": 0,
    "minH": 0,
    "onClick": 7,
    "onKeyDown": 0,
    "mono": 6
  },
  "contra": {
    "hex": 10,
    "rgba": 0,
    "fetch": 1,
    "effect": 1,
    "toFixed": 0,
    "minH": 0,
    "onClick": 1,
    "onKeyDown": 1,
    "mono": 5
  },
  // 2026-12-23: proof effects 3 -> 2 (the paper-verdicts read left with the verdicts)
  "proof": {
    "hex": 15,
    "rgba": 0,
    "fetch": 1,
    "effect": 2,
    "toFixed": 3,
    "minH": 1,
    "onClick": 11,
    "onKeyDown": 8,
    "mono": 23
  }
};

// 2026-12-23: /proof's 5 caller/agent/desk row cards (Verified callers, Our engine callers, Autonomous agents, Arena, Desks)
// moved onto .nx-obsidian .nx-obsidian-interactive + click-proof sheen (proof: 1 legend -> 6 shells). Match the base class token
// so the -interactive modifier isn't double-counted as a second shell.
const OBSIDIAN_SHELL = /\bnx-obsidian(?![-\w])/g;
test("exact obsidian counts: dialogs, sheets and /proof list rows framed once; Contrarians left alone", () => {
  const want = { arming: 1, ximport: 1, trader: 1, palette: 1, shelf: 2, contra: 0, proof: 6 };
  for (const [k, n] of Object.entries(want)) assert.equal(count(S[k], OBSIDIAN_SHELL), n, k + " obsidian count");
});

test("every obsidian shell carries one click-proof sheen layer (aria-hidden, no pointer events), none anywhere else", () => {
  for (const k of Object.keys(S)) {
    assert.equal(count(S[k], /className="nx-sheen-panel"/g), count(S[k], OBSIDIAN_SHELL), k + " sheen layers match obsidian shells");
    if (count(S[k], OBSIDIAN_SHELL) > 0) {
      assert.match(S[k], /const SHEEN: import\("react"\)\.CSSProperties = \{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" \};/, k + " SHEEN is click-proof");
      assert.equal(count(S[k], /<span aria-hidden className="nx-sheen-panel" style=\{SHEEN\} \/>/g), count(S[k], OBSIDIAN_SHELL), k + " sheen is aria-hidden");
    }
  }
});

test("the shells keep their positioning, scrolling, backdrops and dialog semantics", () => {
  for (const k of ["arming", "ximport", "trader", "palette"]) {
    assert.match(S[k], /role="dialog" aria-modal="true"|role="dialog"\s+aria-modal="true"|role="dialog" aria-modal="true"/, k + " still a modal dialog");
    assert.match(S[k], /position: "fixed", inset: 0/, k + " backdrop unchanged");
    assert.equal(count(S[k], /role="presentation"/g), 1, k + " one backdrop");
  }
  assert.match(S.trader, /overflowY: "auto"/);
  assert.match(S.ximport, /overflowY: "auto"/);
  assert.match(S.palette, /overflow: "hidden", overflowX: "clip"/);
});

test("exact silver counts: only the two Shelf toggles that hold a state, each with aria-pressed; none on links or shortcuts", () => {
  assert.equal(count(S.shelf, /"nx-pill-silver"/g), 2);
  assert.equal(count(S.shelf, /aria-pressed=/g), 2);
  assert.equal(count(S.ximport, /nx-pill-silver/g), 1, "ximport: selected Long/Short toggle wears .nx-pill-silver");
  for (const k of ["arming", "trader", "palette", "contra", "proof"]) assert.equal(count(S[k], /nx-pill-silver/g), 0, k + " has no silver");
  // The silver pill owns its fill and rim: the old inline ones are unset only while selected.
  assert.equal(count(S.shelf, /background: undefined, border: undefined/g), 3);
  // Primary actions stay primary buttons, never silver.
  assert.equal(count(S.shelf, /btnPrimary/g), 5);
});

test("fog ink on muted sub-heads and labels", () => {
  assert.match(S.arming, /color: C\.text\.fog, marginTop: 4, lineHeight: 1\.5 \}\}>\{l\.note\}/);
  assert.match(S.ximport, /fontSize: 12\.5, color: C\.text\.fog, marginTop: 4, lineHeight: 1\.5 \}\}>\s*Turn a setup/);
  assert.equal(count(S.trader, /color: C\.text\.fog/g), 3, "trader label + two sub-heads");
  assert.equal(count(S.shelf, /C\.text\.fog/g), 5, "shelf: two titles, two sub-heads, the idle Share toggle");
  assert.equal(count(S.arming, /C\.text\.muted/g), 1, "arming keeps one muted line (the wallet-signature note)");
});

test("tabular-nums on the numeric readouts", () => {
  assert.equal(count(S.arming, /tabular-nums/g), 1, "live-risk values");
  assert.equal(count(S.trader, /tabular-nums/g), 5, "four lifetime stats plus the per-market realized");
  assert.equal(count(S.contra, /tabular-nums/g), 3, "rank, avg R, edge");
});

test("Contrarians rows stay click targets with their own look: no frame, no silver", () => {
  assert.equal(count(S.contra, /role="link"/g), 1);
  assert.equal(count(S.contra, /nx-obsidian|nx-sheen-panel|nx-pill-silver/g), 0);
});

test("zero new colour literals: hex and rgba counts never grow past main", () => {
  for (const k of Object.keys(S)) {
    assert.ok(count(S[k], /#[0-9a-fA-F]{3,8}\b/g) <= ORIG[k].hex, k + " hex " + count(S[k], /#[0-9a-fA-F]{3,8}\b/g) + " > " + ORIG[k].hex);
    assert.ok(count(S[k], /rgba?\(/g) <= ORIG[k].rgba, k + " rgba grew");
  }
});

test("behaviour is untouched: fetches, effects, toFixed, handlers, tap targets and keyboard handling keep their counts", () => {
  for (const k of Object.keys(S)) {
    assert.equal(count(S[k], /\bfetch\(/g), ORIG[k].fetch, k + " fetch");
    assert.equal(count(S[k], /useEffect\(/g), ORIG[k].effect, k + " effects");
    assert.equal(count(S[k], /toFixed\(/g), ORIG[k].toFixed, k + " toFixed");
    assert.equal(count(S[k], /minHeight: 40/g), ORIG[k].minH, k + " minHeight: 40 pins");
    assert.equal(count(S[k], /onKeyDown/g), ORIG[k].onKeyDown, k + " keyboard handling");
    assert.equal(count(S[k], /onClick=/g), ORIG[k].onClick, k + " click handlers");
  }
});

test("the live-arming gate is byte-for-byte the same decision: canGo, preflight, both buttons and the signature note", () => {
  assert.match(S.arming, /const canGo = check\.state === "ready" && \(keyOnly \|\| preflightOk\) && key\.ok && !working;/);
  assert.match(S.arming, /\/preflight/);
  assert.match(S.arming, /Stay on paper/);
  assert.match(S.arming, /disabled=\{!canGo\}/);
  assert.match(S.arming, /Your wallet may ask for one more signature to confirm going live\./);
  assert.match(S.arming, /background: C\.accent, border: \`1px solid \$\{C\.accent\}\`/);
});

test("Shelf keeps one primary action per strategy and the paper-only clone", () => {
  assert.equal(count(S.shelf, /CLONE_LABEL/g), 3);
  assert.equal(count(S.shelf, /mode: "PAPER"/g), 2);
});

test("trader sheet keeps its sticky header fill (the dialog's own raised step) and the quick-trade guard surface is unchanged", () => {
  assert.match(S.trader, /position: "sticky", top: 0, background: SURFACE\.raised/);
  assert.equal(count(S.trader, /TrackedRecordCard/g), 4);
});

test("proof legend: the one flat panel in the page shell is obsidian; the shell, fold and edge cards are not re-framed", () => {
  assert.equal(count(S.proof, /aria-label="What the words mean" className="nx-obsidian"/g), 1);
  assert.equal(count(S.proof, /className="nx-sheen"/g), 1, "the page keeps its single page-level sheen");
});
