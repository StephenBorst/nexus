// Clone to Paper in the Inspector drawer (borst 2026-12-07, docs/clone-to-paper-inspector-spec.md). Source-pinned:
// the button lives on the pinned read's card only, shows only for a read with a paper config, reuses openPaperLink,
// closes the drawer, and adds no start / signing / live-mode logic of its own.
// Run: node --test app/lib/inspectorClonePaper.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const inspector = src("app/components/InspectorSections.tsx");
// The PinnedRead function body, up to the next top-level function.
const pinnedStart = inspector.indexOf("function PinnedRead(");
const pinnedEnd = inspector.indexOf("function RawNumbers(");
const pinned = inspector.slice(pinnedStart, pinnedEnd);

test("PinnedRead is found and InspectorSections hands it onLeave", () => {
  assert.ok(pinnedStart > 0 && pinnedEnd > pinnedStart, "PinnedRead block located");
  assert.match(inspector, /<PinnedRead data=\{data\} pinned=\{pinned\} onLeave=\{onLeave\} \/>/);
});

test("the button renders only for a pinned read that has a paper config (canRunOnPaper), never a dead button", () => {
  assert.match(inspector, /import \{[^}]*canRunOnPaper[^}]*\} from "@\/utils\/agentPrefill"/);
  assert.match(pinned, /canRunOnPaper\(r\.axis\) && \(/);
  // The early returns that mean "no pinned read" stay ahead of the button.
  assert.ok(pinned.indexOf("if (!pinned || !data) return null;") < pinned.indexOf("Clone to Paper"));
  assert.ok(pinned.indexOf("if (!r) return null;") < pinned.indexOf("Clone to Paper"));
  assert.equal((inspector.match(/>\s*Clone to Paper\s*</g) || []).length, 1, "one button, in one place");
});

test("it sits under the Rule line, full width, at least 44px tall", () => {
  assert.ok(pinned.indexOf("Rule: <SideWords text={r.rule} />") > 0);
  assert.ok(pinned.indexOf("Rule: <SideWords text={r.rule} />") < pinned.indexOf("Clone to Paper"), "under the Rule line");
  assert.match(pinned, /width: "100%"/);
  assert.match(pinned, /minHeight: 44/);
});

test("a tap is openPaperLink(read, navigate), then the drawer closes through onLeave", () => {
  assert.match(inspector, /import \{[^}]*openPaperLink[^}]*\} from "@\/utils\/agentPrefill"/);
  assert.match(pinned, /const navigate = useNavigate\(\);/);
  assert.match(pinned, /openPaperLink\(r\.axis, navigate\) && onLeave/);
  assert.match(pinned, /onLeave\(\)/);
});

test("the hook runs before the early returns (same order every render)", () => {
  assert.ok(pinned.indexOf("useNavigate()") < pinned.indexOf("if (!pinned || !data) return null;"));
});

test("no live path, no start / signing / position logic, no inversion, no new storage in the button", () => {
  assert.doesNotMatch(pinned, /AUTONOMOUS|ASSISTED|mode:|invertSignal|deployToAgent|runReadOnPaper|startPaper|activateAgent|localStorage|fetch\(/);
});

test("the link it opens is the paper link, and AgentView's start path still sends no order (paper or a dry run) and never over an open position", () => {
  const prefill = src("app/utils/agentPrefill.ts");
  assert.match(prefill, /export function openPaperLink\(axis: string, navigate: \(to: string\) => void\): boolean/);
  assert.match(prefill, /canRunOnPaper\(axis\) \? paperHref\(axis\) : null/);
  const link = src("app/lib/callLink.mjs");
  assert.match(link, /tab: "agent", paper: axis/);
  const agent = src("app/pages/lab/AgentView.tsx");
  assert.match(agent, /if \(!placesNoOrders\(cfg\.mode\) \|\| cfg\.invertSignal\) return;/);
  assert.match(agent, /if \(openPosition\) \{/);
});
