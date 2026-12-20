// The Flow Map "Traps" filter (app/lib/flowTraps.mjs) and its wiring in app/pages/lab/FlowMap.tsx.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flowMap } from "./flowMap.mjs";
import { FUNDING_LONGS_PCT, FUNDING_SHORTS_PCT } from "./intelTape.mjs";
import { flowBracketOffer } from "./bracketHandoff.mjs";
import { TRAPS_LABEL, TRAPS_DIM, TRAPS_EMPTY, trapKind, isTrap, trapSet, trapRead, trapsNote, toggleTraps } from "./flowTraps.mjs";

const H = 3_600_000;
const TOP = Date.UTC(2026, 11, 14, 12, 0, 0);
const NOW = TOP + 20 * 60_000;
const series = (price, oi, hours = 8) => Array.from({ length: hours }, (_, i) => {
  const k = hours - 1 - i;
  return { t: TOP - k * H + 60_000, price: price(k), oi: oi(k), funding: 0.0001 };
});
const PRICE_DOWN = (k) => 100 * (1 + 0.01 * k);
const PRICE_UP = (k) => 100 * (1 - 0.01 * k);
const OI_UP = (k) => 1000 * (1 - 0.02 * k);
const OI_DOWN = (k) => 1000 * (1 + 0.02 * k);
const LONGS_PAY = FUNDING_LONGS_PCT + 0.01;
const SHORTS_PAY = FUNDING_SHORTS_PCT - 0.01;

// coin → [price fn, oi fn, funding8hPct]
function build(spec) {
  const rows = [];
  const hists = {};
  for (const [coin, [price, oi, funding]] of Object.entries(spec)) {
    rows.push({ coin, funding8hPct: funding, reads: [] });
    hists[coin] = series(price, oi);
  }
  return flowMap({ table: { rows, unread: [] }, regime: null, hists, now: NOW }).points;
}
const by = (points, coin) => points.find((p) => p.coin === coin);

test("predicate: longs stuck = price down, OI up, longs pay stretched funding", () => {
  const pts = build({ LS: [PRICE_DOWN, OI_UP, LONGS_PAY] });
  assert.equal(by(pts, "LS").quadrant, "NEW_SHORTS");
  assert.equal(trapKind(by(pts, "LS")), "LONGS_STUCK");
});

test("predicate: shorts stuck = price up, OI up, shorts pay stretched funding", () => {
  const pts = build({ SS: [PRICE_UP, OI_UP, SHORTS_PAY] });
  assert.equal(by(pts, "SS").quadrant, "NEW_LONGS");
  assert.equal(trapKind(by(pts, "SS")), "SHORTS_STUCK");
});

test("predicate: every other mix is not flagged", () => {
  const pts = build({
    CALM: [PRICE_DOWN, OI_UP, 0],              // right shape, funding inside the line
    WRONGPAY: [PRICE_DOWN, OI_UP, SHORTS_PAY], // price down OI up, but shorts are the ones paying
    WRONGPAY2: [PRICE_UP, OI_UP, LONGS_PAY],   // price up OI up, but longs are the ones paying
    OIDOWN: [PRICE_DOWN, OI_DOWN, LONGS_PAY],  // positions closing, not added
    COVER: [PRICE_UP, OI_DOWN, SHORTS_PAY],
    NOFUND: [PRICE_DOWN, OI_UP, null],         // funding unread: never guessed
  });
  for (const p of pts) assert.equal(trapKind(p), null, p.coin);
  assert.equal(by(pts, "NOFUND").funding, null);
  assert.equal(trapKind(null), null);
  assert.equal(trapKind({}), null);
  assert.equal(trapKind({ quadrant: "NEW_SHORTS", funding: { state: "in", sign: 1 } }), null);
});

test("trapSet picks only flagged coins and tolerates junk", () => {
  const pts = build({ LS: [PRICE_DOWN, OI_UP, LONGS_PAY], SS: [PRICE_UP, OI_UP, SHORTS_PAY], CALM: [PRICE_DOWN, OI_UP, 0] });
  assert.deepEqual([...trapSet(pts)].sort(), ["LS", "SS"]);
  assert.equal(isTrap(by(pts, "CALM")), false);
  assert.equal(trapSet(null).size, 0);
  assert.equal(trapSet(undefined).size, 0);
});

test("the read: plain English, the server's own numbers, no snake_case, 'trap' only on the toggle", () => {
  const longs = { coin: "ETH", quadrant: "NEW_SHORTS", price: "−1.20%", oi: "+3.10%", funding: { state: "past", sign: 1, text: "" } };
  assert.equal(trapRead(longs), "ETH fell 1.20% in 4h while open interest rose 3.10% and longs pay stretched funding. Longs who added are underwater.");
  const shorts = { coin: "SOL", quadrant: "NEW_LONGS", price: "+2.00%", oi: "+3.10%", funding: { state: "past", sign: -1, text: "" } };
  assert.equal(trapRead(shorts), "SOL rose 2.00% in 4h while open interest rose 3.10% and shorts pay stretched funding. Shorts who added are underwater.");
  assert.equal(trapRead({ coin: "BTC", quadrant: "NEW_LONGS", price: "+1.00%", oi: "+1.00%", funding: { state: "in", sign: -1 } }), null);
  const pts = build({ LS: [PRICE_DOWN, OI_UP, LONGS_PAY] });
  const text = trapRead(by(pts, "LS"));
  assert.match(text, /^LS fell \d+\.\d{2}% in 4h while open interest rose \d+\.\d{2}% and longs pay stretched funding\. Longs who added are underwater\.$/);
  for (const t of [trapRead(longs), trapRead(shorts), text, TRAPS_EMPTY, trapsNote(pts).line]) {
    assert.doesNotMatch(t, /_|\btraps?\b|\b(signal|buy|sell|bullish|bearish|squeeze|should)\b/i);
  }
  assert.equal(TRAPS_LABEL, "Traps");
});

test("empty state: filter on with nothing flagged says so in plain words", () => {
  const quiet = build({ CALM: [PRICE_DOWN, OI_UP, 0], UP: [PRICE_UP, OI_UP, 0] });
  assert.deepEqual(trapsNote(quiet), { count: 0, line: TRAPS_EMPTY });
  assert.deepEqual(trapsNote([]), { count: 0, line: TRAPS_EMPTY });
  assert.deepEqual(trapsNote(null), { count: 0, line: TRAPS_EMPTY });
  assert.match(TRAPS_EMPTY, /^Nothing is stuck right now\./);
});

test("count line: singular and plural", () => {
  const one = build({ LS: [PRICE_DOWN, OI_UP, LONGS_PAY], CALM: [PRICE_DOWN, OI_UP, 0] });
  assert.equal(trapsNote(one).line, "1 market looks stuck. Tap a highlighted coin for the read.");
  const two = build({ LS: [PRICE_DOWN, OI_UP, LONGS_PAY], SS: [PRICE_UP, OI_UP, SHORTS_PAY] });
  assert.equal(trapsNote(two).line, "2 markets look stuck. Tap a highlighted coin for the read.");
});

test("toggle state: off by default, flips, and only keeps a pin that is still lit", () => {
  const pts = build({ LS: [PRICE_DOWN, OI_UP, LONGS_PAY], CALM: [PRICE_DOWN, OI_UP, 0] });
  assert.deepEqual(toggleTraps(false, null, pts), { on: true, sel: null });
  assert.deepEqual(toggleTraps(true, null, pts), { on: false, sel: null });
  assert.deepEqual(toggleTraps(false, "LS", pts), { on: true, sel: "LS" }, "a flagged pin survives turning the filter on");
  assert.deepEqual(toggleTraps(false, "CALM", pts), { on: true, sel: null }, "a dimmed pin is dropped");
  assert.deepEqual(toggleTraps(false, "GONE", pts), { on: true, sel: null });
  assert.deepEqual(toggleTraps(true, "CALM", pts), { on: false, sel: "CALM" }, "turning it off keeps the pin");
  const a = toggleTraps(false, "LS", pts);
  assert.deepEqual(toggleTraps(a.on, a.sel, pts), { on: false, sel: "LS" });
});

test("the Bracket Ticket handoff carries a flagged coin unchanged", () => {
  const pts = build({ ETH: [PRICE_DOWN, OI_UP, LONGS_PAY] });
  const p = by(pts, "ETH");
  assert.equal(isTrap(p), true);
  assert.deepEqual(flowBracketOffer(p), { coin: "ETH", read: null, label: "Bracket ETH", aria: "Open a bracket ticket on ETH" });
});

test("the page: filter starts off, dims through its own wrapper, keeps the existing readout and handoff", () => {
  const src = readFileSync(new URL("../pages/lab/FlowMap.tsx", import.meta.url), "utf8");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.match(code, /import \{[^}]*trapSet[^}]*toggleTraps[^}]*\} from "@\/lib\/flowTraps\.mjs";/);
  assert.match(code, /const \[traps, setTraps\] = useState\(false\)/, "off by default");
  assert.match(code, /aria-pressed=\{traps\}/);
  assert.match(code, /\{TRAPS_LABEL\}/, "the word lives in one place");
  assert.match(code, /const t = toggleTraps\(traps, sel, flow\.points\);/);
  assert.match(code, /trapped=\{trapped\}/);
  assert.match(code, /opacity=\{trapped && !trapped\.has\(p\.coin\) && !on \? TRAPS_DIM : 1\}/);
  assert.match(code, /\{view === "chart" && traps && \(/, "chart view only");
  assert.match(code, /trapRead\(shown, shownWin\)/);
  assert.match(code, /trapsNote\(flow\.points\)\.line/);
  assert.match(code, /flowBracketOffer\(p\)/, "the 1-tap Bracket handoff is untouched");
  assert.match(code, /opacity=\{hov \? \(on \? 1 : 0\.25\) : sel && !on \? 0\.45 : 1\}/, "the hover/pin dimming is untouched");
  assert.doesNotMatch(code, /\btrap\b/i, "no trap wording outside the imports (identifiers are trapped/trapSet/...)");
  assert.ok(TRAPS_DIM > 0 && TRAPS_DIM < 1);
});
