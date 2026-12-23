// ── Post-mortems of judged paper runs (borst 2026-12-05, the FAIL-day drill) ─────────────────────────────────────────
// A FAIL's one owner step is the post-mortem: the gap question first (graded record vs the paper run, the
// level-reclaim-exit-gap method), then why. It lives at docs/research/postmortem-<read>.md and is listed here in the same
// PR, which marks the owner digest's step done (opsDigest.mjs verdictSteps). A post-mortem changes no rule and no stage:
// a fix it suggests is a NEW read, registered on its own dated page and graded from zero. postmortems.test.mjs checks
// every listed page exists.
export const POSTMORTEM_DOCS = Object.freeze({
  // FAIL recorded 2026-12-11; signed off by borst 2026-12-11 ("do nothing": no short-only split).
  funding_basis_split: "docs/research/postmortem-funding_basis_split.md",
  // FAILs recorded 2026-12-14 / 2026-12-16 / 2026-12-17; drafted 2026-12-18 with the cross-read page
  // (docs/research/fails-cross-read-2026-12-18.md). Signed off by borst 2026-12-18 ("do nothing" on all three).
  level_reclaim: "docs/research/postmortem-level_reclaim.md",
  oi_div_reversal_4h: "docs/research/postmortem-oi_div_reversal_4h.md",
  confluence_follow: "docs/research/postmortem-confluence_follow.md",
  // FAIL recorded 2026-12-22; drafted 2026-12-23, recommending "do nothing". borst's decision is recorded on the page.
  bb_rsi_momentum: "docs/research/postmortem-bb_rsi_momentum.md",
});

/** The page a read's post-mortem lives at (listed or not). */
export const postmortemPath = (axis) => `docs/research/postmortem-${axis}.md`;
