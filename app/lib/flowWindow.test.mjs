// flowWindow.mjs: the Flow Map's 1h / 4h / 24h selector (Part A). Which payload may be drawn under which chip, the URL each is read
// from, nothing extra on load, and the window-aware copy. Run: node --test app/lib/flowWindow.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLabFeed } from "./labFeed.mjs";
import {
  FLOW_WINDOW_IDS, FLOW_DEFAULT_WINDOW, flowWindowId, flowWindowUrl, flowPayloadWindow, flowWindowView, flowWindowNote,
} from "./flowWindow.mjs";
import { trapRead } from "./flowTraps.mjs";
import { flowStorySummary } from "./flowMapStory.mjs";

const tsx = readFileSync(new URL("../pages/lab/FlowMap.tsx", import.meta.url), "utf8");
const BASE = "https://api.nexustradinglabs.com/intel/flow";
const body = (window) => ({ points: [], builtAt: 1, ...(window ? { window } : {}) });
const flush = () => new Promise((r) => setTimeout(r, 0));

test("the chips are 1h / 4h / 24h, 4h is the default, and the id is a strict allowlist", () => {
  assert.deepEqual([...FLOW_WINDOW_IDS], ["1h", "4h", "24h"]);
  assert.equal(FLOW_DEFAULT_WINDOW, "4h");
  for (const ok of FLOW_WINDOW_IDS) assert.equal(flowWindowId(ok), ok);
  assert.equal(flowWindowId(" 24H "), "24h");
  for (const bad of [undefined, null, "", "5h", "1", "24", "1h;drop", "__proto__", "constructor", ["1h"], {}, 4]) assert.equal(flowWindowId(bad), "4h", String(bad));
});

test("4h is the base URL byte for byte (no query); 1h and 24h add the one allowlisted param; junk is 4h", () => {
  assert.equal(flowWindowUrl(BASE, "4h"), BASE);
  assert.equal(flowWindowUrl(BASE, undefined), BASE);
  assert.equal(flowWindowUrl(BASE, "nope"), BASE);
  assert.equal(flowWindowUrl(BASE, "1h"), BASE + "?window=1h");
  assert.equal(flowWindowUrl(BASE, "24h"), BASE + "?window=24h");
  assert.equal(flowWindowUrl(BASE + "?x=1", "1h"), BASE + "?x=1&window=1h");
});

test("flowPayloadWindow: the payload's own window string, or null (the default payload has none)", () => {
  assert.equal(flowPayloadWindow(body()), null);
  assert.equal(flowPayloadWindow(body("1h")), "1h");
  for (const junk of [null, undefined, 4, "1h", [], { window: 1 }, { window: null }]) assert.equal(flowPayloadWindow(junk), null, JSON.stringify(junk));
});

test("4h: the default payload, whatever the other read is; the other read is never consulted", () => {
  const base = body();
  const v = flowWindowView("4h", base, body("1h"));
  assert.deepEqual([v.want, v.shown, v.state], ["4h", "4h", "ready"]);
  assert.equal(v.flow, base);
  assert.equal(flowWindowView("4h", undefined, undefined).flow, null, "not read yet: nothing to draw, no error");
  assert.equal(flowWindowView("4h", null, undefined).flow, null);
  assert.equal(flowWindowView("4h", body("1h"), undefined).flow, null, "a default read that claims another window is not drawn as 4h");
  assert.equal(flowWindowView("4h", body("4h"), undefined).state, "ready");
  assert.equal(flowWindowView("junk", base, undefined).shown, "4h", "a window nobody allowlisted is 4h");
});

test("cold load: asked for 1h or 24h and not read yet = loading, and the 4h map stays up under the 4h chip", () => {
  const base = body();
  for (const w of ["1h", "24h"]) {
    const v = flowWindowView(w, base, undefined);
    assert.deepEqual([v.want, v.shown, v.state], [w, "4h", "loading"]);
    assert.equal(v.flow, base);
  }
});

test("ready: the payload that says it is the asked-for window is drawn, and the shown window follows it", () => {
  const base = body();
  for (const w of ["1h", "24h"]) {
    const alt = body(w);
    const v = flowWindowView(w, base, alt);
    assert.deepEqual([v.want, v.shown, v.state], [w, w, "ready"]);
    assert.equal(v.flow, alt);
  }
});

test("mismatch or missing window (worker mid-rollover, old cached copy): the 4h map stays, the chip is unavailable, never a 4h map under a 1h label", () => {
  const base = body();
  const cases = [
    ["1h", body()], // a worker that ignores ?window= answers with the plain 4h body: no window key
    ["1h", body("4h")],
    ["1h", body("24h")],
    ["24h", body("1h")],
    ["24h", { points: [], builtAt: 1, window: 24 }],
    ["24h", null], // the read failed
  ];
  for (const [w, alt] of cases) {
    const v = flowWindowView(w, base, alt);
    assert.deepEqual([v.want, v.shown, v.state], [w, "4h", "unavailable"], `${w} ${JSON.stringify(alt)}`);
    assert.equal(v.flow, base, "the drawn map is the 4h one, by identity");
    assert.notEqual(v.flow, alt);
  }
  assert.equal(flowWindowView("1h", null, null).flow, null, "nothing readable at all: nothing drawn");
});

test("the unavailable line names the window and says what is on screen", () => {
  assert.equal(flowWindowNote("1h"), "1h isn’t available yet, so this is still the 4h map. It retries on its own.");
  assert.equal(flowWindowNote("24h"), "24h isn’t available yet, so this is still the 4h map. It retries on its own.");
  assert.match(flowWindowNote("nope"), /^4h /);
});

test("zero extra requests on load: only the default URL is read until a chip asks, and a closed chip stops its timer", async () => {
  const calls = [];
  const m = new Map();
  const feed = createLabFeed({
    fetchImpl: async (u) => { calls.push(u); return { ok: true, json: async () => body() }; },
    storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) },
    now: () => 1_800_000_000_000, isHidden: () => false, setTimer: () => 1, clearTimer: () => {},
  });
  const valid = (b) => Array.isArray(b?.points);
  const un = feed.watch(BASE, { everyMs: 60_000, copyKey: "nx_flow_last_v1", valid });
  await flush();
  assert.deepEqual(calls, [BASE], "mount: the one default read, no window query");
  const unAlt = feed.watch(flowWindowUrl(BASE, "1h"), { everyMs: 60_000, valid });
  await flush();
  assert.deepEqual(calls, [BASE, BASE + "?window=1h"], "a chip tap: exactly one more read, of that window");
  unAlt();
  assert.deepEqual(Object.keys(feed._timers()), [BASE], "back on 4h the window read stops being watched");
  un();
});

test("FlowMap.tsx: the default read is the line it always was; the window read exists only behind a chip", () => {
  assert.ok(tsx.includes("const feed = useFeed<Flow>(FLOW_URL, { everyMs: REFRESH_MS, copyKey: FLOW_COPY, valid: flowOk, chase: true });"), "the mount read, unchanged");
  assert.match(tsx, /const \[want, setWant\] = useState<FlowWindowId>\("4h"\);/, "opens on 4h");
  assert.match(tsx, /const altUrl = want === "4h" \? null : flowWindowUrl\(FLOW_URL, want\);/, "4h watches nothing else");
  assert.match(tsx, /const altFeed = useFeed<Flow>\(altUrl, \{ everyMs: REFRESH_MS, valid: flowOk, chase: true \}\);/, "no saved copy for a window read, so it can never stand in for the 4h one");
  assert.equal((tsx.match(/useFeed</g) || []).length, 3, "three reads in all: the default, the one a window chip asks for, and the replay one only the Replay toggle asks for (Part B)");
  assert.match(tsx, /const win = flowWindowView\(want, feed\.data, altFeed\.data\);/, "what is drawn is decided by the payload's own window");
  assert.match(tsx, /const flow = win\.flow;/);
  assert.doesNotMatch(tsx, /window=|fetch\(/, "the component builds no URL and makes no request of its own");
  assert.match(tsx, /<FeedAgeLine entry=\{feedShown\.entry\}/, "the age line is the shown map's");
});

test("FlowMap.tsx: the chips, the loading and unavailable states, and window-aware copy all ride the shown window", () => {
  assert.match(tsx, /role="group" aria-label="Time window"/);
  assert.match(tsx, /FLOW_WINDOW_IDS\.map\(\(id\) =>/);
  assert.match(tsx, /const on = shownWin === id;/, "the silver chip is the window that is drawn, not the one asked for");
  assert.match(tsx, /const loading = want === id && win\.state === "loading";/);
  assert.match(tsx, /const off = want === id && win\.state === "unavailable";/);
  assert.match(tsx, /aria-busy=\{loading \|\| undefined\}/);
  assert.match(tsx, /\{loading \? `\$\{flowWindowLabel\(id\)\}…` : flowWindowLabel\(id\)\}/, "the clicked chip says it is loading");
  assert.match(tsx, /win\.state === "unavailable" && <div role="status"[^>]*>\{flowWindowNote\(want\)\}<\/div>/);
  assert.match(tsx, /flowStorySummary\(flow\.points, shownWin\)/);
  assert.match(tsx, /flowShareHref\(flow\.points, shownWin\)/, "𝕏 Share names the window that is on screen");
  assert.match(tsx, /trapRead\(shown, shownWin\)/);
  assert.match(tsx, /<Buckets groups=\{flow\.groups\} win=\{shownWin\} \/>/);
  assert.doesNotMatch(tsx, /title="Price, 4h"|title="Open interest, 4h"|price 4h · open interest 4h/, "no hard-coded 4h left in the buckets");
  assert.match(tsx, /title=\{`Price, \$\{win\}`\}/);
  assert.match(tsx, /`Each row: coin · price \$\{win\} · open interest \$\{win\}\.`/);
});

test("window-aware words: 4h is exactly what it was, 1h and 24h say their own window", () => {
  const p = { coin: "ETH", quadrant: "NEW_SHORTS", funding: { state: "past", sign: 1 }, price: "-1.20%", oi: "+3.10%" };
  const legacy = "ETH fell 1.20% in 4h while open interest rose 3.10% and longs pay stretched funding. Longs who added are underwater.";
  assert.equal(trapRead(p), legacy);
  assert.equal(trapRead(p, "4h"), legacy);
  assert.equal(trapRead(p, "bogus"), legacy);
  assert.equal(trapRead(p, "1h"), legacy.replace("in 4h", "in 1h"));
  assert.equal(trapRead(p, "24h"), legacy.replace("in 4h", "in 24h"));
  assert.equal(trapRead({ coin: "X", quadrant: "NEW_LONGS" }, "24h"), null, "an unflagged point still reads as nothing");
  assert.equal(flowStorySummary([]).text, "All markets flat over the last 4h");
  assert.equal(flowStorySummary([], "4h").text, "All markets flat over the last 4h");
  assert.equal(flowStorySummary([], "1h").text, "All markets flat over the last 1h");
  assert.equal(flowStorySummary([], "24h").text, "All markets flat over the last 24h");
  assert.equal(flowStorySummary([], "junk").text, "All markets flat over the last 4h");
  const pts = [{ coin: "A", quadrant: "NEW_LONGS" }, { coin: "B", quadrant: "NEW_SHORTS" }];
  assert.equal(flowStorySummary(pts, "24h").text, flowStorySummary(pts).text, "a moved map's line is counts only: the same on every window");
});

test("points and payloads without `at` or paperReads (a cached body from before #842) change nothing", () => {
  const old = { points: [{ coin: "BTC", quadrant: "NEW_LONGS", pos: { x: 0, y: 0 }, trail: [] }], builtAt: 1 };
  const v = flowWindowView("1h", old, undefined);
  assert.equal(v.flow, old);
  assert.doesNotThrow(() => flowStorySummary(old.points, "1h"));
  assert.doesNotThrow(() => trapRead(old.points[0], "1h"));
});
