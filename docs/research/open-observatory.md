# The Open Observatory · how Proof and The Lab run paper bots

Ruled by borst in session, 2026-12-22: "paper stays wide open, zero per-read signing or promotion bureaucracy, and real
money/claims stay gated." Drafted the same day from that session; borst's review and merge of the PR that adds this page
is its sign-off. This one page replaces the per-read ceremony. No page signed before it is edited: each stays as the record
of what was agreed then, and where one of them disagrees with this page about **paper**, this page wins.

## What this is for

Many honest bots run on the same tape, in public, at the same time. Which kinds are winning, and which are losing, tells
the story of the market right now. A bounce read losing in a one-way market isn't dead. It is saying what the market is
doing. So nothing is hidden, nothing is hyped, and nothing is stopped for losing.

## Paper is open

1. **Every read runs on paper.** No cap on how many. No read is stopped, retired or deleted for losing money. The only
   real limits are the machine's: worker CPU and memory, the exchange's request limits, page size.
2. **No signature to start a bot.** A new read needs no signed registration page, no signed judgment page, no promotion
   step and no overlap test to pass.
3. **Overlap is a label, not a kill rule.** Two bots built on one idea are one family. Agreement is counted in families,
   never in bots.
4. **Stages, the failing label and promotion locks decide nothing about paper.** They are inputs to the money gate below.

## What every bot must have

These keep the numbers real. They are not up for loosening.

1. **A frozen rule.** Its code, its fingerprint (`app/lib/readFingerprints.mjs`) and its start time are public before its
   first trade. A changed rule is a new bot with a new name and a record that starts at zero.
2. **No lookahead.** A bot acts only on data that existed at that moment. A backfilled or late row is marked late, and never
   counts as something the bot knew.
3. **Real costs.** Results include trading fees and funding. A cost that can't be read is said to be unread, never zero.
4. **Real fills.** Paper prices are checked against the exchange's public one-minute bars, and the check is shown.
5. **The whole record.** Every closed trade is kept for good, wins and losses (`app/lib/runLedger.mjs`). A result shown over
   part of the record says which part.
6. **Win rate never stands alone.** The win rate needed to break even is printed beside it.
7. **A coin flip on the board.** Results are shown next to what random entries earned in the same market, so a falling
   market can't pass for skill.

Profit and loss is shown as dollars per $100 risked on each trade, after fees and funding. This replaces the 2026-11-12
"no running dollar pnl" rule, whose reason was that paper dollars left out those costs.

## The one gate: money and claims

Everything here stays exactly as strict as it was:

- **Real orders.** Live plans, arming and size, under the house rules (`live-money-review.md`). In person, by borst.
- **Paid data.** A read is sold only once it is CLEARED.
- **Claims.** "Proven", "edge", "validated", the headline, marketing and the house caller. CLEARED only.

CLEARED and its bars don't move: `pipeline-bars-freeze.md`, `badge-bar-v2.md`, and the promotion lock as an input to it. The
code still computes stages, labels and locks for this gate, and the daily watcher still records them.

## The first 30 trades, as data

Each bot's first 30 closed trades are still computed once, after costs, and never rewritten. That is a data point about a
period, and an input to the money gate. It is not a grade on the bot, and the bot carries on either way.

The four recorded so far, kept as they were recorded, in public, with the recorded word:

| Read | Recorded (UTC) | First 30 trades, average after fees and funding | Recorded as |
|---|---|---|---|
| funding_basis_split | 2026-12-11 | −62.6 bps | FAIL |
| level_reclaim | 2026-12-14 | −68.3 bps | FAIL |
| oi_div_reversal_4h | 2026-12-16 | −37.2 bps | FAIL |
| confluence_follow | 2026-12-17 | −31.3 bps | FAIL |

All four were measured in one falling market (`fails-cross-read-2026-12-18.md`). They keep trading, their post-mortems and
autopsies stay up, and nothing about them is hidden or removed.

**The arithmetic for bots with no page of their own.** Rules 2 to 8 of `paper-judgment-house-run-relative-reversal.md`, word
for word, with that bot's own house id. The one change is rule 3's cut-off: the day in the table below. A later bot adds its
line here, in the PR that starts it. No signature.

| Read | House id | Rule 3 cut-off |
|---|---|---|
| session_momentum | `0x3bee131b44e862b40cf5dfaf231353ede548c878` | 2026-12-22T00:00:00Z |
| basis_relative_fade | `0xfddc126afde18775b9899e8a391e3d24addb56ac` | 2026-12-22T00:00:00Z |
| range_z_fade | `0x78d6b6fae635ce270d9443219b421a8e92117a9e` | 2026-12-22T00:00:00Z |
| xs_regime_momo | `0x07eac316776a99978a82b83fbbcb7a29557ce9e8` | 2026-12-22T00:00:00Z |
| oi_flush_snap | `0x84a9e2d2c40d746128b5de5959e010a197519795` | 2026-12-22T00:00:00Z |
| quiet_reclaim | `0x3c38abe9cc80fd85da0a62e291139e442ec57bb2` | 2026-12-22T00:00:00Z |
| quiet_runner_btc | `0x64783200d9017df382e4c04747985bc986a7fa50` | 2026-12-22T00:00:00Z |
| quiet_runner_eth | `0xc67390f2d8bee78378ec0b52b2971337a6c0675d` | 2026-12-22T00:00:00Z |
| quiet_runner_sol | `0xcfda9af60c2ad81939820e62b9ab6c9b5ca1c35d` | 2026-12-22T00:00:00Z |
| slow_trend_btc | `0x331344ae91fae9e83e53fe9e5cea47b3d704fb23` | 2026-12-22T00:00:00Z |
| slow_trend_eth | `0x65dff6ea418949eb766e5e1f7c1f7a9b9cafa709` | 2026-12-22T00:00:00Z |
| slow_trend_sol | `0x5ccbfa871c75b76d40313f1be68560ecb0c750e4` | 2026-12-22T00:00:00Z |

Each starts at 0 trades at the house setup job's first run after its PR deploys. Facts to read them by:

- session_momentum trades the same moment as session_fade, the other way round. They are one family taken on both sides.
- basis_relative_fade needs all nine basis coins in the same closed hour. Hours lost before the 2026-12-22 recorder fix
  can't be put back, so it may sit out often at first.
- range_z_fade shares level_reclaim's family (bounce) and is paired with it: when both hold the same coin and side, that
  counts as one family agreeing, never two.
- xs_regime_momo sits in the momentum family and is paired with bb_rsi_momentum, which is near it on the same coin and side
  73% of the time (49.5% by chance). When both hold the same trade, that is one family agreeing, never two.
- oi_flush_snap trades an exit of its own, fixed on its page before the first trade: the same stop, a 0.75R target and a
  24-hour limit, so it needs about 57% wins to break even, not 40%. Its R, its random entries and its first 30 trades all use
  that exit. It sits in the washout family and is paired with session_momentum, level_reclaim and
  liquidation_flush_absorb.
- quiet_reclaim is level_reclaim_tight on BTC, ETH and SOL only (`quiet-reclaim.md`). It sits in the bounce family and is paired
  with level_reclaim and level_reclaim_tight: the three are one bet, never two.
- quiet_runner_btc, quiet_runner_eth and quiet_runner_sol are quiet_reclaim's own signals, one coin each, on an exit of their own
  (`quiet-runner.md`): half off at 2R, the stop to break-even, the rest to 5R. A trade that closes in two parts is one trade in
  every count. All three are paired with quiet_reclaim and its parents: one bet, never two.
- slow_trend_btc, slow_trend_eth and slow_trend_sol go with the daily trend, one coin each, on an exit of their own
  (`slow-trend.md`): a 5× ATR stop, no target, closed when the trend turns or after 7 days. They hold a trade nearly all the time, so
  they are never counted in an agreement between families.

## The two yardstick bots

Added 2026-12-22 (step 3). Neither is a registered read. They trade on paper like every engine: the same exit, the same 11
coins, the same size, fees, funding and fill checks. Rules, frozen: `app/lib/yardstickBots.mjs`. Each starts at 0 trades at
the house setup job's first run after its PR deploys, and nothing before that is ever filled in.

| Bot | House id |
|---|---|
| Coin flip | `0xccf1506edaea430d3dc145c2c5c57f0f0462ffe5` |
| Family agreement | `0x84536695d71356d68407299749b8435beb8dc984` |

- **Coin flip** (rule 7 above). Each UTC hour has one pick, a coin and a side, drawn from a public hash of the hour's number.
  While the bot holds nothing, it takes the current hour's pick. Anyone can recompute every pick. It is one random run, so it
  is noisy: being ahead of it is not proof of anything.
- **Family agreement.** Goes with a coin and side when at least two independent families of engines hold it and more families
  hold it than the other side. It enters only within an hour of the agreement forming, and takes each agreement once. Bots in
  one family count once; two bots that are a recorded overlap pair count once. It counts each engine's own paper run and
  nothing else. An engine added later is counted from the day its run starts.

They are left out on purpose: in no total and in no family, no stage, no first-30 record. They can't be CLEARED, sold,
claimed or armed. Family agreement trades what the engines already hold, so adding it to a total would count that twice.

## What this page replaces

For paper only: "What each stage does" and "Stacks" in `pipeline-if-then.md` as conditions for running or showing a bot; the
signed pre-registration page as a condition for starting one (`prereg-template.md` stays as an optional worksheet); a signed
judgment page for each house run; overlap kill rules in draft pages (`batch12-range-z-fade-prereg.md`,
`batch13-oi-coil-break-okx-prereg.md`). Studies already signed (stress hours, trend gate, calendar windows, regime window,
sealed reads, the wide stop) run to their own ends as written.

This page changes how things are run. Since step 3 (2026-12-22) the Proof board and the Lab show what each engine made instead
of its stage. The stage is still worked out for the money gate and can be read on each engine's own page.
