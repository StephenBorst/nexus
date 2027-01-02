// ── /leaderboard: a failed read is never an empty board (borst 2027-01-02) ──────────────────────────────────────────
// Orderly's widget swallows a failed request and prints "No results found.". The page listens to the widget's own
// requests (SWR's onError / onSuccess) and says so instead. Pure, tested (leaderboardRead.test.mjs).

export const BOARD_FAILED = "Couldn't read the leaderboard";
export const BOARD_FAILED_SUB = "Orderly's server didn't answer. This page keeps trying.";

const PATH = "/v1/broker/leaderboard/daily?";
const PAGES = "$inf$"; // SWR's own mark on a list loaded page by page

/**
 * Which list a request fills: "table" (desktop) or "pages" (the phone's endless list). Null = not a list: the
 * visitor's own row, the one request that asks for no order.
 * @param {string} key @returns {"table" | "pages" | null}
 */
export function boardList(key) {
  if (typeof key !== "string" || !key.includes(PATH) || !/[?&]sort=/.test(key)) return null;
  return key.startsWith(PAGES) ? "pages" : "table";
}

/**
 * The state after one request ends. `hasRows` = rows from an earlier good read are still on screen, so a failed
 * refresh (or a failed next page on a phone) hides nothing.
 * @param {{ table?: boolean, pages?: boolean }} failed @param {{ key: string, ok: boolean, hasRows?: boolean }} end
 */
export function afterRead(failed, { key, ok, hasRows = false }) {
  const list = boardList(key);
  if (!list || (!ok && hasRows)) return failed;
  return !!failed[list] === !ok ? failed : { ...failed, [list]: !ok };
}

/** Did the list this screen draws fail? @param {{ table?: boolean, pages?: boolean }} failed @param {boolean} isPhone */
export const boardFailed = (failed, isPhone) => !!(isPhone ? failed.pages : failed.table);
