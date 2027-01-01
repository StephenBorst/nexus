// Test-only: the code under test never really waits (retry pauses, "give it a second" sleeps, abort timers).
// Before this, each harness swapped its waits for `setTimeout(f, 0)`, which Node rounds up to 1 ms: with tens of
// thousands of them, liveExecution.test.mjs sat idle for 36 s. An immediate runs in the same first-in, first-out order with no wait.
// Never import this from app/, functions/ or a worker's own code. Every caller must put the real timers back.

/**
 * Swap the global timers so every wait ends on the next turn of the event loop. Returns the function that puts them back.
 * `onWait(ms)` sees the wait the code asked for (for tests that check it). Skipped waits all collapse to "next turn", so where a
 * test races two short delays on purpose, pass `from`: only waits of at least that many ms are skipped, shorter ones stay real.
 * @param {{ onWait?: (ms: number) => void, from?: number }} [o]
 */
export function noWaits({ onWait, from = 0 } = {}) {
  const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const ours = new WeakSet();
  globalThis.setTimeout = (f, ms, ...args) => {
    onWait?.(ms);
    if ((ms || 0) < from) return real.set(f, ms, ...args);
    const t = setImmediate(f, ...args);
    ours.add(t);
    return t;
  };
  globalThis.clearTimeout = (t) => (t && typeof t === "object" && ours.has(t) ? clearImmediate(t) : real.clear(t));
  return () => { globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; };
}
