---
paths:
  - "workers/nexus-lab-api/{okx,okxLiq,okxOi,okxTaker,basisRecorder,globalPositioning,hlFundingHistory,orderlyCrowd,paperBooks,stableHist}.*"
  - "app/lib/{okxOiTime,bookCost}.*"
---

# Hourly recorders (OKX, Hyperliquid, Orderly positions, books)

- **Stablecoin supply (`stable:hist`, `workers/nexus-lab-api/stableHist.mjs`, borst 2026-11-16):** DefiLlama's USD-pegged
  total, one row a day from 2021, read at most every 6h on the hourly cron; a broken or shorter reply is never stored.
  RECORDING ONLY (test-pinned: only index.js reads it); read-only `GET /intel/stablecoin-history`. Cloud sessions can't
  reach stablecoins.llama.fi; check the first live read through that route.
- **OKX basis recorder (`basis:hist:{COIN}`, `workers/nexus-lab-api/basisRecorder.mjs`, borst 2026-12-22):** two all-coin
  calls (`/market/tickers` SPOT + SWAP) retried at :17 / :21 / :25 on the minute cron, then per-coin pairs for what's
  missing; one row per coin per hour bucket, none after h + 28:30 (the brain acts at h + 30). **Never backfill a closed
  hour** (it would move ~25% of funding_basis_split's settled events; read-pipeline.md). Job `basis` is stamped only while
  every coin has ≥ 22 of its last 24 hours; 3h without = an owner alert. `GET /intel/basis-coverage`. `snapshotFlow` (:17)
  records CVD + spot CVD only.
- **OKX open interest (`okxoi:hist:{COIN}`, `workers/nexus-lab-api/okxOi.mjs`, borst 2026-12-22, for candidate C):** hourly
  {t, coin, usd} on OKX's USDT perps for the scoreboard's 19 coins, lab-api at :11, never trimmed (archived all the
  same: `ARCHIVE_KEYS` is every `READ_SERIES`). OKX answers our Worker but refuses many calls in a burst, so each run asks its 60-day history for the
  newest hour MISSING (`missingHours`): refused hours refill themselves. Closed bars only; `t` = the bar's OPEN, known at
  t + 1h: a read stamps there. A stored hour is never rewritten (`changed` counts differences). A row recorded
  > 2h after its bar closed (`OKX_OI_LATE_MS`) is stored `late: true`, for good, judged only for bars closing from `lateSince`
  (the rule's first run; the backfill and older rows carry no mark). Read by ONE
  registered read, oi_coil_break_okx (test-pinned); anything else joins it with `okxOiAsOf` / `okxOiKnownAt` (`app/lib/okxOiTime.mjs`; its
  test fails on a new file that reads the series without them); `GET /intel/okx-oi` = rows / missing / error + `arrivals` {inTime, late, stillMissing} per coin, `/intel/okx-oi/:coin` = the rows. Our `oi:hist`
  stays Orderly's: the existing OI reads never move to this series; a read on it is a new registration.
- **OKX taker flow (`okxtaker:*`, `workers/nexus-lab-api/okxTaker.mjs`, borst 2027-01-01):** RECORDING ONLY (test-pinned: no strategy, bot, grader, archive job or
  screen names it; a strategy on it is a new registration). OKX's own hourly buy / sell taker volume in coins, `okxtaker:perp:{COIN}:{2027Q1}` (the USDT perp) and
  `okxtaker:spot:…` (EVERY OKX spot pair of the coin added up, 2 to 21% more than the USDT pair alone), 19 coins, never trimmed. `t` = the bar's open, known at t + 1h; `late` as
  okxOi.mjs. lab-api at :28, newest missing hour first, so refused hours and the first backfill (60 days perp, 30 spot, all OKX keeps) fill themselves. **Never run it
  earlier:** OKX's spot answers moved for 11 minutes after an hour closed (up to 45% on a side), so an hour is taken 25 minutes after it closes; a side at 0 is an unfinished answer, never stored. `GET /intel/okx-taker[/:coin]?days=`. A future read uses `readOkxTaker`.
  **Why:** `cvd:hist` / `spotcvd:hist` are the last 100 trades once an hour and agree with this series' direction 51 to 52% of the time. They stay as they are: the
  strategies on them keep their records, and moving one to this series is a new strategy.
- **OKX liquidations, whole (`okxliq:*`, `workers/nexus-lab-api/okxLiq.mjs`, borst 2027-01-01):** RECORDING ONLY (test-pinned: no strategy, bot, grader, archive job or screen names it; a strategy on it is a
  new registration). Forced closes on the 19 coins' USDT perps by the hour: coins, dollars and orders, longs and shorts apart, `okxliq:{COIN}:{2027Q1}`, never trimmed, no backfill. `t` = the hour's open, known at t + 1h; `late` as okxOi.mjs.
  lab-api at :31; :36 and :42 only finish what is owed.
  - **OKX's page of 100 is not the newest 100:** it shows only one or two orders per hidden bucket, so one trader's cascade mostly vanishes. Plain paging saw 60% of the dollars in BTC's busiest hour. The recorder asks again from just under
    each order, about one call an order. Never turn it back into pages.
  - Capped: 600 calls and 90 s a run, 10 calls a second, 3 refusals in a row stop it. An hour too big for one run is stored only once whole; its running total waits in `okxliq:state:v1`.
  - OKX keeps 24 hours and dropped this endpoint from its docs in 2023: job `okxliq` alerts after 6h, and the owner alerts count its missing hours (`liqGaps`, never a value). If it goes, `liq:hist` goes too. `GET /intel/okx-liq[/:coin]?days=`. A future read uses `readOkxLiq`.
  - `liq:hist` (newest 100 once an hour, `liquidation_flush_absorb` trades on it) stays exactly as it is.
- **Global positioning (`gpos:*`, `workers/nexus-lab-api/globalPositioning.mjs`, borst 2026-12-24):** RECORDING ONLY (test-pinned: no
  read, bot, grader or archive names it; a strategy on it is a new registration). Hyperliquid's open interest (coins), mark, hourly
  funding, premium and 24h volume for the 19 recorded coins from ONE call (`metaAndAssetCtxs`), `gpos:hl:{COIN}:{2026Q4}`, never
  trimmed, `t` = when we had the answer. lab-api at :03, with :07 and :37 filling only what is missing. Hyperliquid serves no past open
  interest: a missed hour is gone, never filled in. A failed read stores no row; the last reading is served with `ageMin` + `stale` (> 2h).
  **OKX never stands in for Hyperliquid** (two venues' open interest differ; a splice would read as a flush): its own series sits beside
  it, `okxoi:hist` (okxOi.mjs, not recorded twice) + settled funding for BTC / ETH / SOL (`gpos:okxfund:{COIN}`, ~92 days, heals itself).
  `GET /intel/global-positioning` = each coin's last reading; `/:coin?days=30` (≤ 90) = the series. A future read uses `readHlPositioning`.
  **Its settled funding + premium** (`gpos:hlfund:{COIN}:{2026Q4}`, `hlFundingHistory.mjs`, tested): 90 days back for the 19 coins, then kept
  current. A trickle: :14 / :32 / :56, ≤ 5 pages (500 rows each) a run, one at a time 2.5 s apart (225 of the 1,200 weight a minute), so one coin a
  run, all in ~6½ h; then each coin once a day. A failed page ends the run, never a burst of retries. Its own lease. `readHlFunding` for a future read.
- **Who holds Orderly's open interest (`orpos:*`, `workers/nexus-lab-api/orderlyCrowd.mjs`, borst 2026-12-25):** RECORDING ONLY (test-pinned like gpos). Two
  series an hour for the 19 coins, quarter chunks, never trimmed: `orpos:pos` = every open position (dollars and wallets per side, the share held by the
  biggest wallet and the biggest three; one wallet = its address across all builders; no address stored) and `orpos:tr` = Orderly's open interest without its
  market makers, in coins. lab-api at :02; :09 and :39 only fill what is missing. No past is served: a missed hour is gone. A partial position list = no row.
  Positions = ONE Public Info call (its own request pool; 2.5 to 15 s; api-evm then api.orderly.org, which sometimes 403s our Workers). Job `orpos` is stamped only when
  both series are in; 3h without = an owner alert. `GET /intel/orderly-positioning[/:coin]?days=`. A future read uses `readOrderlyCrowd`.
- **Slippage beside the paper record** (borst 2026-12-25; rules `app/lib/bookCost.mjs`, jobs `workers/nexus-lab-api/paperBooks.mjs`, tested): /proof's "After slippage" column = the
  same closed trades again, less what each leg would have lost walking Orderly's real book at $100 of risk. **A second number, never in the record:** no row, total, win rate,
  expectancy or luck line changes (test-pinned). Only trades opened since `pbook:state:v1`'s `since`; an older trade is never given a later book. lab-api keeps every book once a minute
  (`pbook:snap:{minute}`, 9 days, one public socket) and at :46 works out each closed trade ONCE from the book of each leg's own minute (nearest within 3), into `pbook:fills:{2026Q4}`.
  No book = the trade is left out and counted, never a free fill. Job `pbooks`, alert after 60 min. `GET /signals/book-costs[/:strategy]` = the raw costs. Each strategy's fill is priced
  on its own: several taking one coin in the same minute would cost more together.
