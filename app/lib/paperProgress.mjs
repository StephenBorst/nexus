// A paper run's progress toward its judgment (PR 6, /proof's read table). Pure: counts in, a clamped 0..100 and a label out.
// Counts only, never R or money, so the bar can stay monochrome and says nothing a count line doesn't already say.
import { PAPER_MIN_TRADES } from "./readPipeline.mjs";

/**
 * How far a paper run is toward its judgment at `target` trades.
 * @param {{ count?: number|string|null, target?: number|string|null, unread?: boolean }|null|undefined} run one entry of /signals/paper-counts
 * @returns {{ count: number, target: number, pct: number, label: string, done: boolean }|null} null = nothing to draw (no run, unread, or no usable count)
 */
export function paperProgress(run) {
  if (!run || run.unread) return null;
  const raw = Number(run.count);
  if (run.count == null || run.count === "" || !Number.isFinite(raw) || raw < 0) return null;
  const t = Number(run.target);
  const target = Number.isFinite(t) && t > 0 ? Math.floor(t) : PAPER_MIN_TRADES;
  const count = Math.floor(raw);
  const pct = Math.round(Math.min(100, Math.max(0, (count / target) * 100)) * 10) / 10;
  return { count, target, pct, label: `${Math.min(count, target)} of ${target}`, done: count >= target };
}
