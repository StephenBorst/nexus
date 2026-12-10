// Lab polish PR 2 (borst 2026-12-04): the Wire's quiet line, state-change accents, Run this on paper.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shelfConfig } from "./strategyShelf.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("Run this on paper: the Shelf's exact paper config, started in one tap, never judged", () => {
  const prefill = read("../utils/agentPrefill.ts");
  assert.match(prefill, /export function runReadOnPaper[\s\S]*shelfConfig\(\{ kind: "read", id: axis \}\)[\s\S]*\{ replaceFilters: true, start: true \}/);
  assert.match(prefill, /never judged/);
  for (const r of REGISTERED_READS) {
    const cfg = shelfConfig({ kind: "read", id: r.axis });
    if (!cfg) continue;
    assert.equal(cfg.mode, "PAPER", `${r.axis}: paper only`);
    assert.equal(cfg.invertSignal, false, `${r.axis}: never inverted`);
  }
  const page = read("../pages/proof/PaperRun.tsx");
  assert.match(page, /canRunOnPaper\(axis\) && /, "only for a read with a paper config");
  assert.match(page, />\s*Run this on paper\s*</);
  // borst 2026-12-10: the Wire's open-runs card (and its button) is gone; the drawer's pinned read card runs it now.
  const insp = read("../components/InspectorSections.tsx");
  assert.match(insp, /openPaperLink\(/, "the one paper link (callLink.mjs paperHref), which runs runReadOnPaper");
});

test("the Wire's quiet state is one live line; Latest paper trades stays, the open-runs card is gone (2026-12-10)", () => {
  const wire = read("../pages/lab/TheWire.tsx");
  assert.match(wire, /const quietNow = !!split && split\.newCount === 0;/);
  assert.match(wire, /className="nx-pulse"/, "the pulse stops for people who turn motion off (index.css)");
  assert.match(wire, /\{newLine && !quietNow && <Marker/);
  assert.match(wire, /LATEST PAPER TRADES/, "kept");
  assert.doesNotMatch(wire, /PAPER TRADES OPEN NOW/, "open runs live on the Hero Table");
  assert.match(wire, /r\.kind === "NEWS" \? rowFrame : \{ \.\.\.rowFrame, boxShadow: `inset 2px 0 0 \$\{C\.borderStrong\}` \}/, "state changes carry a quiet rule, in a hairline tone, never a colour");
  const css = read("../styles/index.css");
  assert.match(css, /prefers-reduced-motion[\s\S]*\.nx-pulse/);
});
