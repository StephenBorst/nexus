// flowPaperLinks.mjs: the pinned coin's paper-read deep links (Part A). Run: node --test app/lib/flowPaperLinks.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flowPaperLinks } from "./flowPaperLinks.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";

const tsx = readFileSync(new URL("../pages/lab/FlowMap.tsx", import.meta.url), "utf8");

test("one link per read, straight to its paper run, named by the read and its side", () => {
  const links = flowPaperLinks({ coin: "BTC", paperReads: [{ axis: "level_reclaim", side: "LONG" }, { axis: "oi_div_reversal_4h", side: "SHORT" }] });
  assert.deepEqual(links.map((l) => l.href), ["/proof/paper/level_reclaim", "/proof/paper/oi_div_reversal_4h"]);
  assert.deepEqual(links.map((l) => l.label), ["Level reclaim · Long", "OI divergence 4h · Short"]);
  assert.deepEqual(links.map((l) => l.aria), ["Open the Level reclaim paper run, long read", "Open the OI divergence 4h paper run, short read"]);
  assert.deepEqual(links.map((l) => l.key), ["level_reclaim:LONG", "oi_div_reversal_4h:SHORT"]);
});

test("every registered read's axis makes a link (the ids the server sends are the ids the registry has)", () => {
  for (const r of REGISTERED_READS) {
    const [l] = flowPaperLinks({ paperReads: [{ axis: r.axis, side: "LONG" }] });
    assert.ok(l, r.axis);
    assert.equal(l.href, `/proof/paper/${r.axis}`);
  }
});

test("a read with no side still links; an unknown side is dropped, not guessed", () => {
  const [a] = flowPaperLinks({ paperReads: [{ axis: "session_momentum" }] });
  assert.deepEqual([a.side, a.label, a.aria], [null, "NY open drive", "Open the NY open drive paper run"]);
  const [b] = flowPaperLinks({ paperReads: [{ axis: "session_momentum", side: "BOTH" }] });
  assert.equal(b.side, null);
  const [c] = flowPaperLinks({ paperReads: [{ axis: "session_momentum", side: "long" }] });
  assert.equal(c.side, null, "sides are the server's uppercase words, nothing is case-guessed");
});

test("absent, null or junk paperReads / point: no links, never an error (cached bodies during the deploy rollover)", () => {
  for (const p of [undefined, null, {}, { coin: "BTC" }, { paperReads: null }, { paperReads: "x" }, { paperReads: 3 }, { paperReads: {} }, { paperReads: [] }]) {
    assert.deepEqual(flowPaperLinks(p), [], JSON.stringify(p));
  }
  assert.deepEqual(flowPaperLinks({ coin: "BTC", at: undefined, paperReads: undefined }), [], "a point with no `at` either");
});

test("unusable entries are skipped one by one; the good ones still link", () => {
  const junk = [null, undefined, 4, "level_reclaim", {}, { axis: null }, { axis: 5 }, { axis: "" }, { axis: "  " }, { axis: "Level_Reclaim" }, { axis: "../admin" }, { axis: "a/b" }, { axis: "a b" }, { axis: "x?y=1" }, { axis: "x#y" }, { axis: "_x" }, { axis: "a".repeat(65) }];
  const links = flowPaperLinks({ paperReads: [...junk, { axis: "level_reclaim", side: "LONG" }] });
  assert.deepEqual(links.map((l) => l.href), ["/proof/paper/level_reclaim"]);
  assert.equal(flowPaperLinks({ paperReads: [{ axis: " level_reclaim ", side: "LONG" }] })[0].href, "/proof/paper/level_reclaim", "edge spaces are trimmed");
});

test("the same read and side twice is one chip; the same read on both sides is two", () => {
  const links = flowPaperLinks({ paperReads: [{ axis: "level_reclaim", side: "LONG" }, { axis: "level_reclaim", side: "LONG" }, { axis: "level_reclaim", side: "SHORT" }] });
  assert.deepEqual(links.map((l) => l.key), ["level_reclaim:LONG", "level_reclaim:SHORT"]);
  assert.equal(new Set(links.map((l) => l.key)).size, links.length, "keys are unique, so React can key on them");
});

test("FlowMap.tsx: the links sit in the pinned readout beside Open X and Bracket X, as plain chips, and the path comes from the helper", () => {
  const readout = tsx.slice(tsx.indexOf("function TapSheet("), tsx.indexOf("// One quadrant as a cell"));
  assert.match(readout, /const onPaper = flowPaperLinks\(p\);/);
  assert.match(readout, />On paper<\/span>/, "said to be paper: a side on a chip beside Long / Short must not read as a pick");
  assert.ok(readout.includes("flowBracketOffer(p)"), "the bracket handoff is in the same sheet");
  assert.match(readout, /\{onPaper\.map\(\(l\) => <Link key=\{l\.key\} to=\{l\.href\} aria-label=\{l\.aria\} className="nx-pill-dark" style=\{paperLink\}><span><SideWords text=\{l\.label\} \/><\/span><\/Link>\)\}/);
  assert.match(tsx, /import \{[^}]*\bLink\b[^}]*\} from "react-router-dom";/);
  assert.match(tsx, /import \{ flowPaperLinks \} from "@\/lib\/flowPaperLinks\.mjs";/);
  assert.doesNotMatch(tsx, /\/proof\/paper/, "no path is built in the component");
  assert.doesNotMatch(readout, /nx-pill-silver\}? style=\{paperLink\}|paperLink[^>]*nx-pill-silver/, "the links are not silver");
});

test("FlowMap.tsx: a point without paperReads (the Point type marks it optional) is read through the helper only", () => {
  assert.match(tsx, /paperReads\?: Array<\{ axis\?: unknown; side\?: unknown \}> \| null \}/);
  assert.match(tsx, /at\?: number;/);
  assert.doesNotMatch(tsx, /\.paperReads\b/, "the component never reaches into the field itself: absent or null is the helper's job");
});
