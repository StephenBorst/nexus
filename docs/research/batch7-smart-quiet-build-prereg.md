# `smart_quiet_build` · pre-registration

**KILLED 2026-12-06 · never registered.** Batch 7 (borst 2026-12-05: "Propose 4–6 candidates with power checks from the data we already
record, and I'll pick the survivors to sign"). Index: `docs/research/explorer-drafts-7.md`. My call: Kill.

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

Sharp wallets agreeing while positions build on a quiet tape: the claim is they are early, not chasing.

## Shared terms

- **Code.** The rule is `smartQuietBuildEvents` in `workers/nexus-lab-api/explorerDrafts7.mjs` (`DRAFT_READS_7`), off the scoreboard. On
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

At a `sm:hist` row (hour h) with a 2× consensus (smart_consensus_2x's rule):
- **Positions building.** Open interest rose ≥ 3% over the 24h before (the `oi:hist` row at or within 2h before h, and
  24h before that).
- **Quiet tape.** The 24h |price move| ranks at or below the coin's own median of its prior 30 days (≥ 360).
- **The trade.** Follow the smart side, stamped at the row. Cooldown 24h per coin.

## Count-only power check · 2026-12-05

Public series read 2026-12-05 (`/agent/oi-history`, `/agent/candle-history`, `/agent/basis-history`,
`/agent/flow-history/sm|spotcvd`), last 60 days, 11 main-card coins (BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and
the 8 holdout coins. The bar, as every batch: about **100 events in 60 days** on the main card. Counts only. Overlap =
same coin and side within 24h of a registered read's event; "shifted" = the same count with this read's events moved
3 days later / earlier (the base rate a frequent read hits by chance).

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **OI +3% · move ≤ median** (drafted) | **200** | 5 | 112 |

- Per coin: BTC 19 · ETH 15 · SOL 27 · XRP 21 · DOGE 11 · BNB 11 · ARB 14 · AVAX 17 · LINK 22 · HYPE 27 · WLD 16.
- **98% shorts**, for the same reason as smart_vs_crowd.

## Overlap

`smart_consensus_2x` 200 of 200 (shifted 191 / 191). `oi_coil_break` 82 (shifted 53 / 50). In practice it is the parent
with a filter that doesn't change the side: one bet already being graded.

## Cost

About **47 ms** a generator pass on all 19 coins. One sliding window per series, O(n · window), per the scoreboard's CPU rule.

## Sign-off

(Unsigned.)

## Results

(Append below. Never edit above this line.)

- 2026-12-06 · **KILLED** by borst in session ("Kill (4): smart_vs_crowd, smart_quiet_build, trend_aligned_breakout, and trend_pullback_reclaim. Good catch on the 95% short bias and overlap—no point registering reads that mostly measure the bear tape."). Its body is deleted from `explorerDrafts7.mjs`; this page stays as the record.
