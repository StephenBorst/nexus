// ── Explorer reads, batch 10 — DRAFTS (2026-12-18) ─────────────────────────────────────────────
// docs/research/batch10-relative-reversal-prereg.md. SETTLED 2026-12-18 (borst, "Signed as written"): relative_reversal
// moved UNCHANGED into relativeReversal.mjs and onto the scoreboard (explorerReads.mjs). The C2 relative funding fade was
// skipped and the C3 one-sided liquidation fade killed in the count-only scan; neither was drafted here.
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades what it lists
// (explorerDrafts10.test.mjs fails if either happens). The only thing allowed to run a generator here is the COUNT-ONLY
// power check (tools/explorers/powerCheck.mjs --batch=10). A draft moves unchanged into the registry only when borst
// signs a dated registration.

export const DRAFT_READS_10 = Object.freeze([]);
export const DRAFT_GENS_10 = Object.freeze(Object.fromEntries(DRAFT_READS_10.map((r) => [r.name, r.gen])));
