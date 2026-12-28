// PR 3 (borst 2026-12-20, ui/briefing-redesign): the Briefing's hero + tiles and the Board's meta bar, OI column and pills.
// The helpers are unit tests; the layout is pinned as source text (no layout harness exists), like marketSnapshotMercury.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { splitHeadline, heroSubtitle, sharedAction } from "./briefingHero.mjs";
import { hasOiDelta, boardGridCols, OI_FLOOR_PCT } from "./briefingBoard.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const brief = read("../pages/lab/NexusBriefing.tsx");
const board = read("../pages/lab/DecisionBoard.tsx");

test("splitHeadline: symbol, play and the funding number; anything else stays a plain headline", () => {
  assert.deepEqual(splitHeadline("DOGE · FADE SHORT · +11%/yr"), { symbol: "DOGE", action: "FADE SHORT", actionable: true, value: "+11%", unit: "/yr" });
  assert.deepEqual(splitHeadline("SOL · FADE LONG · -45%/yr"), { symbol: "SOL", action: "FADE LONG", actionable: true, value: "-45%", unit: "/yr" });
  assert.deepEqual(splitHeadline("BTC · WATCH · +4%/yr"), { symbol: "BTC", action: "WATCH", actionable: false, value: "+4%", unit: "/yr" });
  assert.deepEqual(splitHeadline("1000PEPE · FADE SHORT"), { symbol: "1000PEPE", action: "FADE SHORT", actionable: true, value: null, unit: null }, "an unread rate is no number, never 0%");
  for (const t of ["ETH funding is elevated (+5%/yr). Within its range", "7 of 12 markets up", "doge · FADE SHORT · +11%/yr", "DOGE · FADE SIDEWAYS · +1%/yr", "", null, undefined]) assert.equal(splitHeadline(t), null, String(t));
});

test("heroSubtitle: drops only the plain-fade grade sentence (the Board's panel carries it once)", () => {
  const d = "Funding is stretched vs its own range. The fade is a mechanical rule, not measured yet. The plain funding fade measures PREDICTIVE, beats random entries (4,963 samples). Callers lean long. Your shorts: 5 of 9 won.";
  assert.equal(heroSubtitle(d), "Funding is stretched vs its own range. The fade is a mechanical rule, not measured yet. Callers lean long. Your shorts: 5 of 9 won.");
  assert.equal(heroSubtitle("Funding is stretched vs its own range."), "Funding is stretched vs its own range.");
  const only = "The plain funding fade measures NOISE (50 samples).";
  assert.equal(heroSubtitle(only), only, "never leaves the hero with no subtitle");
  assert.equal(heroSubtitle(null), "");
  assert.equal(heroSubtitle("  "), "");
});

test("sharedAction: one link only when every tile has the same one", () => {
  const a = { action: { label: "Market Intel", tab: "intel" } };
  assert.deepEqual(sharedAction([a, { action: { label: "Market Intel", tab: "intel" } }]), { label: "Market Intel", tab: "intel" });
  assert.equal(sharedAction([a, { action: { label: "Forecasts", tab: "intel" } }]), null, "different label: each keeps its own");
  assert.equal(sharedAction([a, { action: { label: "Market Intel", tab: "agent" } }]), null, "different place");
  assert.equal(sharedAction([a, {}]), null, "one tile has no link");
  assert.equal(sharedAction([a]), null, "a single tile keeps its own");
  assert.equal(sharedAction([]), null);
  assert.equal(sharedAction(null), null);
});

test("hasOiDelta / boardGridCols: the OI Δ column leaves when every cell would be a dash, and returns with any move", () => {
  assert.equal(OI_FLOOR_PCT, 0.05);
  assert.equal(hasOiDelta([]), false);
  assert.equal(hasOiDelta(null), false);
  assert.equal(hasOiDelta([{ oiChange: 0 }, { oiChange: 0.04 }, { oiChange: -0.049 }]), false);
  assert.equal(hasOiDelta([{ oiChange: NaN }, { oiChange: undefined }, {}]), false, "unread is not data");
  assert.equal(hasOiDelta([{ oiChange: 0 }, { oiChange: 0.05 }]), true);
  assert.equal(hasOiDelta([{ oiChange: -2.5 }]), true, "a drop is data too");
  const withOi = boardGridCols(true).split(" ");
  const without = boardGridCols(false).split(" ");
  assert.equal(withOi.length - without.length, 1);
  assert.ok(withOi.includes("54px") && !without.includes("54px"));
  assert.deepEqual(withOi.filter((t) => t !== "54px"), without, "the other tracks do not move");
  assert.equal(without[without.length - 1], "34px", "the action track stays last");
});

test("the Briefing: an obsidian hero with the sheen overlay and a rail, two obsidian tiles, one shared link, Ask Nexus in the footer", () => {
  const parts = brief.slice(brief.indexOf("const PILL_ACTION"), brief.indexOf("function GroupLabel("));
  assert.ok(parts.length > 500, "found the new components");
  assert.equal((brief.match(/className="nx-obsidian"/g) || []).length, 2, "hero + tile");
  assert.match(parts, /<span aria-hidden className="nx-sheen-panel" style=\{\{ position: "absolute", inset: 0/);
  assert.match(parts, /width: 3, borderRadius: "0 2px 2px 0", background: rail/, "the left accent rail");
  assert.match(parts, /fontVariantNumeric: "tabular-nums"/);
  assert.match(parts, /head\.actionable \? PILL_ACTION : PILL_WATCH/);
  assert.match(parts, /PILL_ACTION[^\n]*border: `1px solid \$\{C\.text\.fog\}`/);
  assert.doesNotMatch(parts.slice(parts.indexOf("const PILL_WATCH"), parts.indexOf("const PILL_WATCH") + 300), /border:/, "WATCH is plain text");
  assert.doesNotMatch(parts, /#[0-9a-fA-F]{3,8}\b|C\.warn|C\.neg|C\.pos/, "ink only, no new hex");
  assert.doesNotMatch(brief, /InsightRow/);
  assert.match(brief, /const tiles = queue\.slice\(1\);\s*const shared = sharedAction\(tiles\);/);
  assert.match(brief, /showLink=\{!shared\}/, "a tile shows its own link only when there is no shared one");
  assert.match(brief, /onSelectTab\(shared\.tab as TabId\)/);
  assert.match(brief, /repeat\(auto-fit, minmax\(min\(100%, 220px\), 1fr\)\)/, "two up on desktop, stacked on a phone");
  // what the other pins rely on stays
  assert.match(brief, /Facts, not advice/);
  assert.match(brief, /Ask Nexus about this/);
  assert.match(brief, /nexus:assistant-ask/);
  assert.match(brief, /marginLeft: "auto"/, "Ask Nexus stays pinned right in the footer");
  assert.doesNotMatch(brief, /fadeFamilyLine|(grades|measures) PREDICTIVE/, "the grade sentence is not restated by the briefing component");
});

test("the Board: one meta bar (count · Scoreboard) above the sort pills, the method behind a toggle, nothing dropped", () => {
  assert.equal((board.match(/to="\/proof"/g) || []).length, 1, "one Scoreboard link");
  assert.ok(board.indexOf('to="/proof"') < board.indexOf(">SORT<"), "the bar sits above the sort pills");
  assert.match(board, /\{hideHeader && <>\{noteText\}/, "the count lives in the bar when the Lab row carries the title");
  assert.match(board, /aria-expanded=\{howOpen\}/);
  assert.match(board, /How this works/);
  const panel = board.slice(board.indexOf("{howOpen && ("), board.indexOf("{/* Sort controls."));
  for (const s of ["only when the crowd is", "Public facts, never advice", "Not measured yet.", "fadeLine ?", "Other reads: callers", "your live call"]) assert.ok(panel.includes(s), s);
  assert.equal((board.match(/fadeLine \?/g) || []).length, 1, "the grade sentence renders once, inside the panel");
  assert.match(board, /\$\{signals && fadeN > 0 \? ` · \$\{fadeN\} FADE` : ""\}/);
});

test("the Board table: OI Δ auto-hides, numerics are right-aligned tabular, the active sort pill is silver, FADE is a pill and WATCH is not", () => {
  assert.match(board, /const showOi = hasOiDelta\(rows\);\s*const cols = boardGridCols\(showOi\);/);
  assert.equal((board.match(/\{showOi && </g) || []).length, 2, "the header cell and the row cell");
  assert.match(board, /!\(Math\.abs\(r\.oiChange\) >= OI_FLOOR_PCT\)/, "one floor, shared with the helper; NaN reads as a dash");
  assert.match(board, /const numCell: React\.CSSProperties = \{ justifyContent: "flex-end", textAlign: "right", fontVariantNumeric: "tabular-nums" \}/);
  assert.ok((board.match(/\.\.\.numCell/g) || []).length >= 6, "three headers + three cells");
  assert.match(board, /className=\{sort === mode \? "nx-pill-silver" : undefined\}/);
  assert.doesNotMatch(board, /background: sort === mode \? C\.surface/);
  assert.equal((board.match(/style=\{\{ \.\.\.fadePill, color: sideColor\(r\.play\.dir, C\.accent\) \}\}/g) || []).length, 2, "desktop and phone rows");
  const watch = board.slice(board.indexOf('r.play.klass === "WATCH"'), board.indexOf('r.play.klass === "WATCH"') + 400);
  assert.doesNotMatch(watch, /fadePill/);
  assert.doesNotMatch(board, /\bagree\b|confluence/i, "boardWords pins stay true");
});
