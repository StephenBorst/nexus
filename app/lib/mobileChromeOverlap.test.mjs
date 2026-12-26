// Mobile chrome pass 2026-12-21: the Lab stats row (2 columns on a phone, legible dashes), the market tape (one edge fade, the x
// outside the mask) and the ◆ launcher (hides on a downward scroll, phones only). Source-pinned + the scroll rule.
// Run: node --test app/lib/mobileChromeOverlap.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextScrollHidden, SCROLL_HIDE_MIN_Y, SCROLL_HIDE_STEP } from "./scrollHide.mjs";
import { launcherPlacement } from "./launcherRules.mjs";

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const count = (s, re) => (s.match(re) || []).length;

test("#1 stats row: 2 columns on a phone, the desktop track is unchanged, dashes use the muted ink", () => {
  const h = src("app/pages/lab/LabHeader.tsx");
  assert.match(h, /gridTemplateColumns: isMobile \? "repeat\(2, minmax\(0, 1fr\)\)" : \`repeat\(\${stats\.length\}, minmax\(0, max-content\)\)\`/);
  assert.doesNotMatch(h, /repeat\(3, 1fr\)/);
  assert.match(h, /const color = num == null \? C\.text\.muted :/);
  assert.doesNotMatch(h, /C\.text\.faint/, "no faint ink left in the header");
  assert.match(h, /whiteSpace: "nowrap" \}\}>\{label\}/, "labels stay on one line");
  assert.equal(count(h, /\{ label: string/g) + count(h, /stats: StatRow\[\]/g), 2, "LabStats API unchanged");
});

test("#1 the worker's null rule and the page's six stats are untouched; no loading copy was added", () => {
  const lab = src("app/pages/lab/index.tsx");
  for (const l of ["OPEN TRADES", "FINISHED TRADES", "WIN RATE", "LOCKED IN", "STILL RUNNING", "CASH AVAILABLE"]) assert.ok(lab.includes(`label: "${l}"`), l);
  assert.equal(count(lab, /label: "[A-Z ]+", num:/g), 6);
  assert.doesNotMatch(src("app/pages/lab/LabHeader.tsx"), /[Ll]oading|[Ff]etching/);
});

test("#2 tape: ONE edge fade (the 24 px mask on the viewport), the old 40-72 px gradient overlays are gone", () => {
  const t = src("app/components/NexusTicker.tsx");
  assert.equal(count(t, /maskImage:/g), 1);
  assert.equal(count(t, /WebkitMaskImage:/g), 1);
  assert.equal(count(t, /linear-gradient\(90deg|linear-gradient\(270deg/g), 0, "no second fade");
  assert.equal(count(t, /pointerEvents: "none"/g), 0);
  // the mask sits on the viewport that wraps the track, not on the outer shell the x lives in
  const shell = t.slice(t.indexOf('className="nx-ticker"'), t.indexOf("maskImage:"));
  assert.match(shell, /<div style=\{\{\s*flex: "1 1 auto", minWidth: 0/);
  assert.doesNotMatch(shell, /position: "absolute"/);
});

test("#2 tape: the x is a flex sibling AFTER the masked viewport, 40 px wide, never absolutely placed over the text", () => {
  const t = src("app/components/NexusTicker.tsx");
  assert.match(t, /<\/div>\s*\{onDismiss && \(\s*(\/\/[^\n]*\n\s*)*<button type="button" onClick=\{onDismiss\}/);
  const btn = t.slice(t.indexOf('aria-label="Hide the market tape"'), t.indexOf(">×</button>"));
  assert.match(btn, /flex: "0 0 40px", width: 40, height: "100%"/);
  assert.doesNotMatch(btn, /position: "absolute"|transform:/);
  assert.equal(count(t, /onDismiss/g), 5, "x wiring: prop, type, guard, handler, comment");
  assert.match(t, /aria-label="Live market tape"/);
  assert.match(t, /\.nx-ticker:hover \.nx-ticker-track \{ animation-play-state: paused; \}/, "pause on hover kept");
  assert.match(t, /useLiveRows\(\)/);
});

test("#2 tape: callers unchanged (Lab thin + dismiss, Feed plain)", () => {
  assert.match(src("app/pages/lab/index.tsx"), /<NexusTicker thin onDismiss=\{\(\) => setTapeHidden\(true\)\} \/>/);
  assert.match(src("app/pages/feed/index.tsx"), /<NexusTicker \/>/);
});

test("#4 scroll rule: down past the top hides, any up or the top shows, small moves keep state", () => {
  const base = { hidden: false };
  assert.equal(nextScrollHidden({ ...base, prevY: 200, y: 200 + SCROLL_HIDE_STEP }), true);
  assert.equal(nextScrollHidden({ ...base, prevY: 200, y: 200 + SCROLL_HIDE_STEP - 1 }), false, "a small drag does not hide");
  assert.equal(nextScrollHidden({ hidden: true, prevY: 200, y: 203 }), true, "a small move keeps it hidden");
  assert.equal(nextScrollHidden({ hidden: true, prevY: 400, y: 399 }), false, "any upward move shows it at once");
  assert.equal(nextScrollHidden({ hidden: true, prevY: 90, y: SCROLL_HIDE_MIN_Y }), false, "near the top it is always shown");
  assert.equal(nextScrollHidden({ hidden: false, prevY: 0, y: 40 }), false, "downward but still inside the top zone");
  assert.equal(nextScrollHidden({ hidden: true, prevY: -10, y: -2 }), false, "iOS rubber-band above the top");
  assert.equal(nextScrollHidden({ hidden: true, prevY: NaN, y: 300 }), true, "bad input keeps the state");
  assert.equal(nextScrollHidden({ hidden: false, prevY: 300, y: NaN }), false);
});

test("#4 launcher: still mounted and visible on /arena, /analyze and pages under /feed (phone); hidden on /proof; desktop orb unchanged", () => {
  for (const pathname of ["/feed/trader/0x1", "/arena", "/analyze"]) assert.equal(launcherPlacement({ pathname, isMobile: true }), "tab", pathname);
  assert.equal(launcherPlacement({ pathname: "/proof", isMobile: true }), "hidden", "/proof phone");
  for (const pathname of ["/feed", "/proof", "/arena"]) assert.equal(launcherPlacement({ pathname, isMobile: false }), "orb", pathname);
});

test("#4 scroll-hide is wired into orbHidden, phones only, and the hook is the per-container capture listener", () => {
  const a = src("app/components/NexusAssistant.tsx");
  assert.match(a, /import \{ useScrollDownHide \} from "@\/hooks\/useScrollDownHide";/);
  assert.match(a, /const typing = useTypingFocus\(isMobile && !open\);/, "typing rule untouched");
  assert.match(a, /const scrollHidden = useScrollDownHide\(isMobile && !open\);/, "phones only, and not while the panel is open");
  assert.match(a, /const orbHidden = typing \|\| scrollHidden;/);
  assert.equal(count(a, /orbHidden/g), 6, "orbHidden: one declaration + the five style reads");
  assert.doesNotMatch(a, /useHideOnScrollDown/);
  assert.doesNotMatch(a, /No scroll-hide/);
  const hook = src("app/hooks/useScrollDownHide.ts");
  assert.match(hook, /if \(!enabled\) \{ setHidden\(false\); return; \}/);
  assert.match(hook, /new WeakMap<object, number>\(\)/, "each scroll container tracked on its own");
  assert.match(hook, /\{ capture: true, passive: true \}/);
  assert.match(hook, /removeEventListener\("scroll", onScroll, true\)/);
  assert.match(hook, /nextScrollHidden\(\{ hidden: cur, prevY: prev, y \}\)/);
  const rules = src("app/lib/launcherRules.mjs");
  assert.match(rules, /Scroll-fade \(2026-12-21\): phones only/);
  assert.doesNotMatch(rules, /Scroll-fade for every page is parked/);
});

test("zero new hex literals or rgba strings in the touched files", () => {
  for (const f of ["app/pages/lab/LabHeader.tsx", "app/hooks/useScrollDownHide.ts", "app/lib/scrollHide.mjs"]) {
    assert.equal(count(src(f), /#[0-9a-fA-F]{3,8}\b/g), 0, f);
  }
  assert.equal(count(src("app/components/NexusTicker.tsx"), /#[0-9a-fA-F]{3,8}\b/g), 0, "NexusTicker");
});
