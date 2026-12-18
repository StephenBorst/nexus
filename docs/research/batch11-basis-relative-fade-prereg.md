# `basis_relative_fade` · pre-registration

**SIGNED.** Signed by borst on 2026-12-18 ("PR #764 (basis_relative_fade) is signed by borst and merged to main (no
overlap pairing with funding_basis_split)"). **Out-of-sample events start at 2026-12-19T00:00:00Z**, the next 00:00 UTC
after the registration PR merges. The registration PR wired it (below); its house run waits for its own signed judgment
page. Batch 11 (2026-12-18), the first page drafted from the signed template (`docs/research/prereg-template.md`) and
counted with `powerCheck.mjs --batch=11 --hurdle`.

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

The basis fade we already grade (`basis_extreme`) ranks the coin's raw OKX spot-perp basis against zero. OKX perps sit at
a discount almost all the time, so it fires long and only long: 1,279 of its 1,281 main-card events in the last 60 days.
This read asks a different question: **is this coin's perp unusually cheap or unusually rich compared with the other
coins' perps at the same hour?** Subtracting the group's median basis takes out the market-wide discount (and a falling
tape with it), so each side gets the same share of the coin's own history by construction: cheap against the group →
LONG, rich against the group → SHORT.

It came out of batch 11. Three rules were written in `workers/nexus-lab-api/explorerDrafts11.mjs`, with every number
fixed before any count. All three were drafted to be balanced, not short-biased by construction: each ranks a coin
minus its group, in its own prior 30 days, on symmetric tails. They were counted together:

- **`basis_relative_fade` (this page):** 319 events, 53% long, balanced in both halves, overlap near chance. Drafted.
- **`relative_oi_breakout`** (a move ahead of the group with OI building ahead of the group, followed). 133 events, but
  only 41% long (35% in the second half), and 41% overlap with `oi_trend_confirm` against 24% by chance. Skipped: it
  leans short in a falling tape and largely repeats a registered read.
- **`relative_strength_pullback`** (a three-day leader that lagged today, bought; mirror sold). 85 events, under the
  ~100 bar, and 60% overlap with `funding_basis_split` against 43% by chance. Skipped.

No return, hit rate or R of any of the three was computed.

## Shared terms

- **Code.** The generator `basisRelativeFadeEvents` and its group context (the `basis` part of `batch11Context`) in
  `workers/nexus-lab-api/explorerDrafts11.mjs`. Both move UNCHANGED into the registry on registration; a changed rule is
  a new name.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit
  line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. The recorded history
  the scoreboard grades on day one is in-sample and decides nothing.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main
  card. A holdout coin is measured against the SAME main-card group median and never joins it.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random
  entries. Nothing here loosens any of them.
- **Brain + house run.** Paper only, via `REGISTERED_READ`. The house run needs its own signed judgment page (the signed
  house-runs pages can't grow). No preset, no live mode, no wallet.

## The rule

The group is the main-card basket (`BASKET_COINS`): BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD. Of these, ARB and
WLD have no recorded basis, so nine carry it.

- **Basis.** A coin's `basisPct` from `basis:hist` (OKX spot vs perp). Within an hour, the LAST row wins (the flow-series
  rule).
- **The group.** The median `basisPct` across the basket coins with a row in that hour. It needs **at least 7 of the
  9**. It is built from the main-card sets only, so no other coin can join it.
- **The gap.** The coin's basis minus the group median, at that hour.
- **The trigger.** Rank the gap against the coin's own gaps over the prior **30 days** (720 hours, with **at least 360**
  needed before anything fires). Mid-rank, so ties count half:
  - at or below the **3rd percentile** (its perp is unusually cheap against the group): **LONG**;
  - at or above the **97th percentile** (its perp is unusually rich against the group): **SHORT**.
- **Stamped** at the later of the coin's own row time and the latest row the median used, so nothing is read before it
  existed. **Cooldown 24h** per coin.
- A basket coin's own basis is inside the median it is compared with (one of 7–9). A holdout coin's is not.
- ARB and WLD can't fire on the main card (no basis). The read covers 9 of the 11 main coins.

## The contract

This read uses the frozen outright contract, the same one every read uses: one leg, 1.2× H4 ATR-14 stop, 1.5R target,
168h time stop.

The trigger is relative; the trade is not. A LONG is long the coin with no hedge against the group, so it carries the
whole market's move while it is open. In a falling tape the longs take the fall, and in a rising one the shorts take the
rise. The stage bars compare each side with random entries **on that same side** in the same tape, so the market's move
cancels out of that test. The 30-trade paper verdict does not subtract the market's move. A hedged version (long the
coin, short the group) would be a different contract and a different read, on its own signed page.

## Overlap

The test: same coin and side within 24h of another read's event, compared with the same count when the other read's
events are moved 3 days later or earlier (the chance rate). Last 60 days, main card:

| Read | Overlap | Chance |
|---|---|---|
| `relative_reversal` | 30% | 27% |
| `funding_basis_split` | 43% | 43% |
| `btc_lead_lag` | 40% | 38% |
| `oi_trend_confirm` | 19% | 18% |
| `session_momentum` | 50% | 43% |
| `session_fade` | 49% | 42% |
| `basis_extreme` (graded axis, not a registered read) | 51% | 47% |
| `basis_dev` (graded axis, two-sided, 1,324 events in 60 days) | 91% | 78% |

Every registered read sits within 7 points of chance. The session pair fires most hours, so a high base rate is
expected there. `basis_dev` is a graded axis, not a registered read: it fires so often that any basis read lands near
it. **`OVERLAP_PAIRS` on registration:** none is proposed. borst may pair it with `funding_basis_split` (the closest
cousin by inputs: basis plus funding), even though its count overlap is at chance.

## Count-only power check · 2026-12-18

Data: the public series read 2026-12-18 (`/agent/oi-history`, `/agent/candle-history`, `/agent/basis-history`). Window
2026-10-19 → 2026-12-18. Run with `node tools/explorers/powerCheck.mjs <dir> 60 --batch=11 --hurdle`, with the halves
and overlap from a scratch script that reads event times and sides only. These are counts only. The bar, as every batch:
about **100 events in 60 days** on the main card.

| | Events (60d) | Longs | First 30 days | Second 30 days |
|---|---|---|---|---|
| **Main card (9 of 11 coins carry basis)** | **319** | **168 (53%)** | 158 (56% long) | 161 (49% long) |
| Holdout (8 coins) | 226 over recorded history (basis from 2026-10-16) | | | |

- Per coin (events / longs): BTC 38/24 · ETH 35/15 · SOL 35/13 · XRP 34/18 · DOGE 40/24 · BNB 35/15 · AVAX 41/25 ·
  LINK 33/22 · HYPE 28/12. ARB and WLD: 0 (no basis). 317 of the 319 land on an hour the grader can grade.
- The rule's numbers (3rd and 97th percentile, 30-day window, 360 hours minimum, 7 of 9, 24h cooldown) were written
  before the count and were not changed after it.

## Expected after fees, each side

These are stated expectations from the rule's mechanics, written before any return is computed. They license nothing,
change no bar and are never a gate: the frozen bars and the signed paper-judgment rules judge the read exactly as
before. They exist so that a side which beats random and still loses after costs is read as that, not as support.

The cost every trade pays: 2.5 bps taker on entry + 2.5 bps on exit (5 bps round trip), plus the funding paid while
held. Collected funding counts against the cost. This is the same net the paper verdict uses
(`net = move − fees − funding`).

- **Long:** expected to earn more than +10 bps a trade after fees and funding. The reason: a perp trading at an unusual
  discount against its own spot, measured against the other coins' perps at the same hour, is a dislocation in that one
  market (forced selling or a crowded short on that perp). The read bets that the dislocation closes, with the perp
  catching up. Funding at entry, by construction: usually collects. A perp cheap to spot tends to carry negative or low
  funding, so a long is mostly paid to hold, though basis and funding are separate series and some entries will pay. In a
  falling tape: the long still carries the whole market's fall (it is traded outright), so it should beat random longs
  entered in the same tape. It may still end at or below zero after costs, and if it does it is said that way.
- **Short:** expected to earn more than +10 bps a trade after fees and funding. The reason is the mirror: a perp at an
  unusual premium against the group is a crowded long on that one market, and the read bets the premium deflates.
  Funding at entry, by construction: usually collects. A perp rich to spot tends to carry positive funding, which a short
  receives; again not on every entry. In a rising tape: the short carries the whole market's rise, so it should beat
  random shorts entered in the same tape. It may still end at or below zero after costs, and if it does it is said that
  way.
- **Cost hurdle (count-only):** stop distances come from the price tape at each event (1.2× H4 ATR-14), not from any
  outcome. Time exits are ignored in the break-even rate.
  - **Longs:** median stop 253 bps over 168 events. 5 bps of fees = 0.020 R a trade, so on the 1.5R contract longs need
    a win rate above 40.8% to clear fees before funding.
  - **Shorts:** median stop 260 bps over 151 events. Fees = 0.019 R a trade, and the break-even win rate is the same
    40.8%.
- **If a side beats random but ends ≤ 0 after fees:** it is said as "beat random entries, lost money after costs" and
  is not read as support for the side.

## Cost

Local node, public series, cold, median of 5 runs:

- **Group context:** ~57 ms once per build. This is all three batch-11 group series together; the basis median alone,
  which is all this read needs, is a fraction of it.
- **Generator:** ~45 ms per pass over 19 coins (one sliding 720-hour rank window per coin, O(n · window); `powerCheck`
  timed 30 ms per pass).
- **Comparison:** about the size of `relative_reversal` (~34 ms + 44 ms basket).
- The registration PR times the whole board with the read on it (`tools/perf/scoreboardCpu.mjs`), against the 30 s limit.

## What the registration PR must also do

- **Scoreboard.** Move `basisRelativeFadeEvents` and the basis group median out of the drafts file unchanged. Build the
  median once per scoreboard build from the main-card sets and hand it to this read only, on the main card AND on the
  holdout line (main-card sets as context only, as `relative_reversal` gets its basket). Keep it out of every other
  read's context.
- **Brain + parity.** For a `REGISTERED_READ` run of this read, the brain must load all 9 basis-carrying basket coins'
  `basis:hist` each tick, whatever coins the run watches. If fewer than 7 read, it sits out (never a fallback). Parity
  must replay the same median hour by hour. Mind the brain's read lag: a basis row lands within the hour, so the median
  must count an hour only once its rows are final, as `relative_reversal` does for `oi:hist`.
- **Registration records.** Fingerprint, `pipeline-stages.json`, the timeline's first event, the house run with its own
  signed judgment page, and any `OVERLAP_PAIRS` line borst names.
- **Drafts file.** Empty `DRAFT_READS_11` of this read. The two skipped drafts stay there or leave; neither is ever
  registered under these names without its own page.

## Sign-off

Signed by borst on 2026-12-18 (PR #764, merged): the rule as written, traded outright on the frozen contract, holdout
line included, no overlap pair (not paired with `funding_basis_split`).

## Results

(Append below. Never edit above this line.)

Registered 2026-12-18 by the registration PR on branch feat/register-basis-relative-fade. Counted start:
2026-12-19T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 19 only if merged Dec 18 UTC). Signed by
borst on 2026-12-18 (PR #764, no overlap pair). Fingerprint: 81 events, sha256
`042b1eaebb0f2f6999b700362c7bf24e0ae045357f3a7fbddc225c7c953c10a5` (on tape set 3: set 1's tapes with the nine basis
coins' median basis in their context). The registered body, run through the scoreboard's own `buildReadEvents`, counts
what the draft counted on the same series (319 main-card events, 168 long; 226 holdout; the same per-coin split). The
group is named as the nine basis coins (`BASIS_GROUP_COINS`); on recorded data it is the draft's group exactly, since ARB
and WLD carry no basis. The brain acts on a basis hour only once it has closed (h + 30 min: the last row in an hour wins,
so an open hour could still change), for the group and the coin alike, and sits out unless all nine coins read. The house
run is not wired: it waits for its own signed judgment page.
