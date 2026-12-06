# Explorer reads, batch 7 · settled

**Status (2026-12-06, borst in session):** sign `spot_lead_basis` and `spot_buys_crowded_perp` (signatures on the Treasury
Safe, then one registration + house paper run PR each, CPU re-checked before merge); **kill** `smart_vs_crowd`,
`smart_quiet_build`, `trend_aligned_breakout`, `trend_pullback_reclaim` ("no point registering reads that mostly measure
the bear tape"). Their pages stay, marked KILLED. The text below is the batch as it was brought for the decision.

borst 2026-12-05: "Run the Scoreboard CPU measurement right before Batch 7 registers so we know our headroom against the
30s Worker limit. … Propose 4–6 candidates with power checks from the data we already record, and I'll pick the
survivors to sign. Prioritize: Smart Money + Funding / OI combinations …; regime-aligned / 4h 20-EMA gated setups …;
spot CVD / spot-perp basis divergences where spot leads a flat or crowded perp book; post-macro release continuation or
fade candidates if the sample size supports a power check."

Nothing here is registered. Each read has its own page, unsigned. Code: `workers/nexus-lab-api/explorerDrafts7.mjs`
(off the scoreboard, tested by `explorerDrafts7.test.mjs`). To count:
`node tools/explorers/powerCheck.mjs <dir> 60 --batch=7` (the dir holds the public series; the smart-money and spot-CVD
series come from `/agent/flow-history/sm|spotcvd/<COIN>`, published 2026-12-05 for this).

## 1 · CPU headroom (measured 2026-12-05, `tools/perf/scoreboardCpu.mjs`)

- **The scoreboard's build:** about **3.4 s** of CPU warm, **5.3 s** on the first (cold, JIT) build, on the public series
  (19 coins, local node, five runs: 5.3 / 4.4 / 3.5 / 3.3 / 3.4 s). Main card ~2.5 s, holdout ~0.6 s, the two studies
  ~0.3 s. Unchanged since 2026-11-30 (3.4 s). The public series leave out CVD, liquidations, smart money and spot CVD
  on the main card here, so live is a little heavier.
- **Live, estimated** (live ≈ 3–3.6× local, the 2026-11-21 anchor): **10–12 s warm, up to ~19 s cold**, against the
  30 s limit: **1.6–2.4× headroom.** The exact number is `[scoreboard] rebuilt in N ms` in nexus-lab-api's logs.
- **What this batch costs:** 22–47 ms a generator pass each. The two I recommend add ~80 ms a pass locally, about
  0.2–0.3 s a build live. **CPU is not the limit.** The fluke odds are: every extra read is another chance to clear a
  bar by luck. The guards stay.

## 2 · The candidates

Every rule was written before any count. Counts only: no return, hit rate or R of any of them was computed. The bar is
about 100 main-card events in 60 days. "Beyond chance" = the overlap with a registered read's events (same coin + side
within 24h) minus the same count with this read's events shifted 3 days (the base rate of a frequent read).

| Read | What it says | Main, 60d | Long / short | Overlap beyond chance | Generator | My call |
|---|---|---|---|---|---|---|
| `spot_lead_basis` | spot moved 4h, the perp sat flat → follow spot | **487** | 237 / 250 | none | 36 ms | **sign** |
| `spot_buys_crowded_perp` | spot taker buying into a crowded perp → follow spot | **121** in ~25 days | 77 / 44 | ~35 with funding_basis_split | 44 ms | **sign** |
| `smart_vs_crowd` | smart money 2× against crowded funding → follow smart | 170 | 12 / 158 | ~55 with funding_basis_split | 36 ms | your call, I lean kill |
| `smart_quiet_build` | smart money 2× while OI builds on a quiet tape | 200 | 5 / 195 | it is the parent with a filter | 47 ms | kill |
| `trend_aligned_breakout` | 48h breakout, coin + BTC 4h trends agree | 253 | 59 / 194 | ~90 with bb_rsi_momentum | 23 ms | kill |
| `trend_pullback_reclaim` | RSI dip reclaimed, coin + BTC 4h trends agree | 52 | 3 / 49 | small | 22 ms | kill (under the bar) |

Pages:
- `docs/research/batch7-spot-lead-basis-prereg.md`
- `docs/research/batch7-spot-buys-crowded-perp-prereg.md`
- `docs/research/batch7-smart-vs-crowd-prereg.md`
- `docs/research/batch7-smart-quiet-build-prereg.md`
- `docs/research/batch7-trend-aligned-breakout-prereg.md`
- `docs/research/batch7-trend-pullback-reclaim-prereg.md`

**Why two.** The two spot reads are new bets (their overlap with every registered read, and with each other, sits at the
base rate), two-sided in a falling market, and read data we publish, so anyone can re-count them.

**What the counts said about the asks.**
- *Smart money × funding / OI.* Over these 60 days `smart_consensus_2x` fired 558 times and **529 of them were shorts**:
  the tracked wallets are short in a falling market. Any filter on it inherits that, so both smart-money drafts are
  ~95% shorts. Their records would mostly measure the tide, and the stronger one repeats funding_basis_split's
  "short high funding" bet. This also reads on smart_consensus_2x's own paper run (12 wins in 21): judge it against a
  random SHORT, not against zero, before reading anything into it.
- *Trend-gated.* Both drafts are short-heavy for the same reason, one is half the bar, the other is mostly the momentum
  bet bb_rsi_momentum already makes. The signed trend gate study is measuring "trade with BTC's 4h trend" on every read
  registered at signing; its verdict will say more than a new gated read can.
- **D · post-macro: not drafted.** Our release record starts 2026-12-04. About 6–10 high-impact US releases a month, the
  same release on every coin at once, can't make the bar's 100 independent events inside a year. The regime tags already
  mark every paper entry inside a release window (`regime.mjs`), so a later study can split the paper runs by it without
  a new read.

## 3 · What signing does

One registration PR per signed read, as every batch: the body moves unchanged into `explorerReads.mjs` and onto the
scoreboard, `registeredAt` = the next 00:00 UTC, an entry in `pipeline-stages.json` + its first timeline event, its
overlap pairs, a fingerprint, its keyless house paper run with its own signed judgment page, and a timed rebuild
(`tools/perf/scoreboardCpu.mjs` before, `[scoreboard] rebuilt in N ms` after). No preset, mode, live path or wallet.
A killed read is deleted from the drafts file; its page stays as the record, with "killed" under Results.
