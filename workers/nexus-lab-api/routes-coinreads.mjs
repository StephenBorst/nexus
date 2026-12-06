// GET /intel/persistence/:coin and GET /intel/beta/:coin — two per-coin reads over the recorded oi:hist series,
// cached 30 min in LAB_STORE. Moved unchanged from index.js (2026-12-06, the index.js split: read-only public routes
// first). Rules: deriveSetupMomentum / computeBeta (logic.mjs, tested).
import { json } from "./shared.mjs";
import { deriveSetupMomentum, computeBeta } from "./logic.mjs";
import { readSeriesStrict } from "./strictRead.mjs";

// Silent-error sweep (2026-12-06): a failed oi:hist read used to be an empty series, and the "thin" answer it gave was
// CACHED for 30 min. Now the series is read strictly (absent = [], a failed get retried once then thrown, corrupt =
// thrown): unread = 503, nothing cached.
const SERIES_UNREAD = { error: "series_unread", hint: "The recorded series couldn't be read. Nothing was cached. Try again." };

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
