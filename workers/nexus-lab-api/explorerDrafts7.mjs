// ── Explorer reads, batch 7 — DRAFTS (2026-12-05) ───────────────────────────────────────────────
// docs/research/explorer-drafts-7.md (the batch page; one prereg page a read once borst picks). SETTLED 2026-12-07 (borst):
// spot_lead_basis + spot_buys_crowded_perp signed and moved UNCHANGED into explorerReads.mjs; smart_vs_crowd,
// smart_quiet_build, trend_pullback_reclaim, trend_aligned_breakout killed (their pages stay as the record). Was:
// borst 2026-12-05: "Propose 4–6 candidates with power checks from the data we already record, and I'll pick the
// survivors to sign. Prioritize: Smart Money + Funding / OI combinations …; regime-aligned / 4h 20-EMA gated setups …;
// spot CVD / spot-perp basis divergences where spot leads a flat or crowded perp book; post-macro release continuation
// or fade candidates if the sample size supports a power check."
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades these
// (explorerDrafts7.test.mjs fails if either happens). The only thing allowed to run a generator here is the COUNT-ONLY
// power check (tools/explorers/powerCheck.mjs --batch=7): event counts, never a return, a hit rate or an R. A draft
// moves UNCHANGED into explorerReads.mjs only when borst signs its page; a changed rule after that is a new name.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }], decided on data up to and including the
// deciding bar / row. Candle reads stamp the event at the deciding bar's CLOSE (bar open + 1h); oi:hist / sm:hist /
// basis:hist reads at the row's own time. Percentiles are mid-rank (ties count half), as in every batch before this
// one. Every window walks a fixed number of hours per hour (O(n · window)), per the scoreboard's CPU rule.
// A future batch-7 draft goes here first, is counted (powerCheck.mjs --batch=7), and moves unchanged into
// explorerReads.mjs only when borst signs a dated registration.

export const DRAFT_READS_7 = Object.freeze([]);
export const DRAFT_GENS_7 = Object.freeze(Object.fromEntries(DRAFT_READS_7.map((r) => [r.name, r.gen])));
