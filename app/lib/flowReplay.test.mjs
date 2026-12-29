// Flow Map Part B (borst 2026-12-20): the replay helpers (frames, dots at a frame, labels, status, reduced motion) and the page's wiring.
// Run: node --test app/lib/flowReplay.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FLOW_URL, FLOW_COPY } from "./feedSources.mjs";
import {
  REPLAY_QUERY, REPLAY_STEP_MS, REPLAY_HINT, REPLAY_REDUCED_NOTE, REPLAY_NOTES,
  replayUrl, replayReducedMotion, replayBuild, replayStatus, replayFrameAt, replayIndex, replayNextAt, replayLabel, replayFramePoints, replayMissingNote,
} from "./flowReplay.mjs";
import { flowStorySummary } from "./flowMapStory.mjs";

const H = 3_600_000;
const TOP = Date.parse("2026-12-20T14:00:00Z");
const at = (k) => TOP - k * H; // k hours before the newest hour
const r = (k, x, y) => ({ x, y, at: at(k) });
const QUADS = [{ id: "NEW_LONGS", label: "New longs" }, { id: "SHORT_COVERING", label: "Short covering" }, { id: "NEW_SHORTS", label: "New shorts" }, { id: "LONG_LIQUIDATION", label: "Long liquidation" }];
// BTC has every hour 3..0 except 2 (skipped); ETH has 3, 2, 0 (missing 1); SOL only 0.
const POINTS = [
  { coin: "BTC", replay: [r(0, 0.5, 0.4), r(3, -0.2, 0.1), r(1, 0.1, -0.3)] },
  { coin: "ETH", replay: [r(3, 0.3, 0.3), r(2, 0.4, 0.2), r(0, -0.6, -0.5)] },
  { coin: "SOL", replay: [r(0, 1, -1)] },
];
const payload = (extra = {}) => ({ v: 1, replay: true, points: POINTS, quadrants: QUADS, ...extra });

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const tsx = src("../pages/lab/FlowMap.tsx");
const code = tsx.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

// ── URL ──
test("replay URL: the shown window's own URL plus replay=1, nothing else", () => {
  assert.equal(replayUrl(FLOW_URL, "4h"), `${FLOW_URL}?replay=1`);
  assert.equal(replayUrl(FLOW_URL, "1h"), `${FLOW_URL}?window=1h&replay=1`);
  assert.equal(replayUrl(FLOW_URL, " 24H "), `${FLOW_URL}?window=24h&replay=1`);
  assert.equal(replayUrl(FLOW_URL, "nope"), `${FLOW_URL}?replay=1`, "an unknown window is 4h");
  assert.equal(replayUrl(FLOW_URL, "1h&replay=0"), `${FLOW_URL}?replay=1`, "no input can add a param");
});

// ── frames ──
test("frames: the sorted unique stamps across coins, whatever order they arrive in", () => {
  const s = replayBuild(POINTS);
  assert.deepEqual(s.frames, [at(3), at(2), at(1), at(0)]);
  assert.deepEqual(s.coins, ["BTC", "ETH", "SOL"], "the payload's own order");
  assert.deepEqual(s.byCoin.get("BTC").map((t) => t.at), [at(3), at(1), at(0)], "each coin's readings come back oldest first");
  const rev = replayBuild([...POINTS].reverse());
  assert.deepEqual(rev.frames, s.frames);
});

test("frames: a skipped hour is not a frame and is never stamped", () => {
  const s = replayBuild([{ coin: "A", replay: [r(5, 0.1, 0.1), r(1, 0.2, 0.2)] }]);
  assert.deepEqual(s.frames, [at(5), at(1)], "hours 4, 3 and 2 have no reading from anyone, so they are not frames");
  for (const f of s.frames) assert.equal(f % H, 0, "every frame is a real recorded hour stamp");
});

test("frames: junk readings are dropped, a repeated stamp counts once, a coin with nothing usable is not in the series", () => {
  const s = replayBuild([
    { coin: "A", replay: [r(1, 0.1, 0.1), r(1, 0.9, 0.9), { x: 0.1, y: 0.1 }, { at: at(2), x: NaN, y: 0 }, { at: at(3), x: 2, y: 0 }, null, "x"] },
    { coin: "B", replay: [] }, { coin: "C" }, { coin: "D", replay: null }, null, 7, { replay: [r(0, 0, 0)] },
  ]);
  assert.deepEqual(s.coins, ["A"]);
  assert.deepEqual(s.byCoin.get("A"), [r(1, 0.1, 0.1)], "the first reading at a stamp wins");
  assert.deepEqual(s.frames, [at(1)]);
  for (const bad of [undefined, null, "x", {}, 3]) assert.deepEqual(replayBuild(bad).frames, []);
});

test("frame lookup: nearest-before, newest by default, stepping, and the slider index", () => {
  const f = replayBuild(POINTS).frames;
  assert.equal(replayFrameAt(f, null), at(0));
  assert.equal(replayFrameAt(f, undefined), at(0));
  assert.equal(replayFrameAt(f, at(2)), at(2));
  assert.equal(replayFrameAt(f, at(2) + 5), at(2), "between frames: the one before");
  assert.equal(replayFrameAt(f, at(9)), at(3), "before them all: the first");
  assert.equal(replayFrameAt(f, at(0) + 99 * H), at(0));
  assert.equal(replayFrameAt([], at(1)), null);
  assert.equal(replayNextAt(f, at(3)), at(2));
  assert.equal(replayNextAt(f, at(0)), null, "auto-play stops at the end");
  assert.equal(replayNextAt(f, null), null);
  assert.equal(replayIndex(f, at(1)), 2);
  assert.equal(replayIndex(f, 12345), 0);
});

// ── the dots at a frame ──
test("a frame holds only the coins with a reading at exactly that hour: the rest are omitted", () => {
  const s = replayBuild(POINTS);
  const names = (k) => replayFramePoints(s, at(k), { quadrants: QUADS }).map((p) => p.coin);
  assert.deepEqual(names(3), ["BTC", "ETH"]);
  assert.deepEqual(names(2), ["ETH"], "BTC skipped hour 2");
  assert.deepEqual(names(1), ["BTC"], "ETH skipped hour 1");
  assert.deepEqual(names(0), ["BTC", "ETH", "SOL"]);
  assert.deepEqual(replayFramePoints(s, at(7), { quadrants: QUADS }), [], "a stamp that is no frame has no dots");
  assert.deepEqual(replayFramePoints(null, at(0)), []);
});

test("zero interpolation: a dot sits exactly on its recorded reading, and nothing is drawn between readings", () => {
  const s = replayBuild(POINTS);
  const btc2 = replayFramePoints(s, at(2), { quadrants: QUADS }).find((p) => p.coin === "BTC");
  assert.equal(btc2, undefined, "no BTC dot at hour 2: it is not placed between its hour-3 and hour-1 readings");
  const e = replayFramePoints(s, at(0), { quadrants: QUADS }).find((p) => p.coin === "ETH");
  assert.deepEqual(e.pos, { x: -0.6, y: -0.5 });
  assert.equal(e.at, at(0));
  const all = [3, 2, 1, 0].flatMap((k) => replayFramePoints(s, at(k), { quadrants: QUADS }));
  assert.equal(all.length, 7, "as many dots as recorded readings across the frames (BTC 3 + ETH 3 + SOL 1)");
  const readings = [...s.byCoin.values()].reduce((n, l) => n + l.length, 0);
  assert.equal(all.length, readings);
});

test("trails are the coin's own earlier recorded readings, up to three, never the live trail", () => {
  const pts = [{ coin: "A", replay: [r(5, 0.1, 0.1), r(4, 0.2, 0.2), r(2, 0.3, 0.3), r(1, 0.4, 0.4), r(0, 0.5, 0.5)] }];
  const s = replayBuild(pts);
  const a = (k) => replayFramePoints(s, at(k), { quadrants: QUADS })[0];
  assert.deepEqual(a(5).trail, [], "the first reading has no earlier one");
  assert.deepEqual(a(2).trail, [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }], "hour 3 was never recorded and is not drawn");
  assert.deepEqual(a(0).trail, [{ x: 0.3, y: 0.3 }, { x: 0.4, y: 0.4 }, { x: 0.2, y: 0.2 }].slice(0, 0).concat([{ x: 0.2, y: 0.2 }, { x: 0.3, y: 0.3 }, { x: 0.4, y: 0.4 }]), "three real earlier readings, oldest first");
});

test("a historic dot carries no live state: no funding ring, no paper mark, no read links, and says the hour not a percent", () => {
  const s = replayBuild(POINTS);
  for (const p of replayFramePoints(s, at(0), { quadrants: QUADS })) {
    assert.equal(p.funding, null);
    assert.equal(p.paper, null);
    assert.equal(p.paperReads, null);
    assert.equal(p.paperLine, null);
    assert.doesNotMatch(p.line, /%/, "no percent is made up");
    assert.match(p.line, /· latest · 14:00 UTC$/);
    assert.equal(p.detail, p.line);
  }
  const sol = replayFramePoints(s, at(0), { quadrants: QUADS }).find((p) => p.coin === "SOL");
  assert.equal(sol.offScale, true, "a reading pinned to the border is drawn hollow, as the live map does");
  assert.match(sol.label, /off the scale, drawn on the border$/);
  assert.equal(sol.quadrant, "SHORT_COVERING");
  assert.equal(sol.where, "Short covering");
});

test("quadrants follow the recorded position; on an axis is the flat label", () => {
  const s = replayBuild([{ coin: "A", replay: [r(1, 0, 0.4), r(0, -0.3, 0.2)] }]);
  const flat = replayFramePoints(s, at(1), { quadrants: QUADS, flatLabel: "On an axis" })[0];
  assert.equal(flat.quadrant, null);
  assert.equal(flat.where, "On an axis");
  assert.equal(replayFramePoints(s, at(0), { quadrants: QUADS })[0].quadrant, "NEW_SHORTS");
  assert.equal(replayFramePoints(s, at(1))[0].where, "On an axis", "no meta at all still works");
  assert.equal(replayFramePoints(s, at(0))[0].where, "NEW_SHORTS", "an unnamed quadrant falls back to its id");
});

test("a frame's dots feed the same story counts the live map uses", () => {
  const s = replayBuild(POINTS);
  const story = flowStorySummary(replayFramePoints(s, at(0), { quadrants: QUADS }), "24h");
  assert.equal(story.moved, 3);
});

test("missing-coin note: only for a pinned coin with no reading at the frame", () => {
  const f = replayFramePoints(replayBuild(POINTS), at(2), { quadrants: QUADS });
  assert.equal(replayMissingNote("BTC", f), "BTC has no recorded reading at this hour.");
  assert.equal(replayMissingNote("ETH", f), null);
  assert.equal(replayMissingNote(null, f), null);
});

// ── labels ──
test("labels: whole hours back from the newest frame, then the short UTC clock", () => {
  assert.equal(replayLabel(at(0), at(0)).text, "latest \u00b7 14:00 UTC");
  assert.equal(replayLabel(at(6), at(0)).text, "\u22126h \u00b7 08:00 UTC");
  assert.equal(replayLabel(at(23), at(0)).text, "\u221223h \u00b7 15:00 UTC");
  assert.deepEqual(replayLabel(at(6), at(0)), { rel: 6, clock: "08:00", text: "\u22126h \u00b7 08:00 UTC" });
  assert.equal(replayLabel(NaN, at(0)).text, "");
  assert.ok(replayLabel(at(23), at(0)).text.length <= 20, "short enough for a 360px bar");
});

// ── status / fallback ──
test("status: off is idle; nothing back is loading; a failed read is failed", () => {
  assert.equal(replayStatus({ on: false, data: payload(), windowId: "4h" }).state, "idle");
  assert.equal(replayStatus({ on: true, data: undefined, windowId: "4h" }).state, "loading");
  const f = replayStatus({ on: true, data: null, windowId: "4h" });
  assert.equal(f.state, "failed");
  assert.equal(f.note, REPLAY_NOTES.failed);
});

test("status: a good 4h replay is ready; its frames and payload come back", () => {
  const s = replayStatus({ on: true, data: payload(), windowId: "4h" });
  assert.equal(s.state, "ready");
  assert.equal(s.note, null);
  assert.equal(s.series.frames.length, 4);
  assert.equal(s.payload.quadrants, QUADS);
  assert.equal(replayStatus({ on: true, data: payload({ window: "24h" }), windowId: "24h" }).state, "ready");
});

test("status: absent, mismatched or too-thin replays are unavailable, never drawn as an empty plot", () => {
  const noFlag = replayStatus({ on: true, data: { v: 1, points: POINTS }, windowId: "4h" });
  assert.equal(noFlag.state, "unavailable");
  assert.equal(noFlag.note, REPLAY_NOTES.absent, "an old worker ignores replay=1 and answers with the plain map");
  assert.equal(noFlag.series, null);
  assert.equal(replayStatus({ on: true, data: payload({ replay: "1" }), windowId: "4h" }).state, "unavailable", "only `replay: true`");
  const mism = replayStatus({ on: true, data: payload({ window: "1h" }), windowId: "24h" });
  assert.equal(mism.state, "unavailable");
  assert.equal(mism.note, REPLAY_NOTES.mismatch);
  assert.equal(replayStatus({ on: true, data: payload(), windowId: "1h" }).state, "unavailable", "a 4h body is not a 1h replay");
  assert.equal(replayStatus({ on: true, data: payload({ window: "1h" }), windowId: "4h" }).state, "unavailable", "a 1h body is not the 4h replay");
  const thin = replayStatus({ on: true, data: payload({ points: [{ coin: "A", replay: [r(0, 0.1, 0.1)] }] }), windowId: "4h" });
  assert.equal(thin.state, "unavailable");
  assert.equal(thin.note, REPLAY_NOTES.thin, "one hour is not a replay");
  assert.equal(replayStatus({ on: true, data: payload({ points: [{ coin: "A", replay: [] }] }), windowId: "4h" }).state, "unavailable", "empty series");
  assert.equal(replayStatus({ on: true, data: payload({ points: undefined }), windowId: "4h" }).state, "unavailable");
});

// ── reduced motion ──
test("reduced motion: read from the media query; safe with no matchMedia; the query is the standard one", () => {
  assert.equal(REPLAY_QUERY, "(prefers-reduced-motion: reduce)");
  assert.equal(replayReducedMotion((q) => ({ matches: q === REPLAY_QUERY })), true);
  assert.equal(replayReducedMotion(() => ({ matches: false })), false);
  assert.equal(replayReducedMotion(null), false);
  assert.equal(replayReducedMotion(() => { throw new Error("no"); }), false);
  assert.ok(REPLAY_STEP_MS >= 300, "a frame rests long enough to read");
});

test("replay copy is a description: no call, forecast or advice (copyClaims)", () => {
  const BAD = /\b(signal|buy|sell|bullish|bearish|squeeze|should|proven|edge|predict|forecast|expect|likely|will|trap|graded)\b/i;
  for (const t of [REPLAY_HINT, REPLAY_REDUCED_NOTE, ...Object.values(REPLAY_NOTES), replayMissingNote("BTC", [])]) assert.doesNotMatch(t, BAD, t);
});

// ── the page ──
test("page: nothing is read on mount; the replay feed is idle until Replay is toggled, has no saved copy and no URL of its own", () => {
  assert.match(code, /const \[replayOn, setReplayOn\] = useState\(false\);/, "off on load");
  assert.match(code, /const repFeed = useFeed<Flow>\(replayOn \? replayUrl\(FLOW_URL, shownWin\) : null, \{ everyMs: REFRESH_MS, valid: flowOk \}\);/);
  assert.doesNotMatch(code.slice(code.indexOf("const repFeed"), code.indexOf("const repFeed") + 220), /copyKey/, "nx_flow_last_v1 is never touched by a window or replay read");
  assert.doesNotMatch(code, /replay=|window=|fetch\(/, "the component builds no URL and makes no request of its own");
  assert.ok(code.includes("const feed = useFeed<Flow>(FLOW_URL, { everyMs: REFRESH_MS, copyKey: FLOW_COPY, valid: flowOk, chase: true });"), "the mount read is unchanged");
  assert.equal(FLOW_COPY, "nx_flow_last_v1");
  assert.equal((code.match(/copyKey/g) || []).length, 1, "only the 4h read has a saved copy");
});

test("page: the live map stays up unless the replay is ready and the chart is showing; filters and traps stay keyed to the coins", () => {
  assert.match(code, /const replayActive = rep\.state === "ready" && view === "chart";/);
  assert.match(code, /const plotFlow: Flow \| null = flow && replayActive \? \{ \.\.\.\(rep\.payload as Flow\), points: framePoints \} : flow;/);
  assert.match(code, /<Plot flow=\{plotFlow \?\? flow\}/);
  assert.match(code, /const pointsNow: Point\[\] = replayActive \? framePoints : flow \? flow\.points : NO_POINTS;/);
  assert.match(code, /const p = flow && sel \? pointsNow\.find\(/, "the pinned coin is read off the frame on screen");
  assert.match(code, /const hp = flow && hov \? pointsNow\.find\(/);
  assert.match(code, /flowFilterSet\(flow\.points, filter, watched\)/, "filters read the coins' current attributes (watchlist, paper, funding), whatever frame is up");
  assert.match(code, /const trapped = traps && flow \? trapSet\(flow\.points\) : null;/);
  assert.match(code, /flowStorySummary\(flow\.points, shownWin\)/, "the live story line is unchanged");
  assert.match(code, /const story = replayActive \? flowStorySummary\(framePoints, shownWin\) : liveStory;/, "the counts follow the frame");
  assert.match(code, /view === "chart" && !replayActive && flow\.grid &&/, "the live coin grid is not shown over a historic frame");
  assert.match(code, /\{!replayActive && <a href=\{flowShareHref\(flow\.points, shownWin\)\}/, "the share text describes the live map, so it is not offered over a historic frame");
});

test("page: the bar has Play / Pause, a range slider, the frame label and a Live exit; the toggle is outlined", () => {
  const bar = code.slice(code.indexOf('aria-label="Replay"'), code.indexOf('aria-label="Filter the markets"'));
  assert.ok(bar.length > 500, "found the bar");
  assert.match(bar, /\{playing \? "Pause" : "Play"\}/);
  assert.match(bar, /<input type="range" aria-label="Replay hour" min=\{0\} max=\{frames\.length - 1\} step=\{1\} value=\{replayIndex\(frames, curAt\)\}/);
  assert.match(bar, /setFrameAt\(frames\[Number\(e\.target\.value\)\]\)/, "manual scrubbing always works");
  assert.match(bar, /setPlaying\(false\); setFrameAt/, "dragging pauses");
  assert.match(bar, /\{frameLabel \? frameLabel\.text : ""\}/, "the label is the helper's, printed as is");
  assert.match(bar, /onClick=\{exitReplay\}[^>]*>Live<\/button>/);
  assert.match(bar, /rep\.note \?\? REPLAY_NOTES\.loading/, "a replay that cannot be drawn says so and offers Live");
  assert.doesNotMatch(bar, /nx-pill-silver|requestAnimationFrame|setInterval|animation|transition/);
  assert.match(code, /aria-pressed=\{replayOn\}/);
});

test("page: auto-play is a chained timeout, stops at the end, and is off under reduced motion while the slider still works", () => {
  assert.match(code, /const t = setTimeout\(\(\) => setFrameAt\(next\), REPLAY_STEP_MS\);/);
  assert.match(code, /return \(\) => clearTimeout\(t\);/);
  assert.match(code, /if \(next === null\) \{ setPlaying\(false\); return; \}/);
  assert.match(code, /if \(!replayActive \|\| reduced\) \{ setPlaying\(false\); return; \}/);
  assert.match(code, /disabled=\{reduced\}/, "Play is disabled, not hidden");
  assert.match(code, /matchMedia\(REPLAY_QUERY\)/);
  assert.match(code, /\{reduced \? REPLAY_REDUCED_NOTE : REPLAY_HINT\}|REPLAY_REDUCED_NOTE : REPLAY_HINT/);
  assert.doesNotMatch(tsx, /requestAnimationFrame|setInterval/, "still no frame loop");
});

test("page: leaving the chart for Buckets leaves Replay, so no hidden replay read keeps polling", () => {
  assert.match(code, /setView\(id\); setHov\(null\); if \(id !== "chart"\) exitReplay\(\);/);
});

test("page: a window chip click leaves Replay, so the chips and the data on screen never disagree", () => {
  assert.match(code, /const exitReplay = \(\) => \{ setReplayOn\(false\); setPlaying\(false\); setFrameAt\(null\); \};/);
  assert.match(code, /onClick=\{\(\) => \{ setWant\(id\); setHov\(null\); exitReplay\(\); \}\}/);
  assert.match(code, /replayUrl\(FLOW_URL, shownWin\)/, "the replay asked for is the window that is drawn");
});

test("page: still a dumb renderer: no sorting, rounding or number formatting was added", () => {
  const added = code.slice(code.indexOf("const [replayOn"), code.indexOf("const matched"));
  assert.ok(added.length > 500);
  assert.doesNotMatch(added, /toFixed|toLocaleString|\.sort\(|Math\.round|\.filter\(|\* 100\b/);
});
