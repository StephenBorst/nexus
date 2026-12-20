// The Lab's status line, server side (moved out of wirePipeline.mjs 2026-12-20, unchanged). routes-wire.mjs serves it as
// `pipeline` on /intel/wire. Kept apart from wirePipeline.mjs, which the Lab's startup chunks import: these imports
// (proofLayout, readTable) let Rollup fold /proof's helpers into that chunk and onto /lab's first load (+7 KB gzip).
// Pure, tested (wirePipeline.test.mjs).

import { boardGroups, archivedAxes } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";
import { statusLine } from "./readTable.mjs";

/** The board's own counts and the one line /proof prints. null = the scoreboard is unread. */
export function pipelineStatus(sc, { judgments = {}, locks = {}, archived = archivedAxes() } = {}) {
  if (!Array.isArray(sc?.pipeline?.reads)) return null;
  const counts = statusCounts(boardGroups(sc.axes, sc.pipeline.reads, archived, { judgments, locks }), judgments);
  return { counts, line: statusLine(counts) };
}
