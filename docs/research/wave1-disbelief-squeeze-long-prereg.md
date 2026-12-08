# `disbelief_squeeze_long` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-08 (about 14:42 MST); amended 2026-12-08 (~15:12 MST, Option 1: stamp at the deciding candle's close) and re-signed by borst in session. Wave 1 (borst 2026-12-08: queue `disbelief_squeeze_long` first, patterned off `oi_trend_confirm`). This is a new read, not a split: a 24h-high breakout that fires while funding is low — the crowd does not believe the move, so the breakout squeezes the shorts. **Out-of-sample events start at 2026-12-09T00:00:00Z**, the next 00:00 UTC after the registration PR merges. The registration PR wired it (below).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

`oi_trend_confirm` follows a strong 24h move on rising OI when funding is not crowded. It never asks what the crowd thinks of the move. A breakout that happens while funding is low is a different bet: the crowd is leaning short (or unwilling to pay to be long), so the level break forces covering. The claim: a 24h-high breakout made against a disbelieving crowd squeezes further than one made with the crowd already long.

The rule is deliberately two conditions, not four. The fuller version (breakout + OI rise ≥ 3% + low funding + rising spot CVD) was power-checked first and fires only ~9 times in 60 days on the main card — too sparse to grade in any reasonable time (see Evidence). The two conditions that carry the thesis are the breakout and the disbelief. The OI and spot-CVD fields are wired and remain available for a future variant; they are not part of this rule.

## Shared terms

- **Code.** The rule is `disbeliefSqueezeLongEvents` in `workers/nexus-lab-api/explorerReads.mjs`, patterned off `oiTrendConfirmEvents` (same oi:hist rows, same 30-day percentile ranks against the coin's own history, same 24h cooldown). On signing it is registered as a new read under this name. A changed rule is a new name.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. The power-check counts below are counts only, not grades: they say how often the rule would have fired, not whether it wins. No return, hit rate or R of this rule was computed for this page. The verdict is the 30-trade paper run.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random entries. Nothing here loosens any of them.
- **Brain + house run.** On signing it joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the same PR, which needs its own signed judgment page (the signed house-runs pages can't grow). No preset, live mode or wallet.

## The rule

Decided at an `oi:hist` row (hour h) that has a row exactly 24 hours earlier:
- **Breakout.** The hourly close at h is above the highest high of the prior 24 hourly candles (from `candleHist`).
- **Disbelief.** Funding at h ranks at or below the **50th percentile** of the coin's own prior 30 days of funding (mid-rank, at least 360 hourly samples) — the crowd is paying less than its own median to be long, leaning short. This is the relative version of "negative/dropping funding": the mirror of `oi_trend_confirm`'s funding rule, which for a LONG requires funding at or below the 70th percentile (not crowded).
- **The trade.** LONG only. Stamped at the deciding candle's close (the close of the hourly candle at h, `c.t + 1h`) — the repo convention for candle-decided reads. The oi row's time (h:00 + 2 min) was the first draft's stamp; it left the live brain an hour behind the graded entry (the candle at h has not closed at the oi row's time), so the registration parity test caught it and borst re-signed the amended stamp in session Dec 8, 2026 (~15:12 MST, Option 1). Cooldown 24h per coin.

## Evidence · count-only power check · 2026-12-08

Count-only power check (`/tmp/wave1-power-check.mjs`, scratch, not in the repo), public series read 2026-12-08 (oi + candles served 2026-12-08T20:53:43Z, spot CVD fetched the same evening), last 60 days. Counts only: how often the rule would have fired, per coin, and how many land on an hour the scoreboard can grade. No return, hit rate or R was computed. The bar, as in every batch: about **100 events in 60 days** on the main card.

| Setting | Main (60d) | Holdout (recorded) |
|---|---|---|
| **Breakout + funding ≤ p50 (drafted)** | **105** | **51** |
| Breakout + OI +3% + funding ≤ p50 + spot CVD up | 12 | 19 |
| Breakout + OI +3% + funding < 0 + spot CVD up | 9 | 10 |
| Breakout + funding ≤ p50 + spot CVD up (no OI) | 31 | 39 |
| Breakout + OI +3% + funding < 0 (no spot) | 27 | 19 |
| Breakout + funding ≤ p50 (no OI, no spot) = drafted | 105 | 51 |

- The four-condition version is too sparse to register (9–12 events in 60 days on main). The breakout itself is the bottleneck (2.9% of hours are a 24h-high break); each added confluence filter cuts the rate by roughly two-thirds. The drafted two-condition rule is the one that clears the bar.
- Per coin at the drafted setting, main: BTC 6 · ETH 8 · SOL 9 · XRP 8 · DOGE 10 · BNB 12 · ARB 8 · AVAX 12 · LINK 9 · HYPE 14 · WLD 9. All 105 land on a gradeable hour. All LONG, by construction.
- Per coin at the drafted setting, holdout: ZEC 10 · NEAR 8 · SUI 4 · PUMP 5 · ENA 6 · ONDO 5 · INJ 9 · ZRO 4. All 51 gradeable.
- ARB and WLD have no recorded spot-CVD series (the flow-history endpoint returns empty for them), so they could not fire the four-condition version; they fire the drafted rule (8 and 9 events), which does not need spot data.

Context: the read this patterns from, `oi_trend_confirm`, is not in the failing set in the 2026-12-08 failing-reads diagnostic — it is holding up out of sample. This read tests a different slice of the same idea (breakout + disbelief, not strong move + fresh money).

Counts only: the 30-trade paper run is the test.

## Overlap

Same coin and side within 24h of a registered read's event (60 days, main card): `oi_trend_confirm` 27 of 105 (26%), `oi_coil_break` 38 of 105 (36%), `session_momentum` 59 of 105 (56%, but that read fires about 4 times a day, so most of that is its base rate). Holdout: `oi_trend_confirm` 22 of 51 (43%), `oi_coil_break` 21 of 51 (41%), `session_momentum` 29 of 51 (57%). The overlap with `oi_trend_confirm` is partial, not the same bet; it sits beside it (and `oi_coil_break`) as a partial overlap, to be recorded in `OVERLAP_PAIRS` at registration.

## Cost

The generator is one sliding 30-day funding window per coin plus a 24h high lookup, the same shape as `oi_trend_confirm` (one sliding window per series, O(n · window), per the scoreboard's CPU rule). No new series are read: OI + funding + price come from `oiHist`, candles from `candleHist`, both already in the per-coin set. No new cost measurement was taken; the registration will measure the pass time like Batch 7 did.

## Sign-off

Signed: borst, in session, Dec 8, 2026 (about 14:42 MST). Amended: borst, in session, Dec 8, 2026 (~15:12 MST) — stamp moved to the deciding candle's close (Option 1), re-signed. Counted start:
2026-12-09T00:00:00Z.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-08 by the registration PR on branch register-wave1-disbelief-squeeze-long. Counted start: 2026-12-09T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 9 only if merged Dec 8). Amended before registration (Option 1, borst in session Dec 8 ~15:12 MST): stamp moved to the deciding candle's close; fingerprint recomputed, 69 events, sha256 1c686557798b974ac1e098a3e0783aa419f7c1d8e9215293672038ed20a9b18d (the pre-amendment fingerprint 23910a4989f816889bbe003d712b4cc00cdbe43842378fb121bbec782e2c6993 is superseded).
