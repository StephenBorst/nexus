# funding_basis_split · post-mortem of its 30-trade paper FAIL

Written 2026-12-11, the day the verdict was recorded. **Signed off by borst 2026-12-11** and listed in
`app/lib/postmortems.mjs`, which clears the owner digest's step.

A post-mortem changes no rule and no stage. The read keeps its stage, its record since registration and its paper
run, which keeps trading as data. Anything below that looks like a fix is a NEW read: its own dated page, graded from
zero, counted forward only.

## The verdict, as recorded

`pjudge:funding_basis_split`, recorded 2026-12-11T22:47:28Z by the rules on
`docs/research/paper-judgment-house-runs.md` (signed 2026-11-20):

- 30 closed paper trades, 2026-11-20 01:21 → 2026-12-10 23:00 UTC, house run `0xbe07…e0c0`.
- **FAIL: −62.6 bps a trade after fees and funding** (move −58.4, fees −5.0, funding +0.7: funding was received).
- 9 target · 21 stop · 0 time stop.
- Fills: 60 checked, 56 on the tape, 4 near, 0 off, 0 repriced. Funding: 0 missing. Parity: CLEAN (after the
  2026-12-11 measurement change; see `read-pipeline.md`).

The mechanics held. The fills were real prices, funding was read for every hour, and the agent took what the grader
graded. The loss is the trades themselves.

## 1 · The gap question first

The method is the level-reclaim exit gap's (`level-reclaim-exit-gap.md`): put the graded record and the paper run side
by side on the same exit, then find where they part.

The served scoreboard on 2026-12-11 shows the read's graded-exit line since registration (2026-11-08, fees in, main
coins):

| | Trades | Hit rate | Average after fees |
|---|---|---|---|
| Graded exit, since registration | 111 | 43% | **+14.7 bps** |
| Paper run, the 30 judged | 30 | 30% | **−62.6 bps** (funding in) |

On its face that is a 77 bps gap. Split by side, most of it goes away:

| Side | Graded exit since Nov 8 | Paper run (the 30) |
|---|---|---|
| LONG | 71 trades · 28% hit · −76.9 bps | 23 trades · 6 targets · −72.8 bps |
| SHORT | 40 trades · 70% hit · +177.2 bps | 7 trades · 3 targets · −29.1 bps |

- **The longs agree.** Paper longs (−72.8, n 23) sit within 5 bps of the graded longs (−76.9, n 71). On the side that
  carried most of the run, paper did what the grade says this read does.
- **The run was long-heavy, and its window more so.** In the parity window (Nov 20 → Dec 10) the read fired 116
  events: 83 LONG, 34 SHORT, about 72% long. Since Nov 8 the graded line is 64% long. The agent holds one position at a
  time, so it took 30 of the 116 (87 missed, every one explained as BUSY), 23 long and 7 short: about the window's mix.
- **The shorts didn't show up.** The graded shorts average +177 bps on 70% targets. The paper run took 7 shorts, 3
  hit target, −29.1 bps. Seven trades is too few to read anything from; the per-side split says the shorts carry the
  graded record, and the paper run barely had any.

So the gap is mostly the side mix: a long-heavy stretch on a read whose longs lose, plus a handful of shorts below
their graded average. The gap is not in fills, fees, funding or parity.

What this page can't measure: the graded shorts limited to the paper window alone. The scoreboard serves the record
since registration, not per window, and recounting the events is a data change, not a post-mortem.

## 2 · Then why

These are readings of the numbers above, not findings. None of them is graded.

- **The longs lose money but beat random longs.** Since Nov 8 the read's longs average −0.14R, and a random long on the
  same coins and window averaged −0.34R (they beat 98% of 300 random runs). The shorts average +0.70R against +0.41R
  for a random short. The market fell over the window: going long lost, going short paid. The per-side random check
  controls for that drift; money doesn't. A read that loses less than a random long still loses on paper.
- **The two lines disagree.** The pipeline's holdout line (8 other coins, 163 events) is −0.1R and beats 61.7% of
  random runs, under its 80% bar. That is the read's `failing` label as served.
- **The autopsy found no split worth carrying forward.** The five fixed checks (`GET /autopsy/funding_basis_split`,
  written 2026-12-11 22:51 UTC) had no shadow candidate. The widest gap was BTC's 4h trend: trades with the trend
  averaged −139 bps and trades against it −4 bps, but reshuffled labels reach a gap that wide 40.5% of the time.
  Side: 81.2%. BTC volatility half: 71%. Funding paid vs received: 42.4%. US hours: 80.2%.

## 3 · What this licenses

Nothing goes live. Nothing changes on this read: rule, stage, paper run and record all stay as they are.

The two options put to borst, each as its own registration if wanted:

- **A short-only funding_basis_split** (the parent's exact event, SHORT side only, judged against random shorts). That
  is the same shape as `session_fade_short` and `btc_lead_lag_short`. It was found by reading outcomes, so it would
  count forward only from its own start, never on the history that suggested it. Its own page, its own fingerprint,
  its own house run after its own signed judgment page.
- **Nothing.** The longs beat random longs. A one-sided read is a bet that the shorts' edge over random holds, and the
  holdout line says the read is weak there too.

**Decision (borst, 2026-12-11): do nothing.** No short-only split is registered. The FAIL stands as it was judged:
splitting the read after seeing which side lost would be a rule fitted to the outcome. The read, its record and its
paper run carry on unchanged.

## Sources

- The verdict: `GET https://og.nexustradinglabs.com/signals/paper-judge/funding_basis_split` (recorded, 30 trades).
- The graded record: `GET https://og.nexustradinglabs.com/intel/axis-backtest`, axis `funding_basis_split`,
  `oos.exitGraded` + `oos.sides` + `oos.random.bySide`, read 2026-12-11 ~23:15 UTC.
- The window's events: `GET https://og.nexustradinglabs.com/agent/0xbe07c41cb236e57a0bcdfc6a521a482187eae0c0/parity?until=2026-12-10T13:31:42.278Z`.
- The autopsy: `GET https://og.nexustradinglabs.com/autopsy/funding_basis_split`.
- Re-derive the verdict: `node paper-run.mjs funding_basis_split` (`public/verify/paper-run.mjs`).
