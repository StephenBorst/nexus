# level_reclaim · post-mortem of its 30-trade paper FAIL

Written 2026-12-18, four days after the verdict was recorded. **Signed off by borst 2026-12-18** and listed in
`app/lib/postmortems.mjs`, which clears the owner digest's step.

A post-mortem changes no rule and no stage. The read keeps its stage, its record since registration, its promotion
lock and its paper run, which keeps trading as data. Anything below that looks like a fix is a NEW read: its own dated
page, graded from zero, counted forward only.

## The verdict, as recorded

`pjudge:level_reclaim`, recorded 2026-12-14T08:47:24Z by the rules on `docs/research/paper-judgment-level-reclaim.md`
(signed 2026-11-13):

- 30 closed paper trades, 2026-11-05 17:01 → 2026-12-14 08:37 UTC, the read's own paper wallet `0x95e2…7622` (the
  hidden link, fresh 2026-11-05).
- **FAIL: −68.3 bps a trade after fees and funding** (move −62.7, fees −5.0, funding −0.6: funding was paid).
- 10 target · 20 stop · 0 time stop.
- Fills: 60 checked, 48 on the tape, 3 near, 2 off, 7 with no tape to check (the first four trades, Nov 5–9, made
  before the tape check began on 2026-11-13), 0 repriced. Funding: 0 missing. Parity: CLEAN (30 of 30 entries
  matched; 75 events missed, every one explained).

The mechanics held. The two fills off the tape were judged at the worse of the paper price and the bar's edge, as the
rules say; both times that was the paper price (0 repriced). The loss is the trades themselves.

## 1 · The gap question first

The method is this read's own exit-gap page (`level-reclaim-exit-gap.md`): put the graded record and the paper run side
by side on the same exit, then find where they part.

The served scoreboard on 2026-12-18 (built 02:53 UTC) shows the read's graded-exit line since registration
(2026-10-17, main coins, 3 bps a side):

| | Trades | Hit rate | Average after fees |
|---|---|---|---|
| Graded exit, since registration | 157 | 42% | **−11.3 bps** |
| Paper run, the 30 judged | 30 | 33% | **−68.3 bps** (funding in) |

A 57 bps gap. Split by side:

| Side | Graded exit since Oct 17 | Paper run (the 30) |
|---|---|---|
| LONG | 114 trades · 39% hit · −21.2 bps | 24 trades · 7 targets · −87.2 bps |
| SHORT | 43 trades · 49% hit · +14.8 bps | 6 trades · 3 targets · +7.2 bps |

- **The run was long-heavy.** 80% of the paper trades were long; the graded line is 73% long. About the record's mix.
- **The paper longs lost four times the graded longs.** −87.2 bps on 24 against −21.2 on 114. That is the gap: the
  shorts roughly agree (+7.2 against +14.8, on 6 trades), the longs don't.
- **The paper window was the market's worst stretch for longs.** The run ran Nov 5 → Dec 14; the record starts Oct 17.
  BTC's day counts on the served board since Oct 27: 39 DOWN, 13 FLAT, 0 UP. A random long on the main coins since Sep
  9 averaged −0.26R.

So the gap is the longs taken in a falling stretch. It is not in fills, fees, funding or parity.

What this page can't measure: the graded longs limited to Nov 5 → Dec 14 alone. The scoreboard serves the record since
registration, not per window, and recounting the events is a data change, not a post-mortem.

## 2 · Then why

These are readings of the numbers above, not findings. None of them is graded.

- **The longs lose money but beat random longs; the shorts make money but trail random shorts.** Since Oct 17 the read's
  longs average −0.05R against −0.31R for a random long (they beat 99.7% of 300 random runs). The shorts average +0.27R
  against +0.31R for a random short (41.5%). Pooled it beats 98%. In a falling market the long side's "beats random" is
  losing less than a coin flip, and the short side's profit is the tide. Neither is money on the long side.
- **The record's halves disagree.** That is why the served stage fell PAPER → REGISTERED on 2026-11-15 and the promotion
  lock holds (0 clean passes since). The holdout line is better (114 events, +0.11R, 91.7% of random runs).
- **The stop width, again.** The exit-gap page found the read earns on narrow stops and gives it back on wide ones (at
  30 graded trades: narrow +62.7 bps, wide −60.3). The wide-stop study since 2026-12-13 points the same way from the
  other side: the same 15 events on the house 1.2× stop average +59.3 bps (beat 89.7% of random), on the 2.0× stop
  −37.2 bps (paired −96.5). A wider stop makes this read worse.
- **The losers often ran first.** 7 of 19 stopped trades were up at least +0.5R before the stop; the targets went a
  median 0.14R against first. Description only: a break-even or trail is another exit contract, a new read.
- **The autopsy found two splits worth counting forward** (`GET /autopsy/level_reclaim`, written 2026-12-14 08:51 UTC):
  - **Funding**: entered collecting funding 10 trades +225 bps, paying 20 trades −215 bps; reshuffles reach that gap
    1.4% of the time. Funding and side overlap here: 20 of the 24 longs paid funding, 5 of the 6 shorts didn't.
  - **US hours** (13:00–20:59 UTC): 10 trades +110 bps, outside 20 trades −157 bps; 18.1%.
  - Not carried: BTC's 4h trend (1 trade with it, 29 against: 39.4%), side (68.8%), BTC volatility half (77.1%).
  Both are in the shadow lane from 2026-12-15 (`level_reclaim:funding:collecting`, `level_reclaim:session:us`):
  counted forward only, not live, not traded, not graded. As of the 2026-12-18 board the funding candidate has 4 kept
  and 4 removed events, too few to set beside random entries.

## 3 · What this licenses

Nothing goes live. Nothing changes on this read: rule, stage, lock, paper run and record all stay as they are. The
draft live plan (`live-plan-level-reclaim.md`) stays unsigned and arms nothing; it can't be signed without CLEARED.

The options, each as its own registration if wanted:

- **Wait for the shadow candidates.** They already count forward from 2026-12-15, close at their 60th kept event or
  120 days, and are frozen once. A read from either needs its own registration after that. No action now.
- **A short-only level_reclaim.** Not recommended. The shorts trail random shorts (41.5%); it would be a split fitted to
  the outcome.
- **A narrow-stop variant** (skip the widest stops). The exit-gap page already declined to propose it: it would be the
  second exit variant tested on these entries.
- **Nothing.**

**Recommendation: nothing beyond the shadow lane that already runs.**

**Decision (borst, 2026-12-18): do nothing.** Signed off in session on PR #738. The FAIL stands as it was judged; the
read, its record and its paper run carry on unchanged.

## Sources

- The verdict: `GET https://og.nexustradinglabs.com/signals/paper-judge/level_reclaim` (recorded, 30 trades).
- The graded record: `GET https://og.nexustradinglabs.com/intel/axis-backtest`, axis `level_reclaim`,
  `oos.exitGraded` + `oos.sides` + `oos.random.bySide`, `pipeline.reads`, `regimeWindow.regime`, `tide` and `shadow`,
  built 2026-12-18T02:53:46Z.
- The lock: `app/lib/promotionLocks.mjs` (demoted 2026-11-15).
- The wide stop: `GET https://og.nexustradinglabs.com/signals/wide-stop/level_reclaim`.
- The autopsy: `GET https://og.nexustradinglabs.com/autopsy/level_reclaim`.
- Re-derive the verdict: `node paper-run.mjs level_reclaim` (`public/verify/paper-run.mjs`).
