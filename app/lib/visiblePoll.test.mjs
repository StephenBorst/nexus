import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pollWhileVisible } from "./visiblePoll.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

/** A clock, one interval and a tab that can hide. `frozen` = the browser stopped the page's timers too. */
function tab() {
  const on = new Set();
  const s = { t: 0, runs: [], timers: new Map(), id: 0, frozen: false };
  s.doc = { hidden: false, addEventListener: (_, f) => on.add(f), removeEventListener: (_, f) => on.delete(f) };
  s.listeners = on;
  s.show = (v) => { s.doc.hidden = !v; for (const f of [...on]) f(); };
  s.wait = (ms) => {
    const end = s.t + ms;
    for (;;) {
      const next = s.frozen ? null : [...s.timers.values()].filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      s.t = next.at; next.at += next.ms; next.fn();
    }
    s.t = end;
  };
  s.deps = { doc: s.doc, now: () => s.t, setTimer: (fn, ms) => { s.timers.set(++s.id, { fn, ms, at: s.t + ms }); return s.id; }, clearTimer: (i) => s.timers.delete(i) };
  s.start = (ms) => pollWhileVisible(() => s.runs.push(s.t), ms, s.deps);
  return s;
}

test("a visible tab ticks on time, and the first read is the caller's own", () => {
  const s = tab(); s.start(30_000);
  assert.deepEqual(s.runs, []);
  s.wait(95_000);
  assert.deepEqual(s.runs, [30_000, 60_000, 90_000]);
});

test("a hidden tab skips every tick; coming back reads once, at once, and the clock starts over", () => {
  const s = tab(); s.start(30_000);
  s.wait(40_000); s.show(false); s.wait(3_600_000);
  assert.deepEqual(s.runs, [30_000], "an hour in the background reads nothing");
  s.show(true);
  const back = s.t;
  assert.deepEqual(s.runs, [30_000, back]);
  s.wait(30_000);
  assert.deepEqual(s.runs, [30_000, back, back + 30_000], "one read on return, then a whole interval");
});

test("a short look away reads nothing extra, and a frozen tab is caught up by its age", () => {
  const s = tab(); s.start(30_000);
  s.wait(5_000); s.show(false); s.wait(5_000); s.show(true);
  assert.deepEqual(s.runs, []);
  s.show(false); s.frozen = true; s.wait(600_000); s.frozen = false; s.show(true);
  assert.equal(s.runs.length, 1, "no timer fired while frozen, and the return still reads");
});

test("stop leaves no timer and no listener", () => {
  const s = tab(); const stop = s.start(30_000);
  stop();
  assert.equal(s.timers.size, 0);
  assert.equal(s.listeners.size, 0);
  s.show(false); s.wait(90_000); s.show(true);
  assert.deepEqual(s.runs, []);
});

test("every screen that polled in a hidden tab goes through it, with no interval of its own over a fetch", () => {
  for (const [f, calls] of [
    ["../components/LiveAlerts.tsx", ["load, 90000", "poll, 20000, { whileHidden: notificationsOn }"]], ["../pages/feed/TakesStrip.tsx", ["load, 30000"]], ["../pages/feed/Contrarians.tsx", ["load, 60000"]],
    ["../components/TreasuryInventory.tsx", ["load, 45000"]], ["../pages/arena/index.tsx", ["load, 30000"]], ["../pages/intel/index.tsx", ["fetchAll, REFRESH_INTERVAL * 1000"]],
    ["../pages/lab/SmartMoneyView.tsx", ["load, 45000"]], ["../pages/lab/DecisionBoard.tsx", ["load, 30000"]], ["../pages/lab/AgentView.tsx", ["fetchAgentData, 10000"]],
    ["../pages/lab/NewsWire.tsx", ["() => { load(); setNow(Date.now()); }, REFRESH_MS"]],
  ]) {
    const src = read(f);
    for (const c of calls) assert.ok(src.includes(`pollWhileVisible(${c})`), `${f}: ${c}`);
    assert.doesNotMatch(src, /setInterval\(\s*(load|poll|fetch|\(\) => \{ load)/, f);
  }
});
