// Flow Map "alive" pass: the paper-read pulse, hover spotlight and trails, pinned at the source level (the page is a dumb renderer).
// Run: node --test app/lib/flowMapAlive.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tsx = readFileSync(new URL("../pages/lab/FlowMap.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");

test("pulse: a 3s ring on paper-read diamonds only, opacity + scale only, off under reduced motion", () => {
  assert.match(tsx, /\{p\.paper \? <circle className="nx-paper-pulse"/, "the ring is drawn only where a read holds a paper trade");
  assert.equal((tsx.match(/nx-paper-pulse/g) || []).length, 1, "one ring site, nothing else pulses");
  assert.match(css, /\.nx-paper-pulse \{[^}]*animation: nx-paper-pulse 3s ease-out infinite/);
  const kf = css.match(/@keyframes nx-paper-pulse \{[\s\S]*?\n\}/);
  assert.ok(kf, "keyframes exist");
  assert.doesNotMatch(kf[0], /\b(width|height|top|left|margin|filter|box-shadow)\b/, "compositor-friendly properties only");
  assert.match(kf[0], /transform: scale/);
  assert.match(kf[0], /opacity: 0\.28/, "low opacity");
  const blocks = css.split("@media (prefers-reduced-motion: reduce)").slice(1).map((b) => b.slice(0, b.indexOf("\n}")));
  assert.ok(blocks.some((b) => /\.nx-paper-pulse[^{]*\{ animation: none; \}/.test(b) && /\.nx-paper-pulse \{ opacity: 0; \}/.test(b)), "reduced motion: no animation and no ring");
});

test("hover: mouse and keyboard focus only (never a touch), others dim to 25%, hairline crosshairs to both axes, readout highlighted", () => {
  assert.match(tsx, /onPointerEnter=\{\(e\) => \{ if \(e\.pointerType === "mouse"\) onHover\(p\.coin\)/);
  assert.match(tsx, /onPointerLeave=\{\(e\) => \{ if \(e\.pointerType === "mouse"\) onHoverEnd\(p\.coin\)/);
  assert.match(tsx, /matches\(":focus-visible"\)/);
  assert.match(tsx, /opacity=\{hov \? \(on \? 1 : 0\.25\) : sel && !on \? 0\.45 : 1\}/);
  assert.match(tsx, /y2=\{cy\}/, "vertical hairline to the price axis");
  assert.match(tsx, /x2=\{cx\}/, "horizontal hairline to the OI axis");
  assert.match(tsx, /color: hp \? C\.text\.bright : C\.text\.fog/, "the hovered coin's readout is the bright one");
  assert.match(tsx, /\{shown\.detail \?\? shown\.line\}/, "the readout is the server's finished string");
  assert.match(tsx, /aria-pressed=\{pinned\}/, "a click still pins; hover never changes what is selected");
});

test("trails: the payload's prior points are drawn as a fading line for the active coin, no new backend field", () => {
  assert.match(tsx, /path\.slice\(1\)\.map\(\(t, i\) =>/);
  assert.match(tsx, /opacity=\{0\.2 \+ \(0\.7 \* \(i \+ 1\)\) \/ \(path\.length - 1\)\}/, "older segments fainter");
  assert.doesNotMatch(tsx, /\{path\.length > 1 && <polyline/, "the full-strength trail is never drawn for every coin at once (the polish pass's rule; the rest wear only the faint ambient segments below)");
});

test("ambient trails: every coin at rest wears a faint, static, 3-segment trail; the active coin's stays clearly stronger", () => {
  const num = (n) => Number((tsx.match(new RegExp("const " + n + " = ([0-9.]+);")) || [])[1]);
  const pts = num("AMBIENT_TRAIL_POINTS"), w = num("AMBIENT_TRAIL_W"), lo = num("AMBIENT_TRAIL_MIN_OPACITY"), hi = num("AMBIENT_TRAIL_MAX_OPACITY");
  for (const [n, v] of Object.entries({ pts, w, lo, hi })) assert.ok(Number.isFinite(v), "constant " + n + " exists");
  assert.equal(pts, 3, "three trail points, joined to now = at most 3 segments per coin");
  assert.match(tsx, /\.\.\.p\.trail\.slice\(-AMBIENT_TRAIL_POINTS\), p\.pos/, "the ambient path is the payload's trail capped at 3, plus now");
  assert.match(tsx, /\{!on && ambientPath\.length > 1 && ambientPath\.slice\(1\)\.map\(\(t, i\) =>/, "every coin that is not the active one; the active coin never draws both");
  assert.equal((tsx.match(/key=\{`amb/g) || []).length, 1, "one ambient draw site");
  // hierarchy: the loudest ambient segment is fainter than the faintest active one, and thinner
  assert.ok(lo > 0 && lo < hi, "ambient opacity fades older to newer");
  assert.match(tsx, /opacity=\{AMBIENT_TRAIL_MIN_OPACITY \+ \(\(AMBIENT_TRAIL_MAX_OPACITY - AMBIENT_TRAIL_MIN_OPACITY\) \* \(i \+ 1\)\) \/ \(ambientPath\.length - 1\)\}/);
  const activeMin = 0.2 + 0.7 / pts; // the active trail's faintest segment: opacity 0.2 + 0.7 * (i + 1) / (path.length - 1), i = 0, 3 segments
  assert.ok(hi < activeMin, "the loudest ambient segment (" + hi + ") is fainter than the faintest active one (" + activeMin.toFixed(2) + ")");
  assert.ok(hi < 0.3, "and fainter than the active coin's 0.3 polyline underlay");
  const activeW = Number((tsx.match(/key=\{`seg\$\{i\}`\}[^>]*strokeWidth=\{([0-9.]+)\}/) || [])[1]);
  assert.ok(activeW > w, "ambient stroke (" + w + ") is thinner than the active one (" + activeW + ")");
  // cost + motion: static SVG only, no hit area, nothing for prefers-reduced-motion to switch off
  const site = tsx.slice(tsx.indexOf("{!on && ambientPath.length > 1"), tsx.indexOf("Subtle fading 4h trail dots"));
  assert.ok(site.length > 100, "found the ambient draw site");
  assert.match(site, /pointerEvents="none"/, "never steals a tap from the coin's hit circle");
  assert.doesNotMatch(site, /className|animation|transition|<animate|requestAnimationFrame|setInterval|useEffect/, "static: no animation of any kind, so reduced motion is satisfied by construction");
  assert.doesNotMatch(css, /nx-(flow-)?ambient/, "no ambient stylesheet class, so nothing needs a reduced-motion override");
  assert.doesNotMatch(tsx, /requestAnimationFrame|setInterval/, "the Flow Map still has no frame loop");
});

test("labels: diamonds tell the label pass their size", () => {
  assert.match(tsx, /r: pt\.paper \? 8 : undefined/);
});
