// Moving from one coin to the next inside an open coin sheet (CrowdSheet.tsx, borst 2026-12-25). Pure, tested (coinSwipe.test.mjs).
// Only the sheet's top takes the swipe: the part that scrolls, and the charts in it, never see it. One gesture is one thing:
// the first 10px decide sideways (the next coin) or down (close), and it stays that until the finger lifts.
const LOCK_PX = 10;
/** The outer strip of a phone's screen belongs to the phone's own back swipe. */
export const EDGE_PX = 24;

/** null = not decided yet. Sideways has to be clearly sideways: a slanted pull down still closes. */
export function swipeAxis(dx, dy, { startX = Infinity, width = Infinity } = {}) {
  const x = Math.abs(dx), y = Math.abs(dy);
  if (Math.max(x, y) < LOCK_PX) return null;
  if (x <= y * 1.5) return "y";
  return startX < EDGE_PX || startX > width - EDGE_PX ? "none" : "x";
}

/** −1 = the coin before, 1 = the one after, 0 = spring back: far enough, or a quick flick. The finger drags the next coin in, so left = after. */
export function swipeTurns(dx, ms) {
  const x = Math.abs(dx);
  return x > 72 || (x > 28 && ms > 0 && x / ms > 0.5) ? (dx < 0 ? 1 : -1) : 0;
}

/** How far the sheet's content follows the finger; at the list's end it barely gives. */
export const swipeFollows = (dx, hasNext) => Math.round(hasNext ? dx * 0.6 : dx * 0.15);

/** The coins either side of `key` in the list as it stood when the sheet opened, those that left it skipped. No wrap-around.
 *  @param {string[] | null} order @param {string | null} key @param {(k: string) => boolean} [has] @returns {{ prev: string | null, next: string | null }} */
export function neighbours(order, key, has = () => true) {
  const list = (order ?? []).filter((k) => k === key || has(k)), i = list.indexOf(key);
  return { prev: i > 0 ? list[i - 1] : null, next: i >= 0 && i < list.length - 1 ? list[i + 1] : null };
}

/**
 * /markets is Orderly's own table: its sort, tab and search live inside it, so the order is what its rows say, top to bottom.
 * `lines` = each row's text ("ETH 100x 4.56M …"), `rows` = our table's; → our rows' own keys, each once. A row we have no numbers for is skipped.
 */
export function orderOfLines(lines, rows, keyOf) {
  const byCoin = new Map((rows ?? []).map((r) => [r.coin, keyOf(r)]));
  return [...new Set((lines ?? []).map((l) => byCoin.get(String(l).trim().split(/\s+/)[0])).filter(Boolean))];
}
