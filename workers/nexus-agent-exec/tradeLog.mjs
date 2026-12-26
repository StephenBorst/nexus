// ── A closed live trade always reaches the ledger (borst 2026-12-24) ────────────────────────────────────────────────
// Supabase `agent_trades` is the public live record. Two ways a row used to be lost for good: the table refusing a close
// reason it doesn't know (a fixed list, an enum or a short column: the row was sent again with the SAME word), and the
// database not answering. Now:
//   1. A refused word is sent again, whole row, as REASON_FALLBACK, a word the table is known to hold. The real reason is
//      kept in `strategy` and put back when the row is read (app/lib/tradeReason.mjs), so no screen shows an ordinary stop.
//   2. A row nobody saved waits in state.unsaved_trades and is sent again every tick, after asking whether it landed.
// Pure but for `request(method, path, body)` → { ok, status, text }. Tests: tradeLog.test.mjs, liveExecution.test.mjs.

import { REASON_FALLBACK, parkReason } from "../../app/lib/tradeReason.mjs";

export const UNSAVED_MAX = 50;
export const UNSAVED_ALERT_TRIES = 5;         // said once, after about five minutes
export const UNSAVED_SLOW_EVERY = 30;         // and from then on it is asked every half hour, not every minute
const TABLE = "/rest/v1/agent_trades";

/** Postgres refusing a VALUE: a check constraint, an enum, a column too short. */
const BAD_VALUE = new Set(["23514", "22P02", "22001"]);
export function valueRefused(text) {
  try { return BAD_VALUE.has(String(JSON.parse(text)?.code)); } catch { return false; }
}

/** The row without the columns added after the table was made. */
function coreOf({ entry_order_id, close_order_id, parent_id, exit_seq, strategy, source_leader, ...core }) { return core; }

/**
 * Insert one row. Saved as it is if the table takes it; else the smallest change that it does take.
 * @returns {Promise<{ saved: boolean, as?: "full"|"mapped"|"core"|"core_mapped", why?: string }>}
 */
export async function saveTrade(row, request) {
  let why = null;
  const put = async (r) => {
    try { const res = await request("POST", TABLE, r); if (!res.ok) why = `${res.status} ${String(res.text || "").slice(0, 200)}`; return res; }
    catch (e) { why = String(e?.message || "no answer"); return null; }
  };
  const final = (res) => !res || res.status >= 500 || [401, 403, 408, 429].includes(res.status); // another shape can't help
  const full = await put(row);
  if (full?.ok) return { saved: true, as: "full" };
  if (final(full)) return { saved: false, why };
  const word = valueRefused(full.text) && row.reason !== REASON_FALLBACK;
  for (const [as, r] of [...(word ? [["mapped", parkReason(row)]] : []), ["core", coreOf(row)], ...(row.reason !== REASON_FALLBACK ? [["core_mapped", coreOf(parkReason(row))]] : [])]) {
    const res = await put(r);
    if (res?.ok) return { saved: true, as, why };
    if (final(res)) return { saved: false, why };
  }
  return { saved: false, why };
}

/**
 * Is this close on the record already (a lost reply, two ticks finishing one close, a close read back from Orderly)? null = couldn't ask.
 * Its closing order says it; its closing time only for a row stored without one (coreOf, or a table without that column).
 */
export async function alreadySaved(row, request) {
  const eq = (k) => `${k}=eq.${encodeURIComponent(row[k])}`;
  const ask = async (...filters) => {
    try {
      const res = await request("GET", `${TABLE}?select=id&${[eq("wallet_address"), eq("symbol"), ...filters].join("&")}&limit=1`);
      if (!res.ok) return res.status === 400 ? "refused" : null;
      const rows = JSON.parse(res.text);
      return Array.isArray(rows) ? rows.length > 0 : null;
    } catch { return null; }
  };
  const sure = (r) => (r === "refused" ? null : r);
  if (row.close_order_id == null) return sure(await ask(eq("closed_at")));
  const byOrder = await ask(eq("close_order_id"));
  if (byOrder === "refused") return sure(await ask(eq("closed_at")));
  return byOrder === false ? sure(await ask(eq("closed_at"), "close_order_id=is.null")) : byOrder;
}

/** Queue a row nobody saved (oldest first). */
export const queueUnsaved = (list, row) => [...(Array.isArray(list) ? list : []), { row, tries: 1 }].slice(-UNSAVED_MAX);

/**
 * One pass over the rows still waiting. Never sent without first hearing that the row isn't there.
 * @returns {Promise<{ left: Array, saved: number, alert: Array }>}
 */
export async function resendUnsaved(list, request) {
  const left = [], alert = [];
  let saved = 0;
  for (const it of Array.isArray(list) ? list : []) {
    if (it.tries >= UNSAVED_ALERT_TRIES && it.tries % UNSAVED_SLOW_EVERY) { left.push({ ...it, tries: it.tries + 1 }); continue; }
    const there = await alreadySaved(it.row, request);
    if (there || (there === false && (await saveTrade(it.row, request)).saved)) { saved++; continue; }
    const next = { ...it, tries: (Number(it.tries) || 0) + 1 };
    if (next.tries === UNSAVED_ALERT_TRIES) alert.push(next.row);
    left.push(next);
  }
  return { left, saved, alert };
}
