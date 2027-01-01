---
paths:
  - "app/pages/lab/{TheWire,NewsWire,MacroBoard,RegimeLine}.tsx"
  - "app/lib/{wire,news,macro,eventsCalendar,officialCalendar,regimeLine,volumeSurge}*.mjs"
  - "workers/nexus-lab-api/{macro,regime,surge}*.mjs"
  - "workers/nexus-lab-api/routes-{wire,news,events}*.mjs"
  - "app/lib/surgeWire.*"
  - "workers/nexus-lab-api/swrCache.*"
---

# The Wire, news, calendar, macro prints, regime

Named below but no longer in the code (history only): `EventsCalendar.tsx`, `LabPipelineBar.tsx`.

- **News wire (borst 2026-11-20, "our news section is buried"; rules `app/lib/newsWire.mjs`, route `GET /intel/news[?coin=]`
  `routes-news.mjs`):** lab-api reads 7 feeds itself (CoinDesk, Cointelegraph, Decrypt, The Block, CNBC, MarketWatch,
  the Fed's press releases; Blockworks, Yahoo + DL News dropped 2026-11-20 after failing live; no third-party relay sees the reader) at most every 5 min, keeps a rolling 48h wire
  in LAB_STORE `intel:news:v1` (a feed that fails keeps its stories until they age out and is named in `unread`, its
  source row carries `err`, e.g. "http 403"), one story once (id or title), ≤15 a feed. Each story is tagged with the coins it names
  (`newsCoins`: tickers in capitals as their own word, names any case; index + commodity perps SPX500 / NAS100 / XAU / CL by
  name only ("digital gold" never counts); ambiguous tickers like LINK/NEAR/OP/DOT/HYPE only
  with "$" or by name). Re-stamped clusters (4+ at one second) and future times = undated (sink below). Only http(s)
  links are served. `NewsWire.tsx` = the "All headlines" board (opened from the Wire)
  and Market Intel's NEWS tab; a coin tag opens the drawer. Headlines, never a direction or a tally. Cloud sessions
  can't reach the feeds: check `unread` on the live route after a change.
  A feed that refuses us (429 / 403) is asked again after 1h, 2h, then every 6h (`NEWS_REFUSED_WAIT_MS`), never every 5 min.
- **The Wire (borst 2026-11-20, terminal step 2; rules `app/lib/wire.mjs`, route `GET /intel/wire` `routes-wire.mjs`, 60 s
  cache `intel:wire:v1`):** FIRST on Lab home (`TheWire.tsx`): what changed in the last day, from every board, on one
  clock. In-process reads: the news wire, the bell (`/intel/bell`), EVERY registered read's paper run (house runs
  included, `readRows`), tracked wallets' moves ≥ $10k (`/smart/events`), graded calls (`/calls/pulse`, people and engines
  named apart) + "Coming up" from `/intel/calendar` (next 12h). Standing conditions (funding past its line, the trend row)
  are dated when FIRST seen (`intel:wire:seen:v1`), so they don't sit on top forever. Each row keeps its own source and
  grade line (headline / call / wallet lines say what they are not); filter chips; no tally, no direction. A board
  that fails is named in `unread`.
  **Served stale-while-revalidate** (2026-11-21, `workers/nexus-lab-api/swrCache.mjs` `swrServe`, also the bell and the
  table): a copy < 60 s is served as is; an older one at once, refreshed after the response (`ctx.waitUntil`, one at a
  time via `…:refreshing`); kept 1h; a request builds only with nothing stored; the table never stores an empty build.
  **Drawn at once on the device** (`app/lib/lastCopy.mjs`, `nx_wire_last_v1` / `nx_table_last_v1`): the last board read,
  ≤ 6h old, drawn on mount with its own `builtAt` age, replaced by the live read; a failed refresh says "Couldn’t
  refresh: this is the copy from N ago".
  **Your calls on the Wire** (borst 2026-11-21, `myCallRows` / `withMine`): with a wallet connected, TheWire.tsx reads
  its own `GET /theses/status/:wallet` in the browser (the shared route never carries a wallet, test-pinned) and merges
  "Your call" rows (kind MINE): a resting entry that traded later (a fill at the post isn't news, as `fillEvents`),
  TP1 on a split, the grade (WIN/LOSS in R, TIME/TRAIL/BE named), each at the grader's own stamp, last 24h. The public
  row for your own graded call is dropped; a "Mine" chip shows only with a wallet; unread = "your calls" in `unread`.
  Also +0.5R reached (`halfRAt`) and orders that expired unfilled ("not a win, not a loss"): the status reply carries
  `halfRAt` on each row and an `expired` list (callStatus.mjs / routes-callstatus.mjs, 2026-11-21). **New since your last
  look** (`wireSeenSplit`, key `nx_wire_seen_v1`): the time this device last opened the Wire, read once on mount and moved
  to now after the Wire loads; "N new since your last look" + a SEEN BEFORE rule; first visit = no split.
  **Ask Nexus reads the Wire** (`get_wire`, `wireForCopilot` in copilotLab.mjs): the same rows via `withMine`, filters
  + a coin, each row's source and grade line, the next 12h, `unread`; it READS the Wire's baseline, never sets it (test-pinned).
  **The Wire is the Lab's home** (borst 2026-11-29, "simplify /proof and make the Lab Wire the home"; display only, rules
  `app/lib/wirePipeline.mjs`, tested): (1) `LabPipelineBar.tsx` tops Lab home with the line /proof prints ("0 cleared ·
  2 leads · 15 still testing"), served as `pipeline` on `/intel/wire` (v2, cache `intel:wire:v2`) through /proof's own
  `boardGroups` + `statusCounts` + `statusLine`, the recorded paper verdicts (`slimJudgment` / `judgmentAxes`, ONE copy,
  usePaperJudgments imports them) and `PROMOTION_LOCKS`; unread says so; on a phone the whole bar is the link. (2) The
  Wire opens on "Reads, paper & calls" (`WIRE_DEFAULT_FILTER`, READ + CALL + MINE); All / News / Wallets stay one tap
  away; the choice is kept on the device (`nx_wire_filter_v1`). (3) The Wire's open-paper-runs card (`runs`,
  `paperPeeks` / `peekLine`) is GONE (borst 2026-12-10, cache `intel:wire:v7`; v8 since 2026-12-11 adds the SURGE rows): open runs live only on the Hero Table;
  the Wire keeps its quiet-state last paper events (`paperRecent`). (4) The market tape sits under the Lab header, 24 px, dismissible (×,
  `nx_lab_tape_hidden_v1`, "Show the market tape" in the footer brings it back). No stage, grade or rule moves.
  **One system** (borst 2026-12-04, the Wire design pass; layout + type only, tokens exported from TheWire.tsx and worn by
  LabPipelineBar): one 12px inset (`WIRE_INSET`) down the bar and the section, one 44px time gutter (`WIRE_GUTTER`, mono
  12), one card (`wireCard`, `CardHead` = label + count, `CardFoot` = its actions: the paper label and "See the full
  record →" don't fit one line at 360 px or in the 300 px column), sizes 17 lead (the summary) / 15 row title / 13 / 12 /
  10 only, the same rows on every screen (detail on a phone too; source · grade last), one `Marker` for "N new since…"
  and ALREADY SEEN, a skeleton in the final shapes, 44px chips + actions. No word, number, link or filter moved.
  **Fit + agreement** (borst 2026-12-04): the summary counts the CURRENT FILTER's rows (`wireSummary(rows, …)`, same
  since-last-look basis as the "N new · last look 6h ago" marker), so the lead always matches the stream. Text renders
  through `Fit` (`fitUnits`, wire.mjs: a number stays with its label and short unit, "·" with what it follows, pieces
  ≤ 26 chars) + `text-wrap: pretty`: no value alone on a line. NEWS detail = the outlet's summary (`newsDetail`, ≤ 140
  chars at a word); CALL detail = its levels, how it closed, held time (`callDetail`, from fields callPulse.mjs now
  copies onto graded rows: entry / stop / tp1 / exitReason / filledAt = `postFillAt`: the post time ONLY when the
  entry was at the publishMark, the grader's own at-the-post rule; a later fill or no mark = no held line); none known = no detail. The provenance lines
  (CALL_LINE, HEADLINE_LINE) stay. "Show all N" only when rows are hidden (`collapsedCount`).
  **Paper on one coin** (borst 2026-11-29, "move it up"; rules `coinRuns` / `coinView` / `coinStripLine` / `coinHeadline` /
  `coinEntryLine` in wirePipeline.mjs, tested; UI `app/components/CoinPaperRuns.tsx`): the Wire (v3, cache
  `intel:wire:v3`) serves `coins` = per coin, every read holding a paper trade on it now OR that closed one on it in the
  last 24h (`RECENT_CLOSE_MS`), each with ITS LAST TRADE ON THIS COIN (never the read's last trade elsewhere). Token page:
  `CoinPaperStrip` = one line right under the price header ("PAPER · 3 reads trading ARB now · 1 more closed one here in
  the last 24h →"; none = no strip), a tap scrolls to the card (`#coin-paper-runs`, it stays where it is: desktop side
  column, phone outside the Lab fold, the perp-only major card under "Post a call"). The card: those reads, else "No
  active read on X." and nothing more; no `coins` = unread. **The coin panel is the decision surface** (drawer + dock,
  borst 2026-11-29, order test-pinned): price → `CoinPaperStrip quiet` (the quiet line shows here) → ONE action row
  Trade · Post a call · ☆ Watch (`postCallLabel`, coinCrowd.mjs: "Post the first call" only when `/theses/symbol/:coin`
  READ 0 open calls) → the side picker (ink) → the paper card (`hideQuiet`, own id) → the lenses → callers → news →
  alerts → "Ask Nexus about X →". Strip + actions sit outside the scroll; no bottom bar. **Trade page + paper history** (borst 2026-11-30, one display PR): `TradePaperStrip` (CoinPaperRuns.tsx; **2026-12-06 `TradePaperSegment`, folded INTO the LAB bar as its last segment via `LabPulseChip paper=`, one bar on Trade, test-pinned**; on a phone that bar is ONE fixed 26 px line since 2026-12-22, never wrapping: the record scrolls sideways, PAPER is its count, `coinStripShort`) = the strip's
  line on the Trade page right under the market read line (`MarketStripBar`, pages/perp/ProView.tsx), only when a read
  holds or just closed a paper trade on the coin; a tap opens the coin panel. In the panel, under the card,
  `CoinPaperHistory` = "Paper history on SOL · 20 closed trades across 9 reads", folded: every read's closed paper trades
  on the coin, newest `COIN_HISTORY_MAX` 12, each with its own R, never summed (`coinHistory` / `coinHistoryTitle` /
  `historyRowLine` in wirePipeline.mjs, served as `coinHistory` on the Wire v4, cache `intel:wire:v4`; unread = null).
  **"PAPER OPEN" chips: REMOVED** (borst 2026-12-06, Lab synthesis pass): open paper runs have ONE home, the Hero Table. **Quiet state** (`paperRecent`, `lastPaperEvents` / `paperEventLine`): under
  "Nothing new since your last look" (or an empty filter) the Wire shows LAST PAPER EVENTS, the newest 3 paper opens /
  closes across every read, any age. Counts and one trade's R each; no side tally, no sum, no grade.
- **Events calendar (2026-11-15, rules `app/lib/eventsCalendar.mjs`, route `GET /intel/calendar` `routes-events.mjs`; NOT
  `/intel/events`, the older Polymarket corner):**
  US macro releases (ForexFactory's public weekly JSON, this + next week, USD High/Medium; read at most hourly
  `intel:events:macro:v1`; it answers 429 to busy Cloudflare egress, so a refusal backs off an hour
  (`intel:events:macro:fail:v1`) and a 7-day last-good copy serves with `macroStale` + `macroAt`; `macroError` names the cause) + the Catalysts board's dated Polymarket markets
  (≤45 days, "market closes then", odds, coins). A failed source = `unread`, never an empty week. Lab home lens
  "Calendar" (`EventsCalendar.tsx`), 24h times in the viewer's zone. Scheduled facts, no direction. Nothing typed by hand.
  **Official sources first** (borst 2026-12-04, rules `app/lib/officialCalendar.mjs`, tested): FRED `releases/dates` =
  the DATES of our releases (`OFFICIAL_RELEASES`: id + the release_name it must carry, else skipped; time = the
  publisher's standing ET time, DST by rule); BLS v2 (key in the body, shares `macro:bls:day:*`) / BEA (T10101 GDP,
  T20804 core PCE) / FRED DFEDTARU (on FF's "Federal Funds Rate" row) = the official "previous". FOMC DATES never come
  from FRED (its "FOMC Press Release" is dated EVERY day: live 2026-12-04 put an FOMC on every day): they come from the
  Fed's own calendar page (borst 2026-12-04, keyless, `fomcMeetingDates` / `fomcRows`, source `fed`, cache
  `intel:events:fed:v1`): "Federal Funds Rate" at 14:00 ET on each scheduled meeting's last day (unscheduled / notation
  votes skipped), merged with FF's twin; a page that isn't a schedule (current year missing, 0 or > 10 a year, two < 14
  days apart, cells that don't pair) = unread `fed` and FF's row stays. FF alone never makes the week read: with FRED
  and FF both down it's `macro`. UoM sentiment stays unmapped (FRED lags it a month). A release dated
  more often than `maxDates` in the window is dropped whole. The resolver withdraws a recorded release the calendar
  stops listing inside its 6h window (`withdrawn`). Each its own `intel:events:{fred|bls|bea}:v1` (1h, 7-day
  last-good, 1h backoff `…:fail:v1`), named in `unread` when it fails. ForexFactory = fallback + forecasts: an FF row
  with a keyed twin (same title rule, ≤ 12h) is merged into it (FF title / impact / forecast, official time + previous),
  never doubled; the rest pass through. Keys from env only (`FRED_API_KEY`, `BLS_API_KEY`, `BEA_API_KEY`; unset = that
  source unused): never logged, every stored / served error `redact`ed BEFORE it is cut (a cut key slips past). `sources`
  adds fred / bls / bea when in use; row + top-level shape unchanged (test-pinned).
- **Actuals on the Lab Calendar** (borst 2026-12-23, rules macroPrints.mjs + eventsCalendar.mjs, tested): a covered release
  (`coveredTitle`: the 7 BLS prints, Federal Funds Rate, Core PCE m/m, GDP q/q, GDP Price Index q/q, Unemployment Claims) says "actual pending" from its minute, then
  the figure (ink, never green / red); any other title never pends. The Fed rate never pends or polls either
  (FRED posts it the next morning, after the row's 6h): its slot shows only a recorded figure; the Wire resolves it as before. `/intel/calendar` joins `macro:release:{at}` per request,
  outside its 5-min board cache; an unreadable record = "actual unread". The page re-reads every 60 s only while a row waits.
  Core PCE + ADVANCE GDP come from BEA (`macro:bea:obs:v1`, 5 min, never a copy read before the release; never the calendar's
  `intel:events:bea:v1`). **Claims = FRED ICSA**, the last Saturday before the release. **Prelim / Final GDP (and the GDP Price Index, GDPCTPI) come only from FRED's GDPC1 vintages** (`gdpVintageActual`: the quarter's value
  must first appear on the release day or within 2 days): their quarter is already in BEA's table, so presence proves nothing.
- **Macro prints, released (borst 2026-12-04, PR 1 of 2; rules `app/lib/macroPrints.mjs`, resolver
  `workers/nexus-lab-api/macroResolve.mjs`, tested):** a US release stays 18h after its time (`RELEASED_WINDOW_MS`) as
  "RELEASED · LAST 18 HOURS" on the Lab Wire + one MACRO row a minute in the stream (id `macro-<at>`, updates in place;
  Markets + All chips), served as `released` on `/intel/wire` (v5, cache `intel:wire:v5`). Simultaneous releases = one
  record. */5 cron: each release the calendar shows as out is stored ONCE in LAB_STORE `macro:release:{at}` (index
  `macro:released:index`, NexusLock `macroResolve`); blanks fill, filled fields never rewrite: the actual from the
  PUBLISHER (`MACRO_SERIES`: NFP, unemployment, AHE m/m, CPI / core m/m + y/y on BLS, one batched request a run,
  `macro:bls:day:{day}` cap 400 with secret `BLS_API_KEY` (v2), 20 keyless (v1)), only when the series holds the month
  before the release month, else "actual not read yet" + the publisher's link (never a guess; tried 48h); BTC's move
  over the 15 min after from Orderly 1-minute bars (tried 6h, no cause claimed). Vs forecast in ink: "above / below /
  in line with forecast". Paper as counts only (entries in the 30 min around, trades open at the release). Ask Nexus
  gets `released_18h`. **The brief (PR 2, borst 2026-12-04):** one per cluster (same-minute prints = one record, one
  row), 2–3 sentences from a deterministic TEMPLATE (`briefText`, no model call): each print vs forecast in the neutral
  words (previous in brackets), items not read named with their forecast, "Prior month revised: X now A (was B)" only
  when the publisher's prior month differs from the calendar's previous, BTC's measured 15-min move. No cause, no
  direction, no rule (banned-word test). The resolver stores it on the record (`brief` {text, v, by:"template", key, at})
  once the actuals + the BTC move are in (`briefReady`: BTC read or past 6h; mapped actuals read or past
  `BRIEF_ACTUAL_WAIT_MS` 2h) and rewrites it only when its inputs' `briefKey` changes; the Wire serves it as `summary`
  (v6, cache `intel:wire:v6`; now v7) and never builds one per request; the stream row's detail becomes the brief in place.
  Paper line: "Paper entries in the 30 min around release: X · open paper trades: Y".
  **The Lab card, each fact once** (borst 2026-12-11, "readable in 3 seconds at 360 px"; `releaseCard` in macroPrints.mjs,
  tested): per release a header `US CPI · In line` (`releaseName` + `releaseTone`: In line / Above / Below / Mixed vs
  forecast / No forecast / Not read yet, + "N not read"; strictly actual vs forecast, never hot / cool) with the age
  right-aligned, ONE table Metric · Actual · Est · Prev (tabular figures, ↑ / ↓ beside an actual off its forecast, an
  unread actual "not read", an unlisted figure "—"), then `BTC 15m after: …` and `1 paper entry around release · 17 open
  · BLS ↗`. The stored brief is NOT drawn in the card (it stays the stream row's detail + Ask Nexus's `brief`).
- **Volume surges, ON THE WIRE (graduated borst 2026-12-11; shadowed from 2026-12-04, Wire evolution step 1; rules `app/lib/volumeSurge.mjs`, runner + route
  `workers/nexus-lab-api/surgeWatch.mjs`, tested):** fixed groups Metals (XAU, XAG) · US equity (NVDA, NAS100, SPX500) ·
  Crypto majors (BTC, ETH, SOL), each checked against Orderly's live market list (one it doesn't list = named in
  `missing`, never read). On the */5 cron: the last CLOSED 15-minute bar's RVOL = volume ÷ the median of the same UTC
  slot over 20 days (≥ 10 days with volume); a market FIRES when RVOL ≥ its own 99th-percentile RVOL over the same 20 days
  (in-sample, stated) AND |close − prev close| ≥ 1.5× its ATR-14. Baselines kept 6h in LAB_STORE `surge:lines:v2:{COIN}`,
  ≤ 2 rebuilt a run (5 reads each), each with `diag` (`surgeLinesDiag`: bars read, % zero-volume, usable / zero-median /
  short slots, RVOLs): a missing line is explained by its counts on the route.
  **One track** (`TRACK_15M` = BTC / ETH / SOL, `SURGE_TRACK_IO` in surgeWatch.mjs). **NVDA DROPPED 2026-12-11** (`SURGE_NVDA_DROPPED`, route `retired.nvda15m`): ~25% of its 15m bars carry no volume (line 92×) and 2 of the shadow week's 3 events were NVDA; an old NVDA event in the log is never a Wire row. The 1h track (XAU / XAG /
  NAS100 / SPX500, option B 2026-12-04) is RETIRED (borst 2026-12-11): 0 events in its week, 20–39% of its hourly bars
  at zero volume, so its line sat at 966× to 8,352× normal. The route (v3) says so in `retired.oneHour`
  (`SURGE_1H_RETIRED`); its `surge:1h:*` keys age out. One event per group, id `surge-<group>-<YYYYMMDD-HHMM>` of the first bar, later firing
  bars within 30 min update it in place (biggest RVOL per member kept); a macro release within 30 min = "within 30m of
  08:30 ET macro release (<title>)", frozen on the event. Template `surgeView`: "VOLUME SURGE · XAG-PERP & XAU-PERP —
  +2.8% · 6.4x normal 15m volume", one line a market, stamped `SURGE_LINE` "A measured surge, not a read."; no verdict
  words (test-pinned). **Shadow week read 2026-12-11:** 3 events, max 2 a UTC day (≤ 3 target held), 2 of 3 NVDA. `surge:state:v1` (8 days kept; start
  `surge:shadow:start:v1`) + read-only `GET /intel/surge/shadow` stay. **Wire rows** (`surgeWireRows`, volumeSurge.mjs; composed in
  routes-wire.mjs, cache `intel:wire:v8`, kind `SURGE` "Volume" in Markets + All, test-pinned `surgeWire.test.mjs`): plain words, NO
  direction (the size of the move is printed without a sign; "Price moved 1.7% in that bar, 2.3x the average size of the 14 bars before
  it."), `SURGE_WIRE_LINE` "A measured surge, not a read." + the 20-day basis; the paper clause ("N of our paper reads hold a SOL trade
  now") only for a single market with ≥ 1 open (unread / 0 = omitted, never "0"); a market link by coin. **Capped at 3 rows a UTC day**
  (`SURGE_WIRE_MAX_PER_DAY` = the shadow target, the EARLIEST kept so rows never vanish; a day over it says "N more volume surges on
  <day> (UTC) held back" on its last shown row). The surge log read is strict (`readJsonStrict`): an unreadable log = "volume surges" in
  the Wire's `unread`, never an empty list. **Still out of the bell, push, Telegram and /proof** until the rule is pre-registered
  (test-pinned: only routes-wire.mjs, wire.mjs and the surge files name the log).
- **Market regime, tagged forward (borst 2026-12-05, Phase 1; rules + words `app/lib/regimeLine.mjs`, job + route
  `workers/nexus-lab-api/regime.mjs`, tested):** three labels from public data, each a fixed rule. Trend = BTC's last
  complete UTC 4h close vs the EMA-20 of complete 4h closes, UP / DOWN (`trend4hByHour`, the trend gate's own rule; NO
  CHOP: a third state is a new rule, its own page). Vol = BTC's 4h ATR-14 (mean of 14 true ranges between complete 4h
  bars, ÷ close) ranked in its own last 180 bars (30 days, ≥ 120 to read): ≤ 20th LOW, ≥ 95th EXTREME, else NORMAL (rule v2, borst 2026-12-05;
  v1 = 90th; a 90-day lookback was tested on the live tape and fired MORE, so the cutoff moved; stamps carry `rv`).
  Macro = ACTIVE from 15 min before to 30 min after a HIGH-impact US release on `/intel/calendar`, else CLEAR. Read at
  the hourly bar that closed at or before t (trendLabel's rule), from `candle:hist:PERP_BTC_USDC`. */5 cron: snapshot
  LAB_STORE `intel:regime:v1` (line + rules; > 20 min old = `stale`), then stamps every registered read's NEW paper
  entries + live signal (`agent:signal` of its run wallet, at `sourceT`) with the regime AT THE ITEM'S OWN TIME into
  `regime:stamps:v1:{YYYY-MM}` (month of the item's time), once each, under NexusLock `regimeStamps`. Forward-only: the
  first run sets `regime:stamps:start:v1` and nothing older is stamped; an item waits ≤ 3h for its bar / the calendar,
  then is stamped with the unread part null. Reads exec's state, writes nothing of exec's, no frozen / signed record or
  /proof hash. `GET /intel/regime` (+ this month's counts) and `?month=YYYY-MM` (that month's stamps in full). Lab:
  `RegimeLine.tsx` under the header on every tab, ink only + "NOT GRADED". Brain / exec never import it (test-pinned).
  **No /proof breakdown until the ledger holds a meaningful sample** (borst); a split by regime is a study, graded first.
