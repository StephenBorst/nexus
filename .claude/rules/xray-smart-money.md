---
paths:
  - "app/pages/analyze/**"
  - "app/pages/lab/SmartMoneyView.tsx"
  - "app/lib/{xray,hl,smart}*.mjs"
  - "workers/nexus-lab-api/{smart,xray}*.mjs"
  - "workers/nexus-lab-api/routes-{smart,hltape}*.mjs"
  - "app/lib/chartThin.*"
---

# Wallet X-Ray and Smart Money

- **Counted in closed positions** (borst 2026-12-26, `app/lib/hlPositions.mjs`, tested): one coin from flat back to flat (or flipped) = 1,
  however many pieces it closed in. It used to count every closing fill (one wallet: 4,762 "trades" = 7 positions). The page, compare,
  share card and Ask Nexus read one `xraySummary`. Each fill's own size before it (`startPosition`, the tape's 10th value) decides, never the
  order of fills in a millisecond; older rows get it from one re-read on a view. A close with no known size is left out and counted
  (`countNote`), never guessed. Money booked on a position still open is said apart and can only lock a copy. Spot fills don't count. Say
  "closed positions", never "trades" (`unit="position"` on the shared analytics; the Lab keeps "trades").
- **"Is it luck?"** (borst 2026-12-26, `app/lib/xrayLuck.mjs`, tested; `LuckCard.tsx` only draws it): one trading week = one bet. A week's result = the change in
  Hyperliquid's own `perpAllTime.pnlHistory` (open trades, fees, funding in; deposits and withdrawals out), never the change in account value. Points come a week or two apart: a
  result is ONE point to the next 6.5+ days on, so a two-week one counts once. Floor `LUCK_MIN_WEEKS` 30 results, + `LUCK_MIN_OPEN_DAYS` 30 separate days opened on when the whole
  tape is visible (cut short or unread = not asked, said). Coin flips of the same sizes (fixed seed), again with Bitcoin's move taken out, the WEAKER shown; ≤ 1 in 100 = "Hard to call
  luck". The unfinished week is in the money, not in the count. Bitcoin's prices unread = "Couldn't check", never a pass. Orderly has no weekly history = "Too few weeks to tell".
  It feeds nothing: the copy lock, the windows, the share card and Ask Nexus don't read it.
- Windows 24H/7D/30D/ALL with minimums 5/10/20/20 closed positions (else ACCRUING). Every COPY goes through `edgeGate` (30D net > 0 and
  PF > 1, or a ≥20-day watched record; any negative graded evidence vetoes). Never estimate Orderly leverage/liq.
  **A partial 30D is not a 30-day record** (2026-11-21): when the HL tape reaches back < 30 days (`hl30CoveredDays`,
  passed by the page, the compare and `xraySummary`), a positive 30D isn't evidence (a 17k-trade bot cleared the gate on
  5 days); a negative one still vetoes.
- **The page (borst 2026-11-21):** the box takes a 0x address or an ENS name (`app/lib/xrayInput.mjs parseWalletInput`;
  resolved on mainnet in the browser, `app/pages/analyze/ens.ts`, viem loaded on demand, public RPCs); the page always
  grades the RESOLVED address and prints "name → 0x…"; links carry `?address=` (+ `name=`); `?name=` alone resolves
  first (⌘K "vitalik.eth" → X-Ray). Empty page (`XrayExtras.tsx XrayHome`): recent X-rays on this device
  (`nx_xray_recent_v1`, ≤ 8), starred wallets, the Smart Money board via `sortWallets`, what an X-Ray reads. Compare
  (`?vs=`, `XrayCompare`, rules `app/lib/xrayCompare.mjs`): the same windows, watched record, lifetime (context only),
  open count and copy gate side by side; no winner, unread never 0. Each run has an id: a slower earlier read never
  writes over a later wallet; back/forward follow the URL; a malformed `?address=` says so.
- **Big records** (`app/lib/chartThin.mjs`): PnlChart thins to ≤ 800 points (each stretch's low + high kept), PnlBars
  sums consecutive trades into ≤ 400 bars labelled by trade range; min/max via `extent`, never a spread. 17k bars froze
  the tab. Grades and totals still use every trade.
- Hyperliquid: read every perp dex (`perpDexs`), and HL serves only the latest 10k fills, so we collect forward
  (`GET /xray/hltape`, `hlTape.mjs`; gaps disclosed via `completeFrom`). Share card + copilot use the same grade.
- **Smart Money, visual-first** (borst 2026-11-21, rules `app/lib/smartLayout.mjs`, tested): a strip (wallets by venue,
  one mark per wallet coloured by STAGE in ink, `STRIP_LINE`) → THE WALLETS sorted by stage, then graded days watched
  (`sortWallets`), never by the score alone → shovel line → "where tracked traders agree" (one line) → feed → "More"
  (TIER CHANGES + a link to the Crowd fee board). The Consistency Score (`xrayTrack`) is never shown alone: a dot on a 0–100 rail with the 40 / 65 bars as
  ticks + the facts it's made of (`recordFacts`) + `SCORE_LINE` ("not a graded edge"). Building records fold behind a
  tap only while some wallet is scored (`walletLists`; none scored = the building list is the board + `NONE_SCORED_LINE`).
  **The ⚡ copy goes through `edgeGate`** like /analyze (it bypassed it before 2026-11-21): the dialog shows Clears /
  Locked + "Open its X-Ray →", the button is disabled and the click gated. The overlays render into `document.body`
  (`createPortal`): the Lab tab's `.nx-fade-in` wrapper keeps a transform, which pinned fixed overlays to the tab.
- **A failed wallet read is never "flat"** (borst 2026-12-22, `workers/nexus-lab-api/smartBoardReads.mjs`, tested): the board
  build (cron + `/smart/board`, one `buildBoard`) reads each source fresh (one retry), else carries its last good reading ≤
  `CARRY_MAX_MS` 3h (`carriedFrom`, LAB_STORE `sm:board:lastgood:v1`, never renewing its own age), else names it in `unread`:
  then NO `sm:consensus` / `sm:hist` row that hour, and the board is cached 60 s. An empty Orderly ranking or an HL reply
  without a position list = a failed read. Only a freshly read ranking feeds the OPEN/CLOSE diff (`sm:ord:events`, the wallet
  alerts). An unreadable `sm:watch` never swaps in the static seed. Rows carry `carried: n` when any wallet was.
- **Tracked Record sweep** (`sweepTrackedXray`, 12h cron; fixed 2026-11-21, `xraySnapshot.test.mjs`): one wallet at a
  time, starts ≥ 1 s apart (the 6-wide batches fired 48 indexer reads at once; live records had 3 snapshots in 44 days);
  a PARTIAL read (any broker unread) is never stored (it understated realized and booked the gap as P&L), retried once
  after 2 s; the log line counts `partial`.
  **Its heartbeat** (borst 2026-12-22, `workers/nexus-lab-api/xraySweepHealth.mjs`, tested): job `xraysweep` is stamped only
  when at most half the wallets failed on each venue (late past 26h = an owner alert); 5 wallets in a row with every venue
  unread = the sweep stops. `xray:sweep:last` keeps the counts + each wallet failing in a row; 4 in a row = named in the
  digest's "Needs you". An unread wallet never reads as "no markets".
- **Market makers don't vote** (borst 2027-01-01, rules `app/lib/smartMakers.mjs`, records `workers/nexus-lab-api/smartMakers.mjs`, tested): a tracked wallet in `MAKER_MIN_MARKETS` 15+ markets at once stays on the
  board, tagged, and isn't counted where a screen, alert, card, Ask Nexus or a new call's `publishLens` says where the top wallets lean. Orderly counts come from the hourly full position list (`onPositions`,
  orderlyCrowd.mjs; the ranking shows only a wallet's top few). **Two lists, never mixed (test-pinned):** `sm:consensus` + `sm:hist:{COIN}` still count EVERY wallet, for the strategies, their grades and the agents' own
  filter; `sm:consensus:counted:v1` is the screens' and is what `GET /smart/consensus` serves. Makers unread (> 24h) = 503 / "unread", never the unfiltered count. A changed rule = a new `MAKER_RULE`, or every alert fires.
- **Flat is not negative, days are not dollars** (borst 2026-12-22): a scored record at $0 is stage `FLAT` (same sort
  rank as net negative). The facts line names green · red · flat graded days, and `gapNet` (realized booked between
  reads too far apart to grade) on its own: a wallet once read "0 of 9 days green" beside +$469K. /proof's header tiles
  were `statusTiles` until 2026-12-22 (Cleared · Leads · Still testing · Judged FAIL, never overlapping; locks are a note; unread = "—").
- **A tier needs watched profit** (borst 2026-12-22): `xrayTrack` gives a tier only when `netRealized` > 0 AND
  `netWatched` (the graded windows' sum) > 0; money booked between reads too far apart to grade counts toward neither.
  No dollar minimum. The watched path of `edgeGate` needs both too; the 30-day fill record stays its own unlock. Positive
  total with nothing net on watched days = stage `GAPS` ("No tier: gains between reads"). The card shows Watched days ·
  Between reads · Since first read (`moneyRows`). Stored tiers carry the rule stamp `w1:`: an older one that doesn't rise
  is re-seeded with no event. A future tier-rule change bumps the stamp.
- **Hyperliquid watched record** (borst 2026-11-21, rules `app/lib/hlRecord.mjs`, tests `hlRecord.test.mjs` +
  `xraySnapshot.test.mjs`): the same sweep syncs each board HL wallet's fill tape (+ any watched wallet we hold a tape
  for; ≤ 30, ≥ 6 s apart) and stores `xray:hlhist:{addr}`: realized = closed P&L net of fees on the tape since the
  record's FIRST row (its `anchor`; fills before it never count, forward only). Never stored: no tape, a tape not synced
  in the last 5 min, or one complete only from after the anchor (`refused`). Graded by the same `xrayTrack`.
  `/smart/xray/tracked` and `/smart/xray/history` use the Orderly record once it has 2 rows, else the HL one (`venue`);
  tier events keep one tier per record (`xray:tier:hl:{addr}`).
