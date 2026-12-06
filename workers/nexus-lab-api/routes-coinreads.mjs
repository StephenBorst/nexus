// GET /intel/persistence/:coin and GET /intel/beta/:coin — two per-coin reads over the recorded oi:hist series,
// cached 30 min in LAB_STORE. Moved unchanged from index.js (2026-12-06, the index.js split: read-only public routes
// first). Rules: deriveSetupMomentum / computeBeta (logic.mjs, tested).
import { json } from "./shared.mjs";
import { deriveSetupMomentum, computeBeta } from "./logic.mjs";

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
    let series = [];
    try { const raw = await AGENT_KV.get(`oi:hist:${symbol}`); series = raw ? JSON.parse(raw) : []; } catch { /* absent → thin */ }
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
    let cs = [], bs = [];
    try { const r = await AGENT_KV.get(`oi:hist:PERP_${coin}_USDC`); cs = r ? JSON.parse(r) : []; } catch { /* thin */ }
    try { const r = await AGENT_KV.get(`oi:hist:PERP_BTC_USDC`); bs = r ? JSON.parse(r) : []; } catch { /* thin */ }
    const out = { coin, ...computeBeta(cs, bs) };
    try { await env.LAB_STORE.put(CACHE, JSON.stringify(out), { expirationTtl: 1800 }); } catch { /* best-effort */ }
    return json(out, request);
  }
  return null;
}
