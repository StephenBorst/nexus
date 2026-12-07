# `spot_buys_crowded_perp` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-07 (about 03:24 MST, 10:24 UTC). Batch 7 (borst 2026-12-05: "Propose 4–6 candidates with power checks from the data we already record, and I'll pick the survivors to sign"). Index: `docs/research/explorer-drafts-7.md`. **Out-of-sample events start at 2026-12-08T00:00:00Z**, the next 00:00 UTC after the signing. The registration PR wired it (below).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

Real spot buying into a perp crowd leaning the other way moves the perp (borst 2026-12-05: "spot CVD … where spot leads a
flat or crowded perp book"). The spot book's own taker flow, against the perp crowd read off funding.

## Shared terms

- **Code.** The rule is `spotBuysCrowdedPerpEvents` in `workers/nexus-lab-api/explorerDrafts7.mjs` (`DRAFT_READS_7`), off the scoreboard. On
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

At an `oi:hist` row (hour h):
- **Spot buying.** The spot book's taker imbalance over the last 4 hours (Σ(buy − sell) ÷ Σ(buy + sell) on
  `spotcvd:hist`, ≥ 3 of the 4 hours present: spot_absorb's own fold) ranks in the top 10% of its own prior 14 days
  (≥ 120 values).
- **A crowded perp.** Perp funding ranks in the bottom 30% of its prior 30 days (≥ 360): the crowd leans short or isn't
  paying to be long.
- **The trade.** LONG, stamped at the row. The mirror (spot imbalance in the bottom 10%, funding in the top 30%) → SHORT.
  Cooldown 12h per coin. ARB and WLD have no spot CVD and never fire.

## Count-only power check · 2026-12-05

Public series read 2026-12-05 (`/agent/oi-history`, `/agent/candle-history`, `/agent/basis-history`,
`/agent/flow-history/sm|spotcvd`), last 60 days, 11 main-card coins (BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and
the 8 holdout coins. The bar, as every batch: about **100 events in 60 days** on the main card. Counts only. Overlap =
same coin and side within 24h of a registered read's event; "shifted" = the same count with this read's events moved
3 days later / earlier (the base rate a frequent read hits by chance).

| Setting | Main | Longs | Holdout (recorded) |
|---|---|---|---|
| **spot ≥ p90 / ≤ p10 · funding ≤ p30 / ≥ p70** (drafted) | **121** | 77 | 105 |

- **Short history.** `spotcvd:hist` starts 2026-11-05, so the first event is 2026-11-10 and the 121 came in about 25 days
  (about 290 a 60-day window). Per coin: BTC 15 · ETH 18 · SOL 11 · XRP 12 · DOGE 12 · BNB 19 · AVAX 13 · LINK 10 · HYPE 11.
- Two-sided: 77 longs, 44 shorts.
- Measurement limit, as spot_absorb: each CVD row is the last ≤ 100 taker trades in the hour, a sample, not the hour's
  total.

## Overlap

`spot_absorb` 45 of 121 (shifted 42 / 56: base rate), `spot_lead_basis` 83 (shifted 79 / 80: base rate).
`funding_basis_split` 105 (shifted 69 / 72): about 35 beyond chance, the funding leg they share. It goes in `OVERLAP_PAIRS`
beside `spot_absorb` and `funding_basis_split`.

## Cost

About **44 ms** a generator pass on all 19 coins. One sliding window per series, O(n · window), per the scoreboard's CPU rule.

## Sign-off

Signed: borst, in session, Dec 7, 2026 (about 03:24 MST). Counted start:
2026-12-08T00:00:00Z.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-07 by the registration PR on branch register-batch7-spot-reads. Counted start: 2026-12-08T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 8 only if merged Dec 7).
