# `liquidation_flush_absorb` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-08 (about 18:00 MST). Main-card-only: the 108-fire power check is enough to run; no holdout line for now — no holdout coin has a liq:hist series, so the holdout line is absent by data, not by design. Wave 1 (borst 2026-12-08: queue `liquidation_flush_absorb` second, after `disbelief_squeeze_long`, which stamped its record start Dec 8, 2026 17:00:37 MST, PR #604). This is a new read, not a split: a liquidation flush that gets absorbed — spot buyers step in, funding resets, and the flush move was large against 4h ATR. **Out-of-sample events start at 2026-12-09T00:00:00Z**, the next 00:00 UTC after the registration PR merges. The registration PR wired it (below).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

The standalone `liq_flush` read fades every liquidation flush — LONG after longs are liquidated, SHORT after shorts are squeezed. In the last 60 days it fired 7,746 times on the main card (no cooldown): the detector's trailing median is over ALL prior history, and Oct–Dec was a volatile drawdown (BTC $82,989 at the window open, $40,820 low, $47,283 at the close), so most hours clear 2.5× the quiet-history median. The flush alone is not selective in this regime. The claim: a flush is only worth fading when the market ABSORBS it — spot buyers step in against the perp flow (spot CVD positive), funding resets out of its crowded band, and the flush hour's move was large against 4h ATR (a genuine washout, not a blip). The three confirmations cut 507 cooldown-capped flushes to 108.

The rule uses 4h ATR, per borst's explicit constraint (2026-12-08): no new 15m ATR aggregator. The original Wave 1 sketch had a 15m ATR spike as the violence filter; 15m ATR is not wired, existing ATR is 4h. The 4h ATR substitution is the one design change from the sketch, made on borst's call.

## Shared terms

- **Code.** The rule is `liquidationFlushAbsorbEvents` in `workers/nexus-lab-api/explorerReads.mjs`, patterned off `spotAbsorbEvents` (same 4h spot-imbalance fold, same 30-day funding percentile ranks as `disbelief_squeeze_long`, same `liqFlushEventsFromHist` as the `liq_flush` axis). On signing it is registered as a new read under this name. A changed rule is a new name.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. The power-check counts below are counts only, not grades: they say how often the rule would have fired, not whether it wins. No return, hit rate or R of this rule was computed for this page. The verdict is the 30-trade paper run.
- **Holdout. NONE — and this is the prereg's main caveat.** The liquidation series (`liq:hist`) is recorded only for the 9 coins on the flow cron's list (BTC ETH SOL BNB XRP LINK DOGE AVAX HYPE, `workers/nexus-lab-api/index.js` hourly `[liq]` snapshot). All 8 holdout coins (ZEC NEAR SUI PUMP ENA ONDO INJ ZRO) have NO liquidation series at all — zero rows — so the rule cannot fire on holdout and no holdout count or grade is possible. ARB and WLD (main card) have no liquidation series either and never fire. Extending the cron list is a one-line change, but a holdout series started now would need ~30 days of accumulation before a holdout power check is meaningful (the detector's trailing median needs real history). borst decided in session Dec 8, 2026 (about 18:00 MST): sign main-card-only. The holdout line is absent by data, not by design, and the pipeline's holdout bar cannot be applied.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random entries. Nothing here loosens any of them.
- **Brain + house run.** On signing it joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the same PR, which needs its own signed judgment page (the signed house-runs pages can't grow). No preset, live mode or wallet.

## The rule

Decided at a `liq:hist` row (time t) that classifies as a flush. The row covers the ~65 minutes ending at t, so the flush happened during hour h−1, where h = `hourBucket(t)`:
- **Flush.** `liqFlushEventsFromHist` fires at t: the row's liquidation magnitude on a side is ≥ 2.5× the trailing median of that side over all prior rows (`classifyFlush`, `app/lib/basisStack.mjs`). LONG after a DOWN flush (longs liquidated), SHORT after an UP flush (shorts squeezed) — the reversion side, same as the standalone `liq_flush` axis.
- **Funding reset.** Funding at the `oi:hist` row at h ranks between the **20th and 80th percentile** of the coin's own prior 30 days of funding (mid-rank, at least 360 hourly samples) — the crowd is no longer crowded; the funding extreme has washed out. The change-based versions were power-checked and rejected (see Evidence): |funding| shrinking over 6h is true ~80% of flushes (too weak to be a "reset"), and retracing half the 24h extreme is lopsided across coins (BTC 8, BNB 5 vs SOL 40).
- **Spot absorb.** Spot CVD imbalance Σ(buy − sell) ÷ Σ(buy + sell) over h−3 … h is **positive for LONG, negative for SHORT** (at least 3 of the 4 hours present) — spot buyers are absorbing the perp selloff (LONG) or spot sellers the squeeze (SHORT). Same fold as `spot_absorb`.
- **Violence (4h ATR).** The flush hour's candle (h−1) close-to-close move |close(h−1) − close(h−2)| ÷ close(h−1) is at least **0.5× H4 ATR-14** as a fraction of price (`h4AtrAtHour`) — the flush moved real distance, not a blip. The 1.0× version is too sparse (27); the range version is looser (166) and counts wicks that went nowhere.
- **The trade.** Two-sided (LONG after a long flush, SHORT after a short flush). Stamped at the liq row time t (the brain's decision time, like the standalone `liq_flush` axis — the row arrives after the flush hour's candle has closed, and every confirmation reads data closed by then, so nothing is read before it closes). Cooldown 24h per coin. Registration must add a parity test proving the live brain's entry matches this stamp (the `disbelief_squeeze_long` lesson).

## Evidence · count-only power check · 2026-12-08

Count-only power check (`/tmp/wave1-lfa-power-check.mjs`, scratch, not in the repo; overlap `/tmp/wave1-lfa-overlap.mjs`), public series read 2026-12-08 evening (series served through 2026-12-09T00:18:05Z), last 60 days (2026-10-10T00:00:00Z .. 2026-12-09T00:00:00Z). Counts only: how often the rule would have fired, per coin, and how many land on an hour the scoreboard can grade (an `oi:hist` price at that hour). No return, hit rate or R was computed. The bar, as in every batch: about **100 events in 60 days** on the main card.

| Setting | Main (60d) | Holdout |
|---|---|---|
| Flush only (no cooldown) | 7,746 | 0 — no liq data |
| Flush only (24h cooldown) | 507 | 0 |
| Flush + funding R1 (p20–p80) | 365 | 0 |
| Flush + funding R2 (\|f\| shrank 6h) | 409 | 0 |
| Flush + funding R3 (retraced half 24h extreme) | 220 | 0 |
| Flush + spot CVD positive | 261 | 0 |
| Flush + funding R1 + spot | 201 | 0 |
| Flush + funding R3 + spot | 118 | 0 |
| **Flush + funding R1 + spot + ATR A1 move 0.5× (drafted)** | **108** | **0** |
| Flush + funding R1 + spot + ATR A2 range 0.5× | 166 | 0 |
| Flush + funding R3 + spot + ATR A1 | 54 | 0 |
| Flush + funding R2 + spot + ATR A1 | 77 | 0 |
| Flush + funding R1 + spot + ATR A3 move 1.0× | 27 | 0 |
| Flush + funding R1 + spot + ATR A1 + OI drop 2% | 41 | 0 |

- The drafted four-condition rule clears the bar: **108 events in 60 days on main, all gradeable, 72 LONG / 36 SHORT**. Per coin: BTC 14 · ETH 12 · SOL 13 · XRP 13 · DOGE 11 · BNB 9 · AVAX 9 · LINK 12 · HYPE 15. All 108 gradeable. ARB and WLD 0 (no liq series).
- **The 108 is really a 33-day count.** Spot CVD records only from 2026-11-05 (~05:17 UTC on every coin), so no spot-gated event can fire before then; the earliest drafted event is 2026-11-05T13:17Z (ETH LONG) and all 108 fall Nov 5 – Dec 8 (87 in November, 21 in Dec 1–8). The effective rate is ~3.3/day, so 30 trades would take roughly 9–10 days at that rate in a similar regime. The 60-day window overstates the time base; the rate, not the window, is the honest number.
- **The flush alone is not selective in this window.** 7,746 raw flushes (no cooldown) is ~60% of all coin-hours: the detector's trailing median is over ALL prior history, and Oct–Dec was a volatile drawdown, so most hours clear 2.5× the quiet-history median. The confirmations do the selecting: cooldown 507 → funding 365 → spot 201 → ATR 108. Each step cuts roughly a third to a half. In a quiet regime the flush rate itself would fall, and the forward rate would be lower than ~3/day.
- The funding change definitions were rejected on the counts: R2 (|funding| shrank over 6h) passes 81% of flushes — nearly a coin flip, too weak to be a "reset". R3 (retraced half the 24h extreme) is lopsided (BTC 8, BNB 5, ETH 9 vs SOL 40, DOGE 41) and with spot + ATR gives 54 with BTC at 0. R1 (p20–p80 level band) is the even one and matches the disbelief percentile idiom.
- The fuller version with an OI-drop condition (OI at h ≤ 0.98× OI at h−24h) is too sparse (41, BNB 0). The OI wipeout is already inside the flush (liquidations close OI); requiring a measured 24h OI drop adds nothing but sparsity.
- Holdout is 0 across every setting because no holdout coin has a liquidation series (see Shared terms). This is a data gap, not a rule result: the rule was never tested on holdout, and no holdout count exists to compare.

Context: the read this builds on, `liq_flush`, fires constantly in this window (the 7,746 above), which is why this read adds the absorb confirmations rather than re-grading the standalone axis. `spot_absorb` (the other parent) reads weak on the served whole-history row (meanR −0.07, beats random 34%) — this read is not a re-run of it: it conditions on a flush, not on a perp-led move with flat OI.

Counts only: the 30-trade paper run is the test.

## Overlap

Same coin and side within 24h of a registered read's event (60 days, main card): `basis_x_liqflush` 64 of 108 (59%), `spot_absorb` 47 of 108 (44%), `oi_trend_confirm` 17 of 108 (16%), `session_momentum` 54 of 108 (50%, but that read fires about 4 times a day, so most of that is its base rate). The `basis_x_liqflush` overlap is the one to record in `OVERLAP_PAIRS` at registration: both reads are flush-based, and more than half the drafted events also had a basis extreme in the same 24h — this is a partial overlap, not the same bet (`basis_x_liqflush` fired 577 times in the window; the drafted rule's 108 are the flush subset with funding reset, spot absorb, and a 0.5× ATR move). The `liq_flush` axis itself is 100% by construction (the drafted rule is a subset of its events) and is not listed as a pair.

## Cost

The generator is one `liqFlushEventsFromHist` pass (the scoreboard already runs it for the `liq_flush` axis) plus a 30-day funding percentile window, a 4h spot-imbalance fold, and an `h4AtrAtHour` lookup per flush event — the same shape as `spot_absorb` + `disbelief_squeeze_long`. No new series are read: liq + funding + price come from `liqHist`/`oiHist`, spot CVD from `spotCvdHist`, candles from `candleHist`, all already in the per-coin set. No new cost measurement was taken; the registration will measure the pass time like Batch 7 did.

## Sign-off

Signed: borst, in session, Dec 8, 2026 (about 18:00 MST) — main-card-only (decision 1 below); the 108-fire power check is enough to run, no holdout line for now. Counted start: 2026-12-09T00:00:00Z.

Decisions for borst (decided in session Dec 8, 2026, about 18:00 MST):
1. Sign the rule as drafted (main-card only), accepting the absent holdout line as recorded above — DECIDED: yes, signed main-card-only.
2. Extend the hourly liq snapshot to the 8 holdout coins (+ ARB/WLD) first, let the series accumulate ~30 days, and re-count before signing? — Not now; deferred.
3. Drop it? — No.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-08 by the registration PR on branch register-wave1-liquidation-flush-absorb. Counted start: 2026-12-09T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 9 only if merged Dec 8). Signed main-card-only by borst in session Dec 8, 2026 (~18:00 MST): the 108-fire power check is enough to run, no holdout line — no holdout coin has a liq:hist series. Fingerprint: 8 events, sha256 48f45eea4158c916945a998d8685fa42af4eeafa7556b0f4c9a3e4f48eeac452 (on tape set 2, which carries the seeded liq:hist series set 1 lacks).
