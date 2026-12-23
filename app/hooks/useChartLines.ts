// The levels Simple's chart draws (app/lib/chartLines.mjs). Three parts of the page each hand over their own: the position cards,
// the open orders and the ticket. Set before paint, so a market never shows the last one's lines.
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { mergeLines, type Line } from "@/lib/chartLines.mjs";

export type { Line };
export type OnLines = (lines: Line[]) => void;

export function useChartLines() {
  const [position, onPosition] = useState<Line[]>([]);
  const [orders, onOrders] = useState<Line[]>([]);
  const [draft, onDraft] = useState<Line[]>([]);
  const lines = useMemo(() => mergeLines(position, orders, draft), [position, orders, draft]);
  return { lines, onPosition, onOrders, onDraft };
}

/** Hands over `lines` whenever they say something new, and takes them back when the part leaves the page. */
export function useReportLines(lines: Line[], report: OnLines) {
  const key = JSON.stringify(lines);
  const clear = useCallback(() => report([]), [report]);
  useLayoutEffect(() => { report(JSON.parse(key) as Line[]); }, [key, report]);
  useLayoutEffect(() => clear, [clear]);
}
