# `spot_lead_basis` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-07 (about 03:24 MST, 10:24 UTC). Batch 7 (borst 2026-12-05: "Propose 4–6 candidates with power checks from the data we already record, and I'll pick the survivors to sign"). Index: `docs/research/explorer-drafts-7.md`. **Out-of-sample events start at 2026-12-08T00:00:00Z**, the next 00:00 UTC after the signing. The registration PR wired it (below).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

When spot moves and the perp book hasn't, the perp catches up (borst 2026-12-05: "spot-perp basis divergences where spot
leads a flat or crowded perp book"). Read on the OKX spot-perp basis we already record hourly and publish.

## Shared terms

- **Code.** The rule is `spotLeadBasisEvents` in `workers/nexus-lab-api/explorerDrafts7.mjs` (`DRAFT_READS_7`), off the scoreboard. On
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

basis = (OKX perp − OKX spot) ÷ spot (`basis:hist`). At a basis row (hour h) with a row exactly 4h earlier:
- **Spot moved.** The 4h CHANGE in basis ranks in the bottom 10% of the coin's own 4h changes over the prior 30 days
  (≥ 360): spot ran ahead of the perp. Or in the top 10%: spot fell away from it.
- **The perp sat flat.** The perp's own 4h |move| (`oi:hist` price spine, rows at h and h − 4) ranks at or below its
  30-day median (≥ 360).
- **The trade.** Basis fell (spot up) → LONG; basis rose (spot down) → SHORT. Stamped at the basis row. Cooldown 12h per
  coin. ARB and WLD have no basis and never fire.

## Count-only power check · 2026-12-05

Public series read 2026-12-05 (`/agent/oi-history`, `/agent/candle-history`, `/agent/basis-history`,
`/agent/flow-history/sm|spotcvd`), last 60 days, 11 main-card coins (BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and
the 8 holdout coins. The bar, as every batch: about **100 events in 60 days** on the main card. Counts only. Overlap =
same coin and side within 24h of a registered read's event; "shifted" = the same count with this read's events moved
3 days later / earlier (the base rate a frequent read hits by chance).

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **basis change ≤ p10 / ≥ p90 · perp ≤ p50** (drafted) | **487** | 237 | 277 |
| basis ≤ p10 / ≥ p90 · perp ≤ p30 | 343 | 163 | |
| basis ≤ p5 / ≥ p95 · perp ≤ p50 | 306 | 134 | |
| basis ≤ p5 / ≥ p95 · perp ≤ p30 | 208 | 93 | |

- Per coin (9 with basis): BTC 56 · ETH 53 · SOL 62 · XRP 56 · DOGE 51 · BNB 48 · AVAX 56 · LINK 52 · HYPE 53.
- **Balanced: 237 longs, 250 shorts**, in a falling market. The only candidate this batch that is.

## Overlap

Base rate everywhere: `funding_basis_split` 220 of 487 (shifted 209 / 214), `level_reclaim` 131 (shifted 128 / 144),
`spot_buys_crowded_perp` (this batch) at base rate too. A new bet. It still goes in `OVERLAP_PAIRS` beside
`funding_basis_split` (both read the basis).

## Cost

About **36 ms** a generator pass on all 19 coins (local node), ~0.1 s a scoreboard build live. One sliding window per series, O(n · window), per the scoreboard's CPU rule.

## Sign-off

Signed: borst, in session, Dec 7, 2026 (about 03:24 MST). Counted start:
2026-12-08T00:00:00Z.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-07 by the registration PR on branch register-batch7-spot-reads. Counted start: 2026-12-08T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 8 only if merged Dec 7).
