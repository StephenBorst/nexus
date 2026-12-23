// What "Run on paper" loads (the Strategy Shelf's screen is gone; its rule stays: any registered read runs on paper, whatever its
// stage, borst 2026-11-22). The config is the read's own house run's, which the brain refuses anywhere but paper. A user's
// run is their own: it moves no stage.

import { readPaperConfig } from "./housePaper.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";

const REGISTERED = new Set(REGISTERED_READS.map((r) => r.axis));
/** What every Load forces, whatever the row: paper, and the read as registered (never inverted). */
const SHELF_FORCED = Object.freeze({ mode: "PAPER", invertSignal: false });
/** The config a row loads, or null. Always PAPER. */
export function shelfConfig(row) {
  if (!row) return null;
  if (row.kind === "read") return REGISTERED.has(row.id) ? { ...readPaperConfig(row.id), ...SHELF_FORCED } : null;
  return null;
}
