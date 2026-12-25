// ── nexus-carry-engine · THE PERMANENT DAILY ROWS ────────────────────────────
// The equity curve keeps about 17 days. One row a day is kept for good:
//   carry:days:{book}:{record start}:{2026-12}   [row, …]   append only: a stored row is never rewritten or trimmed
// A finished day is saved inside the book's own state first (`closedDays`, the same write as the counters it came from), and
// copied here on the next tick. So a failed copy loses nothing and is tried again, and a day can't be written twice (`n`).
import { readSeriesStrict } from "../nexus-lab-api/strictRead.mjs";

export const dayKey = (book, startedTs, month) => `carry:days:${book}:${startedTs}:${month}`;
const monthOf = (row) => row.date.slice(0, 7);

/** Copy the state's finished days into the ledger. Returns the rows still waiting (all of them if a read or write failed). */
export async function flushDays(kv, book, state) {
  const waiting = state.closedDays || [];
  if (!waiting.length) return waiting;
  try {
    for (const month of new Set(waiting.map(monthOf))) {
      const key = dayKey(book, state.startedTs, month), rows = await readSeriesStrict(kv, key), have = new Set(rows.map((r) => r.n));
      const fresh = waiting.filter((r) => monthOf(r) === month && !have.has(r.n));
      if (fresh.length) await kv.put(key, JSON.stringify([...rows, ...fresh]));
    }
    return [];
  } catch (e) { console.error(`carry days not copied (${book}), kept for the next tick:`, String(e?.message || e)); return waiting; }
}

/** Every finished day of this record, oldest first. Throws if a month can't be read: a short list would look like the whole one. */
export async function readDays(kv, book, state) {
  if (!state.startedTs) return [];
  const rows = new Map(), end = new Date(state.lastTickTs || state.startedTs);
  for (let d = new Date(state.startedTs), m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); m <= end; m.setUTCMonth(m.getUTCMonth() + 1)) {
    for (const r of await readSeriesStrict(kv, dayKey(book, state.startedTs, m.toISOString().slice(0, 7)))) rows.set(r.n, r);
  }
  for (const r of state.closedDays || []) if (!rows.has(r.n)) rows.set(r.n, r);
  return [...rows.values()].sort((a, b) => a.n - b.n);
}
