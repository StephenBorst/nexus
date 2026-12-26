# Autopsy rules: what a judged paper run teaches, and how a lesson is tested

**SIGNED by borst in session 2026-12-10** (with the under-20% reshuffle gate, §3.4). The text above Results is
pinned by `app/lib/autopsy.test.mjs`; a change to any check, threshold, seed or window is a new dated page, signed on
its own, never an edit to this one. Drafted 2026-12-10, before any autopsy was run and without reading the per-trade record of any run near its
verdict. The checks below were chosen blind, so they can't be fitted to the first run they are applied to.

## Why

A 30-trade paper verdict says pass or fail. It doesn't say why. Each verdict gets an autopsy: a fixed set of
checks run on the same 30 trades the judge used, written in plain words by a template. A pattern the autopsy finds
is NOT a result. It is a question, and it gets answered only on trades that haven't happened yet: it runs in
shadow, counted forward, and touches no trade, stage or grade.

## 1. When an autopsy runs

1. Once, after a read's 30-trade verdict is recorded as PASS or FAIL (`pjudge:{read}`). A RESET run gets none. A
   verdict recorded before this page was signed gets its autopsy at the first hourly run after signing.
2. Its input is the recorded verdict's 30 trades and nothing else from that run: the same prices, exits and after-cost
   numbers the judge used.
3. The market context of each trade is re-computed from public, recorded data by rules that already exist:
   BTC's 4h trend and volatility rank (the regime rules, `regimeInputs` / `regimeAt`, on BTC's recorded hourly tape),
   funding at the entry hour (the coin's recorded funding series), and how far the trade went for and against it
   (`paperExcursion`, the coin's recorded hourly tape). Context that can't be read is named as unread, never guessed.
4. It is written once and never rewritten.
5. A recorded series that fails to read (not one that is empty) is retried every hour for up to 6 hours from the
   first failure. Still unread after that, the autopsy is recorded with that source named as unread.

## 2. What it reports (descriptions, not results)

1. **How the trades ended:** how many hit the target, the stop, the time limit, or ended another way.
2. **Where the money went:** the average price move, fees, funding and the after-cost result per trade, in bps. The
   last is the verdict's own number.
3. **The path:** how many stopped trades were up at least +0.5R before the stop; the median distance a target trade
   went against it first.
4. **Five checks, fixed here, no others:**

| Check | One group | The other group |
|---|---|---|
| BTC's 4h trend | Trades with BTC's 4h trend | Trades against it |
| Side | Longs | Shorts |
| BTC volatility | BTC's 4h volatility in the top half of its last 30 days | In the bottom half |
| Funding | Entered on the side paying funding | Entered on the side collecting funding |
| Time of day | Entered 13:00–20:59 UTC (US hours) | Entered outside those hours |

   Each check prints both groups side by side: trades and the average after-cost result in bps. A trade whose
   context is unread sits in neither group and is counted as unread. Ties: a volatility rank of exactly the 50th
   percentile is the bottom half; a funding rate of exactly 0 puts the trade in neither funding group.
5. **The chance line:** for each check, how often a gap at least that wide appears when the same 30 results are
   reshuffled between the two groups at random (2,000 reshuffles, a fixed seed, mulberry32 20261210). The page also
   states, once, that five checks were run on 30 trades, so one wide gap can appear by chance.

## 3. When a check becomes a shadow candidate

A check becomes a candidate only if all of these hold:

1. Both groups hold at least 8 trades.
2. The gap between the two groups' averages is at least 100 bps.
3. The group that would be kept averaged above 0 bps after costs.
4. A gap that wide showed up in under 20% of the 2,000 reshuffles (§2.5). Candidates are public on `/proof`; a gap
   that random splits produce this often is left out of the In shadow lane as noise.

At most 3 candidates per autopsy, widest gap first. A candidate is the parent read with one entry condition added:
"<read>, only <kept group>". It changes nothing about the read itself: same events, same exit, same costs. A
candidate and its parent are one bet: never counted or shown as two.

## 4. How a candidate is counted (forward only)

1. It counts from the next 00:00 UTC after its autopsy is recorded. Nothing before that counts, ever.
2. Its events are the parent read's own scoreboard events on the main coins after that start, each put in the kept or
   removed group by the same check, graded on the frozen contract (1.2× H4 ATR stop, 1.5R target, 168h).
3. Shown for each group: events, average R, and the share of random entries on the same coin and side it beat. Side
   by side, no verdict words.
4. It closes at 60 kept events or 120 days after its start, whichever comes first. Closed = its numbers are frozen
   and shown as final.
5. A closed candidate licenses nothing. Making it a read takes its own signed registration, like every read. It never
   trades, never moves a stage, never changes the parent read, and is never called an edge.

## 5. Where it's shown

`/proof` carries an **In shadow** lane: each candidate's name in plain words, the autopsy it came from, its start
date, its forward counts, and the line "Counted forward only. Not live, not traded, not graded."
Each autopsy is a page under its read.

## 6. Changes

A changed check, threshold, seed or window is a new dated page signed on its own. This text above Results is pinned
by a test once signed.

## Sign-off

Signed by borst in session 2026-12-10: "Once that `< 20%` gate is in, sign the autopsy rules and merge #638 when CI is
green."

## Results

### 2026-12-26 · how §4.3's share is shown

borst, in session: move the In shadow cards to "the same shared clustered-bet module and 30-separate-bet 'Too few' floor" as `/proof`. The
cards now show each group's separate bets (days with a signal) and, from 30 of them, the share of random tries beaten when the
group's signals move in time together (`app/lib/separateBets.mjs`). The share this page signed (each signal redrawn on its own, 300
runs) is still counted on every build and still frozen in the closed record as `beatPct`; it is no longer printed. No check, threshold,
seed, window or closing rule changed.
