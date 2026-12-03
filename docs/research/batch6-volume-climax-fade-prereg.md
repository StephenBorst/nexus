# `volume_climax_fade` · pre-registration

**KILLED by borst 2026-11-30 · never registered.** Kept as the record of what was drafted and counted. Batch 6 (borst 2026-11-30: "draft 4–6 new reads, each with its own
pre-registration page, for me to sign or kill"). Index: `docs/research/explorer-drafts-6.md`.

**My recommendation:** **kill.** 19 events in 60 days at the drafted setting; reaching 70 needs a 2× volume bar that closes anywhere in its lower half, which is no longer a climax.

If signed: out-of-sample events start at the next 00:00 UTC after the signature is recorded under Results. Everything
above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

A strong run often ends on one bar: price pushes to a new extreme on heavy volume and then gets slammed back, the last
buyers (or sellers) caught at the top. The claim: after a big 24h run, a new extreme on ≥ 3× volume that closes in the
third of its range against the run marks exhaustion, so fade it.

It reads volume and the bar's shape, which no registered read does together. `oi_div_reversal` also fades big moves, but
on falling open interest, never on volume.

## Shared terms

- **Code.** The rule is `volumeClimaxFadeEvents` in `workers/nexus-lab-api/explorerDrafts6.mjs`. It is a draft: the scoreboard does not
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

Decided at the close of hourly bar h:
- **A big run.** The 24h move into the bar (close h−1 vs close h−25) ranks at or above the **90th percentile** of the
  coin's |24h move| over the prior 30 days (mid-rank, at least 360 samples).
- **A new extreme.** Bar h's high is above the prior 24 bars' highs (run up), or its low below their lows (run down).
- **Heavy volume.** Bar h's volume ≥ **3×** the average of the 20 bars before it.
- **Rejected.** Bar h closes in the third of its range against the run (run up: close ≤ low + range ÷ 3).
- **The trade.** Against the run at that close. Cooldown 24h per coin.

## Count-only power check · 2026-11-30

Public series read 2026-11-30 (`/agent/oi-history`, `/agent/candle-history`), last 60 days, 11 main-card coins
(BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and the 8 holdout coins. The bar, as in every batch: about **100 events
in 60 days** on the main card. Counts only.

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **run ≥ p90 · 3× volume · close in the far third** (drafted) | **19** | 13 | 8 |
| 2× volume | 26 | 20 | 14 |
| run ≥ p80 | 27 | 18 | 14 |
| run ≥ p80 · 2× volume | 40 | 29 | 24 |
| run ≥ p80 · 2× · close in the far half | 70 | 49 | 38 |
| 2× · close in the far half | 48 | 39 | 23 |

Under the bar at every setting that still means a climax.

## Overlap

Would pair with `oi_div_reversal` (both fade big 24h moves) if it were ever signed.

## Cost

About **20 ms** a pass on 19 coins.

## Sign-off

Killed by borst 2026-11-30 in session ("Register the two signed reads"; this one was on the kill list).

## Results

(Append below. Never edit above this line.)

2026-11-30: killed by borst. Never registered: no event of it counts anywhere, and its draft body was deleted.
