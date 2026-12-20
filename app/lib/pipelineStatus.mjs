// ── The Lab bar's status line, built on the server (routes-wire.mjs) ──────────────────────────────────────────────
// Moved out of wirePipeline.mjs unchanged (2026-12-20): wirePipeline is loaded on /perp and /lab, and this one function's
// imports (proofLayout, readTable) let the bundler fold /proof's table code into that chunk (~13 KB gzip on /perp).
// The status line = statusCounts(boardGroups(axes, reads, archived, { judgments, locks })) → readTable statusLine,
// so the Lab's "0 cleared · 2 leads · 15 still testing" can never differ from /proof's. Pure, tested (wirePipeline.test.mjs).

import { boardGroups, archivedAxes } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";
import { statusLine } from "./readTable.mjs";

/** The board's own counts and the one line /proof prints. null = the scoreboard is unread. */
export function pipelineStatus(sc, { judgments = {}, locks = {}, archived = archivedAxes() } = {}) {
  if (!Array.isArray(sc?.pipeline?.reads)) return null;
  const counts = statusCounts(boardGroups(sc.axes, sc.pipeline.reads, archived, { judgments, locks }), judgments);
  return { counts, line: statusLine(counts) };
}
