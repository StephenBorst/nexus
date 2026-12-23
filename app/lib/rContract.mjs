// ── The ONE frozen R contract ────────────────────────────────────────────────────
// The single canonical BUILD-IT / grade contract, imported by EVERY producer so the stop a
// setup is BUILT on and the R it is GRADED in can never drift: a 1.2× H4 ATR-14 risk leg, a
// 1.5R target, a 168h (7d) time-stop. axisbt (the harness grade), the Catalyst card (the client
// draft), and nexus-lab-api logic (the server catalyst thesis) all import THIS object — change a
// value here and all three move in lockstep, which is the point. The ruler itself (H4 ATR-14)
// lives in atr.mjs; these are the frozen multiples applied on top of it. Object.freeze so a
// consumer can spread an override (gradeEventR) without ever mutating the shared source.
export const R_CONTRACT = Object.freeze({ atrMult: 1.2, rMultiple: 1.5, maxHoldH: 168 });
// ── The WIDE stop, a paper test of ONE variable (docs/research/exit-wide-stop-prereg.md, signed by borst 2026-12-11) ──
// The stop moves from 1.2× to 2.0× the same H4 ATR-14; the 1.5R target and the 168h time stop are the house contract's.
// PAPER ONLY, never lifted to live (gradedExitRefusal). A changed number = a new page under a new name, never an edit
// here (exitWideStop.test.mjs pins this object to the signed page).
export const R_CONTRACT_WIDE = Object.freeze({ atrMult: 2.0, rMultiple: 1.5, maxHoldH: 168 });
// ── The SNAP exit: a quick target and a one-day clock (docs/research/batch15-oi-flush-snap-prereg.md, 2026-12-23) ───────
// The house stop (1.2× H4 ATR-14), a 0.75R target and a 24h time stop. Break-even is 57% wins before costs, against 40% on
// the house contract. PAPER ONLY, never lifted to live. Which reads trade it: readExit.mjs. A changed number = a new name.
export const R_CONTRACT_SNAP = Object.freeze({ atrMult: 1.2, rMultiple: 0.75, maxHoldH: 24 });
