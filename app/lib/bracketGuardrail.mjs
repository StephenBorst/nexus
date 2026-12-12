// THE BRACKET GUARDRAIL (borst 2026-12-12).
// Pure, factual "Don’t Chase" exhaustion guardrail for the Bracket Ticket.
// Evaluates the /intel/market/:coin payload (facts + lenses) against the trader’s selected side.
// Returns a quiet, 1-line factual warning when entering into crowded or exhausted conditions, else null.
// STRICT RULES:
// - Factual observations only (e.g. "Crowded side: longs paying +48%/yr on perp" or "Recent sweep: $12.4M longs liquidated in 1h").
// - NEVER directional advice, predictions, or "don’t buy/sell" hype.
// - Pure function, tested by bracketGuardrail.test.mjs.

/**
 * @param {object|null|undefined} market The GET /intel/market/:coin payload
 * @param {"LONG"|"SHORT"|null|undefined} side Trader's selected side
 * @returns {string|null} Factual 1-line guardrail string, or null if normal/clean
 */
export function bracketGuardrail(market, side) {
  if (!market || !side) return null;

  const facts = market.facts || {};
  const fundAnnual = typeof facts.fundAnnual === "number" && Number.isFinite(facts.fundAnnual) ? facts.fundAnnual : null;
  const stretched = Boolean(facts.stretched);

  // 1. Crowded / extreme funding check
  // Entering Long when longs pay extreme positive funding (e.g. >= 30% APR or stretched),
  // or entering Short when shorts pay extreme negative funding (<= -30% APR or stretched).
  if (fundAnnual != null) {
    if (side === "LONG" && (fundAnnual >= 30 || (fundAnnual >= 20 && stretched))) {
      const sign = fundAnnual > 0 ? "+" : "";
      return `Crowded side: longs paying ${sign}${fundAnnual.toFixed(1)}%/yr on perp`;
    }
    if (side === "SHORT" && (fundAnnual <= -30 || (fundAnnual <= -20 && stretched))) {
      return `Crowded side: shorts paying ${fundAnnual.toFixed(1)}%/yr on perp`;
    }
  }

  // 2. Realized liquidation sweep / flow check from market lenses or facts
  const liqFact = facts.liquidations || facts.sweep || null;
  if (liqFact) {
    if (side === "LONG" && (liqFact.longSweep || (liqFact.longMag && liqFact.longMag > 10_000_000))) {
      const amt = liqFact.longText || (liqFact.longMag ? `$${(liqFact.longMag / 1_000_000).toFixed(1)}M` : null);
      if (amt) return `Recent sweep: ${amt} longs liquidated in 1h`;
    }
    if (side === "SHORT" && (liqFact.shortSweep || (liqFact.shortMag && liqFact.shortMag > 10_000_000))) {
      const amt = liqFact.shortText || (liqFact.shortMag ? `$${(liqFact.shortMag / 1_000_000).toFixed(1)}M` : null);
      if (amt) return `Recent sweep: ${amt} shorts liquidated in 1h`;
    }
  }

  // Check lenses for tape / liquidation or extreme flow notes
  const lenses = Array.isArray(market.lenses) ? market.lenses : [];
  for (const lens of lenses) {
    if (!lens || !lens.line) continue;
    const text = String(lens.line);
    if (lens.id === "liquidations" || lens.id === "tape") {
      const mLong = /(\$[0-9.]+[MBk]?)\s+longs liquidated/i.exec(text);
      if (side === "LONG" && mLong) {
        return `Recent sweep: ${mLong[1]} longs liquidated in 1h`;
      }
      const mShort = /(\$[0-9.]+[MBk]?)\s+shorts liquidated/i.exec(text);
      if (side === "SHORT" && mShort) {
        return `Recent sweep: ${mShort[1]} shorts liquidated in 1h`;
      }
    }
  }

  // 3. Fallback to stretched funding if extreme threshold was not hit but stretched flag is active
  if (fundAnnual != null && stretched) {
    if (side === "LONG" && fundAnnual > 0) {
      return `Crowded side: longs paying +${fundAnnual.toFixed(1)}%/yr on perp (stretched)`;
    }
    if (side === "SHORT" && fundAnnual < 0) {
      return `Crowded side: shorts paying ${fundAnnual.toFixed(1)}%/yr on perp (stretched)`;
    }
  }

  return null;
}
