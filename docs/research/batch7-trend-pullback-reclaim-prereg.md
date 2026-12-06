# `trend_pullback_reclaim` · pre-registration

**KILLED 2026-12-06 · never registered.** Batch 7 (borst 2026-12-05: "Propose 4–6 candidates with power checks from the data we already
record, and I'll pick the survivors to sign"). Index: `docs/research/explorer-drafts-7.md`. My call: Kill (under the bar).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

Buy the dip inside a trend that both the coin and BTC agree on (borst 2026-12-05: "regime-aligned / 4h 20-EMA gated
setups … so we aren't fighting the tape"). Gated from day one, so it is not a gate bolted onto a failing read.

## Shared terms

- **Code.** The rule is `trendPullbackReclaimEvents` in `workers/nexus-lab-api/explorerDrafts7.mjs` (`DRAFT_READS_7`), off the scoreboard. On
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

The coin's own 4h trend and BTC's 4h trend (each: the last complete UTC 4h close vs the EMA-20 of 4h closes,
`trend4hByHour`, the trend gate's own rule) point the same way.
- **UP.** The coin's 1h RSI-14 dipped to 40 or below within the 6 bars before; this bar's close takes RSI back to 50 or
  above (the bar before was under 50) → LONG at the close.
- **DOWN.** The mirror: RSI rose to 60+ within 6 bars, this close takes it back to 50 or below → SHORT.
- Cooldown 24h per coin. Candles only, BTC as context.

## Count-only power check · 2026-12-05

Public series read 2026-12-05 (`/agent/oi-history`, `/agent/candle-history`, `/agent/basis-history`,
`/agent/flow-history/sm|spotcvd`), last 60 days, 11 main-card coins (BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and
the 8 holdout coins. The bar, as every batch: about **100 events in 60 days** on the main card. Counts only. Overlap =
same coin and side within 24h of a registered read's event; "shifted" = the same count with this read's events moved
3 days later / earlier (the base rate a frequent read hits by chance).

| Setting | Main (60d) | Longs |
|---|---|---|
| **RSI 40 / 60 · within 6 bars** (drafted) | **52** | 3 |
| RSI 40 / 60 · within 12 bars | 64 | 6 |
| RSI 45 / 55 · within 6 bars | 143 | 12 |
| RSI 45 / 55 · within 12 bars | 150 | 16 |

- Holdout at the drafted setting: 29. Per coin: BTC 4 · ETH 6 · SOL 6 · XRP 7 · DOGE 3 · BNB 5 · ARB 3 · AVAX 4 · LINK 5 · HYPE 5 · WLD 4.
- The drafted setting is half the bar. The looser one clears it but is 92% shorts: a two-month downtrend gives a
  trend-gated read one side only. The trend gate study (signed 2026-11-16) is already measuring whether trading WITH
  BTC's 4h trend helps; its verdict is the better place to learn this.

## Overlap

`bb_rsi_momentum` 36 of 52 (shifted 32 / 25), `level_reclaim` 16 (shifted 10 / 2).

## Cost

About **22 ms** a generator pass on all 19 coins. One sliding window per series, O(n · window), per the scoreboard's CPU rule.

## Sign-off

(Unsigned.)

## Results

(Append below. Never edit above this line.)

- 2026-12-06 · **KILLED** by borst in session ("Kill (4): smart_vs_crowd, smart_quiet_build, trend_aligned_breakout, and trend_pullback_reclaim. Good catch on the 95% short bias and overlap—no point registering reads that mostly measure the bear tape."). Its body is deleted from `explorerDrafts7.mjs`; this page stays as the record.
