# `session_fade_up_normal` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-08 (about 12:15 MST). Batch 9 (borst 2026-12-08: promote the `session_fade` `UP x NORMAL` split, drop the `level_reclaim` `DOWN x LOW` and `bb_rsi_momentum` `DOWN x EXTREME` splits). Parent read: `session_fade`, registered 2026-11-06, Batch 3 (`docs/research/session-fade-prereg.md`). This is a split of that read, not a new signal: the parent rule, gated to fire only when the BTC 4h trend is UP and the BTC 4h ATR-14 vol bucket is NORMAL at the event's own time. **Out-of-sample events start at 2026-12-09T00:00:00Z**, the next 00:00 UTC after the registration PR merges. The registration PR wired it (below).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

The parent `session_fade` fails overall (347 out-of-sample events, mean R +0.01, win 36.6%), but its own paper ledger says the `UP x NORMAL` slice wins, and it wins harder on holdout than on the main card. The failing-reads diagnostic (`tools/explorers/failingReadsDiagnostic.mjs`, PR #586) slices every failing read by BTC 4h regime and vol bucket at each event's own time, and this slice is the cleanest regime-gated candidate left after Batch 8. The split tests whether the edge is the regime and the vol, not the session fade itself.

## Shared terms

- **Code.** The rule is the parent `sessionFadeEvents` in `workers/nexus-lab-api/explorerReads.mjs` (`SESSION = { openUtcH: 13, spanH: 2, lookbackDays: 30, minDays: 20 }`), plus the `UP x NORMAL` gate below. On signing it is registered as a new read under this name; the parent is unchanged. A changed rule is a new name.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. The diagnostic and sanity-check numbers below are the parent read's own out-of-sample graded ledger: they are the hypothesis, not the verdict. The verdict is the 30-trade paper run.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random entries. Nothing here loosens any of them.
- **Brain + house run.** On signing it joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the same PR, which needs its own signed judgment page (the signed house-runs pages can't grow). No preset, live mode or wallet.

## The rule

The parent rule, unchanged: the NY open drive, the move from the 13:00 UTC open to the 15:00 UTC close (the 13:00 and 14:00 bars). If |move| is larger than the median |move| of the SAME 13:00→15:00 window over the prior 30 days (min 20 days), take the opposite direction at the 15:00 close (fade the drive). One event per coin per day, stamped at the 15:00 UTC close.

The gate, applied at the event's own time (t = the 15:00 UTC close):
- **BTC 4h trend UP.** `regimeAt(t).trend.state` is `"UP"` (`workers/nexus-lab-api/regime.mjs`, `trend4hByHour` in `explorerReads.mjs`): the last complete UTC 4h bar's close is above the EMA-20 of complete 4h closes. Read at the event's own time, never live, never after.
- **BTC 4h vol NORMAL.** `regimeAt(t).vol.state` is `"NORMAL"` (`workers/nexus-lab-api/closeWrapVol.mjs`, `volAtFrom`, rule v2: 4h ATR-14 against its own last 30 days). Read at the event's own time, never live, never after.
- **The trade.** The parent's side (SHORT if the NY open move was up, LONG if down — the fade), only when both gate conditions hold at t. If either the trend or the vol is unread at t, the event does not fire.

## Evidence · diagnostic + sanity check · 2026-12-08

Diagnostic run 2026-12-08 (`tools/explorers/failingReadsDiagnostic.mjs`, data served 2026-12-08T18:53:46Z), slicing the parent's out-of-sample events by regime x vol at each event's own time. A slice needs ≥ 20 graded events (the pipeline's per-side floor) and a read trend + vol, otherwise it prints "unread". R is the scoreboard's grade.

Parent `session_fade` overall: 347 events, mean R +0.01, win 36.6%.

| Slice | Events | Mean R | Win % |
|---|---|---|--- |
| **UP x NORMAL (this split)** | **80** | **+0.406** | **43.8%** |
| DOWN x NORMAL | 146 | +0.250 | 50.0% |
| DOWN x EXTREME | 114 | −0.579 | 14.0% |
| DOWN x LOW / UP x EXTREME | < 20 each | unread | unread |

Sanity check (same data, same helpers, `tools/explorers/track1Sanity.mjs`): the edge holds on holdout and is spread across the board, not one coin. Holdout beats main-card.

| Group | Events | Mean R | Win % | Sum R |
|---|---|---|---|---|
| Main-card (11 coins) | 49 | +0.265 | 36.7% | +13.0 |
| Holdout (8 coins) | 31 | +0.629 | 54.8% | +19.5 |
| Pooled | 80 | +0.406 | 43.8% | +32.5 |

Per coin, 19 coins contribute 3–6 events each. Top two (ZEC, PUMP) are 9 of 80 events (11.3%) and 28% of total R; removing them leaves 71 events at +0.331R. 17 of 19 coins are non-negative; only ETH and WLD are negative (−1.5R each on 6 events). This is a regime/vol effect spread across the board, not a single-coin artifact.

Hypothesis only: several slices are looked at per read, so a positive slice can be noise. The 30-trade paper run is the test.

## Dropped: `level_reclaim` `DOWN x LOW` and `bb_rsi_momentum` `DOWN x EXTREME`

Both were considered and dropped by borst 2026-12-08:

- **`level_reclaim` `DOWN x LOW`:** pooled n25, mean R +0.4, win 56%, but fragile. Main-card n13, +0.731R, 69.2% win; holdout n12, +0.042R, 41.7% win — barely positive. 60% of the slice's total R comes from 2 coins (BNB 2 events, all +1.5R wins; ZEC 2 events, all +1.5R wins). Thin sample, concentrated on main-card. Same profile as the dropped `oi_div_reversal` split from Batch 8.
- **`bb_rsi_momentum` `DOWN x EXTREME`:** pooled n28, mean R +0.286, win 50%, but the edge does not generalize. Main-card n15, +0.733R, 66.7% win; holdout n13, −0.231R, 30.8% win — negative on holdout. 11 coins are single +1.5R wins; the losers (ARB, ZEC, NEAR, ENA) eat it on holdout. Top two coins (BNB, BTC) are 56% of total R.

## Overlap

This split is a subset of the parent's events by construction: same coin, same side, same time, so it overlaps `session_fade` at 100% and goes in `OVERLAP_PAIRS` beside it, treated as one bet with the parent. `session_momentum` trades the same NY open window the other way, so it shares the event times but the opposite side; overlap is same coin and side within 24h, so it does not count as overlap.

## Cost

The gate reuses the regime and vol the scoreboard already computes (`regimeInputs` / `regimeAt` on the BTC tape); no new series are read. The generator is the parent's plus a lookup per event. No new cost measurement was taken.

## Sign-off

Signed: borst, in session, Dec 8, 2026 (about 12:15 MST). Counted start:
2026-12-09T00:00:00Z.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-08 by the registration PR on branch register-batch9-session-fade-up-normal. Counted start: 2026-12-09T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 9 only if merged Dec 8).
