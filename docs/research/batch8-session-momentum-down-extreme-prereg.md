# `session_momentum_down_extreme` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-07 (about 19:50 MST). Batch 8 (borst 2026-12-07: promote the `session_momentum` `DOWN x EXTREME` split, drop the `oi_div_reversal` `UP x NORMAL` split as too fragile). Parent read: `session_momentum`, registered 2026-10-16 (`docs/research/explorers-prereg.md`). This is a split of that read, not a new signal: the parent rule, gated to fire only when the BTC 4h trend is DOWN and the BTC 4h ATR-14 vol bucket is EXTREME at the event's own time. **Out-of-sample events start at 2026-12-09T00:00:00Z**, the next 00:00 UTC after the registration PR merges. The registration PR wired it (below).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

The parent `session_momentum` fails overall (494 out-of-sample events, mean R −0.057, win 36%), but its own paper ledger says the `DOWN x EXTREME` slice wins. The failing-reads diagnostic (`tools/explorers/failingReadsDiagnostic.mjs`, PR #586) slices every failing read by BTC 4h regime and vol bucket at each event's own time, and this slice is the strongest regime-gated candidate it found. The split tests whether the edge is the regime and the vol, not the session move itself.

## Shared terms

- **Code.** The rule is the parent `sessionMomentumEvents` in `workers/nexus-lab-api/explorerReads.mjs` (`SESSION = { openUtcH: 13, spanH: 2, lookbackDays: 30, minDays: 20 }`), plus the `DOWN x EXTREME` gate below. On signing it is registered as a new read under this name; the parent is unchanged. A changed rule is a new name.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. The diagnostic and sanity-check numbers below are the parent read's own out-of-sample graded ledger: they are the hypothesis, not the verdict. The verdict is the 30-trade paper run.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random entries. Nothing here loosens any of them.
- **Brain + house run.** On signing it joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the same PR, which needs its own signed judgment page (the signed house-runs pages can't grow). No preset, live mode or wallet.

## The rule

The parent rule, unchanged: the NY open drive, the move from the 13:00 UTC open to the 15:00 UTC close (the 13:00 and 14:00 bars). If |move| is larger than the median |move| of the SAME 13:00→15:00 window over the prior 30 days (min 20 days), take its direction at the 15:00 close. One event per coin per day, stamped at the 15:00 UTC close.

The gate, applied at the event's own time (t = the 15:00 UTC close):
- **BTC 4h trend DOWN.** `regimeAt(t).trend.state` is `"DOWN"` (`workers/nexus-lab-api/regime.mjs`, `trend4hByHour` in `explorerReads.mjs`): the last complete UTC 4h bar's close is below the EMA-20 of complete 4h closes. Read at the event's own time, never live, never after.
- **BTC 4h vol EXTREME.** `regimeAt(t).vol.state` is `"EXTREME"` (`workers/nexus-lab-api/closeWrapVol.mjs`, `volAtFrom`, rule v2: 4h ATR-14 against its own last 30 days). Read at the event's own time, never live, never after.
- **The trade.** The parent's side (LONG if the NY open move was up, SHORT if down), only when both gate conditions hold at t. If either the trend or the vol is unread at t, the event does not fire.

## Evidence · diagnostic + sanity check · 2026-12-07

Diagnostic run 2026-12-07 (`tools/explorers/failingReadsDiagnostic.mjs`, data served 2026-12-08T00:53:45Z), slicing the parent's out-of-sample events by regime x vol at each event's own time. A slice needs ≥ 20 graded events (the pipeline's per-side floor) and a read trend + vol, otherwise it prints "unread". R is the scoreboard's grade.

Parent `session_momentum` overall: 494 events, mean R −0.057, win 36%.

| Slice | Events | Mean R | Win % |
|---|---|---|---|
| **DOWN x EXTREME (this split)** | **135** | **+0.559** | **58.5%** |
| DOWN x LOW | 22 | −0.545 | 18.2% |
| DOWN x NORMAL | 202 | −0.220 | 31.2% |
| UP x NORMAL | 113 | −0.288 | 25.7% |
| UP x LOW / UP x EXTREME | < 20 each | unread | unread |

Sanity check (same data, same helpers): the edge holds on holdout and is spread across the board, not one coin.

| Group | Events | Mean R | Win % | Sum R |
|---|---|---|---|---|
| Main-card (11 coins) | 80 | +0.688 | 65.0% | +55.0 |
| Holdout (8 coins) | 55 | +0.373 | 49.1% | +20.5 |
| Pooled | 135 | +0.559 | 58.5% | +75.5 |

Per coin, all 19 coins contribute 6–9 events each. Top two (BTC, ETH) are 17 of 135 events (12.6%) and 19% of total R; removing them leaves 118 events at +0.521R. Only ZEC is negative (−1.0R on 7 events); INJ is near zero (+0.5R). This is a regime/vol effect spread across the board, not a single-coin artifact.

Hypothesis only: several slices are looked at per read, so a positive slice can be noise. The 30-trade paper run is the test.

## Dropped: `oi_div_reversal` `UP x NORMAL`

The diagnostic's other standout was considered and dropped by borst 2026-12-07: pooled n30, mean R +0.583, win 63.3%, but fragile. Only 9 holdout events, and 60% of the slice's total R comes from 2 coins (HYPE 4 events, all +1.5R wins; BNB 3 events, all +1.5R wins). Without them the remaining 23 events are +0.304R at 52.2% win. Too concentrated to split.

## Overlap

This split is a subset of the parent's events by construction: same coin, same side, same time, so it overlaps `session_momentum` at 100% and goes in `OVERLAP_PAIRS` beside it, treated as one bet with the parent. `session_fade` trades the same NY open window the other way (Batch 3), so it shares the event times but the opposite side; overlap is same coin and side within 24h, so it does not count as overlap.

## Cost

The gate reuses the regime and vol the scoreboard already computes (`regimeInputs` / `regimeAt` on the BTC tape); no new series are read. The generator is the parent's plus a lookup per event. No new cost measurement was taken.

## Sign-off

Signed: borst, in session, Dec 7, 2026 (about 19:50 MST). Counted start:
2026-12-09T00:00:00Z.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-07 by the registration PR on branch register-batch8-session-momentum-down-extreme. Counted start: 2026-12-09T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 9 only if merged Dec 8).
