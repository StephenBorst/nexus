// GET /agent/:address/paper-costs: a paper agent's closed trades re-read with a taker fee on both sides and the funding
// each position paid while held (rules app/lib/paperCosts.mjs). Display only, public, never writes.
//
// Reads the WHOLE record since it started (or was last reset): exec's 50-row window plus the permanent ledger past it
// (runLedger.mjs), the same rows the open board counts. It used to stop at the last 50. If the ledger can't be read it
// falls back to the window and says so: `trades` is then under `lifetimeTrades`, which the Agent tab prints as "last 50 of N".
import { withFullRecord } from "./runLedger.mjs";
import { historyReader } from "./histArchive.mjs";
import { readSeriesStrict } from "./strictRead.mjs";
import { rowsSinceStart } from "../../app/lib/runLedger.mjs";
import { paperCostReread, paperFeeRate } from "../../app/lib/paperCosts.mjs";

/** One market's recorded rows for funding: archive + window, else the window alone, else null (unread). */
export function fundingHistory(kv) {
  const read = historyReader(kv);
  return (symbol) => {
    const key = `oi:hist:${symbol}`;
    return read(key).catch(() => readSeriesStrict(kv, key)).catch(() => null);
  };
}

export async function paperCostsRead(env, address) {
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  const raw = await kv.get(`agent:state:${address}`);
  let state = raw ? JSON.parse(raw) : {};
  let ledger = "read";
  try { state = await withFullRecord(env, address, state); } catch (e) { ledger = "unread"; console.error("[paper-costs] ledger unread:", String(e?.message || e)); }
  const trades = rowsSinceStart(state, state.paper_trades);
  const symbols = [...new Set(trades.map((t) => String(t?.symbol || "")).filter((s) => /^PERP_[A-Z0-9]+_USDC$/.test(s)))];
  const history = fundingHistory(kv);
  const rows = await Promise.all(symbols.map(history));
  const { feeBps, feeSource } = paperFeeRate(env.PAPER_TAKER_FEE_BPS);
  const lifetime = Number(state.paper_agg?.trades);
  return {
    ok: true, address, feeSource, ...paperCostReread(trades, { feeBps, oiHistBySymbol: Object.fromEntries(symbols.map((s, i) => [s, rows[i] || []])) }),
    lifetimeTrades: Number.isFinite(lifetime) ? lifetime : null, ledger,
    note: "Every closed paper trade since the record started. Fees = taker rate on entry and exit notional. Funding = an estimate from the hourly recorded rates (each rate spread over its market's own funding period: 8h, 4h or 1h).",
  };
}
