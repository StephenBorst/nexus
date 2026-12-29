// Pins the Obsidian Mercury pass on lab/components.tsx (SectionHeader, EmptyState) and the Runs / Smart Money / Feed
// views (Step 4a). Source pins, not rendered tests: the exact counts below are intentional. If one moves, the change
// should say why. Nothing here weakens any existing pin; other suites keep owning their own files.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const comp = read("../pages/lab/components.tsx");
const agent = read("../pages/lab/AgentView.tsx");
const smart = read("../pages/lab/SmartMoneyView.tsx");
const feed = read("../pages/feed/index.tsx");
const count = (s, re) => (s.match(re) || []).length;
const HEX = /#[0-9a-fA-F]{3,8}\b/g;
// Counts taken from origin/main before this PR (the tarball the branch was cut from).
const ORIG = {
  "comp": {
    "hex": 25,
    "rgba": 0,
    "tab": 0,
    "fetch": 0,
    "effect": 1,
    "toFixed": 18,
    "risk": 0,
    "bracket": 0
  },
  "agent": {
    "hex": 413,
    "rgba": 0,
    "tab": 0,
    "fetch": 6,
    "effect": 2,
    "toFixed": 25,
    "risk": 2,
    "bracket": 0
  },
  "smart": {
    "hex": 174,
    "rgba": 2,
    "tab": 2,
    "fetch": 8,
    "effect": 7,
    "toFixed": 8,
    "risk": 0,
    "bracket": 8
  },
  "feed": {
    "hex": 123,
    "rgba": 2,
    "tab": 3,
    "fetch": 8,
    "effect": 12,
    "toFixed": 18,
    "risk": 0,
    "bracket": 0
  },
  "tableSkeletonSha": "dc7b5016d0fb9277ff774cc43f013f03a3c1a51e"
};
const VIEWS = { agent, smart, feed };

const slice = (s, from, to) => {
  const i = s.indexOf(from);
  assert.ok(i >= 0, `missing ${from}`);
  const j = to ? s.indexOf(to, i + from.length) : s.length;
  return s.slice(i, j < 0 ? s.length : j);
};

test("SectionHeader: eyebrow and note use fog ink, and it stays unframed", () => {
  const sh = slice(comp, "export function SectionHeader", "// ─── Coachmark");
  assert.equal(count(sh, /C\.text\.muted/g), 0, "no muted ink left in the header");
  assert.equal(count(sh, /color: C\.text\.fog/g), 2, "eyebrow + note");
  assert.doesNotMatch(sh, /nx-obsidian|nx-sheen-panel/);
});

test("EmptyState: zero hex literals, fog ink, and the frame is opt-in (framed defaults to false)", () => {
  const es = slice(comp, "export function EmptyState");
  assert.equal(count(es, /(?<!&)#[0-9a-fA-F]{3,8}\b/g), 0, "no hex literal in EmptyState (the &#9632; entity is not a colour)");
  assert.equal(count(es, /rgba\(/g), 0);
  assert.match(es, /framed = false/, "default is unframed so framed callers never double-frame");
  assert.match(es, /framed\?: boolean/);
  assert.match(es, /className=\{framed \? "nx-obsidian" : undefined\}/);
  assert.match(es, /\{framed && <span aria-hidden className="nx-sheen-panel" style=\{EMPTY_SHEEN\} \/>\}/);
  assert.match(es, /color: C\.text\.fog, fontFamily: sans \? "var\(--nx-font-ui\)" : "var\(--nx-font-mono\)"/);
  for (const t of ["C.borderStrong", "C.accent", "C.text.faint"]) assert.ok(es.includes(t), `${t} replaces a literal`);
  assert.equal(count(comp, /nx-obsidian/g), 1, "one obsidian literal in components.tsx");
  assert.equal(count(comp, /nx-sheen-panel/g), 1);
  assert.match(comp, /const EMPTY_SHEEN[^;]*pointerEvents: "none"/, "the sheen is click-proof");
});

test("no caller of EmptyState passes framed yet (it only lands where it will not double-frame)", () => {
  for (const [name, src] of Object.entries(VIEWS)) assert.doesNotMatch(src, /<EmptyState[^>]*\bframed\b/, name);
});

test("TableSkeleton is byte-identical to main", async () => {
  const { createHash } = await import("node:crypto");
  const i = comp.indexOf("export function TableSkeleton");
  const j = comp.indexOf("\nexport ", i + 10);
  assert.equal(createHash("sha1").update(comp.slice(i, j)).digest("hex"), ORIG.tableSkeletonSha);
});

test("exact obsidian + click-proof sheen counts on the three views", () => {
  // Agent dropped the redundant Your setup obsidian strip under AGENT BLUEPRINT (4 -> 3).
  const want = { agent: 3, smart: 1, feed: 1 };
  for (const [name, src] of Object.entries(VIEWS)) {
    assert.equal(count(src, /className="nx-obsidian"/g), want[name], `${name} obsidian panels`);
    assert.equal(count(src, /className="nx-sheen-panel"/g), want[name], `${name} sheen layers (one per obsidian panel)`);
    assert.match(src, /const SHEEN: React\.CSSProperties = \{[^}]*pointerEvents: "none"/, `${name} sheen never catches a click`);
    assert.equal(count(src, /<span aria-hidden className="nx-sheen-panel" style=\{SHEEN\} \/>/g), want[name], `${name} sheen is aria-hidden`);
  }
});

test("exact .nx-pill-silver counts: only selected chips and toggles, never links or action shortcuts", () => {
  // Agent: the active preset chip (1). Smart Money: Watchlist-only toggle + Ask Nexus primary CTA + the copy dialog's Copy LONG / SHORT (dark, so the side reads) (3).
  assert.equal(count(agent, /nx-pill-silver/g), 1);
  assert.equal(count(smart, /nx-pill-silver/g), 3);
  // Feed: one helper literal, 7 call sites (the sort chips became one pill 2026-12-25): Filters toggle (1), status chips (1), direction chips (1),
  // and the four mobile view pills (feed / ranks / coins / following, which only wear it on mobile).
  assert.equal(count(feed, /nx-pill-silver/g), 1);
  assert.equal(count(feed, /silverCls\(/g), 7);
  assert.match(feed, /const silverCls = \(on: boolean\): string \| undefined => \(on \? "nx-pill-silver" : undefined\)/);
  for (const [name, src] of Object.entries(VIEWS)) assert.doesNotMatch(src, /<(a|Link)\b[^>]*nx-pill-silver/, `${name}: no silver on links`);
  // Active silver pill and inactive dark glass pill own their fills and rims: inline styles must not override them.
  assert.match(agent, /className=\{on \? "nx-pill-silver" : "nx-pill-dark"\}/);
  assert.match(smart, /className=\{watchOnly \? "nx-pill-silver" : "nx-pill-dark"\}/);
  assert.match(feed, /background: active \? undefined : "none",\n    border: active \? undefined : /);
});

test("fog ink on headers and sub-heads, tabular-nums on the numeric readouts", () => {
  assert.match(agent, /color: C\.text\.fog, letterSpacing: "0\.18em", textTransform: "uppercase", marginBottom: 8 \}\}>Automate/);
  assert.doesNotMatch(agent, />Your setup</, "redundant Your setup strip was removed under AGENT BLUEPRINT");
  assert.match(smart, /THE WALLETS <span style=\{\{ color: C\.text\.fog \}\}>/);
  assert.match(feed, /color: C\.text\.fog, marginTop: 3 \}\}>\{s\.label\}/);
  assert.equal(count(agent, /tabular-nums/g), ORIG.agent.tab + 1, "leaderboard readouts (Your setup removed)");
  assert.equal(count(smart, /tabular-nums/g), ORIG.smart.tab + 1, "ROI");
  assert.equal(count(feed, /tabular-nums/g), ORIG.feed.tab + 1, "calls count");
});

test("zero new colour literals: hex and rgba counts never grow past main", () => {
  for (const [name, src] of Object.entries(VIEWS)) {
    assert.ok(count(src, HEX) <= ORIG[name].hex, `${name}: hex ${count(src, HEX)} > ${ORIG[name].hex}`);
    assert.ok(count(src, /rgba\(/g) <= ORIG[name].rgba, `${name}: rgba grew`);
  }
  assert.ok(count(comp, HEX) <= ORIG.comp.hex - 5, "components.tsx lost the five EmptyState literals");
});

test("behaviour and copy are untouched: fetches, effects, toFixed, risk sizing and the bracket handoff keep their counts", () => {
  for (const [name, src] of Object.entries({ ...VIEWS, comp })) {
    const o = ORIG[name];
    assert.equal(count(src, /\bfetch\(/g), o.fetch, `${name} fetch`);
    assert.equal(count(src, /useEffect\(/g), o.effect, `${name} effects`);
    assert.equal(count(src, /toFixed\(/g), o.toFixed, `${name} toFixed`);
    assert.equal(count(src, /RISK_PER_TRADE_MAX_USD/g), o.risk, `${name} risk sizing`);
    assert.equal(count(src, /bracket/gi), o.bracket, `${name} bracket handoff`);
  }
});

test("paper-first and live-order guards were not touched by this pass", () => {
  assert.ok(agent.includes("PAPER"));
  assert.match(agent, /Arm in PAPER first/);
});
