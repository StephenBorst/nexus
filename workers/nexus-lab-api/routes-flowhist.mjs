// GET /agent/flow-history/:series/:coin — the recorded hourly flow series, read-only (borst 2026-12-05, Batch 7).
// Same reason as /agent/basis-history (index.js): a draft read on these series is COUNTED from outside the worker
// before it is registered (tools/explorers/powerCheck.mjs, count only), and anyone can re-read what a registered read
// on them was graded from. Public market data, aggregates only: perp + spot CVD (OKX trades), liquidation flow (OKX),
// and the smart-money consensus COUNTS per coin (sm:hist rows {t, side, long, short}: how many tracked wallets lean
// each way, no address). Nothing here is written, and no other key can be named.
import { json } from "./shared.mjs";

export const FLOW_SERIES = Object.freeze({
  cvd: (c) => `cvd:hist:${c}`,
  spotcvd: (c) => `spotcvd:hist:${c}`,
  liq: (c) => `liq:hist:${c}`,
  sm: (c) => `sm:hist:${c}`,
});

export async function handleFlowHistory(parts, request, env) {
  if (!(parts[0] === "agent" && parts[1] === "flow-history" && request.method === "GET")) return null;
  const series = String(parts[2] || "");
  if (!Object.prototype.hasOwnProperty.call(FLOW_SERIES, series)) return json({ error: "series must be one of cvd, spotcvd, liq, sm" }, request, 400);
  const coin = String(parts[3] || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
  if (!/^[A-Z0-9]{1,12}$/.test(coin)) return json({ error: "bad coin" }, request, 400);
  const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
  let points = [];
  try { const raw = await AGENT_KV.get(FLOW_SERIES[series](coin)); points = raw ? JSON.parse(raw) : []; } catch { return json({ error: "unread" }, request, 503); }
  return json({ series, coin, points: Array.isArray(points) ? points : [] }, request);
}

// ── Moved unchanged from index.js (2026-12-06, the index.js split: read-only public routes first) ──────────────
export async function handleSeriesHistory(parts, request, env) {
  // ── GET /agent/oi-history/:symbol — recorded OI series (public market data) ──
  // The brain snapshots hourly {t,price,oi,funding} into oi:hist:{symbol} because
  // Orderly has no OI history endpoint. Exposed so the confluence backtest (and
  // any analytics) can read the series we've accumulated. Read-only, no secrets.
  if (parts[0] === "agent" && parts[1] === "oi-history" && parts[2] && request.method === "GET") {
    const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
    const raw = await AGENT_KV.get(`oi:hist:${parts[2]}`);
    return json({ symbol: parts[2], points: raw ? JSON.parse(raw) : [] }, request);
  }

  // ── GET /agent/candle-history/:symbol — recorded OHLC+volume series ────────────
  // The brain snapshots the last CLOSED hourly candle {t,o,h,l,c,v} (Orderly's own
  // tv/history) into candle:hist:{symbol}. Exposed so the harness can compute real
  // VWAP/ATR + rs_rank quartiles and the futures-rotation read off OUR series (no
  // dependence on tv/history retention limits). Read-only, no secrets.
  if (parts[0] === "agent" && parts[1] === "candle-history" && parts[2] && request.method === "GET") {
    const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
    const raw = await AGENT_KV.get(`candle:hist:${parts[2]}`);
    return json({ symbol: parts[2], candles: raw ? JSON.parse(raw) : [] }, request);
  }

  // ── GET /agent/basis-history/:coin — recorded OKX spot-perp basis {t, basisPct} ───────
  // The flow cron records it hourly into basis:hist:{BARE}. Exposed (read-only, public market data, no
  // secrets) so a draft read on basis can be COUNTED from outside the worker before it is registered
  // (tools/explorers/powerCheck.mjs, docs/research/explorer-drafts-4.md D · funding_basis_split).
  if (parts[0] === "agent" && parts[1] === "basis-history" && parts[2] && request.method === "GET") {
    const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
    const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
    if (!/^[A-Z0-9]{1,12}$/.test(coin)) return json({ error: "bad coin" }, request, 400);
    const raw = await AGENT_KV.get(`basis:hist:${coin}`);
    return json({ coin, points: raw ? JSON.parse(raw) : [] }, request);
  }
  return null;
}
