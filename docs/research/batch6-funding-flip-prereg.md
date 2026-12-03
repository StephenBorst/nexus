# `funding_flip` · pre-registration

**KILLED by borst 2026-11-30 · never registered.** Kept as the record of what was drafted and counted. Batch 6 (borst 2026-11-30: "draft 4–6 new reads, each with its own
pre-registration page, for me to sign or kill"). Index: `docs/research/explorer-drafts-6.md`.

**My recommendation:** **kill.** 21 events in 60 days at the drafted setting. It only reaches 100 when the "settled stretch" shrinks to one day of mostly-positive funding, and that is funding chopping around zero, not a regime ending.

If signed: out-of-sample events start at the next 00:00 UTC after the signature is recorded under Results. Everything
above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

Funding on most perps sits positive for days at a time: longs pay. When it flips negative after a settled stretch,
the market has gone from paying to be long to paying to be short. The claim: that first flip marks shorts crowding in late,
and the move that follows goes against them (LONG). The mirror (first positive print after a negative stretch) → SHORT.

It is not `funding_fade` (an extreme level, faded) and not batch 2's `funding_reset` (dropped: an extreme that cleared by
price). It reads only the sign change.

## Shared terms

- **Code.** The rule is `fundingFlipEvents` in `workers/nexus-lab-api/explorerDrafts6.mjs`. It is a draft: the scoreboard does not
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

Decided at an `oi:hist` row (hour h):
- **Settled stretch.** At least **90%** of the rows in the prior **72 hours** (at least 60 rows) had funding of the
  opposite sign to h's.
- **First flip.** Funding at h is non-zero and of the other sign, and the row just before h was not already on that side.
- **The trade.** Funding flipped negative → LONG; flipped positive → SHORT. Stamped at the row. Cooldown 72h per coin.

## Count-only power check · 2026-11-30

Public series read 2026-11-30 (`/agent/oi-history`, `/agent/candle-history`), last 60 days, 11 main-card coins
(BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and the 8 holdout coins. The bar, as in every batch: about **100 events
in 60 days** on the main card. Counts only.

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **72h · 90%** (drafted) | **21** | 17 | 22 |
| 48h · 90% | 31 | 20 | 30 |
| 24h · 90% | 61 | 38 | 36 |
| 72h · 80% | 33 | 25 | 31 |
| 24h · 80% · 24h cooldown | 100 | 55 | 68 |

## Overlap

Would pair with `funding_fade` if ever signed.

## Cost

About **5 ms** a pass on 19 coins.

## Sign-off

Killed by borst 2026-11-30 in session ("Register the two signed reads"; this one was on the kill list).

## Results

(Append below. Never edit above this line.)

2026-11-30: killed by borst. Never registered: no event of it counts anywhere, and its draft body was deleted.
