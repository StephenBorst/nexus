// GET /intel/persistence/:coin and GET /intel/beta/:coin — two per-coin reads over the recorded oi:hist series,
// cached 30 min in LAB_STORE. Moved unchanged from index.js (2026-12-06, the index.js split: read-only public routes
// first). Rules: deriveSetupMomentum / computeBeta (logic.mjs, tested).
import { json } from "./shared.mjs";
import { deriveSetupMomentum, computeBeta } from "./logic.mjs";
import { readSeriesStrict } from "./strictRead.mjs";
import { runBacktest, fetchCandles, fetchFundingAt, makeFundingPctAt } from "./backtest.mjs";
import { fetchLiquidations, classifyFlush, estimatePendingLevels } from "./liquidations.mjs";
import { fetchBasis, fetchCvd, classifyBasis, classifyCvdDivergence, fetchOrderbook, classifyOrderbook } from "./flow.mjs";
import { okxJson } from "./okx.mjs";

// Silent-error sweep (2026-12-06): a failed oi:hist read used to be an empty series, and the "thin" answer it gave was
// CACHED for 30 min. Now the series is read strictly (absent = [], a failed get retried once then thrown, corrupt =
// thrown): unread = 503, nothing cached.
const SERIES_UNREAD = { error: "series_unread", hint: "The recorded series couldn't be read. Nothing was cached. Try again." };

// Unread-sources rule (2026-12-06): a source that failed is NAMED in `unread` (an array of source names), never reported
// as "n/a", never cached, so the next request can recover. A history that couldn't be read is null (absent = [], a
// failed get retried once then thrown, corrupt = thrown); no screen reads the history arrays, so null is safe.
async function readHist(KV, key) {
  try { const h = await readSeriesStrict(KV, key); return Array.isArray(h) ? h : null; } catch { return null; }
}

export async function handleCoinReads(parts, request, env) {
  // ── GET /intel/persistence/:coin — SETUP MOMENTUM (persistence / decay) ───────
  // The one TIME-DERIVATIVE read: from the recorded oi:hist series, is the crowded
  // funding-fade still BUILDING (funding + OI both rising → you're early) or UNWINDING
  // (both falling → the squeeze fired → you're late)? Pure fn, tested. Cached 30m.
  if (parts[0] === "intel" && parts[1] === "persistence" && parts[2] && request.method === "GET") {
    const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
    const symbol = `PERP_${coin}_USDC`;
    const CACHE = `persist:${coin}:v1`;
    try { const c = await env.LAB_STORE.get(CACHE); if (c) return json(JSON.parse(c), request); } catch { /* ignore */ }
    const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
    let series;
    try { series = await readSeriesStrict(AGENT_KV, `oi:hist:${symbol}`); } catch { return json(SERIES_UNREAD, request, 503); }
    const out = { coin, ...deriveSetupMomentum(series) };
    try { await env.LAB_STORE.put(CACHE, JSON.stringify(out), { expirationTtl: 1800 }); } catch { /* best-effort */ }
    return json(out, request);
  }

  // ── GET /intel/beta/:coin — BTC beta (idiosyncratic vs market-driven) ─────────
  // A meta-read: how much of this coin's move is just BTC beta? Regresses the coin's
  // hourly returns on BTC's from the recorded oi:hist price series. Cached 30m. BTC→skip.
  if (parts[0] === "intel" && parts[1] === "beta" && parts[2] && request.method === "GET") {
    const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
    if (coin === "BTC") return json({ coin, available: false, self: true }, request);
    const CACHE = `beta:${coin}:v1`;
    try { const c = await env.LAB_STORE.get(CACHE); if (c) return json(JSON.parse(c), request); } catch { /* ignore */ }
    const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
    let cs, bs;
    try { [cs, bs] = await Promise.all([readSeriesStrict(AGENT_KV, `oi:hist:PERP_${coin}_USDC`), readSeriesStrict(AGENT_KV, `oi:hist:PERP_BTC_USDC`)]); }
    catch { return json(SERIES_UNREAD, request, 503); }
    const out = { coin, ...computeBeta(cs, bs) };
    try { await env.LAB_STORE.put(CACHE, JSON.stringify(out), { expirationTtl: 1800 }); } catch { /* best-effort */ }
    return json(out, request);
  }
  return null;
}

// ── GET /intel/baserate|liquidations|liqmap|flow/:coin — moved unchanged from index.js (2026-12-06, split step 3) ──
// Unread-sources rule (2026-12-06): every answer here lists the sources it could not read in `unread` (names:
// okx, okx_basis, okx_cvd, okx_orderbook, orderly, orderly_price, liq_history, basis_history, cvd_history), never "n/a".
// A read with an unread source is never cached, so a later request can recover.
export async function handleCoinMarketReads(parts, request, env) {
  // ── GET /intel/baserate/:symbol — the honest "base rate at the decision" ──────
  // How the funding-fade setup on this coin has ACTUALLY resolved historically:
  // first-touch TP-vs-SL over 60d of mature public funding+price, run through the
  // SAME backtest engine that grades live calls (not a vibe). Conditioned on
  // genuinely-stretched funding (≥90th percentile), the premise THE READ shows.
  // Often <50% by design — an honest "this setup hasn't worked here, trust your
  // thesis" is the premium, trust-building read. Cached 6h. Public, fail-soft.
  // Candles that come back empty or a fetch that throws = Orderly unread (named, not cached).
  if (parts[0] === "intel" && parts[1] === "baserate" && parts[2] && request.method === "GET") {
    const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
    const symbol = `PERP_${coin}_USDC`;
    const CACHE = `baserate:${coin}:v1`;
    try { const c = await env.LAB_STORE.get(CACHE); if (c) return json(JSON.parse(c), request); } catch { /* ignore */ }
    try {
      const cfg = { signalMode: "FUNDING_ONLY", fundingThreshold: 0.01, fundingPercentileMin: 90, tpPercent: 2, slPercent: 1, maxHoldHours: 4, leverage: 5, capitalPerTrade: 50, feeBps: 3, oiChangeThreshold: 0 };
      const [candles, funding] = await Promise.all([fetchCandles(symbol, 60), fetchFundingAt(symbol)]);
      if (!candles.length) return json({ coin, available: false, unread: ["orderly"] }, request);
      const res = runBacktest(candles, funding.at, cfg, makeFundingPctAt(funding.rows));
      const out = {
        coin,
        available: res.trades >= 8, // need a real sample before quoting a rate
        setup: "funding-fade · stretched (≥90th pct funding)", tp: 2, sl: 1, windowDays: 60,
        samples: res.trades, hitRate: res.winRate,
        expectancyR: Math.round((res.avgPnlPct / cfg.slPercent) * 100) / 100,
        netUsd: res.netUsd,
      };
      try { await env.LAB_STORE.put(CACHE, JSON.stringify(out), { expirationTtl: 21600 }); } catch { /* best-effort */ }
      return json(out, request);
    } catch (e) {
      return json({ coin, available: false, error: String(e.message || e), unread: ["orderly"] }, request);
    }
  }

  // ── GET /intel/liquidations/:coin — live liquidation feed + accrued history ──
  // OKX forced-close flow for the coin: the CURRENT hour (live), the recorded
  // liq:hist series, and a FLUSH classification (this hour's magnitude vs the coin's
  // own trailing median). DOWN flush = longs capitulating (fade-short entry window),
  // UP = shorts squeezed. Public, read-only, fail-soft. Current fetch cached 60s.
  // Unread: OKX failed = "okx" (current null, never cached); liq:hist failed = "liq_history" (history and points null,
  // and no flush, since a flush is classified against that history).
  if (parts[0] === "intel" && parts[1] === "liquidations" && parts[2] && request.method === "GET") {
    const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
    const KV = env.NEXUS_AGENT || env.LAB_STORE;
    const CUR = `liq:cur:${coin}`;
    const unread = [];
    let current = null;
    try { const c = await env.LAB_STORE.get(CUR); if (c) current = JSON.parse(c); } catch { /* ignore */ }
    if (!current) {
      current = await fetchLiquidations(coin);
      if (current) { try { await env.LAB_STORE.put(CUR, JSON.stringify(current), { expirationTtl: 60 }); } catch { /* best-effort */ } }
      else unread.push("okx");
    }
    const hist = await readHist(KV, `liq:hist:${coin}`);
    if (!hist) unread.push("liq_history");
    const flush = current && hist ? classifyFlush(hist, current) : null;
    return json({ coin, current, flush, points: hist ? hist.length : null, history: hist ? hist.slice(-72) : null, unread }, request);
  }

  // ── GET /intel/liqmap/:coin — PENDING liquidation magnets (heatmap approximation) ──
  // Forward-looking estimate of where leveraged positions will be force-closed, projected
  // from recent volume-weighted price zones across common leverage bands. The nearest big
  // clusters above/below = the magnets price gets pulled toward. Estimate, not exchange
  // truth (real pending-liq data is Coinglass-gated). Public, cached 5min, fail-soft.
  // OKX failed (error code, bad shape, or a throw) = `unread: ["okx"]`, never cached.
  if (parts[0] === "intel" && parts[1] === "liqmap" && parts[2] && request.method === "GET") {
    const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
    const CACHE = `liqmap:${coin}:v1`;
    try { const c = await env.LAB_STORE.get(CACHE); if (c) return json(JSON.parse(c), request); } catch { /* ignore */ }
    try {
      // OKX 1H candles carry volume: [ts, o, h, l, c, vol, ...]. ~300 bars ≈ 12d.
      const j = await okxJson(`https://www.okx.com/api/v5/market/candles?instId=${coin}-USDT-SWAP&bar=1H&limit=300`);
      if (j.code !== "0" || !Array.isArray(j.data)) return json({ coin, available: false, unread: ["okx"] }, request);
      if (!j.data.length) return json({ coin, available: false }, request); // OKX answered: no candles for this coin
      const candles = j.data.map((x) => ({ c: parseFloat(x[4]), h: parseFloat(x[2]), l: parseFloat(x[3]), v: parseFloat(x[5]) }));
      const currentPrice = candles[0].c; // OKX returns newest-first
      const { above, below } = estimatePendingLevels(candles, currentPrice);
      const out = { coin, available: above.length > 0 || below.length > 0, currentPrice, above, below, note: "Estimated pending-liquidation magnets — projected from recent volume across common leverage bands. An approximation, not exchange data." };
      try { await env.LAB_STORE.put(CACHE, JSON.stringify(out), { expirationTtl: 300 }); } catch { /* best-effort */ }
      return json(out, request);
    } catch (e) {
      return json({ coin, available: false, error: String(e.message || e), unread: ["okx"] }, request);
    }
  }

  // ── GET /intel/flow/:coin — spot-perp basis + CVD (live + accrued history) ────
  // Basis grades the fade's quality (perp premium = leverage froth = safe to fade,
  // supports SHORT; discount supports LONG); CVD = live aggressor flow. Public,
  // read-only, fail-soft. Live fetch cached 60s.
  // Unread: a missing OKX read is named (okx_basis, okx_cvd, okx_orderbook); the Orderly price move behind the CVD
  // divergence = orderly_price; a failed basis/cvd history = basis_history / cvd_history (that history null, its points
  // null). A snapshot is cached only when all three OKX reads landed, so a hiccup never pins a null for 60s.
  if (parts[0] === "intel" && parts[1] === "flow" && parts[2] && request.method === "GET") {
    const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
    const KV = env.NEXUS_AGENT || env.LAB_STORE;
    const CUR = `flow:cur:${coin}`;
    const unread = [];
    let cur = null;
    try { const c = await env.LAB_STORE.get(CUR); if (c) cur = JSON.parse(c); } catch { /* ignore */ }
    if (!cur) {
      // OKX only (basis/CVD/order-book). Options skew/DVOL is CLIENT-SIDE (Deribit blocks CF).
      const [basis, cvd, ob] = await Promise.all([fetchBasis(coin), fetchCvd(coin), fetchOrderbook(coin)]);
      cur = { basis, cvd, ob };
      if (basis && cvd && ob) { try { await env.LAB_STORE.put(CUR, JSON.stringify(cur), { expirationTtl: 60 }); } catch { /* best-effort */ } }
    }
    if (!cur?.basis) unread.push("okx_basis");
    if (!cur?.cvd) unread.push("okx_cvd");
    if (!cur?.ob) unread.push("okx_orderbook");
    const basisSignal = cur?.basis ? classifyBasis(cur.basis.basisPct) : null;
    const obSignal = cur?.ob ? classifyOrderbook(cur.ob.imbalance) : null;
    // CVD DIVERGENCE — pair live aggressor flow with the ~1h price move (matches the
    // CVD window). Price up on sell-flow = distribution (SHORT tell), and vice-versa.
    let cvdSignal = null;
    if (cur?.cvd) {
      let tv = null;
      try {
        const nowS = Math.floor(Date.now() / 1000);
        tv = await fetch(`https://api-evm.orderly.org/tv/history?symbol=PERP_${coin}_USDC&resolution=15&from=${nowS - 90 * 60}&to=${nowS}`).then((r) => r.json());
      } catch { tv = null; }
      if (tv?.s === "ok" && Array.isArray(tv.c) && tv.c.length >= 2) {
        const o0 = Number(tv.o[0]), cN = Number(tv.c[tv.c.length - 1]);
        if (o0 > 0) cvdSignal = classifyCvdDivergence(((cN - o0) / o0) * 100, cur.cvd);
      } else if (tv?.s !== "no_data") {
        unread.push("orderly_price"); // the price move couldn't be read, so no divergence could be judged
      }
    }
    const bHist = await readHist(KV, `basis:hist:${coin}`);
    const cHist = await readHist(KV, `cvd:hist:${coin}`);
    if (!bHist) unread.push("basis_history");
    if (!cHist) unread.push("cvd_history");
    return json({
      coin, basis: cur?.basis || null, cvd: cur?.cvd || null, ob: cur?.ob || null, basisSignal, obSignal, cvdSignal,
      basisPoints: bHist ? bHist.length : null, cvdPoints: cHist ? cHist.length : null,
      basisHistory: bHist ? bHist.slice(-72) : null, cvdHistory: cHist ? cHist.slice(-72) : null, unread,
    }, request);
  }
  return null;
}
