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
  assert.doesNotMatch(tsx, /\{path\.length > 1 && <polyline/, "never every coin's trail at once (the polish pass's rule)");
});

test("labels: diamonds tell the label pass their size", () => {
  assert.match(tsx, /r: pt\.paper \? 8 : undefined/);
});
