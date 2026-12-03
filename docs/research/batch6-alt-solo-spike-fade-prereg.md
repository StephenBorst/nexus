# `alt_solo_spike_fade` · pre-registration

**KILLED by borst 2026-11-30 · never registered.** Kept as the record of what was drafted and counted. Batch 6 (borst 2026-11-30: "draft 4–6 new reads, each with its own
pre-registration page, for me to sign or kill"). Index: `docs/research/explorer-drafts-6.md`.

**My recommendation:** **kill.** It fires 4 times in 60 days at the drafted setting and 22 at the loosest one that still means "solo". It can't reach a first stage in any reasonable time.

If signed: out-of-sample events start at the next 00:00 UTC after the signature is recorded under Results. Everything
above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

`btc_lead_lag` follows an alt toward BTC after a BTC impulse. The other side of that coin: an alt that makes an extreme
move on its own, in an hour BTC was quiet. That's usually a thin book, a forced order or a single headline, not the
market. The claim: those lone spikes give back, so fade them.

It never fires on an hour `btc_lead_lag` can, because it requires BTC to be quiet (≤ its median), not impulsing.

## Shared terms

- **Code.** The rule is `altSoloSpikeFadeEvents` in `workers/nexus-lab-api/explorerDrafts6.mjs`. It is a draft: the scoreboard does not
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
- **Lone spike.** The alt's |1h return| ranks at or above the **99th percentile** of its own |1h return| over the prior
  30 days (mid-rank, at least 360 hours).
- **BTC quiet.** BTC's |1h return| that hour ranks at or below the **median** of BTC's own prior 30 days.
- **The trade.** Fade the alt at that close: spike up → SHORT, spike down → LONG. Alts only. Cooldown 12h per coin.

## Count-only power check · 2026-11-30

Public series read 2026-11-30 (`/agent/oi-history`, `/agent/candle-history`), last 60 days, 11 main-card coins
(BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and the 8 holdout coins. The bar, as in every batch: about **100 events
in 60 days** on the main card. Counts only.

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **alt ≥ p99 · BTC ≤ p50** (drafted) | **4** | 1 | 5 |
| alt ≥ p98 | 7 | 3 | 14 |
| alt ≥ p97 | 11 | 6 | 19 |
| alt ≥ p99 · BTC ≤ p70 | 9 | 1 | 7 |
| alt ≥ p98 · BTC ≤ p70 | 16 | 5 | 19 |
| alt ≥ p97 · BTC ≤ p70 | 22 | 9 | 27 |

Under the bar at every setting. Lone extreme moves are rare on liquid perps: the alts' biggest hours almost always come
with BTC moving too.

## Overlap

None measured worth adding: it shares no hour with `btc_lead_lag` by construction.

## Cost

About **107 ms** a pass on 19 coins as drafted (BTC's ranks recomputed per alt; a memo would cut it).

## Sign-off

Killed by borst 2026-11-30 in session ("Register the two signed reads"; this one was on the kill list).

## Results

(Append below. Never edit above this line.)

2026-11-30: killed by borst. Never registered: no event of it counts anywhere, and its draft body was deleted.
