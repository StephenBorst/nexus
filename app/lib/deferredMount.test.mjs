import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECHECK_MS, scheduleDeferredMount, catchAssistantIntents, assistantLive, INTENT_EVENTS, ASSISTANT_ASK, ASSISTANT_OPEN } from "./deferredMount.mjs";
import { MARKET_EVENT, BRACKET_EVENT } from "./marketDrawerEvent.mjs";

// A window with manual clocks: timers, idle callbacks and the load event fire only when the test says so.
function fakeWindow({ complete = false, idle = true } = {}) {
  const listeners = new Map();
  const timers = new Map(); let tid = 0;
  const idles = new Map(); let iid = 0;
  const w = {
    spinner: false,
    document: { readyState: complete ? "complete" : "loading", querySelector: (q) => (q === ".nx-loading" && w.spinner ? {} : null) },
    addEventListener(t, f) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(f); },
    removeEventListener(t, f) { listeners.get(t)?.delete(f); },
    dispatchEvent(e) { for (const f of [...(listeners.get(e.type) || [])]) f(e); return true; },
    setTimeout(f, ms) { timers.set(++tid, { f, ms }); return tid; },
    clearTimeout(id) { timers.delete(id); },
    count: (t) => listeners.get(t)?.size || 0,
    runTimers: (ms) => { for (const [id, t] of [...timers]) if (t.ms === ms) { timers.delete(id); t.f(); } },
    runIdle: () => { for (const [id, f] of [...idles]) { idles.delete(id); f(); } },
    idleCount: () => idles.size,
  };
  if (idle) {
    w.requestIdleCallback = (f) => { idles.set(++iid, f); return iid; };
    w.cancelIdleCallback = (id) => idles.delete(id);
  }
  return w;
}
const ev = (type, detail) => ({ type, detail });

test("the drawer's event names are copied exactly (not imported, to keep marketRead out of the entry chunk)", () => {
  assert.ok(INTENT_EVENTS.includes(MARKET_EVENT));
  assert.ok(INTENT_EVENTS.includes(BRACKET_EVENT));
  const src = readFileSync(new URL("./deferredMount.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from "\.\/marketDrawerEvent\.mjs"/);
});

test("waits for load, then idle: no fixed timer mounts it while the page is still loading", () => {
  const w = fakeWindow();
  let n = 0;
  scheduleDeferredMount(w, () => n++);
  assert.equal(w.idleCount(), 0, "no idle callback before load");
  w.dispatchEvent(ev("load"));
  assert.equal(n, 0);
  w.runIdle();
  assert.equal(n, 1);
  w.runIdle(); w.dispatchEvent(ev("load")); w.runTimers(30000);
  assert.equal(n, 1, "once");
  for (const t of INTENT_EVENTS) assert.equal(w.count(t), 0, `${t} listener removed`);
});

test("load fired but a route / wallet spinner is still up: waits until it's gone (dynamic imports don't hold load)", () => {
  const w = fakeWindow();
  let n = 0;
  scheduleDeferredMount(w, () => n++);
  w.spinner = true;
  w.dispatchEvent(ev("load"));
  w.runIdle();
  assert.equal(n, 0, "spinner on screen");
  w.runTimers(RECHECK_MS); w.runIdle();
  assert.equal(n, 0, "still up");
  w.spinner = false;
  w.runTimers(RECHECK_MS); w.runIdle();
  assert.equal(n, 1);
});

test("a page already loaded goes straight to idle", () => {
  const w = fakeWindow({ complete: true });
  let n = 0;
  scheduleDeferredMount(w, () => n++);
  w.runIdle();
  assert.equal(n, 1);
});

test("no requestIdleCallback (Safari): a short timer after load", () => {
  const w = fakeWindow({ idle: false });
  let n = 0;
  scheduleDeferredMount(w, () => n++);
  w.dispatchEvent(ev("load"));
  w.runTimers(300);
  assert.equal(n, 1);
});

test("load that never fires: mounted at the cap anyway", () => {
  const w = fakeWindow();
  let n = 0;
  scheduleDeferredMount(w, () => n++);
  w.runTimers(30000);
  assert.equal(n, 1);
});

for (const type of [MARKET_EVENT, BRACKET_EVENT, ASSISTANT_ASK, ASSISTANT_OPEN]) {
  test(`an early ${type} mounts the overlays at once`, () => {
    const w = fakeWindow();
    let n = 0;
    scheduleDeferredMount(w, () => n++);
    w.dispatchEvent(ev(type, { coin: "ETH", prompt: "hi" }));
    assert.equal(n, 1);
  });
}

test("cleanup before ready: nothing mounts later", () => {
  const w = fakeWindow();
  let n = 0;
  const stop = scheduleDeferredMount(w, () => n++);
  stop();
  w.dispatchEvent(ev("load")); w.runIdle(); w.runTimers(30000); w.dispatchEvent(ev(MARKET_EVENT));
  assert.equal(n, 0);
});

test("an Ask before the copilot mounts is parked and taken once when it goes live", () => {
  const w = fakeWindow();
  catchAssistantIntents(w);
  catchAssistantIntents(w); // installed once
  assert.equal(w.count(ASSISTANT_ASK), 1);
  w.dispatchEvent(ev(ASSISTANT_ASK, { prompt: "Read ETH for me" }));
  assert.deepEqual(assistantLive(w, true), { kind: "ask", prompt: "Read ETH for me" });
  assert.equal(assistantLive(w, true), null, "taken once");
});

test("Ask ◆ (open, no prompt) before mount opens the panel; a later ask wins over it", () => {
  const w = fakeWindow();
  catchAssistantIntents(w);
  w.dispatchEvent(ev(ASSISTANT_OPEN));
  assert.deepEqual(assistantLive(w, true), { kind: "open" });
  assistantLive(w, false);
  w.dispatchEvent(ev(ASSISTANT_OPEN));
  w.dispatchEvent(ev(ASSISTANT_ASK, { prompt: "why?" }));
  w.dispatchEvent(ev(ASSISTANT_OPEN));
  assert.deepEqual(assistantLive(w, true), { kind: "ask", prompt: "why?" });
  assistantLive(w, false);
  w.dispatchEvent(ev(ASSISTANT_ASK, { seed: "Run Quiet reclaim on BTC and ETH, dry run" }));
  assert.deepEqual(assistantLive(w, true), { kind: "seed", seed: "Run Quiet reclaim on BTC and ETH, dry run" });
});

test("while the copilot is live nothing is parked (its own listener answers), so nothing replays twice", () => {
  const w = fakeWindow();
  catchAssistantIntents(w);
  assistantLive(w, true);
  w.dispatchEvent(ev(ASSISTANT_ASK, { prompt: "live" }));
  w.dispatchEvent(ev(ASSISTANT_OPEN));
  assistantLive(w, false);
  assert.equal(assistantLive(w, true), null);
});

test("an empty ask is not parked", () => {
  const w = fakeWindow();
  catchAssistantIntents(w);
  w.dispatchEvent(ev(ASSISTANT_ASK, { prompt: "" }));
  w.dispatchEvent(ev(ASSISTANT_ASK, {}));
  assert.equal(assistantLive(w, true), null);
});

test("wiring: App mounts the overlays on the deferred gate and catches early asks; the copilot takes them", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /requestIdleCallback|useIdle/, "the old 2.5 s idle timer is gone");
  assert.match(app, /scheduleDeferredMount\(window, \(\) => setReady\(true\)\)/);
  assert.match(app, /^catchAssistantIntents\(/m);
  for (const c of ["NexusAssistant", "MarketDrawer", "LiveAlerts"]) {
    assert.match(app, new RegExp(`const ${c} = lazy\\(\\(\\) => import\\("@/components/${c}"\\)\\)`), c);
    assert.match(app, new RegExp(`\\{overlays && <Suspense fallback=\\{null\\}><${c} /></Suspense>\\}`), c);
  }
  const copilot = readFileSync(new URL("../components/NexusAssistant.tsx", import.meta.url), "utf8");
  assert.match(copilot, /const parked = assistantLive\(window, true\);/);
  assert.match(copilot, /assistantLive\(window, false\);/);
});
