// Bankr x402 handler — the Nexus board's funding read, per market, as machine-readable data.
// This is the SAME verdict THE PLAY shows on the terminal (trade.nexustradinglabs.com) — the
// paid pull must match the board, not a stale agent tape.
// Bankr wraps the payment layer (priced in $NEXUS via bankr.x402.json); this runs after
// settlement. We DON'T settle or verify payment here — Bankr's facilitator does.
//
// HONEST LABEL (2026-09-25): our own scoreboard (/intel/axis-backtest → /proof) grades this read.
// Every response carries that LIVE grade in `grade` — read from the scoreboard on each call, never
// hardcoded, never upgraded. At label time it is NOISE (funding_fade, n≈3k). If the scoreboard
// can't be reached the grade says UNAVAILABLE — it never falls back to a flattering claim.
// Plan: swap this feed to the graded basis reads after the Oct-15 re-validation.
//
// LIVE GATE (borst 2026-11-27; the hand-set switch since 2026-12-23): the feed carries a registered read (SOLD_READS,
// EMPTY since 2027-01-01: btc_lead_lag came off) ONLY while lab-api's GET /signals/read/:axis answers 200 with `cleared: true` (app/lib/soldRead.mjs: the
// registry says `live: true` for it; `cleared` is the name this handler was deployed with), re-checked on every call.
// Anything else (403 not_live, 503, a timeout, a body without cleared/grade) = the funding-fade feed below, unchanged, with
// its live grade. No read is live. Tested by app/lib/x402SignalsHandler.test.mjs. Changes go live only via
// `bankr x402 deploy nexus-signals`.
//
// Shape (one clean row per market): symbol · verdict (FADE|WATCH|NONE) · side (fade direction)
// · funding_annual_pct · stretched (is funding economically stretched — the FADE gate) ·
// edgeQuality (PROVEN|TRAP|MIXED|UNPROVEN, null when unproven) · n (reversion samples) · mark.
// verdict/side/funding/stretched/mark come straight from /signals (THE PLAY's source); edgeQuality
// + n are merged from /intel/mispriced (best-effort — null when a market has no reversion history).

const LAB_API = "https://og.nexustradinglabs.com";
const SOLD_READS: string[] = []; // = app/lib/soldRead.mjs SOLD_READS (test-pinned)
const hdr = { "content-type": "application/json" };

type SoldBody = { ok?: boolean; cleared?: boolean; axis?: string; grade?: Record<string, unknown> & { cleared?: boolean }; generated_at?: string; signals?: unknown[] };

// A live read's feed, or null (anything short of a 200 marked cleared with its grade = null: the funding-fade feed serves).
async function clearedFeed(fetchImpl: typeof fetch, reads: string[]): Promise<Response | null> {
  for (const axis of reads) {
    try {
      const r = await fetchImpl(`${LAB_API}/signals/read/${axis}`);
      if (r.status !== 200) continue;
      const b = (await r.json()) as SoldBody;
      if (b?.ok !== true || b.cleared !== true || b.axis !== axis || !b.grade || b.grade.cleared !== true || !Array.isArray(b.signals)) continue;
      return new Response(JSON.stringify({
        source: `Nexus Trading Labs. The ${axis} read, per market: a strategy we switched live by hand; its whole public record is on /proof, losses included.`,
        read: axis,
        grade: b.grade,
        note: "`grade` is its live record, re-checked on every call. A record, not a promise of future returns. Verify at /proof.",
        generated_at: b.generated_at || new Date().toISOString(),
        signals: b.signals,
      }), { headers: hdr });
    } catch { /* next read, then the funding-fade feed */ }
  }
  return null;
}

export default async function handler(_req: Request, fetchImpl: typeof fetch = fetch, reads: string[] = SOLD_READS): Promise<Response> {
  try {
    const sold = await clearedFeed(fetchImpl, Array.isArray(reads) ? reads : SOLD_READS);
    if (sold) return sold;
    const [sigR, mispR, gradeR] = await Promise.all([
      fetchImpl(`${LAB_API}/signals`),
      fetchImpl(`${LAB_API}/intel/mispriced`).catch(() => null),
      fetchImpl(`${LAB_API}/intel/axis-backtest`).catch(() => null),
    ]);
    if (!sigR.ok) {
      return new Response(JSON.stringify({ error: "upstream_unavailable", status: sigR.status }), { status: 502, headers: hdr });
    }
    const sig = (await sigR.json()) as { generated_at?: string; signals?: Record<string, unknown>[] };

    // edgeQuality + n per coin from the mispriced board (best-effort).
    const edgeBy: Record<string, { edgeQuality: string | null; n: number | null }> = {};
    try {
      const m = mispR && mispR.ok ? ((await mispR.json()) as { markets?: Record<string, unknown>[] }) : null;
      for (const x of m?.markets || []) {
        const coin = String((x as { coin?: string }).coin || "").toUpperCase();
        if (!coin) continue;
        const eq = (x as { edgeQuality?: { tier?: string; samples?: number } }).edgeQuality || null;
        const rev = (x as { reversion?: { samples?: number } }).reversion || null;
        edgeBy[coin] = { edgeQuality: eq?.tier ?? null, n: eq?.samples ?? rev?.samples ?? null };
      }
    } catch { /* edgeQuality stays null */ }

    // The live scoreboard grade for this read (funding_fade). Best-effort; never invented.
    let grade: Record<string, unknown> = { axis: "funding_fade", verdict: "UNAVAILABLE", proof: "https://trade.nexustradinglabs.com/proof" };
    try {
      const g = gradeR && gradeR.ok ? ((await gradeR.json()) as { asOf?: string; axes?: Record<string, unknown>[] }) : null;
      const ax = (g?.axes || []).find((a) => (a as { name?: string }).name === "funding_fade") as
        | { verdict?: string; r?: { samples?: number; hitRate?: number; meanR?: number; stable?: boolean } }
        | undefined;
      if (ax?.verdict) {
        grade = {
          ...grade,
          verdict: ax.verdict,
          samples: ax.r?.samples ?? null,
          hitRate: ax.r?.hitRate ?? null,
          meanR: ax.r?.meanR ?? null,
          stable: ax.r?.stable ?? null,
          asOf: g?.asOf ?? null,
        };
      }
    } catch { /* grade stays UNAVAILABLE */ }

    const signals = (sig.signals || []).map((s) => {
      const sym = String((s as { symbol?: string }).symbol || "");
      const e = edgeBy[sym.toUpperCase()] || { edgeQuality: null, n: null };
      return {
        symbol: sym,
        verdict: (s as { verdict?: string }).verdict ?? null,
        side: (s as { fade_dir?: string }).fade_dir ?? null,
        funding_annual_pct: (s as { funding_annual_pct?: number }).funding_annual_pct ?? null,
        stretched: !!(s as { stretched?: boolean }).stretched,
        edgeQuality: e.edgeQuality,
        n: e.n,
        mark: (s as { mark_price?: number }).mark_price ?? null,
      };
    });

    return new Response(JSON.stringify({
      source: "Nexus Trading Labs. The board's funding read, per market. Same read as THE PLAY on trade.nexustradinglabs.com.",
      read: "funding_fade",
      grade,
      note: "Our scoreboard measures this read in public. `grade` is its live reading, a record and not an edge. Verify at /proof.",
      generated_at: sig.generated_at || new Date().toISOString(),
      signals,
    }), { headers: hdr });
  } catch (e) {
    return new Response(JSON.stringify({ error: "handler_error", detail: String((e as Error)?.message || e) }), { status: 500, headers: hdr });
  }
}
