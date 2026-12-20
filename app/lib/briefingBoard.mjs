// The Board's table columns (PR 3, borst 2026-12-20). Pure, display only.

/** The OI Δ cell shows a dash below this many percent, so a column of moves under it is a column of dashes. */
export const OI_FLOOR_PCT = 0.05;

const COLS_WITH_OI = "minmax(60px,0.85fr) minmax(76px,1fr) minmax(84px,1.05fr) 54px minmax(66px,0.8fr) minmax(140px,1.6fr) minmax(118px,1.25fr) 34px";
const COLS_NO_OI = "minmax(60px,0.85fr) minmax(76px,1fr) minmax(84px,1.05fr) minmax(66px,0.8fr) minmax(140px,1.6fr) minmax(118px,1.25fr) 34px";

/**
 * Does any row on the board carry an open-interest change the cell would actually show? False for an empty board, for rows
 * whose change is unread or under the floor: then the column is all dashes and the board drops it.
 * @param {{ oiChange?: number | null }[] | null | undefined} rows
 * @returns {boolean}
 */
export function hasOiDelta(rows) {
  return Array.isArray(rows) && rows.some((r) => typeof r?.oiChange === "number" && Math.abs(r.oiChange) >= OI_FLOOR_PCT);
}

/**
 * The desktop grid template: the same tracks either way, minus the 54px OI Δ track when the column is hidden.
 * @param {boolean} showOi
 * @returns {string}
 */
export function boardGridCols(showOi) {
  return showOi ? COLS_WITH_OI : COLS_NO_OI;
}
