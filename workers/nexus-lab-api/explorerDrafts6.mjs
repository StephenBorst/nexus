// ── Explorer reads, batch 6 — DRAFTS (2026-11-30) ───────────────────────────────────────────────
// docs/research/batch6-*-prereg.md (one page a read). SETTLED 2026-11-30 (borst): oi_trend_confirm + or_squeeze_break signed and
// moved UNCHANGED into explorerReads.mjs; eth_lead_lag, alt_solo_spike_fade, volume_climax_fade, funding_flip killed (their
// pages stay as the record). Was: borst 2026-11-30: "draft 4–6 new reads, each with
// its own pre-registration page, for me to sign or kill. Holdout coins stay held out."
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades these
// (explorerDrafts6.test.mjs fails if either happens). The only thing allowed to run a generator here is the COUNT-ONLY
// power check (tools/explorers/powerCheck.mjs --batch=6): event counts, never a return, a hit rate or an R. A draft
// moves UNCHANGED into explorerReads.mjs only when borst signs its page; a changed rule after that is a new name.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }], decided on data up to and including the deciding
// bar. Candle reads stamp the event at the deciding bar's CLOSE (bar open + 1h); oi:hist reads at the row's own time.
// Every window walks a fixed number of hours per hour (O(n · window)), per the scoreboard's CPU rule. Percentiles are
// mid-rank (ties count half), as in every batch before this one.
// A future batch-6 draft goes here first, is counted (powerCheck.mjs --batch=6), and moves unchanged into
// explorerReads.mjs only when borst signs a dated registration.

export const DRAFT_READS_6 = Object.freeze([]);
export const DRAFT_GENS_6 = Object.freeze(Object.fromEntries(DRAFT_READS_6.map((r) => [r.name, r.gen])));
