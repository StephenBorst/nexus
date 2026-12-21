// When the Verified X pill is offered in Feed → Ranks. A board with no entries isn't promoted: the pill waits for the board's
// read and shows only when there is something to open, or the read failed (an unread board isn't a known-empty one).
// A visitor who opened /feed?board=x directly keeps the pill and sees the board's own empty state.

/**
 * Entries on the board (ranked + building), or null when the read hasn't landed.
 * @param {{ ranked?: unknown[], unranked?: unknown[] } | null | undefined} board GET /x/leaderboard's reply
 * @returns {number | null} the entry count, or null if unread
 */
export function xBoardEntryCount(board) {
  if (!board || !Array.isArray(board.ranked) || !Array.isArray(board.unranked)) return null;
  return board.ranked.length + board.unranked.length;
}

/**
 * Whether the Verified X pill (and the pill row) is shown.
 * @param {{ board: { ranked?: unknown[], unranked?: unknown[] } | null, err: string | null }} read the board read
 * @param {boolean} openedOnBoard true when the page was opened on /feed?board=x
 * @returns {boolean} true to show the pill
 */
export function showXBoardPill(read, openedOnBoard) {
  if (openedOnBoard) return true;
  if (read.err) return true;
  const n = xBoardEntryCount(read.board);
  return n !== null && n > 0;
}
