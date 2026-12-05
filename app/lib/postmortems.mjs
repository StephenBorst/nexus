// ── Post-mortems of judged paper runs (borst 2026-12-05, the FAIL-day drill) ─────────────────────────────────────────
// A FAIL's one owner step is the post-mortem: the gap question first (graded record vs the paper run, the
// level-reclaim-exit-gap method), then why. It lives at docs/research/postmortem-<read>.md and is listed here in the same
// PR, which marks the owner digest's step done (opsDigest.mjs verdictSteps). A post-mortem changes no rule and no stage:
// a fix it suggests is a NEW read, registered on its own dated page and graded from zero. postmortems.test.mjs checks
// every listed page exists.
export const POSTMORTEM_DOCS = Object.freeze({});

/** The page a read's post-mortem lives at (listed or not). */
export const postmortemPath = (axis) => `docs/research/postmortem-${axis}.md`;
