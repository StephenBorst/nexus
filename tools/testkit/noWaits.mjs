// Test-only: the code under test never really waits (retry pauses, "give it a second" sleeps, abort timers).
// Before this, each harness swapped its waits for `setTimeout(f, 0)`, which Node rounds up to 1 ms: with tens of
// thousands of them, liveExecution.test.mjs sat idle for 36 s. An immediate runs in the same first-in, first-out order with no wait.
// Never import this from app/, functions/ or a worker's own code. Every caller must put the real timers back.

/**
 * Swap the global timers so every wait ends on the next turn of the event loop. Returns the function that puts them back.
 * `onWait(ms)` sees the wait the code asked for (for tests that check it). Skipped waits all collapse to "next turn", so where a
 * test races two short delays on purpose, pass `from`: only waits of at least that many ms are skipped, shorter ones stay real.
 * Where one tick polls for another's work to end, pass that wait as `poll`: it takes a real 5 ms. With no time at all the poller
 * burns through its tries while the other tick is still signing, and gives up (2027-01-01: a KILL test failed 1 run in 15 on a busy CPU).
 * @param {{ onWait?: (ms: number) => void, from?: number, poll?: number }} [o]
 */
export function noWaits({ onWait, from = 0, poll } = {}) {
  const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const ours = new WeakSet();
  globalThis.setTimeout = (f, ms, ...args) => {
    onWait?.(ms);
    if (ms === poll && poll) return real.set(f, 5, ...args);
    if ((ms || 0) < from) return real.set(f, ms, ...args);
    const t = setImmediate(f, ...args);
    ours.add(t);
    return t;
  };
  globalThis.clearTimeout = (t) => (t && typeof t === "object" && ours.has(t) ? clearImmediate(t) : real.clear(t));
  return () => { globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; };
}
