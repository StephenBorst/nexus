// ── The permanent trade ledger of the registered reads' paper bots: the rules (borst 2026-12-22, open observatory) ─────
// exec keeps a bot's last 50 closed paper trades in its state (`state.paper_trades`). Past 50, the older rows are only
// in the hash-chained paper log (paperLedger.mjs: one KV key per close), which no screen or judge reads. This ledger
// keeps every full row, in chunks of LEDGER_CHUNK, oldest close first, and only ever grows. Job + reads:
// workers/nexus-lab-api/runLedger.mjs.
//
// Pure. Readers call `needsLedger(state)` first: while the window still holds the whole record nothing extra is read.

export const LEDGER_CHUNK = 500;
export const ledgerChunkKey = (wallet, i) => `pledger:v1:${String(wallet).toLowerCase()}:${String(i).padStart(4, "0")}`;

const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };

/** One closed row's identity. Built from the facts of the trade, never the stored `id` (the chain log has none). */
export function ledgerRowKey(t) {
  return [t?.symbol, t?.direction, ms(t?.opened_at), ms(t?.closed_at), t?.reason, t?.tp_level ?? ""].join("|");
}
const usable = (t) => !!t && typeof t === "object" && !!t.symbol && ms(t.closed_at) != null;
const byClose = (a, b) => ms(a.closed_at) - ms(b.closed_at) || (ms(a.opened_at) ?? 0) - (ms(b.opened_at) ?? 0);

/** The rows of `incoming` that `known` (a Set of row keys) doesn't hold, oldest close first, each once. */
export function newRows(incoming, known) {
  const seen = new Set(known), out = [];
  for (const t of (Array.isArray(incoming) ? incoming : []).filter(usable).sort(byClose)) {
    const k = ledgerRowKey(t);
    if (seen.has(k)) continue;
    seen.add(k); out.push(t);
  }
  return out;
}

/** Where the bot's current record starts (a paper reset restarts it; the ledger keeps what came before). */
export const recordStart = (state) => Math.max(ms(state?.started_at) ?? 0, ms(state?.paper_reset_at) ?? 0);
export const rowsSinceStart = (state, rows) => {
  const since = recordStart(state);
  return (Array.isArray(rows) ? rows : []).filter((t) => usable(t) && (ms(t.opened_at) ?? 0) >= since);
};

/** How many closed trades of the current record the given rows are missing, by exec's lifetime count. */
export function rowsMissing(state, rows) {
  const lifetime = Number(state?.paper_agg?.trades);
  return Number.isFinite(lifetime) ? Math.max(0, lifetime - rowsSinceStart(state, rows).length) : 0;
}

/** Has the 50-row window dropped part of this bot's record? */
export const needsLedger = (state) => rowsMissing(state, state?.paper_trades) > 0;

/** The state with its whole record in `paper_trades` (newest close first, as exec keeps it). The window's own copy of a
 *  row wins. The input is never changed, and the result is for reading only: never written back to `agent:state`. */
export function withLedgerRows(state, ledger) {
  if (!state) return state;
  const window = Array.isArray(state.paper_trades) ? state.paper_trades : [];
  const older = newRows(ledger, new Set(window.map(ledgerRowKey)));
  return older.length ? { ...state, paper_trades: [...window, ...older].filter(usable).sort((a, b) => byClose(b, a)) } : state;
}
