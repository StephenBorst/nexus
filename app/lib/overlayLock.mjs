// A counter behind html.nx-overlay-open, for OUR overlays that are not role=dialog and do not scroll-lock the body
// (the MarketDrawer phone sheet, the open copilot panel, the onboarding modal). The phone bottom nav hides while it is up.
// Counted, so two overlays open at once don't clear each other's lock. Tests: overlayLock.test.mjs.
let count = 0;

/** @param {{ classList: { add(c: string): void, remove(c: string): void } }} root @returns {() => void} release (idempotent) */
export function acquireOverlay(root) {
  count += 1;
  root.classList.add("nx-overlay-open");
  let done = false;
  return () => {
    if (done) return;
    done = true;
    count = Math.max(0, count - 1);
    if (count === 0) root.classList.remove("nx-overlay-open");
  };
}

export const overlayCount = () => count;
export function resetOverlays() { count = 0; }
