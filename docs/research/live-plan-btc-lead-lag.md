# Live plan · btc_lead_lag · DRAFT, not signed

Written 2026-12-04, ahead of the read's 30-trade paper verdict on purpose (borst: "draft the unsigned live plan for
btc_lead_lag following the level_reclaim template ($1,000 dedicated wallet, $10 risk per trade, house live-money
rules)"). **It arms nothing.** No flag, key, secret, mode, wallet or config changes because of this page. borst edits it,
then signs it (owner wallet on `/ops/revenue`, `app/lib/livePlanSign.mjs`), or it stays a draft. A signature also arms
nothing: arming is its own PR, by borst, in person.

It answers the checklist in `docs/research/live-money-review.md` for one strategy and inherits its house rules (signed
by borst 2026-11-08): the $10 mechanics test first; 1R = 1% of a dedicated account; 3R a day; a −5R pause over any 7
days; the kill at −10R or equity below 90% of the deposit; parity CLEAN; size ×2 at most, only after 30 live trades
that meet the bar. Its numbers are `docs/research/live-plan-level-reclaim.md`'s, on purpose: one set of house numbers,
not one per read.

**The gate it waits for.** The read must be CLEARED (`isCleared`, signalCard.mjs): its own paper wallet's first 30 closed
trades judged PASS by `docs/research/paper-judgment-btc-lead-lag.md` (signed 2026-11-27: net positive after a 2.5 bps
taker fee each side and funding, fills checked on the public tape, parity CLEAN), those 30 trades beat at least 90% of
300 matched random entries (`docs/research/badge-bar-v2.md`), and the read still served Paper or Tradeable with no
promotion lock and no failing label. Until then this page can't be signed (`planSignRefusal`).

**Why write it now.** The numbers below are easiest to choose honestly before there is a verdict or a live P&L to feel.
Once a strategy is winning, every limit looks too tight; once it is losing, every limit looks too loose. Fixed now,
they are just the rules.

## 1 · Where it stands (2026-12-04)

| | |
|---|---|
| Read | `btc_lead_lag`, served **PAPER**: 187 out-of-sample events since 2026-11-08, mean +0.33R, beats 98.7% of random entries; holdout 145 events, +0.32R, 98.5%; graded exit +216.6 bps over 106 trades since registration |
| Paper wallet | `0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb`, its own (claimed on `/ops` 2026-11-27, `BTC_LEAD_LAG_PAPER_CONFIG`: the house run's config exactly, graded exit, the 11 main-card coins; the read trades the 10 alts, BTC never fires) |
| Paper record | 9 of 30 closed trades (3 won, 6 lost), −$7.85 after fees and funding on a $150 notional (`/paper-costs`); parity **CLEAN**; all 19 fills on the public tape (`/agent/:a/tape`) |
| Gate | 30 closed paper trades, judged as above. At the pace so far (9 closes from Nov 29 to Dec 3), trade 30 is due around **mid-December**. |

None of the numbers above is a reason to arm. They say where the clock is.

**One thing the grade doesn't say.** The grade is relative: each side against a random entry on the same coins, side and
window. Live money is absolute. In the window so far the market fell: a random short earned a median +0.42R and a
random long −0.35R. The read's shorts (125 events) earned +0.56R and its longs (62 events) **−0.13R**: the longs beat
random longs (97% of replays) and still lost money. A live run in a falling market will lose on most of its longs and
that is not a malfunction. In a rising market the sides could swap. The plan takes both sides, as graded; it doesn't
pick one, because picking a side after reading this table would be a new rule, graded first.

## 2 · What the graded stop actually looks like

The graded exit's stop is 1.2× the coin's H4 ATR-14. Measured at every `btc_lead_lag` event on the 10 traded alts over the
last 60 days (274 events, a sizing input, not an outcome):

| | stop distance |
|---|---|
| median | 2.87% |
| 75th percentile | 3.62% |
| 90th percentile | 4.24% |
| widest | 5.51% (ARB) |
| tightest | 0.77% |
| tightest coin (median) | BNB 1.65% |
| widest coins (median) | WLD 4.06%, ARB 3.73% |

**The consequence.** A fixed size would make a WLD trade risk about 2.5× the dollars of a BNB trade, and the graded record
weighs every trade as 1R. So the plan sizes by risk, as level_reclaim's does: every stop-out loses the same $10.

**More than one alt fires at once.** One BTC impulse can make several alts lag in the same hour. The agent holds one
position at a time and takes the brain's single best signal, exactly as the paper wallet does; parity checks the two
against each other. The live wallet never opens a second position on the same impulse.

## 3 · The plan

| field | the plan |
|---|---|
| Strategy | `btc_lead_lag` through `REGISTERED_READ` (the scoreboard's own generator, `registeredReadLive.mjs`), the graded exit (`exitContract: "R_CONTRACT"`), the same 11 coins, the same config as the paper wallet except the size fields below. Nothing tuned. |
| Wallet | A **new, dedicated** wallet holding only the risk capital. Never the treasury Safe, never borst.eth, never the paper wallet, never a wallet holding anything else. |
| Account size | **$1,000 USDC** deposited to that wallet's Orderly account. That is the most this plan can lose. |
| Size | **Fixed risk: $10 per trade (1R = 1% of the account).** Notional = $10 ÷ the trade's graded stop %. At the median stop (2.87%) that is about $350; at the widest seen (5.51%) about $180. |
| Margin ceiling | `capitalPerTrade` **$300**, so a notional of at most **$900** at 3×. A stop tighter than 1.11% would ask for more, so it is capped and risks under $10. That was 5 of the 274 events (2%); the tightest (0.77%) risks $6.93. Never more than $10. |
| Leverage | **3×.** $300 of margin is well inside the -1101 margin rule (≤ 60% of free collateral). At 3× the liquidation distance (~30%) is far beyond the widest stop (5.5%). |
| Daily cap | `maxDailyLossUsdc` **$30** (3 stops, the house 3R a day). `maxTradesPerDay` **4**. |
| Weekly brake | **−$50 (−5R) over any 7 days ⇒ entries paused** (house rules), exits still managed, resumed only by borst after a written look. |
| Total cap | **−$100 (−10R) from the start of live, or equity below $900, ⇒ kill, back to paper, written up.** Not a pause. With the edge the board grades (+0.33R a trade), losing 10R in the first 30 trades is rare; with no edge it is likely, so hitting it is evidence, not bad luck. |
| First tranche | **10 live trades**, then a written compare before trade 11: slippage (live fill vs the mark, booked per trade in `state.live_slip`), fees as charged, and parity of live vs the paper wallet over the same hours. The paper wallet keeps running alongside the whole time as the control. |
| Key | An auth v2 random Orderly key (`read,trading` scope, 30 days, cannot withdraw alone), sealed at rest. Not the v1 fixed-signature key. |
| Kill switch | Lab KILL / `POST /agent/:a/kill` (closes, then deletes the key; retries; Telegrams after 10 tries). **Tested on the live wallet in the $10 mechanics test before the first real trade** (`/ops/preflight?wallet=`: the backstop shows, KILL clears it). The platform live-entry pause (`ops:halt:live`, `/ops/revenue`) stays one tap away. |
| Who signs | borst: the page with the owner wallet, then the arming PR in person, which records the date and the wallet. |

## 4 · Stop rules (any one ⇒ back to paper the same day)

1. Total loss reaches −10R ($100) since the start of live, or equity falls below $900.
2. Parity reads DRIFT on the live wallet or the paper wallet.
3. The read stops being CLEARED on the served board: any stage move down, a promotion lock, or the failing label.
4. Average entry slippage over the first 10 trades is worse than **5 bps a side**. This read enters right after a BTC
   impulse, the fastest hours of the day, so slippage is the first thing to watch; the paper record has none.
5. The live record over the first 10 trades is below the paper wallet's record over the same hours by more than fees
   and slippage explain.
6. Exec's "down > 10 min" alert fires while a position is open: close it by hand first, investigate second.

The weekly brake (−5R in 7 days) pauses entries; it is not a stop rule, and only borst resumes.

## 5 · What must be built before this can be armed (each its own reviewed PR, none of them now)

1. **Fixed-risk sizing.** **Built 2026-11-07, PAPER only** (`app/lib/riskSizing.mjs`): notional = risk ÷ the trade's own
   graded stop, in exec, the replays and the random baseline alike. `capitalPerTrade` is the margin ceiling.
2. **An exchange-side backstop stop.** **Built 2026-11-07** (#268, `nexus-agent-exec/backstop.mjs`): each live position
   also rests a reduce-only Orderly stop at 1.5× its stop distance, for a stalled worker. Its first live check is the
   $10 mechanics test.
3. **A one-wallet live lift for this read. NOT BUILT.** Today `registeredReadRefusal` (registeredReadLive.mjs) refuses
   `REGISTERED_READ` anywhere but PAPER, with no lift at all, and `app/lib/liveLift.mjs` can lift only `LEVEL_RECLAIM`
   (`LIFTABLE_MODES`). The build: a lift scoped to one wallet AND one read (`0xWALLET@REGISTERED_READ:btc_lead_lag`),
   held to this page's numbers (`LIVE_PLAN_LIMITS`, the same ceilings as level_reclaim's: fixed-risk ≤ $10, 3×, margin ≤
   $300, ≤ $30/day, ≤ 4 trades/day, 168h, the main coins, no inverted rule or ungraded gate), that lifts the graded-exit,
   fixed-risk and registered-read refusals together. A lifted wallet opens only the brain's own read on a plan coin
   (`liftedSignalRefusal`): no webhook, directive or copy entry. Built DISARMED: the worker var stays empty in lab-api,
   exec and brain, pinned by test, as `GRADED_EXIT_LIVE_LIFT` is today.
4. **A live-vs-paper compare** for the first tranche (slippage, fees, parity), read-only.

## 6 · Never

- No arming by a session, a scheduled task or a PR merge. Arming is borst, in person.
- No arming before the gate above is met as served, or after the read stops being CLEARED.
- No size increase until the first tranche's compare is written and signed, and never before 30 live trades meet the
  bar (house rules). A bigger size is a new dated plan.
- No dropping a side because it lost. A one-sided version is a new read, registered and graded first.
- No user funds, no copy-into-live for other wallets, until this house strategy has its own live record.
- No changing a number on this page after live starts. A changed number is a new dated page.

## Sign-off

(Blank. The owner signs the sha256 of the text above with the owner wallet on `/ops/revenue` once the read is CLEARED;
the daily watcher appends the signed line here. Until then this is a draft.)
