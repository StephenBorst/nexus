// When the phone's ◆ launcher steps aside for scrolling (pure; tests: mobileChromeOverlap.test.mjs).
//
// Down by a few px past the top of the page = hide; ANY upward movement, or being near the top = show again at once.
// Sub-step downward moves keep whatever state it was in, so a slow drag never flickers. The hook feeds it one scroll
// container at a time (useScrollDownHide.ts), so Orderly's nested scrollers can't fight each other.

/** Within this many px of the top the launcher is always shown. */
export const SCROLL_HIDE_MIN_Y = 80;
/** A downward move smaller than this does not hide it. */
export const SCROLL_HIDE_STEP = 6;

/**
 * @param {{ hidden: boolean, prevY: number, y: number }} s hidden: the current state; prevY and y: this container's scrollTop before and now
 * @returns {boolean} whether the launcher should be hidden
 */
export function nextScrollHidden({ hidden, prevY, y }) {
  if (!Number.isFinite(y) || !Number.isFinite(prevY)) return hidden;
  if (y <= SCROLL_HIDE_MIN_Y) return false;
  const dy = y - prevY;
  if (dy < 0) return false;
  if (dy >= SCROLL_HIDE_STEP) return true;
  return hidden;
}
