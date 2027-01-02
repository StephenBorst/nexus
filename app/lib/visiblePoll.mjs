// A poll that stops when nobody is looking (2027-01-02). A dozen screens ran a bare setInterval, so a tab left in the background
// kept downloading all day. `pollWhileVisible` skips every tick while the tab is hidden, and runs once the moment it shows
// again if a tick was missed, so the screen is never older than before. It does not run at the start: the caller does its own
// first read. A public board that fits useFeed (app/hooks/useLabFeed.ts) should use that instead; this is for the rest.
// `whileHidden`, asked on every tick, may keep one going in a hidden tab (LiveAlerts, for a person who turned browser notifications on).
// Pure apart from what is injected (timers, clock, document); tested (visiblePoll.test.mjs).

/**
 * @param {() => unknown} run
 * @param {number} everyMs
 * @param {{ doc?: any, now?: () => number, setTimer?: (fn: () => void, ms: number) => any, clearTimer?: (id: any) => void, whileHidden?: () => boolean }} [deps]
 * @returns {() => void} stop: no more ticks, no listener left behind
 */
export function pollWhileVisible(run, everyMs, {
  doc = globalThis.document,
  now = () => Date.now(),
  setTimer = (fn, ms) => setInterval(fn, ms),
  clearTimer = (id) => clearInterval(id),
  whileHidden = () => false,
} = {}) {
  let ranAt = now();
  let missed = false;
  const go = () => { missed = false; ranAt = now(); run(); };
  const tick = () => { if (doc?.hidden && !whileHidden()) missed = true; else go(); };
  let timer = setTimer(tick, everyMs);
  const onShow = () => {
    // A frozen tab's timer may not have fired at all, so the age counts as well as the skipped tick.
    if (doc.hidden || (!missed && now() - ranAt < everyMs)) return;
    clearTimer(timer);
    timer = setTimer(tick, everyMs);
    go();
  };
  doc?.addEventListener?.("visibilitychange", onShow);
  return () => { clearTimer(timer); doc?.removeEventListener?.("visibilitychange", onShow); };
}
