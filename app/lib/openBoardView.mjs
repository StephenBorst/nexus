// The open board on the page: the order and the filters. No money is worked out here: rows come finished
// from GET /signals/story (openBoard.mjs). Small on purpose, it ships in the app. Pure; tested: openBoard.test.mjs.

export const BOARD_TITLE = "Every engine";
export const BOARD_NOTE = "What each paper strategy has made, with $100 risked per trade, after fees and funding. Nothing gets switched off for losing.";
export const BOARD_FIRST = 12;
export const BOARD_COLUMNS = Object.freeze([
  Object.freeze({ key: "d7", label: "This week" }), Object.freeze({ key: "d30", label: "30 days" }), Object.freeze({ key: "all", label: "All time" }),
  Object.freeze({ key: "win", label: "Win rate", tip: "All time, after costs. Sorted by how far it is over or under the rate it needed to break even." }),
  Object.freeze({ key: "closed", label: "Trades" }),
]);
export const YARDSTICK_TITLE = "To compare against";
export const YARDSTICK_NOTE = "Neither is counted in any total on this page.";
export const DIRECTIONS = Object.freeze([
  Object.freeze({ id: "all", label: "All sides" }), Object.freeze({ id: "LONG", label: "Long only" }), Object.freeze({ id: "SHORT", label: "Short only" }), Object.freeze({ id: "BOTH", label: "Both" }),
]);

/** Biggest first; a bot with nothing to rank goes last, an unread one after that. Ties by name, so the order never jumps. */
export function sortBoard(rows, key = "d7", dir = "desc") {
  const v = (r) => (r.unread ? null : r.sort?.[key] ?? null);
  return [...rows].sort((a, b) => {
    const x = v(a), y = v(b);
    if (x == null || y == null) return (x == null) - (y == null) || a.unread - b.unread || a.name.localeCompare(b.name);
    return (dir === "asc" ? x - y : y - x) || a.name.localeCompare(b.name);
  });
}
export const filterBoard = (rows, { family = "all", direction = "all" } = {}) =>
  rows.filter((r) => (family === "all" || r.family === family) && (direction === "all" || r.direction === direction));
