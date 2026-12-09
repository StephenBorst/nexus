# `sfp_oi_trap` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-09 (about 12:16 MST). Wave 1 (borst 2026-12-08: queue `sfp_oi_trap` after `liquidation_flush_absorb`; wiring check 2026-12-08: all fields wired, pattern logic new). This is a new read, not a split: a 24h extreme gets swept, open interest jumps as new positions pile into the breakout, and price closes back inside the range within two bars — the breakout failed, fade it. **Out-of-sample events start at 2026-12-10T00:00:00Z**, the next 00:00 UTC after the registration PR merges. The registration PR wired it (below).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

The swing-failure / stop-hunt fade. A 24h high or low gets swept: price pokes past the level, breakout chasers and stops pile in, then the candle closes back inside the range. The breakout failed and the positions that chased it are trapped. The claim: a failed sweep with fresh money behind it (OI up on the hour) reverses further than a bare wick, because there are real positions to unwind on the other side.

No registered read does this. `oi_trend_confirm` FOLLOWS strong moves on rising OI — the opposite side of the same OI signal. `level_reclaim` fades a level break too, but it needs a reclaim-and-hold pattern, a different trigger; the overlap check below confirms the two are related but not the same bet (41% of SFP events sit within 24h of a `level_reclaim` event, against 22% at chance — the one overlap pair worth recording). `session_fade` fades the NY-open drive, not a 24h sweep. `disbelief_squeeze_long` follows breakouts against a disbelieving crowd (LONG only, follow not fade).

The OI jump is what makes the SFP selective. The wick + close-back alone fires 421 times in 60 days on the main card — four times the bar, noise. The +2% OI filter cuts it to 113–134. Without OI it is a wick; with OI it is a trap with trapped positions behind it.

## Shared terms

- **Code.** The rule is `sfpOiTrapEvents` in `workers/nexus-lab-api/explorerReads.mjs`, patterned off `disbeliefSqueezeLongEvents` (same `candleMap`/`oiMap` helpers, same 24h cooldown, same stamp-at-the-deciding-candle's-close convention). On signing it is registered as a new read under this name. A changed rule is a new name.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. The power-check counts below are counts only, not grades: they say how often the rule would have fired, not whether it wins. No return, hit rate or R of this rule was computed for this page. The verdict is the 30-trade paper run.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card. The holdout line is available for this read (unlike `liquidation_flush_absorb`): every holdout coin has the oi + candle series it needs, and all eight fire.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random entries. Nothing here loosens any of them.
- **Brain + house run.** On signing it joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the same PR, which needs its own signed judgment page (the signed house-runs pages can't grow). No preset, live mode or wallet.

## The rule

Decided at an hourly candle close (hour h, from `candleHist`):
- **Wick.** Candle h's high exceeds the highest high of the prior 24 hourly candles (upside wick, SHORT fade) OR its low goes below the lowest low of the prior 24 hourly candles (downside wick, LONG fade). All 24 prior candles must be present; any missing candle means no fire (the `disbelief_squeeze_long` discipline).
- **Close back inside.** The close of candle h is back inside the range (below the 24h high for SHORT, above the 24h low for LONG). If it is not, the close of candle h+1 may instead be back inside the SAME level the wick pierced — the level is not recomputed for the second bar. Stamped at the confirming candle's close (c.t + 1h, the Option 1 convention Stephen picked for `disbelief_squeeze_long`).
- **OI jump (the trap).** OI at hour h is at least **2% above OI at hour h−1** (oi:hist rows; both rows present and OI > 0). Measured at the wick hour h: the oi row at h lands at h:00 + 2 min, so the number is known before either confirming candle closes — clean parity, the `disbelief_squeeze_long` convention (oi conditions read the row at the deciding hour). The story as drafted is "positions piled in during the hour leading up to the wick"; the thesis-exact alternative (OI over the wick hour itself) is Decision 2 below.
- **Both sides same hour.** If one candle wicks both ways and both sides confirm, the deeper wick (in % beyond its level) wins. This is a tiebreak only: in the 60-day window, across all 19 coins, zero hours had both sides confirm.
- **The trade.** Two-sided fade (SHORT after a failed upside sweep, LONG after a failed downside sweep). Cooldown 24h per coin.

## Evidence · count-only power check · 2026-12-09

Count-only power check (`/tmp/sfp-power-check.mjs`, scratch, not in the repo; raw series saved under `/tmp/sfp-power/`), public series read 2026-12-09 (oi + candles served through 2026-12-09T19:00:00Z), last 60 days (2026-10-10T19:00:00Z .. 2026-12-09T19:00:00Z). Counts only: how often the rule would have fired, per coin, and how many land on an hour the scoreboard can grade (an oi:hist price at that hour). No return, hit rate or R was computed. The bar, as in every batch: about **100 events in 60 days** on the main card.

| Setting | Main (60d) | Holdout |
|---|---|---|
| Wick + close-back same bar, no OI filter (S0, baseline) | 421 | 321 |
| Same bar + OI +2% before (S1) | 113 | 80 |
| Same bar + OI +3% before (S2) | 92 | 60 |
| **Within 2 bars + OI +2% before (S3, drafted)** | **134** | **90** |
| Within 2 bars, no OI filter (S4) | 442 | 345 |
| S1 + wick depth ≥ 0.10% (S5) | 101 | 73 |
| S3 + wick depth ≥ 0.10% (S6) | 123 | 83 |
| S0 + wick depth ≥ 0.10% (S7) | 380 | 306 |
| Same bar + OI +2% during wick hour (S1b) | 124 | 65 |
| Within 2 bars + OI +2% during wick hour (S3b) | 142 | 91 |
| Same bar + OI +3% during wick hour (S2b) | 100 | 51 |

- The drafted setting clears the bar: **134 events in 60 days on main, all gradeable, 85 LONG / 49 SHORT; 90 on holdout, all gradeable, 60 LONG / 30 SHORT**. Per coin, main: BTC 10 · ETH 9 · SOL 10 · XRP 16 · DOGE 11 · BNB 6 · ARB 18 · AVAX 15 · LINK 6 · HYPE 22 · WLD 11. Per coin, holdout: ZEC 9 · NEAR 20 · SUI 11 · PUMP 14 · ENA 13 · ONDO 7 · INJ 9 · ZRO 7. No coin has 0 events; every coin fires on both lines.
- At the drafted rate (134 in 60 days, ~2.2/day on main) 30 trades would take roughly 14 days in a similar regime.
- **The SFP alone is not selective.** S0 (421) and S4 (442) are four times the bar: in this window a 24h extreme gets wicked and closed back inside constantly. The OI filter does the selecting (421 → 113 same-bar). The wick-depth filter does almost nothing on top of OI (S3 134 → S6 123, S1 113 → S5 101): most OI-confirmed wicks are already ≥ 0.10% deep, so depth adds a condition without adding selectivity. It is rejected (Decision 4).
- **Close-back split at the drafted setting:** 111 of 134 main events confirm on the wick bar itself, 23 need the second bar (83% / 17%); holdout 77 same-bar / 13 next-bar. The second bar is a real minority of the rule, not its bulk.
- **LONG skew.** The drafted setting is 63% LONG on main (85/134) and 67% LONG on holdout (60/90). This window is a drawdown (BTC $82,989 at the window open, $40,820 low, $47,283 at the close), so downside wicks outnumber upside wicks. The split is the window's, not the rule's: the rule is two-sided by construction and the split will move with regime.
- **Concentration.** Top three main coins (HYPE 22, ARB 18, XRP 16) are 42% of drafted events; thinnest are BNB 6 and LINK 6. On holdout NEAR is 20 of 90 (22%). No coin dominates outright, but HYPE/NEAR bear watching in the 30-trade run.
- **Gradeable.** Every OI-filtered setting is 100% gradeable on both lines. The unfiltered settings lose a few (S0: 416/421 main, 304/321 holdout) on oi gaps, mostly ARB/WLD and holdout coins with shorter oi series.
- **The +3% OI family is borderline.** S2 (92 main) sits under the bar; S2b (100 main) sits exactly on it. The +2% family has the headroom; +3% is Decision 3, not the draft.
- **Window note.** This check ran midday, so the window is 19:00-anchored (Oct 10 19:00Z .. Dec 9 19:00Z), where the disbelief/LFA checks were 00:00-anchored. The counted start at registration is still the next 00:00 UTC after the PR merges. Re-running the same generator over the disbelief/LFA window reproduces their counts within a few events (disbelief 112 here vs 105 there, LFA 107 vs 108 — the 19-hour window shift), so the series and the counting agree.

## Overlap

Same coin and side within 24h of a registered read's event (60 days, main card), computed with the REGISTERED generator bodies from the repo (`/tmp/sfp-overlap.mjs`). Each line also shows a +7d circular-shift placebo: same event density, no true timing link. If observed ≈ placebo, the overlap is base rate, not a shared bet.

| Read | SFP events overlapping (main) | Placebo (+7d) | Read fired in window (main) |
|---|---|---|---|
| oi_trend_confirm | 12 of 134 (9%) | 16% | 138 |
| oi_coil_break | 26 of 134 (19%) | 26% | 151 |
| session_momentum | 52 of 134 (39%) | 39% | 335 |
| basis_x_liqflush | 58 of 134 (43%) | 37% | 583 |
| spot_absorb | 24 of 134 (18%) | 21% | 161 |
| disbelief_squeeze_long | 14 of 134 (10%) | 20% | 112 |
| liquidation_flush_absorb | 28 of 134 (21%) | 19% | 107 |
| **level_reclaim** | **55 of 134 (41%)** | **22%** | **195** |

Holdout (same definition): oi_trend_confirm 7 of 90 (8%) · oi_coil_break 7 of 90 (8%) · session_momentum 40 of 90 (44%) · basis_x_liqflush 0 (no liq series) · spot_absorb 24 of 90 (27%) · disbelief_squeeze_long 10 of 90 (11%) · liquidation_flush_absorb 0 (no liq series) · level_reclaim 27 of 90 (30%).

- **Nothing rises above chance except `level_reclaim`.** session_momentum (39% vs 39% placebo) and basis_x_liqflush (43% vs 37%) are base rate: session_momentum fires 335 times in the window and basis_x_liqflush 583, so a 24h window around any event usually contains one. oi_trend_confirm, spot_absorb and disbelief_squeeze_long all sit BELOW their placebos — the SFP fires when those do not, which is the opposite of a shared bet.
- **`level_reclaim` is the one pair to record in `OVERLAP_PAIRS` at registration.** 41% observed against 22% at chance, on both lines (30% holdout). It makes sense: both reads fade a failed level break. It is a partial overlap, not the same bet: 59% of SFP events have no `level_reclaim` event within 24h, and `level_reclaim` fired 195 times in the window against the SFP's 134 — the SFP is the OI-confirmed, 2-bar subset of a broader fade family, and the 30-trade run grades it on its own.
- **Caveats.** The placebo is a single +7d shift, not a distribution — treat the comparisons as indicative, not precise. spot_absorb's effective window is ~34 days (spot CVD records only from 2026-11-05), so its fire count and overlap are understated against a full 60 days. basis_x_liqflush and liquidation_flush_absorb cannot fire on ARB/WLD or any holdout coin (no liq:hist series) and spot_absorb cannot fire on ARB/WLD (no spot CVD series) — those 0s are data gaps, not rule results.

## Cost

The generator is one 24h high/low scan per coin (O(n · 24)) plus one OI ratio lookup per wick hour — the same shape as `disbelief_squeeze_long`. No new series are read: OI comes from `oiHist`, candles from `candleHist`, both already in the per-coin set. No new cost measurement was taken; the registration will measure the pass time like Batch 7 did.

## Sign-off

Signed: borst, in session, Dec 9, 2026 (about 12:16 MST). Counted start: 2026-12-10T00:00:00Z.

Decisions for borst (decided in session Dec 9, 2026, about 12:16 MST):
1. **Sign S3 as drafted (2-bar close-back, OI +2% before, 134 main / 90 holdout), or S1 (same-bar only, 113 / 80)?** — DECIDED: S3. The second bar is only 17% of fires (23/134), so it adds headroom without diluting the setup.
2. **OI timing: "before" (drafted) or "during"?** — DECIDED: "before". Picking up 8 extra events isn't worth a 2-minute parity gap on 80% of stamps.
3. **OI threshold +2% (drafted) or +3%?** — DECIDED: +2%. +3% drops under the 100-event bar (92 main), while +2% already does the real filtering (cutting 421 noise fires down to 134).
4. **Wick-depth ≥ 0.10% on top (S6: 123 main / 83 holdout)?** — DECIDED: no. 134 → 123 is an extra parameter with no real selectivity gain.
5. **Holdout line: include (90 events, every holdout coin fires)?** — DECIDED: yes. All 8 holdout coins fire (90 events, 100% gradeable).
6. **Sign as drafted / sign an alternative / drop it?** — DECIDED: sign as drafted. Record `level_reclaim` in OVERLAP_PAIRS (41% vs 22% placebo).

Gaps I could not resolve from the data:
- The OI "before" vs "during" choice is a design decision, not something the counts settle: both clear the bar, and the difference is parity cleanliness vs thesis exactness.
- If "during" is picked with a same-bar stamp, the parity question (enter ~2 min late vs stamp at the oi row time) stays open until registration.
- HYPE (22/134 main) and NEAR (20/90 holdout) concentration, LINK/BNB thin (6 each): noted, not gated. The 30-trade run shows whether one coin dominates.
- The LONG skew (63% main, 67% holdout) is the drawdown window's, not the rule's; the split moves with regime.
- The window is 19:00-anchored (ran midday Dec 9); the counted start at registration is the next 00:00 UTC after the PR merges.
- No returns, hit rates, or R were computed anywhere in this work (count-only, per the pipeline rule).

## Results

(Append below. Never edit above this line.)

Registered 2026-12-09 by the registration PR on branch register-wave1-sfp-oi-trap. Counted start: 2026-12-10T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 10 only if merged Dec 9). Signed by borst in session Dec 9, 2026 (~12:16 MST): S3 as drafted — 2-bar close-back, OI +2% before, no wick-depth filter, holdout line included. Fingerprint: 10 events, sha256 b13846d2b2e04388bfa1d35eae7bd7024e41bf3880d4f0b82d0fa2206480b4a2 (on tape set 1, oi + candles only).
