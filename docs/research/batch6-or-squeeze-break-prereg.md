# `or_squeeze_break` · pre-registration

**DRAFT · not registered · unsigned.** Batch 6 (borst 2026-11-30: "draft 4–6 new reads, each with its own
pre-registration page, for me to sign or kill"). Index: `docs/research/explorer-drafts-6.md`.

**My recommendation:** **sign.** 170 events in 60 days, every coin fires, candles only, 13 ms. If you want it tighter, p20 still clears the bar (121).

If signed: out-of-sample events start at the next 00:00 UTC after the signature is recorded under Results. Everything
above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

A quiet start to the UTC day often comes before the day's real move. The opening range (the first four hours of the
UTC day) is the market's first guess at the day's high and low. When that guess is unusually narrow for this coin and
price later closes outside it, the claim is that the break is the day's move starting, so follow it.

It needs no OI, funding or basis: candles only, so it runs on every coin we record. Tight is relative: today's opening
range is ranked against the coin's own last 30 opening ranges.

## Shared terms

- **Code.** The rule is `orSqueezeBreakEvents` in `workers/nexus-lab-api/explorerDrafts6.mjs`. It is a draft: the scoreboard does not
  import it, nothing trades it, and `explorerDrafts6.test.mjs` fails if either changes. The only thing that runs it is the
  count-only power check (`node tools/explorers/powerCheck.mjs <dir> 60 --batch=6`). On signing, the body moves
  **unchanged** into `explorerReads.mjs` and onto the scoreboard; a changed rule after that is a new name.
- **Grading.** Entries graded on the frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the
  as-traded graded-exit line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after signing. The scoreboard will grade the recorded
  history the moment it goes live; that is in-sample and decides nothing. No return, hit rate or R of this rule was
  computed for this page: the counts below are counts.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card. SUI's main-card events are left out of the out-of-sample grade, as for every read.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`): Lead = 30 out-of-sample
  events, mean R > 0, halves agree; Edge = beats 95% of random entries on its side (each side with ≥ 20 events beats
  ≥ 50% of its own random replays), holdout 30 events at 80%; Tradeable = graded exit nets > 0 over 30 trades; Paper =
  a paper run; CLEARED = 30 paper trades net positive after fees that also beat 90% of 300 random entries. The
  100-event check is a label, never a retirement. Nothing here loosens any of them.
- **Brain + house run.** A signed read joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the same
  PR, as every registered read does. No preset, live mode or wallet.

## The rule

For each UTC day:
- **Opening range.** The high and low of the 00:00–03:59 hourly bars (all four present). Width = (high − low) ÷ the
  03:00 bar's close.
- **Tight.** The width ranks at or below the **30th percentile** of the coin's own opening-range widths over the prior
  30 days (mid-rank, at least 20 days counted).
- **The break.** The first hourly close from 04:00 to 19:59 UTC above the range high → LONG, below the range low →
  SHORT, entered at that close.
- One event per coin per day. No break by 19:59 = no event.

## Count-only power check · 2026-11-30

Public series read 2026-11-30 (`/agent/oi-history`, `/agent/candle-history`), last 60 days, 11 main-card coins
(BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and the 8 holdout coins. The bar, as in every batch: about **100 events
in 60 days** on the main card. Counts only.

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **width ≤ p30** (drafted) | **170** | 74 | 142 |
| width ≤ p20 | 121 | 52 | 110 |
| width ≤ p40 | 220 | 90 | 177 |
| 6-hour opening range | 117 | 37 | 134 |

- Per coin at the drafted setting: BTC 12 · ETH 11 · SOL 15 · XRP 15 · DOGE 19 · BNB 12 · ARB 21 · AVAX 20 · LINK 15 ·
  HYPE 12 · WLD 18. 166 of 170 land on a gradeable hour.
- Fast: about 85 main-card events a month, a first stage in about two weeks.

## Overlap

Same coin and side within 24h (60 days, main card): `oi_coil_break` 40 of 170 (5 the same hour), `session_momentum`
62 of 170 (1 the same hour; that read fires every day on every coin, so most of it is base rate), `bb_rsi_momentum` 91 of
170 (14 the same hour; ~4 a day). **Add `or_squeeze_break × oi_coil_break` to `OVERLAP_PAIRS`**: both follow a quiet
tape that breaks.

## Cost

About **13 ms** a pass on 19 coins. Brain: one more read in `REGISTERED_READ`.

## Sign-off

(Unsigned. borst signs here, or kills it.)

## Results

(Append below. Never edit above this line.)
