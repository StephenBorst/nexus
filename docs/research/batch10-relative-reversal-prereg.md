# `relative_reversal` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-18 ("Signed as written. Keep the overlap pairs to oi_div_reversal and
oi_div_reversal_4h"). **Out-of-sample events start at 2026-12-19T00:00:00Z**, the next 00:00 UTC after the registration
PR merges. The registration PR wired it (below); its house run waits for its own signed judgment page. Batch 10 (borst 2026-12-18:
"C1 (relative_reversal) is the one … Draft C1 on the frozen outright contract … Don't build a new multi-leg basket-hedging
contract before the signal proves itself against same-side randoms").

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

27 registered reads, and the four paper runs judged so far all failed (funding_basis_split, level_reclaim,
oi_div_reversal_4h, confluence_follow). In a market that fell from about 82k to 46k BTC in 60 days, most new ideas we
counted came out as a bear-market short with another name (smart_vs_crowd 93% shorts, the confluence idea 91–95%,
killed 2026-12-06 and 2026-12-18). This read asks a different question: **which coin moved against its own group**, not
which way the group moved. A falling market doesn't push it short: the coin that fell furthest behind the 11-coin group
is a long, the coin that ran furthest ahead is a short.

It came out of a count-only scan (2026-12-18) that drafted three rules before any count: this one, a relative funding
fade (124 events, but 63% vs 43% overlap with funding_basis_split: skipped) and a one-sided liquidation fade (72% longs
in both halves: killed). No return, hit rate or R of any of them was computed.

## Shared terms

- **Code.** The rule is `relativeReversalEvents` in `workers/nexus-lab-api/relativeReversal.mjs`, registered in
  `explorerReads.mjs` (`EXPLORER_READS`) and graded on the scoreboard. The body moved UNCHANGED from
  `explorerDrafts10.mjs`, where it was counted before signing; a changed rule is a new name.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit
  line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. The recorded history
  the scoreboard grades on day one is in-sample and decides nothing.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main
  card. A holdout coin is measured against the SAME 11-coin median as the main card and never joins it (below).
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own
  random entries. Nothing here loosens any of them.
- **Brain + house run.** On signing it joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the
  same PR, which needs its own signed judgment page (the signed house-runs pages can't grow). No preset, live mode or
  wallet.

## The rule

The basket is the 11 main-card coins: BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD (`BASKET_COINS`).

- **The move.** At hour h, a coin's 24h move = its price at h ÷ its price at h − 24, minus 1, read off its own `oi:hist`
  price spine (the grader's: the FIRST row in an hour wins). Both rows must exist.
- **The group.** The basket's median 24h move at h, over the basket coins that have both rows, needing **at least 8 of
  the 11**. Built once per scoreboard build from the main-card coin sets only (`basketContext`); no other coin can join it.
- **The gap.** The coin's 24h move minus the group's median, at h.
- **The trigger.** The gap ranked against the coin's own gaps over the prior **30 days** (720 hours, **at least 360**),
  mid-rank (ties count half):
  - at or below the **3rd percentile** (it fell furthest behind the group) → **LONG**;
  - at or above the **97th percentile** (it ran furthest ahead) → **SHORT**.
- **Stamped** at the later of the coin's row time and the latest basket row the median used, so nothing is read before
  it existed. **Cooldown 24h** per coin.
- A basket coin's own move is inside the median it is compared with (one of 8–11). A holdout coin's is not.

## The outright contract (the beta caveat)

The trigger is relative; the trade is not. Each event is traded as ONE leg on the frozen contract: long the coin that
fell behind, or short the coin that ran ahead, with no short of the basket against it. So a LONG still carries the whole
market's move while it is open. In the 60 days counted below the market fell about 44%; the longs would have carried
that.

What judges this fairly and what doesn't:
- **The stage bars** compare each side with random entries **on that same side** (each side on its own,
  `PIPELINE_RULES.sideMinEvents` / `sidePct`). A random long entered in the same tape took the same fall, so the market's
  move cancels out of that comparison. That is the test this read has to pass.
- **The 30-trade paper verdict** (the signed paper-judgment rules) is the raw mean net bps after fees. It does NOT
  subtract the market's move. In a falling tape the longs weigh on it; in a rising one they help it. Read a PASS or FAIL
  there with the tide beside it.
- **A hedged version** (long the coin, short the basket) is a different contract and a different read: a new dated page,
  signed on its own, built only if this outright read earns it against same-side randoms first (borst 2026-12-18).

## Overlap

Same coin and side within 24h of a registered read's event, vs the same count with this read's events moved 3 days
later / earlier (the base rate a frequent read hits by chance), last 60 days, main card:

| Read | Overlap | Shifted |
|---|---|---|
| `oi_div_reversal` | 32% | 18% |
| `oi_div_reversal_4h` | 43% | 30% |
| `btc_lead_lag` | 51% | 40% |
| `session_momentum` | 56% | 43% |
| any registered read, same coin + side within ±2h | 54% | 49% |

**`OVERLAP_PAIRS`** (axisbt.mjs) on registration: `relative_reversal × oi_div_reversal` and
`relative_reversal × oi_div_reversal_4h` (the falling-OI fades of an extreme move: the closest cousins, about 13–14
points beyond chance). The pairs go in the REGISTRATION PR, not this draft: `OVERLAP_PAIRS` lives in the scoreboard,
which must not see a draft.

Against the killed drafts it is apart: alt_solo_spike_fade 1% vs 1%, volume_climax_fade 7% vs 4%, smart_vs_crowd 31% vs
24%, smart_quiet_build 31% vs 34% (recovered from git history and run on the same series).

## Count-only power check · 2026-12-18

Public series read 2026-12-18 (`/agent/oi-history`, `/agent/candle-history`), window 2026-10-19 → 2026-12-18, run by
`node tools/explorers/powerCheck.mjs <dir> 60 --batch=10`. Counts only. The bar, as every batch: about **100 events in
60 days** on the main card.

| | Events (60d) | Longs | First 30 days | Second 30 days |
|---|---|---|---|---|
| **Main card (11 coins)** | **178** | **84 (47%)** | 89 (53% long) | 89 (42% long) |
| Holdout (8 coins) | 97 | 43 (44%) | | |

- Per coin: BTC 17 · ETH 20 · SOL 24 · XRP 15 · DOGE 22 · BNB 20 · ARB 8 · AVAX 9 · LINK 15 · HYPE 18 · WLD 10. All 178 land
  on an hour the grader can grade.
- The rule's numbers (3rd / 97th percentile, 24h move, 30-day window, 8 of 11, 24h cooldown) were written before the
  scan counted anything and were not changed after. This code differs from the scan's script only in reading hours the
  grader's way (`hourBucket`) and stamping at the later row time: 175 → 178 events.

## Cost

Local node, public series, cold:
- The basket (`basketContext`): **~44 ms** once per build (one pass over the 11 coins' spines).
- The generator: **~34 ms** a pass over 19 coins (one sliding 720-hour rank window per coin, O(n · window)).
- Basket + events + one graded row: **~98 ms** (oi_div_reversal 158 ms, level_reclaim 79 ms on the same series).
- The whole scoreboard today: **4.4 s median** local (`tools/perf/scoreboardCpu.mjs`, 3 runs: 5.4 / 4.4 / 3.4 s), 13–16 s
  live at the 3–3.6× seen before, against the 30 s limit. This read adds about 0.1 s local; re-time it in the
  registration PR with the read on the board.

## What the registration PR must also do

- Build `basketContext` once per scoreboard build from the main-card sets, hand it to this read on the main card AND on
  the holdout line (the main card's sets as context only, as `btc_lead_lag` gets BTC), and keep it out of every other
  read's context.
- The brain must load all 11 basket coins' `oi:hist` each tick for a REGISTERED_READ run of this read, whatever coins
  the run watches, and parity must replay the same basket hour by hour.
- Fingerprint, `pipeline-stages.json`, the timeline's first event, the house run and its own signed judgment page, the
  two `OVERLAP_PAIRS` lines.

## Sign-off

Signed by borst in session on 2026-12-18: the rule as written, traded outright on the frozen contract, holdout line
included, overlap pairs `oi_div_reversal` and `oi_div_reversal_4h` only (btc_lead_lag and session_momentum stay unpaired).

## Results

(Append below. Never edit above this line.)

Registered 2026-12-18 by the registration PR on branch claude/register-relative-reversal. Counted start:
2026-12-19T00:00:00Z (the next 00:00 UTC after the registration PR merges; Dec 19 only if merged Dec 18 UTC). Signed by
borst in session on 2026-12-18 ("Signed as written"). Fingerprint: 90 events, sha256
`5c976ff2089e7ea487ce19f279a0992c1400ff0a04489bea9c886255fa2959fb` (on tape set 3: set 1's tapes with the 11-coin basket
in their context). The registered body counts what the draft counted on the same series (178 main-card events, 84 long;
97 holdout). The house run is not wired: it waits for its own signed judgment page, like the batch 7–9 and wave-1 reads.
