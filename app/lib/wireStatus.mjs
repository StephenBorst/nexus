// The Lab's status line, server side (moved out of wirePipeline.mjs 2026-12-20, unchanged). routes-wire.mjs serves it as
// `pipeline` on /intel/wire. Kept apart from wirePipeline.mjs, which the Lab's startup chunks import: these imports
// (proofLayout) let Rollup fold /proof's helpers into that chunk and onto /lab's first load (+7 KB gzip).
// Pure, tested (wirePipeline.test.mjs).

import { boardGroups, archivedAxes } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";

/** "0 cleared · 2 leads · 15 still testing". A recorded FAIL is counted apart, so the numbers sum to every read. */
export function statusLine(counts) {
  if (!counts) return "Where the reads stand is unread right now.";
  const leads = counts.lead === 1 ? "lead" : "leads";
  const failed = counts.failed > 0 ? ` · ${counts.failed} judged FAIL` : "";
  return `${counts.cleared} cleared · ${counts.lead} ${leads} · ${counts.testing} still testing${failed}`;
}

/** The board's own counts and their line. null = the scoreboard is unread. */
export function pipelineStatus(sc, { judgments = {}, locks = {}, archived = archivedAxes() } = {}) {
  if (!Array.isArray(sc?.pipeline?.reads)) return null;
  const counts = statusCounts(boardGroups(sc.axes, sc.pipeline.reads, archived, { judgments, locks }), judgments);
  return { counts, line: statusLine(counts) };
}
