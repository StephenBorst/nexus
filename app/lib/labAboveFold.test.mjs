// Above-the-fold pass 2026-12-06 (display only): ticker first, ONE status bar, a compact onboarding bar, the sign note on the
// stats row, no empty caller-record banner, and a restrained sheen behind Spot / Lab / Feed / Proof. Source-pinned.
// Run: node --test app/lib/labAboveFold.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the Lab's ticker is the first thing under the site nav, before the header", () => {
  const s = src("app/pages/lab/index.tsx");
  assert.ok(s.indexOf("<NexusTicker") > 0 && s.indexOf("<NexusTicker") < s.indexOf("<header"), "ticker before the header");
  assert.equal((s.match(/<NexusTicker/g) || []).length, 1);
});

test("one status bar: the market story + the regime, no paper chips (2026-12-06, story 2026-12-22)", () => {
  const s = src("app/pages/lab/index.tsx");
  assert.match(s, /<LabStatusBar\b/);
  assert.doesNotMatch(s, /<RegimeLine \/>|<PaperCoinChips|<LabPipelineBar/);
  const b = src("app/pages/lab/LabStatusBar.tsx");
  assert.match(b, /useRegime\(\)/);
  assert.match(b, /useStory\(\)/);
  assert.doesNotMatch(b, /usePipelineLine|pipeline/, "the stage counts left the bar");
  assert.doesNotMatch(b, /useOpenChips|PaperChipsRow/, "open paper runs have ONE home: the Hero Table");
  assert.match(b, /justifyContent: "space-between"/);
  assert.match(b, /flexWrap: "wrap"/);
});

test("onboarding is one compact line by default, expandable, skippable", () => {
  const s = src("app/pages/lab/Onboarding.tsx");
  assert.match(s, /lab_onboard_open/);
  assert.match(s, /done<\/span>/);
  assert.match(s, /Next: \{next\.label\}/);
  assert.match(s, /"Expand"/);
  assert.match(s, /"Skip"/);
  assert.match(s, /height: 34/, "tap height = the Lab tab pill");
  assert.match(s, /fontFamily: "var\(--nx-font-ui\)", fontSize: 12\.5, fontWeight: 500, height: 34/);
  assert.match(s, /allDone \|\| !open \? null/, "the full list renders only when opened");
});

test("the sign note rides the stats row; no standalone note row", () => {
  const s = src("app/pages/lab/index.tsx");
  assert.match(s, /aside=\{<LabStatsNote/);
  assert.doesNotMatch(s, /\{connected && <LabStatsNote/);
  assert.match(src("app/pages/lab/LabHeader.tsx"), /marginLeft: isMobile \? 0 : "auto"/);
});

test("zero graded calls: no caller-record banner; the board link lives in the header", () => {
  const st = src("app/pages/lab/LabStanding.tsx");
  assert.doesNotMatch(st, /No graded calls yet/);
  assert.match(st, /return null;/);
  assert.match(src("app/pages/lab/LabHeader.tsx"), /The board ↗/);
});

test("the sheen: pure CSS, 4-7% white, behind content, never catches a click, fades out", () => {
  const css = src("app/styles/index.css");
  const block = css.slice(css.indexOf(".nx-sheen {"));
  assert.match(block, /pointer-events: none/);
  assert.match(block, /z-index: -1/);
  assert.match(block, /isolation: isolate/);
  assert.match(block, /mask-image: linear-gradient\(180deg, #000 0%, rgba\(0,0,0,0\.55\) 55%, transparent 100%\)/);
  const alphas = [...block.matchAll(/rgba\(255,255,255,(0?\.\d+)\)/g)].map((m) => Number(m[1]));
  assert.ok(alphas.length > 0 && Math.max(...alphas) <= 0.07, "never brighter than 7% white");
  for (const [f, hit] of [["app/pages/lab/index.tsx", /className="nx-sheen"/], ["app/pages/token/Index.tsx", /className="nx-sheen"/], ["app/pages/feed/index.tsx", /className="nx-sheen"/], ["app/pages/proof/index.tsx", /className="nx-sheen"/]]) {
    assert.match(src(f), hit, `${f} wears the sheen`);
  }
});

test("Crowd fee PRICED FAIR rows size to their text, never a fixed 176/138px track (2026-12-06)", () => {
  const src = readFileSync(new URL("../pages/lab/MispricedBoard.tsx", import.meta.url), "utf8");
  assert.match(src, /"64px minmax\(24px, 1fr\) auto auto"/);
  assert.doesNotMatch(src, /56px 1fr 138px|176px 36px/);
});
