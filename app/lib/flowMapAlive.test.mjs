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

test("ambient trails: every coin at rest wears a faint, static, CLIPPED vector (at most 3 segments, each short); the active coin's real trail stays clearly stronger", () => {
  const num = (n) => Number((tsx.match(new RegExp("const " + n + " = ([0-9.]+);")) || [])[1]);
  const pts = num("AMBIENT_TRAIL_POINTS"), w = num("AMBIENT_TRAIL_W"), lo = num("AMBIENT_TRAIL_MIN_OPACITY"), hi = num("AMBIENT_TRAIL_MAX_OPACITY");
  const maxPx = num("AMBIENT_TRAIL_MAX_PX"), maxPhone = num("AMBIENT_TRAIL_MAX_PX_PHONE");
  for (const [n, v] of Object.entries({ pts, w, lo, hi, maxPx, maxPhone })) assert.ok(Number.isFinite(v), "constant " + n + " exists");
  assert.equal(pts, 3, "three trail points, joined to now = at most 3 segments per coin");
  assert.ok(maxPx > 0 && maxPx <= 40, "each ambient segment is clipped to a short visual length");
  assert.ok(maxPhone > 0 && maxPhone <= maxPx, "and no longer on a phone");
  assert.match(tsx, /import \{ clipTrail \} from "@\/lib\/flowTrail\.mjs";/, "the clip is the pure helper, not inline math");
  assert.match(tsx, /clipTrail\(p\.trail\.slice\(-AMBIENT_TRAIL_POINTS\)\.map\(/, "the ambient path is the payload's trail capped at 3, clipped");
  assert.match(tsx, /\{ x: px, y: py \}, phone \? AMBIENT_TRAIL_MAX_PX_PHONE : AMBIENT_TRAIL_MAX_PX\)/, "anchored at the coin's own pixel position, with the phone cap on a phone");
  assert.doesNotMatch(tsx, /ambientPath/, "the unclipped ambient path is gone");
  assert.match(tsx, /\{!on && ambient\.map\(\(s, i\) =>/, "every coin that is not the active one; the active coin never draws both");
  assert.equal((tsx.match(/key=\{`amb/g) || []).length, 1, "one ambient draw site");
  assert.match(tsx, /\{on \? p\.trail\.map\(/, "only the active coin's dots sit on its real trail points; the rest sit on the clipped vector");
  // hierarchy: the loudest ambient segment is fainter than the faintest active one, and thinner
  assert.ok(lo > 0 && lo < hi, "ambient opacity fades older to newer");
  assert.match(tsx, /opacity=\{AMBIENT_TRAIL_MIN_OPACITY \+ \(AMBIENT_TRAIL_MAX_OPACITY - AMBIENT_TRAIL_MIN_OPACITY\) \* s\.fade\}/, "opacity rides the helper's fade (1 at the coin, fainter when clipped)");
  const activeMin = 0.2 + 0.7 / pts; // the active trail's faintest segment: opacity 0.2 + 0.7 * (i + 1) / (path.length - 1), i = 0, 3 segments
  assert.ok(hi < activeMin, "the loudest ambient segment (" + hi + ") is fainter than the faintest active one (" + activeMin.toFixed(2) + ")");
  assert.ok(hi < 0.3, "and fainter than the active coin's 0.3 polyline underlay");
  const activeW = Number((tsx.match(/key=\{`seg\$\{i\}`\}[^>]*strokeWidth=\{([0-9.]+)\}/) || [])[1]);
  assert.ok(activeW > w, "ambient stroke (" + w + ") is thinner than the active one (" + activeW + ")");
  assert.match(tsx, /\{on && path\.length > 1 && path\.slice\(1\)\.map\(\(t, i\) =>/, "the active coin still draws its real, unclipped trail");
  // cost + motion: static SVG only, no hit area, nothing for prefers-reduced-motion to switch off
  const site = tsx.slice(tsx.indexOf("{!on && ambient.map("), tsx.indexOf("Subtle fading 4h trail dots"));
  assert.ok(site.length > 100, "found the ambient draw site");
  assert.match(site, /pointerEvents="none"/, "never steals a tap from the coin's hit circle");
  assert.doesNotMatch(site, /className|animation|transition|<animate|requestAnimationFrame|setInterval|useEffect/, "static: no animation of any kind, so reduced motion is satisfied by construction");
  assert.doesNotMatch(css, /nx-(flow-)?ambient/, "no ambient stylesheet class, so nothing needs a reduced-motion override");
  assert.doesNotMatch(tsx, /requestAnimationFrame|setInterval/, "the Flow Map still has no frame loop");
});

test("Mercury HUD: obsidian card with a sheen, silver active Chart / Buckets, white-alpha ticks and reticle; Traps stays amber", () => {
  assert.match(tsx, /<section aria-label="Flow map" className="nx-obsidian"/);
  assert.match(tsx, /className="nx-sheen-panel" style=\{\{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" \}\}/, "the sheen never catches a click");
  assert.match(tsx, /className=\{on \? "nx-pill-silver" : undefined\}/, "the active Chart / Buckets control wears the silver pill");
  assert.match(tsx, /background: traps \? SIGNAL\.watch : "transparent"/, "Traps stays the amber warning filter");
  assert.equal((tsx.match(/className=\{[^}]*nx-pill-silver|className="nx-pill-silver"/g) || []).length, 4, "silver on exactly four controls: the active view pill, the active window chip, the active filter chip and the Bracket handoff (Traps stays amber)");
  const hud = tsx.slice(tsx.indexOf("Mercury HUD: tick marks"), tsx.indexOf("{flow.quadrants.map"));
  assert.ok(hud.length > 100, "found the HUD block");
  assert.match(hud, /pointerEvents="none" aria-hidden/);
  assert.doesNotMatch(hud, /#[0-9a-fA-F]{3,8}\b|SIGNAL|QUAD_COLOR|C\.(pos|neg|warn)/, "white-alpha only");
  assert.doesNotMatch(hud, /className|animation|transition|<animate/, "static");
  assert.match(css, /\.nx-pill-silver \{/, "the class this uses already exists in the stylesheet");
});

test("handoff: a roomier dot target, and the pinned readout's two buttons keep their one-tap wiring; tap again still unpins", () => {
  assert.match(tsx, /const hit = phone \? 11 : 16;/);
  assert.match(tsx, /onClick=\{\(\) => openMarket\(p\.coin\)\} style=\{handoffBtn\}>Open \{p\.coin\} →<\/button>/);
  assert.match(tsx, /className="nx-pill-silver" onClick=\{\(\) => openBracket\(b\.coin, b\.read\)\} style=\{handoffSilver\}/);
  const styles = tsx.slice(tsx.indexOf("const handoffBtn"), tsx.indexOf("const pill"));
  assert.equal((styles.match(/minHeight: 40/g) || []).length, 2, "both handoff buttons are a 40px target");
  assert.match(tsx, /onClick=\{\(\) => onSelect\(p\.coin\)\}/, "a tap on a dot still selects");
  assert.match(tsx, /onSelect=\{\(c\) => setSel\(c === sel \? null : c\)\}/, "and selecting the pinned coin clears it");
});

test("labels: diamonds tell the label pass their size", () => {
  assert.match(tsx, /r: pt\.paper \? 8 : undefined/);
});

test("Part A: the window chips add one silver control (the drawn window); the paper-read links and the unavailable chip do not", () => {
  const chips = tsx.slice(tsx.indexOf('aria-label="Time window"'), tsx.indexOf('aria-label="Filter the markets"'));
  assert.ok(chips.length > 200, "found the window chips");
  assert.equal((chips.match(/nx-pill-silver/g) || []).length, 1, "one silver site: the chip of the window that is drawn");
  assert.match(chips, /className=\{on \? "nx-pill-silver" : undefined\}/);
  assert.match(chips, /background: on \? undefined : "transparent"/, "a chip that is not drawn wears no fill of its own");
  const paper = tsx.slice(tsx.indexOf("const paperLink"), tsx.indexOf("// Distinct quadrant tokens"));
  assert.ok(paper.length > 60, "found the paper link style");
  assert.doesNotMatch(paper, /nx-pill-silver|SIGNAL|#[0-9a-fA-F]{3,8}\b/, "an outlined chip in theme tokens");
  assert.match(paper, /minHeight: 36/);
  assert.match(paper, /border: `1px solid \$\{C\.borderStrong\}`/);
  const styles = tsx.slice(tsx.indexOf("const handoffBtn"), tsx.indexOf("const pill"));
  assert.equal((styles.match(/minHeight: 40/g) || []).length, 2, "the two handoff buttons stay the only 40px styles above the chips");
  assert.doesNotMatch(chips, /requestAnimationFrame|setInterval|animation|transition/, "no motion on the chips");
});

test("Part B: Replay adds no silver control and no 40px style: its toggle, Play / Pause and Live are outlined, so the exact counts stay 4 and 2", () => {
  assert.equal((tsx.match(/className=\{[^}]*nx-pill-silver|className="nx-pill-silver"/g) || []).length, 4, "still four silver controls: the view pill, the window chip, the filter chip and the Bracket handoff");
  const styles = tsx.slice(tsx.indexOf("const handoffBtn"), tsx.indexOf("const pill"));
  assert.equal((styles.match(/minHeight: 40/g) || []).length, 2, "the two handoff buttons stay the only 40px styles");
  const bar = tsx.slice(tsx.indexOf('aria-label="Replay"'), tsx.indexOf('aria-label="Filter the markets"'));
  assert.ok(bar.length > 500, "found the replay bar");
  assert.doesNotMatch(bar, /nx-pill-silver|requestAnimationFrame|setInterval|animation|transition/);
  assert.doesNotMatch(tsx, /requestAnimationFrame|setInterval/, "auto-play is a chained timeout, not a frame loop");
});
