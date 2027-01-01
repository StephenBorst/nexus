---
paths:
  - "app/pages/proof/**"
  - "app/lib/proof*.mjs"
  - "app/components/{OpenBoard,OpenBoardDetail,ReadBlock,MarketStory,FamilyRadar}.tsx"
  - "workers/nexus-lab-api/{routes-story,weeklyScorecard,autopsyJob,shadowCount}.*"
  - "app/lib/{autopsy,engineFamilies,engineOverview,luckLine,marketStory,openBoard,openBoardView,openObservatory,paperJudge,readTable,separateBets,signedPages,weeklyScorecard,shadowLane,storyWords}.*"
  - "tools/pipeline/records.*"
  - "tools/review/engineReview.*"
---

# /proof, the open board and the market story

Named below but no longer in the code (history only): `FamilyRadar.tsx`, `First30.tsx`.

Page: `docs/research/open-testing-2026-12-23.md` (supersedes badge-bar-v2, pipeline-bars-freeze, the stage rules).
- **Retired for good, don't rebuild under another name:** stages (REGISTERED → PAPER), `failing` labels, promotion locks, the
  30-trade judge + verdicts, the badge bar / CLEARED, the daily stage watcher, new autopsies. Where a line below names one of
  these, or a file of theirs (`pipelineWatch`, `promotionLock(s)`, `badgeBar`, `paperVerdicts`, `pipelineHistory`, worker `paperJudge` /
  `badgeReplays`, Graveyard, Timeline, LeadCards, HowWeGrade, VerdictShare, SignalBoard), it is history: the code is gone.
- **Instead:** every strategy runs on paper in public and shows its whole record (trades, win rate beside the rate it needed, net,
  drawdown, days, % of random entries beaten). /proof = header → `ReadTable` → Runs (folded) → In shadow → reference folds → calls (rows from `/signals/story`'s `board`,
  `readTable.mjs`; the page works nothing out).
- **/proof's cards** (borst 2026-12-24, `heroStats` in `readTable.mjs`, tested): win rate (over the rate it needed) · expectancy in R (over the
  realized R:R, average win ÷ average loss) · net (over drawdown), then Copy, nothing else (borst 2027-01-01): trades · running, vs random and after slippage are in the opened
  row. One exception (`cardSortLine`): a reader who sorts the cards by Trades or Vs random sees that one stat as a quiet line. All after fees + funding, from the
  served board row; a one-sided record prints no R:R. "Win rate" sorts by the printed rate. /proof has one intro (its header); the table's own
  title shows only in the Lab's tab (`titled`).
- **Vs random counts separate bets** (borst 2026-12-26, `app/lib/separateBets.mjs`, tested): signals that fired together stay together. A strategy's whole set of
  signals is moved to every other time in the days it traded, same coins and sides; the number = the share of those tries it beat. One UTC day = one separate bet, however many
  coins; the count prints beside every percentage, and under `MIN_SEPARATE_BETS` 30 there is no percentage at all ("Too few"). Main-card new-data line only: `numbers.bets` {days, pct}.
  /proof's column, card line, note and the row's detail (`readBlock.recordLine`) all read `vsRandom()`, and so does EVERY other place that compares with random (borst 2026-12-26):
  the bell / Wire / Telegram row, the fade + lens line (`fadeGrade.mjs`, tier said in plain words), Ask Nexus (`vs_random` = the finished sentence), the weekly card, the In shadow cards and
  the wider-stop section. Longs and shorts apart = `bets.bySide` (`separateBetsBySide`). The older every-signal share is still served and stored where a signed page asks for it
  (`beatsRandomPct`, `random.*`, `beatPct`) and no screen file may read it (test-pinned). A week stored before `WEEKLY_V` 3 keeps its file; its old share isn't printed and the card says so.
- **The luck line** (borst 2026-12-25, `app/lib/luckLine.mjs`, tested; method `docs/research/luck-line.md`): one sentence over /proof's table: what the best of our
  strategies would show if all of them only broke even, beside what our best shows, and how often luck does that well. Worked out exactly (no simulation) from each
  strategy's own trade count, average win and average loss inside `/signals/story` (`luck`); never a typed number, never in the browser. It gates nothing.
- **Frozen history** (`signedPages.test.mjs`): `pipeline-stages.json` (a new read is NOT added), the signed pages. KV `pjudge:*` is
  dormant, nothing reads it. `app/lib/paperJudge.mjs` is only the table of signed judgment pages `records.mjs` needs.
- The daily job is records-only (`docs/routines/pipeline-watch.md`: `records.mjs` + broken-plumbing alerts). The study judges
  (stress, trend, calendar) still serve on `/proof/studies`; nothing records their verdicts into git by itself.
- Unchanged: `registeredAt`, fingerprints, prereg pages, the trade ledger, parity, tape checks, every live-money guard.
- **Open Observatory** (borst 2026-12-22, `docs/research/open-observatory.md`, pinned to the code by
  `app/lib/openObservatory.test.mjs`): paper is wide open. Every read runs, nothing is stopped for losing, and starting a bot
  needs no signed registration, judgment page, promotion or overlap test (overlap = a family label). Still required of each
  bot: frozen rule + fingerprint + start time, no lookahead, real fees + funding, tape-checked fills, the whole record,
  break-even beside every win rate, a coin flip on the board. **One gate, unchanged: real orders, paid data and claims** (stage
  bars, badge bar, locks and CLEARED feed only that). Each bot's first 30 trades are still computed once, as data; the four
  recorded FAILs stay public. A new bot = its line in that page's table + `HOUSE_RUNS_OPEN` (paperJudge.mjs) + its house id.
  Where an older line here asks for a signed page before a PAPER run, this one wins.
- **The open board** (open observatory step 3, borst 2026-12-22; wins over every older line here about /proof's read table, lead
  cards, stage pills, the Hero Table's stage column and the boot layer's coins). Rows `app/lib/openBoard.mjs`, words + sorting
  `app/lib/openBoardView.mjs`, UI `app/components/OpenBoard.tsx` + lazy `OpenBoardDetail.tsx`; served as `board` on `/signals/story`.
  One row per engine: this week / 30 days / all time in dollars ($100 risked a trade, after fees + funding), "42% won · needed
  40%" (never one without the other), trades, what it holds. Rows add up to the families and the story (test-pinned).
  **No stage, lock, LEAD / TESTING word on a row or header**; the money gate (`ReadBlock`, unchanged) sits folded under "What
  real money would take". The recorded first 30s stay as plain data (`First30.tsx`), fails included. Order on /proof: story →
  families → board → first 30 → Research notes (folded). On /lab: status bar → `FamilyStrip` → `RunsBoard` (By engine; By coin =
  the Hero Table, `style` in place of stage) beside the Wire. An agreement card opens `/perp/PERP_X_USDC` and never picks a side.
- **Market story + engine families** (open observatory step 2, 2026-12-22; rules `app/lib/marketStory.mjs`, families
  `app/lib/engineFamilies.mjs`, tested `marketStory.test.mjs` + `routes-story.test.mjs`): `GET /signals/story`
  (`routes-story.mjs`, cache `signals:story:v1`, served stale-while-revalidate at 3 min) reads every bot's whole record
  (`withFullRecord`) and serves finished strings: longs and shorts, 7d beside 30d, in dollars, **a TOTAL across all bots with $100 risked per trade** (words `app/lib/storyWords.mjs`; never
  "per $100", which reads as an average) = 100 × (move −
  fees − recorded funding) ÷ the trade's own stop, summed over every bot's closed trades; BTC 4h from the stored regime.
  Break-even = average loss ÷ (average win + average loss) on the same trades, always beside the win rate. A trade whose
  stop or funding can't be read is left out and counted; an unread bot is named; > 2 unread = served, never stored.
  On /proof: the headline (`FeaturedLead`, the computed claim one line under it) + `FamilyRadar.tsx` (six families, one
  row each); on /lab: the status bar; both boot layers draw it. It REPLACED the stage counts line, the four header tiles and "Closest
  to 30-trade verdict" (the read table's Status pills carry the counts; the Wire still serves `pipeline`). Aggregate
  dollars are allowed here (borst 2026-12-22); one run's own page still prints no running dollar P&L.
  **Families don't overlap:** a new read's PR adds it to exactly one (test-pinned; a seventh family also moves `RADAR_ROWS`).
  **Agreement** (`independentFamilies`): 2+ distinct families open on one coin and side, never two reads that are an
  `OVERLAP_PAIRS` pair. A fact, never a signal; its own paper bot = step 3. Heights are held in labReserve.mjs.
- **Weekly engine review** (borst 2026-11-16, `tools/review/engineReview.mjs`, tested): reads the public API only and writes
  one page (the tide, each registered read's sides vs a random entry on that side, paper wallets, engine callers); every
  sentence follows a stated rule (`sideWords`), plus an optional plain-text "This week" note. The scheduled task "Weekly
  engine review" (Mondays 10:37 Denver) runs it, writes the note and republishes borst's private review page in place.
- **Weekly scorecard on /proof** (borst 2026-11-16, signed section in pipeline-if-then.md; rules `app/lib/weeklyScorecard.mjs`,
  job + route `workers/nexus-lab-api/weeklyScorecard.mjs`, panel `WeeklyScorecard.tsx` under the board): hourly at :29 the
  worker builds the last complete week (Mon 00:00 UTC →) once from what it stores, under NexusLock `proofWeekly`, into
  LAB_STORE `proof:weekly:{week}` + `proof:weekly:index` (sha256 each); never rewritten. `GET /proof/weekly` (index +
  latest), `GET /proof/weekly/:week` = the stored bytes (`X-Content-SHA256`). New-data per-side vs random per registered
  read, stage moves, paper as COUNTS only, calls people/engines apart with MAE/MFE medians (calls only); no regime split
  until the trend-gate judge. No scheduled task or key writes it.
- **Engine overview on /proof** (borst 2026-11-17, signed section in pipeline-if-then.md "Engine overview"; rules
  `app/lib/engineOverview.mjs`, panel `EngineOverview.tsx` above the board): live from the scoreboard /proof already loads
  + the public paper routes. The market (random long/short R, BTC 30-day return, regime day counts), a side-by-side chart
  per side (each read's new-data mean R vs a random entry, % of replays beaten; main coins or the holdout, tap a row for
  its line), the read-by-read table (cards on a phone; one sentence per read by `sideWords`), paper wallets as cards
  (n of 30, each trade's outcome, tape line; no R sums, no dollars). The weekly review imports the same `sideWords`.
- **Autopsy + shadow candidates** (borst 2026-12-10, `docs/research/autopsy-rules.md`, SIGNED in session 2026-12-10, pinned
  above Results by `app/lib/autopsy.test.mjs`; engine
  `app/lib/autopsy.mjs`, job + routes `workers/nexus-lab-api/autopsyJob.mjs`): after a recorded PASS / FAIL, five fixed
  checks on the 30 judged trades (BTC 4h trend, side, BTC vol half, funding side, US hours), template words + a reshuffle
  line; a check clearing 8 a group / 100 bps gap / kept group > 0 / reshuffles reach that gap < 20% of the time becomes a
  shadow candidate counted FORWARD only. Job at
  :51 writes `autopsy:{read}` once + `shadow:candidates:v1` (only grows); strict reads, a failed read retried 6h then
  named unread. `AUTOPSY_SIGNATURE` "signed" (a "pending" page = nothing written, test-pinned). Public `GET /autopsy/:read`,
  `GET /shadow/candidates`. A candidate never trades, never moves a stage; a read from it needs its own registration.
  **Forward counter** (A3, 2026-12-10, `workers/nexus-lab-api/shadowCount.mjs`, tested): the scoreboard build serves
  `shadow` (cache `axisbt:v35`): each candidate from its `startsAt` on the parent's main-coin events (`eventsWithR`, frozen
  contract), kept vs removed by the SAME check (`AUTOPSY_SPLITS`, context `autopsyJob.contextAt`, one copy), per group
  events / average R / % of the scorecard's own random runs beaten (pools via `runScorecard` `onPools`, no second
  grading pass), no verdict words. Closes at the 60th kept event or start + 120 days; once every event in the window
  finished its 168h it is frozen ONCE in LAB_STORE `shadow:final:{id}` (NexusLock `shadowFinal`) and served from there.
  An unread list = `error`, an unread frozen record = that candidate `final_unread` (never recounted); never fails the board.
  **On /proof + the autopsy page** (A4, 2026-12-10, rules `app/lib/shadowLane.mjs`, tested `shadowLane.test.mjs`): the
  "In shadow" lane (`ShadowLane.tsx`, under the read table, `#in-shadow`) = one card per candidate from the scoreboard's
  `shadow` block: plain name, "Found in the autopsy of <read>" → its autopsy, start date, kept vs left out side by side
  (events · average R · beat random runs, "too few" under 5), `SHADOW_LINE` word for word; loading / unread / empty each
  say so. `/proof/paper/:axis/autopsy` (`Autopsy.tsx`) renders `GET /autopsy/:read` as cards (how they ended, the money,
  the path, the five checks, what moved to shadow); 404 = "No autopsy yet", 503 = unread. The paper run's verdict block
  links it on PASS / FAIL. Components format nothing (no Math / toFixed, test-pinned); no snake_case or verdict word.
- **The read block** (`app/lib/readBlock.mjs`, `app/components/ReadBlock.tsx`, hook `useReadBlock`, tested): one block for a strategy on /proof’s row, its
  `/proof/paper` page and the Agent tab: running or stopped, live or paper only, its record since registration (`recordLine`), your own run beside it. No stages, no bars.
- **Callers, agents and desks carry no composite score on screen:** `callerScore` / `agentScore` only order rows, and `ORDER_LINES` (proofCopy.mjs) says the order in words.
  The carry sleeve is paper and claims nothing. Pinned by `proofHonesty.test.mjs`.
