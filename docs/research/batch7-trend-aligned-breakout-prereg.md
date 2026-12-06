# `trend_aligned_breakout` · pre-registration

**KILLED 2026-12-06 · never registered.** Batch 7 (borst 2026-12-05: "Propose 4–6 candidates with power checks from the data we already
record, and I'll pick the survivors to sign"). Index: `docs/research/explorer-drafts-7.md`. My call: Kill (one bet with bb_rsi_momentum).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

A two-day breakout with both the coin's and BTC's 4h trends behind it. Two-sided and unrestricted by hour or volume, so
it is not `shelf_breakdown_short`.

## Shared terms

- **Code.** The rule is `trendAlignedBreakoutEvents` in `workers/nexus-lab-api/explorerDrafts7.mjs` (`DRAFT_READS_7`), off the scoreboard. On
  signing it moves UNCHANGED into `explorerReads.mjs` and onto the scoreboard; a changed rule is a new name.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit
  line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. The recorded history
  the scoreboard grades on day one is in-sample and decides nothing. No return, hit rate or R of this rule was computed
  for this page: the numbers below are counts.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random
  entries. Nothing here loosens any of them.
- **Brain + house run.** On signing it joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the
  same PR, which needs its own signed judgment page (the signed house-runs pages can't grow). No preset, live mode or wallet.

## The rule

- **LONG.** The coin's 1h close above the highest high of its prior 48 bars (all present), coin and BTC 4h trends both UP.
- **SHORT.** Below the lowest low of the prior 48 bars, both trends DOWN.
- At the close. Cooldown 24h per coin. Candles only, BTC as context.

## Count-only power check · 2026-12-05

Public series read 2026-12-05 (`/agent/oi-history`, `/agent/candle-history`, `/agent/basis-history`,
`/agent/flow-history/sm|spotcvd`), last 60 days, 11 main-card coins (BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and
the 8 holdout coins. The bar, as every batch: about **100 events in 60 days** on the main card. Counts only. Overlap =
same coin and side within 24h of a registered read's event; "shifted" = the same count with this read's events moved
3 days later / earlier (the base rate a frequent read hits by chance).

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| lookback 24 | 302 | 66 | |
| **lookback 48** (drafted) | **253** | 59 | 183 |
| lookback 72 | 208 | 52 | |

- Per coin: BTC 24 · ETH 23 · SOL 23 · XRP 21 · DOGE 23 · BNB 24 · ARB 22 · AVAX 23 · LINK 22 · HYPE 23 · WLD 25.

## Overlap

**`bb_rsi_momentum` 219 of 253 (shifted 132 / 121): about 90 events beyond chance.** `oi_trend_confirm` 86 (shifted
39 / 45), `oi_coil_break` 85 (shifted 51 / 51), `or_squeeze_break` 77 (shifted 68 / 59), `shelf_breakdown_short` 13
(shifted 4 / 12). It is a slower copy of the momentum bet two registered reads already make.

## Cost

About **23 ms** a generator pass on all 19 coins. One sliding window per series, O(n · window), per the scoreboard's CPU rule.

## Sign-off

(Unsigned.)

## Results

(Append below. Never edit above this line.)

- 2026-12-06 · **KILLED** by borst in session ("Kill (4): smart_vs_crowd, smart_quiet_build, trend_aligned_breakout, and trend_pullback_reclaim. Good catch on the 95% short bias and overlap—no point registering reads that mostly measure the bear tape."). Its body is deleted from `explorerDrafts7.mjs`; this page stays as the record.
