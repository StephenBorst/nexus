# Low-turnover carry: the second paper book

Paper only. No capital is on it, `CARRY_LIVE` is off, and it is not a registered read: the scoreboard doesn't measure it.

## What is frozen (record `2026-12-25`)

Two paper books run side by side in `workers/nexus-carry-engine` (`carryBooks.mjs`).

| | `current` | `low-turnover` |
|---|---|---|
| Replace a held coin when | another one ranks better at all | another one's funding is at least **2 bps per 8 hours** better |
| Minimum hold | none | no minimum hold |

Everything else is the same for both: the coins, one long and one short per sector, a $1,000 book, 1.5 bps assumed cost on every
fill, one rebalance a day at **01:00 UTC**, the same market snapshot, and the same first tick.

01:00 was picked because every market's last funding is settled and published by then. It was not picked from any result.

A changed number is a new record: bump `EPOCH`, both start again together, and the old records are kept.

## Why this rule

A 90-day replay of 16 settings (switch at 0 / 0.5 / 1 / 2 bps, hold at least 0 / 3 / 7 / 14 days) was ranked on **funding minus
costs in its first half only**. Price was left out on purpose: replaying one rule with only its timer jitter changed moved price
P&L by far more than all the funding it earned.

- 2 bps with no minimum hold came first at the 1.5 bps cost these books assume. At higher costs a longer hold came first, by cents.
- 2 bps is the edge of the grid, so it is a sensible setting, not a proven best one.
- The replay was one falling market. That is why this is a forward record and not a conclusion.

## What it is judged on

After **60 days**, from the permanent daily rows (`GET /carry/days?book=current` and `?book=low-turnover`):

1. **Funding minus costs** (`pureCarry`), each book, side by side. This is the question.
2. **The same, with the real cost.** Every fill records Orderly's own bid and ask (`spreadBps` = the whole gap; crossing costs half),
   24h volume and open interest. Re-price each fill with half its gap in place of the assumed 1.5 bps.
3. **Price P&L** is printed beside it as hedge drift. It is too noisy at this size to pass or fail anything.

Each fill says how its quote read: `two-sided`, `empty` (Orderly had nobody on one side or both, so the trade could not have happened)
or `unread` (we failed to read it). Count the last two apart; never treat either as free. On 2026-12-25 MNT, a coin both books may
pick, had an empty order book.

What this can't show: whether a resting maker order would have been filled. In a market that doesn't trade, it wouldn't.

Nothing here arms live money, whatever the rows say. That is its own decision and its own PR.
