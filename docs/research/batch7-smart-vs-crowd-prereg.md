# `smart_vs_crowd` · pre-registration

**KILLED 2026-12-06 · never registered.** Batch 7 (borst 2026-12-05: "Propose 4–6 candidates with power checks from the data we already
record, and I'll pick the survivors to sign"). Index: `docs/research/explorer-drafts-7.md`. My call: Lean kill (your call).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

Tracked wallets' 2× consensus (`smart_consensus_2x`, our busiest paper run) on its own says nothing about the crowd.
This asks the sharper question: do sharp wallets that lean AGAINST a crowd paying to hold the other side get paid? The
crowd is read off funding, ranked against the coin's own month.

## Shared terms

- **Code.** The rule is `smartVsCrowdEvents` in `workers/nexus-lab-api/explorerDrafts7.mjs` (`DRAFT_READS_7`), off the scoreboard. On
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

At a `sm:hist` row (hour h) where the tracked wallets hold a 2× consensus (smart_consensus_2x's exact rule: the
leading side has ≥ 2 traders, more than the other, ≥ 2× it):
- **Against the crowd.** Consensus LONG while funding (the `oi:hist` row at or within 2h before h) ranks in the bottom
  20% of the coin's own prior 30 days (≥ 360 rows), or consensus SHORT while funding ranks in the top 20%.
- **The trade.** Follow the smart side, stamped at the row. Cooldown 24h per coin.

## Count-only power check · 2026-12-05

Public series read 2026-12-05 (`/agent/oi-history`, `/agent/candle-history`, `/agent/basis-history`,
`/agent/flow-history/sm|spotcvd`), last 60 days, 11 main-card coins (BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and
the 8 holdout coins. The bar, as every batch: about **100 events in 60 days** on the main card. Counts only. Overlap =
same coin and side within 24h of a registered read's event; "shifted" = the same count with this read's events moved
3 days later / earlier (the base rate a frequent read hits by chance).

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **funding ≤ p20 / ≥ p80** (drafted) | **170** | 12 | 87 |
| funding ≤ p30 / ≥ p70 | 232 | 16 | |

- Per coin: BTC 28 · ETH 18 · SOL 14 · XRP 16 · DOGE 14 · BNB 21 · ARB 7 · AVAX 6 · LINK 18 · HYPE 20 · WLD 8.
- **93% shorts.** The parent itself is one-sided: `smart_consensus_2x` fired 558 times in these 60 days, 29 of them
  long. In a falling market the tracked wallets are short and funding runs high, so this is mostly "short when funding
  is high".

## Overlap

`smart_consensus_2x` 167 of 170 (shifted 145 / 155: the parent fires almost daily, so that is mostly base rate; it is
the parent, so it goes in `OVERLAP_PAIRS` regardless). **`funding_basis_split` 143 of 170 (shifted 89 / 88): about 55
events beyond chance**, the same "short a high funding" bet that read already makes.

## Cost

About **36 ms** a generator pass on all 19 coins (local node). One sliding window per series, O(n · window), per the scoreboard's CPU rule.

## Sign-off

(Unsigned.)

## Results

(Append below. Never edit above this line.)

- 2026-12-06 · **KILLED** by borst in session ("Kill (4): smart_vs_crowd, smart_quiet_build, trend_aligned_breakout, and trend_pullback_reclaim. Good catch on the 95% short bias and overlap—no point registering reads that mostly measure the bear tape."). Its body is deleted from `explorerDrafts7.mjs`; this page stays as the record.
