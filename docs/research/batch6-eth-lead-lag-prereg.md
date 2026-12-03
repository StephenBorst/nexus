# `eth_lead_lag` · pre-registration

**KILLED by borst 2026-11-30 · never registered.** Kept as the record of what was drafted and counted. Batch 6 (borst 2026-11-30: "draft 4–6 new reads, each with its own
pre-registration page, for me to sign or kill"). Index: `docs/research/explorer-drafts-6.md`.

**My recommendation:** **your call; I lean kill.** It clears the count (96), but half its events sit within a day of a `btc_lead_lag` event on the same coin and side, and it was written after `btc_lead_lag` reached the Paper stage.

If signed: out-of-sample events start at the next 00:00 UTC after the signature is recorded under Results. Everything
above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

`btc_lead_lag` (served at the Paper stage today: 158 out-of-sample events, beat 99% of random entries; not CLEARED) says news hits BTC first and a
lagging alt catches up. The same idea with ETH as the leader: ETH-specific flow (staking, ETFs, the L2s) hits ETH first,
and alts that move with ETH but lagged in that hour catch up.

**Disclosed:** this page was written *after* seeing `btc_lead_lag` reach the Paper stage. That doesn't touch its out-of-sample
test (only events after signing count), but every extra cousin of a winner is another chance for a fluke to clear a
bar. To keep it a separate bet, it fires only on hours BTC did **not** make an impulse, so it never fires on an hour
`btc_lead_lag` can.

## Shared terms

- **Code.** The rule is `ethLeadLagEvents` in `workers/nexus-lab-api/explorerDrafts6.mjs`. It is a draft: the scoreboard does not
  import it, nothing trades it, and `explorerDrafts6.test.mjs` fails if either changes. The only thing that runs it is the
  count-only power check (`node tools/explorers/powerCheck.mjs <dir> 60 --batch=6`). On signing, the body moves
  **unchanged** into `explorerReads.mjs` and onto the scoreboard; a changed rule after that is a new name.
- **Grading.** Entries graded on the frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the
  as-traded graded-exit line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after signing. The scoreboard will grade the recorded
  history the moment it goes live; that is in-sample and decides nothing. No return, hit rate or R of this rule was
  computed for this page: the counts below are counts.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled. The main card's BTC and ETH sets ride along on the holdout line as **context only** (`ctxSets`, as BTC does for btc_lead_lag): read, never graded.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`): Lead = 30 out-of-sample
  events, mean R > 0, halves agree; Edge = beats 95% of random entries on its side (each side with ≥ 20 events beats
  ≥ 50% of its own random replays), holdout 30 events at 80%; Tradeable = graded exit nets > 0 over 30 trades; Paper =
  a paper run; CLEARED = 30 paper trades net positive after fees that also beat 90% of 300 random entries. The
  100-event check is a label, never a retirement. Nothing here loosens any of them.
- **Brain + house run.** A signed read joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the same
  PR, as every registered read does. No preset, live mode or wallet.

## The rule

Decided at the close of hourly bar h (candle:hist, the alt's, ETH's and BTC's):
- **ETH impulse.** ETH's 1h return ranks at or above the **90th percentile** of |ETH 1h return| over the prior 30 days
  (mid-rank, at least 360 hours).
- **Not a BTC hour.** BTC's |1h return| that hour ranks **below its own 90th percentile** (the hours `btc_lead_lag`
  fires on are excluded).
- **The alt lagged.** The alt's 1h return in ETH's direction was less than **0.75 × |ETH's return|** (or the other way).
- **The trade.** Follow ETH on the alt. Alts only: BTC and ETH never fire. Cooldown 12h per coin.

## Count-only power check · 2026-11-30

Public series read 2026-11-30 (`/agent/oi-history`, `/agent/candle-history`), last 60 days, 11 main-card coins
(BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and the 8 holdout coins. The bar, as in every batch: about **100 events
in 60 days** on the main card. Counts only.

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **p90 · lag 0.75** (drafted) | **96** | 30 | 74 |
| p95 | 32 | 0 | 19 |
| lag 0.5 | 58 | 17 | 45 |

- Per coin at the drafted setting: SOL 12 · XRP 12 · DOGE 7 · BNB 17 · ARB 10 · AVAX 9 · LINK 10 · HYPE 10 · WLD 9.
  94 of 96 land on a gradeable hour. Last 90 days: 128 (43 longs).

## Overlap

**48 of 96 events sit within 24h of a `btc_lead_lag` event on the same coin and side** (none the same hour, by the
rule). ETH and BTC impulses cluster in the same sessions, so half of this read would move with `btc_lead_lag`. If
signed, `eth_lead_lag × btc_lead_lag` goes in `OVERLAP_PAIRS`, and a Lead on both would count as one bet, not two.

## Cost

About **77 ms** a pass on 19 coins: the draft recomputes ETH's and BTC's ranks for each alt. The registration PR would
memoise them once per series (as `btc_lead_lag` does), which should bring it near 10 ms; the faster body must fire the
same events.

## Plumbing it needs

The scoreboard passes only BTC's candles as context (`ctx.btcCandles`, and BTC alone on the holdout line's `ctxSets`).
This read needs ETH's too: one more context map on the main card and ETH's set riding along on the holdout line as
context only. That is a change to `axisbt.mjs` `buildEvents` and to the brain's `READ_SERIES` load, in the registration PR.

## Sign-off

Killed by borst 2026-11-30 in session ("Register the two signed reads"; this one was on the kill list).

## Results

(Append below. Never edit above this line.)

2026-11-30: killed by borst. Never registered: no event of it counts anywhere, and its draft body was deleted.
