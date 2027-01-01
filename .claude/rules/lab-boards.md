---
paths:
  - "app/pages/lab/{MarketTable,CrowdSheet,CoinSheet,FlowMap,HeroTable,DecisionBoard,NexusBriefing,ForecastDivergence,FundingVenues,MarketIntel}.tsx"
  - "app/pages/intel/**"
  - "app/pages/markets/**"
  - "app/lib/{crowdBoard,flow,hero,marketTable,marketFilters,marketRows,marketStats,marketQuotes,marketSnapshot}*.mjs"
  - "workers/nexus-lab-api/routes-{table,flow,venues}*.mjs"
  - "app/pages/lab/briefing.ts"
  - "app/lib/{boardWords,crossFunding,fadeGrade,forecastOdds,intelTape,coinSwipe,copyClaims,crowdSheet,deepBoards}.*"
  - "workers/nexus-lab-api/forecastBars.*"
---

# Market boards: every market, snapshot, flow, forecasts, intel

Named below but no longer in the code (history only): `CatalystBoard.tsx`, `EventsCalendar.tsx`, `coaching.mjs`.

- **Every market is the ONE coin list** (borst 2026-12-25; wins over every older line here about the Crowd board, Crowd fee, Crowd vs top wallets,
  the market table's columns, tags, Gap, range bar, ☆ on a row and per-row Call / Bracket):
  - **One row, every width** (`MarketTable.tsx`, layout in CSS `.nx-mkt-*`, the Snapshot board's look, borst 2027-01-01): title + "updated" line, one toolbar, then ONE hairline card with no fill at every width
    (`.nx-page` rails from 1024px); uppercase mono column names; one full-width hairline a row and **no cell draws its own** (a divider stepped), every row the same height, the whole row one button.
    Coin (icon + ticker + ONE quiet pill: Divergent, else "4 news"; under it price, 24h) | Fee per 8h (a 4h / 1h tag; 12%+ a year = a faint tint of the PAYING side's colour behind the number, the
    sentence on hover; **nothing added to the row**; OI/Vol · 24h vol under every fee on a phone) | Top wallets S · L over a 2px split bar (no lean dot). Under 1080px, where Paper trades (the default sort) has no column, a non-zero count rides line 2 as "3 paper". 768px+ adds OI/Vol + 24h vol; 1080px+ a row is one line
    and adds Price, 24h %, Paper trades (a count badge) + Open bets. Never a button, a star or a grey strip in a row.
  - **Filters** (`marketFilters.mjs`, tested; compact pills `.nx-mkt-tab` on one row with the sort, a zero count muted): All · Watchlist · Smart wallets (2× rule) · High fee (12%/yr) · Divergent · High OI/Vol, live counts; an unread
    source = "—" and a line, never 0. `SortPill` + the column names sort.
  - **Divergent = a fee of 12%+ a year paid by one side while the top wallets (2× rule) sit on the other** (`crowdBoard.mjs`, tested): +0.01% per 8h is
    Orderly's base rate, never a crowd. The strict bar stays even when it keeps nothing. "Same side" is said in the sheet only.
  - **Coins listed only under a venue name** (SAMSUNG = `PERP_SAMSUNG_USDC_mythos`) are in it: `venue` on `/intel/table`, the same $30k floor, `symbol` =
    the real market. Kept OUT of `rows`, so the Hero Table and the Flow Map don't change. No Call and no Bracket on them (neither can use one yet).
  - **A tap opens the coin's sheet** (`CrowdSheet.tsx`, tested `crowdSheet.test.mjs`, loaded then): Trade · Bracket · Call + ☆ (the ONLY star), Summary (the range
    the coin's own last 30 days would make ordinary, never a target; the fee, its schedule and its percentile among the coin's own last 100 charges; open
    interest by venue; news) | Board (`FundingRead embedded`), and a link to the full coin panel. Closes by ×, Esc, outside or a pull down.
  - **Switching a board never moves the page** (borst 2026-12-29): no scroll call in `DeepBoard` / `BoardPills`; a screen is held under the pills and the
    Suspense sits inside it, so a short or loading board can't pull the page up. The pill row scrolls sideways only.
  - **Boards row** (borst 2026-12-31, `BOARD_PILL_ORDER`, tested): Every market · Snapshot · Macro · News; all four fit 360px without swiping.
  - **Macro = Calendar + What could move prices + Prediction bets in one board** (borst 2026-12-31; rules `macroBoard.mjs`, UI `MacroBoard.tsx`, tested; wins over older lines here that name those three, `EventsCalendar.tsx` or
    `CatalystBoard.tsx`): one list by day, an event on both feeds once, events past 45 days under Later; then the price bets (ending within 24h = folded; 0.3% or less, or 99.7% or more = left out and counted); then one line to
    Q Signals. **It never names a side:** the catalyst mapping's LONG / SHORT is an unmeasured rule, so it is dropped and `Trade BTC →` opens the ticket with none picked. `?lens=calendar` / `catalysts` / `forecast` land here;
    `?lens=qsignals` still opens Q Signals, and its Close goes back to Macro.
  - **The Lab's header row sticks from 1024px** (`.nx-lab-head`, `--nx-lab-stick`); phones and tablets get no second bar. Anything sticky inside the Lab adds that variable to its `top`.
  - The Crowd pill is gone. `?lens=crowd` / `funding` / `positioning` land here, biggest fee first (`feeFirst`); `&play=COIN` opens its sheet once.
  - **/markets wears the same row and opens the same sheet** (Orderly's own table, so the row is CSS only, `.nx-markets-shell`): our canvas, hairlines, mono
    numbers, star hidden. A tap opens `CoinSheet.tsx` (the one wiring of the sheet, both lists); a market with no row of ours (`marketRows.mjs`: table unread, or
    a venue's second copy of a coin) goes straight to Trade. Its ★ tab IS the Watchlist (`watchedSymbols`), in place of Orderly's favorites, which still fill
    Pro's own market menus. No floating ◆ there on a phone or tablet; one sits on the tab row. Orderly's header is held in CSS (it moved the list 222px, CLS 0.11).
    An SDK bump that renames a seam fails `marketRowsFullWidth.test.mjs`.
  - **The last sort and chip are kept on the device** (`nx_market_sort_v1`, `nx_market_chip_v1`; a link's own order wins), read before the first draw. A kept
    chip's list can be two rows (it moved the page 0.108), so the table holds a screen's height until the next tap. /markets keeps its last tab too
    (`nx_markets_tab_v1`): the SDK can only start on All, so it is handed that one tab first and the rest before the paint (`Mounted`, seams test-pinned).
  - **The next coin inside the sheet** (rules `coinSwipe.mjs`, tested): swipe the sheet's TOP sideways, `‹ HYPE` / `BNB ›` beside the grab bar, or ← →. Only
    the top listens (never the part that scrolls or a chart); the first 10px lock the gesture sideways or down; a phone's 24px edges stay its own back swipe.
    Order = the list as it stood when the sheet opened (/markets: the rows on screen), no wrap-around. The sheet never remounts, so its view stays.
  - **Market snapshot:** funding = one split bar, "25 longs / 5 shorts" (`breadthSplit`), no marks per market.
  - **Paper toasts:** two at most, the strategy's shared short name (`strategyNames.mjs`, same as the coin drawer), swipe either way or ×.
- **Market table (borst 2026-11-20, terminal step 4; rules `app/lib/marketTable.mjs`, route `GET /intel/table`
  `routes-table.mjs`, 60 s cache `intel:table:v2`, UI `MarketTable.tsx` "Every market"):** Lab home order = the Wire → the
  table → YOUR OPEN RISK. One row per Orderly perp with ≥ $30k OI (`TABLE_MIN_OI_USD`, ≤ 40, thinner ones counted), from
  ONE all-markets read (`fetchAllFutures`) + in-process venues / smart consensus / forecasts / news / every read's paper
  run (`readPaperRuns`, shared with the Wire). Columns: funding 8h, OI ÷ 24h vol, venue gap, smart (the 2× rule),
  forecasts leaning against funding, news 24h, reads holding a paper trade, OI. Default order = ENGINE-FIRST (borst
  2026-11-29, `DEFAULT_SORT` reads desc): coins a read holds a paper trade on first (most reads first), every other
  market after by OI, nothing hidden; `paperOpenRows` is the strict set (no chip on screen). Any header sorts
  (funding and gap by size, nulls last). A cell past the Intel tape's stated line is marked (`SIGNAL.watch`); no
  combined score (test-pinned). A failed source = its column "unread", never 0. A row opens the coin's drawer.
  **Your coins first** (borst 2026-11-20, `yourCoinsFirst`): coins on the device watchlist (`nx_watchlist_v1`, the drawer's
  ☆ or the ☆ on a row, ≤ `WATCH_MAX`) stay on top under "YOUR COINS" whatever the sort, sorted among themselves by the same
  column; the rest sort underneath. A watched market under the OI floor still pins from `others` (marked "thin"); one
  Orderly doesn't list is named, never invented. No new data. The footer names the sources + the build's age.
  **Table → call** (2026-11-21): "Call" on each row asks Long / Short right under it (the table never picks a side), then
  `handOffCall` (`app/lib/callHandoff.ts`, the ONE hand-off the drawer uses too) writes the `marketCallDraft` (source
  `market-table`) and opens the Thesis Engine, which builds levels from live price; the trader posts.
  **Activity dots** (2026-11-21, `yourMarks` / `openCallCoins`): on WATCHED rows only, ● = the connected wallet's open
  public call on that coin (`GET /theses/status/:wallet`, the Spot chips' source), ○ = its open Orderly position (SDK
  `usePositionStream`, in the browser). Facts about you, never the market; no wallet / unread = no dot.
  **Since your look** (2026-11-21, `sinceLook` / `sinceLookCell`): a watched row prints "−2.07% since your look 45m ago",
  the table's price vs the Watching panel's baseline (`seen[COIN].price` / `.at`, this device). READ only: the panel's tap
  moves the baseline, the table never does (test-pinned: no markSeen / writeWatch in MarketTable.tsx). No baseline = no line.
- **Flow Map (borst 2026-12-11, rules `app/lib/flowMap.mjs`, route `GET /intel/flow` `routes-flow.mjs`, 60 s cache
  `intel:flow:v1`, UI `app/pages/lab/FlowMap.tsx` under the Hero Table on Runs, tested `flowMap.test.mjs` +
  `routes-flow.test.mjs`):** every market on `/intel/table` placed by its 4h price change (across) vs its 4h
  open-interest change (up), both from `oi:hist` (first row in an hour wins, the rows at h and h − 4). $0: no new source.
  Quadrants New longs / Short covering / New shorts / Long liquidation, + "Flat (4h)" · "Price or OI didn’t move" for a coin
  with an exact 0 on either axis (`ON_AXIS`, borst 2026-12-11); "A description, not a signal." printed every time
  (`FLOW_NOTE`), no verdict words (test-pinned). Layers: a trail (the same 4h change 1, 2, 3 h earlier), a funding ring
  from the table's column (amber only past the Intel tape's lines, dashed when shorts pay), the regime as the backdrop
  (vol shades, macro ACTIVE dashes the edge), a diamond where a read holds an open paper trade. **OI ≤ 0 = unread** (the
  brain stores an unread OI as 0); a failed get, a newest row > 2h old or no row 4h back = the coin LISTED with why, never
  drawn at zero; no recording = "No open-interest history recorded for N markets"; funding unread = no ring + listed.
  Axes = ± a nice cap ≥ the 90th-percentile move (an outlier sits on the edge, hollow, labelled). The server finishes
  every string and places every point on [-1, 1]; the page does pixel layout only (labels placed so no two overlap; a
  name with no room stays in the quadrant list). White at an opacity for every mark.
  **Recorded for Flow alone** (borst 2026-12-31, `FLOW_MAP_PERPS`, recordedUniverse.mjs, tested): XAU, NVDA, NAS100, SPX500, hourly price + open interest in `oi:hist`, whoever watches
  them. No strategy, grade or candles; no oil. TSLA / GOOGL join only if Flow lists them ($30k floor). A missed hour is never filled in.
  **Its own tab + polish (borst 2026-12-11):** Lab modes Runs · Flow · Proof · Tools (`?tab=flow` / `?mode=flow`); one line
  over the plot (`FLOW_HEAD` "4h price vs. OI · A description, not a signal."); quadrant names in bands OUTSIDE the plot
  box; a trail only for the TAPPED coin (one tap selects: trail + its `detail` line + "Open X →"; tapping again clears);
  smaller marks; the 2×2 of tappable pills laid out like the plot's corners (`grid`, + `flat`); `Legend ▾` (FLOW_SUB,
  marks, `scale`, the regime backdrop) and the not-drawn fold (`missing.label` "Not drawn (N) · funding unread (M)", every
  reason inside) start closed; an unread SOURCE stays outside every fold.
  **Tap sheet** (borst 2026-12-31, `TapSheet` in FlowMap.tsx, tested; wins over older lines here on the pinned coin's buttons): a tapped coin shows its move, its funding, then **Long X | Short X, drawn alike, never one picked or lit**.
  `flowTradeHref` takes the side from the button only; quadrant, trap and stretched fee name where the ticket came from, nothing more. Then Open · Bracket · "On paper" + the strategies holding it. The sheet sits under the plot and sticks above
  the phone's bottom bar until that is on screen (Orderly's wrapper goes `overflow: clip` while it is up, or nothing sticks). Window chips print 1H · 4H · 24H. No "net flow": buy and sell pressure isn't recorded.
  **OKX beside ours on a tap** (borst 2027-01-01, `okxLine`, tested): one line, OKX's open-interest change over the same window, for the 19 coins `okxoi:hist` records. **Both venues are counted in COINS, never dollars**
  (Orderly's `open_interest` is coins): dollars rise with the price, so a dollar change plots price twice. It moves no dot, quadrant or axis; missing, unread and not recorded are said, never 0. Flow's words never name a
  direction or say what the two venues together mean: the four quadrants carried no directional edge in the multi-year study borst brought (43 to 53% continuation).
  Flow waits 14 s for the market table (a first build after a quiet hour takes ~9); at 8 s that visitor got "0 of 0 markets".
- **Runs pills + tight cards (borst 2026-12-11, "abstract the 43-market scroll"; `heroViews` in heroTable.mjs, tested):**
  `hero.views` = Active (a read holds or closed in 24h a paper trade on the coin) · Leads (those rows whose read is Lead or
  Cleared on the board, `boardGroupOf`) · All N, each as row INDEXES into `hero.rows` in the served order + its own empty
  line (unread runs / stages said as unread, never "nothing"); `defaultView` = Active when it has rows, else All. The
  page picks `view.idx.map(...)` and never sorts or filters (test-pinned). A card is the tap target (no Inspect button),
  `Bracket` a right-aligned pill; a phone card = coin · read name + Bracket, the read line, then `cardLine` (stage ·
  `paperShort`, the paper cell minus what the read line already says; none on a quiet coin), all finished server-side.
- **Hero Table payload (borst 2026-12-06, Lab synthesis pass PR 1; rules `app/lib/heroTable.mjs`, tested
  `heroTable.test.mjs`):** `/intel/table` v2 adds `hero` + `inspect` beside the v1 fields. `hero` = 5 columns (Asset /
  Engine · Read · Stage · Paper · Action), every cell a finished string, rows in order: one row per READ × COIN while a
  read holds a paper trade there (board order via `boardReadOrder`, then newest open), then closes in the last 24h, then
  quiet coins by OI. Stage = `stageWordOf` + `isCleared` (verdicts from `/signals/paper-verdicts`, `PROMOTION_LOCKS`),
  "—" on a quiet coin, "unread" with no scoreboard. Paper = "Open · last close here +1.50R" (an open trade has no R; the
  R is the last CLOSED trade's own on that coin, never a sum). Read = facts in the Intel tape's words (`coinFlags`:
  funding "stretched long", open bets past the line); `HERO_BANNED` (crowded / edge / proven / buy / sell / should)
  test-pinned. Tone `watch` only past a stated line. `inspect[COIN]` = `raw` (label/value pairs, unread named), `runs`
  (stage, `coinEntryLine`, the rule blurb), `fills` (newest 12, each its own R, `excursionLine`, tape words), `contract`.
  An empty paper-run reply = unread, never "no trades". The browser does no sorting or math on it.
- **Forecast Divergence = the crowd vs the coin's own history (borst 2026-11-23, rules `app/lib/forecastOdds.mjs`,
  tested):** each price-target market on `/intel/forecasts` (cache key `intel:forecasts:v2`) carries `history` = how often
  the coin itself made that move in the time left, from each start day of its last year (Orderly DAILY bars,
  `forecastBars.mjs`, one read per coin, cached 6h; "reach / hit / dip to" = a touch, "above / below" = a close; overlapping
  windows, ≥ 60, a base rate, not a fair value) + `crowdGapPts` = YES − that rate. `forecastLean` is set ONLY past
  `GAP_PTS` 10 (the direction the crowd is more sure of than history); `divergence` = that lean against funding's, near
  money. The OLD FOLD is gone (YES < 50% on an up strike read as "leans DOWN", so "12% BTC climbs 14% this week" was
  called bearish). No bars / no end date = no lean, never the fold. One rule for every reader: the tab, the drawer's
  forecast lens (`forecastRead`), the table's forecast column, DecisionBoard, the share card. The tab
  (`ForecastDivergence.tsx`): `OddsTrack` (crowd dot vs history ring on 0–100%), `forecastChip` (amber only for crowd vs
  funding), the plain read, Long / Short via `handOffCall` source `forecast-divergence` (it used to pick the crowd's side
  and write the note), ProjectionBand `showLean={false}`; leans in their direction's colour, odds in ink. **Lens read B
  (`forecast_divergence`, lens-reads-prereg.md, unsigned) was drafted on the old fold:** register it on THIS rule under
  its own new page, not that text.
- **Funding across venues (2026-11-15, rules `app/lib/crossFunding.mjs`, route `GET /intel/funding-venues[/:coin]`
  `routes-venues.mjs`, 5-min cache `intel:venues:v1`):** the same coin's funding on Orderly (from /intel/mispriced,
  in-process), Hyperliquid (one `metaAndAssetCtxs` POST, hourly rate) and OKX (`funding-rate` per coin, paced, recorded
  universe only), each annualized from its own period; gap = Orderly − the others' average. A dead venue = named in
  `unread`, its column null, never 0. Lab home lens "Venues" (`FundingVenues.tsx`) + the drawer's "Funding elsewhere"
  lens (MARKET_SOURCES `venues`). An input, "Not graded" (`UNGRADED_LENSES`); copy never says arbitrage/free/edge.
- **The Read / Briefing / FADE:** show inputs, never a tally or crown of ungraded reads; the Board's FADE is "a
  mechanical rule, not graded yet" with the nearest graded relative's live grade (`app/lib/fadeGrade.mjs`).
  **The Board (`DecisionBoard.tsx`, Lab pass 2026-11-28, rules `app/lib/boardWords.mjs`, tested):** the other reads
  (callers / smart money / catalysts / forecasts) are listed in words (`otherReadsLine`), never counted: no "N of 4
  agree", no Confluence sort or highlight, no count in the default order (FADE → WATCH → rest, by funding stretch), no
  "reads confirm this" line in a drafted call, no RISK-ON / RISK-OFF tag; your record on the play's side is a count from
  5 trades (`sideRecordLine`); sides (your call / position marks) wear their colour.
  **The Briefing (`briefing.ts` + `NexusBriefing.tsx`, Lab pass 2026-11-28; pinned by `copyClaims.test.mjs`):** facts, not
  advice. No RISK-ON / RISK-OFF score (`computeTape`, a 50/40/10 blend, replaced by `computeBreadth`: "N of M markets up
  · BTC ±x%"); the old "fusion" ("Your setup", "where your edge lives", "Not your side · sit it out", the momentum
  "room to run") is ONE line: the stretched fade (server FADE over the floor) + "not graded yet" + the fade family's
  grade + the callers' lean + your record on that side from 5 trades; personal reads keep their numbers and drop the
  coaching ("press the edge", "that's tilt", "trade when you're sharp"); no "graded on-chain" for live agents; the
  record line says realized P&L as Orderly reports it (not "graded"); the flagged-setups coaching loop + coaching.mjs are
  deleted; the group label reads "Facts, not advice".
  **Deep boards (Lab pass 2026-11-28, pinned by `app/lib/deepBoards.test.mjs` + `boardWords.test.mjs`):** Positioning
  shows funding + wallets agreeing as "SAME WAY" (ids unchanged), never confluence / conviction / better odds; the funding
  board's ungraded FADE drops the scoreboard's ◆; Catalysts = "World events and the markets they touch", the event →
  market mapping a fixed rule, not graded, not "a trade you can take", grid fits a phone; Q Signals' conviction tier,
  "NEW" and model gap in ink (Quotient's labels, not money). Sides wear their colour
  (2026-12-28). Never call
  a read "proven" or "graded" unless the scoreboard grades that exact rule.
- **Intel page + tape strip (2026-11-15, rules `app/lib/intelTape.mjs`, tested):** /intel (also the
  Lab's Market Intel tab) shows each input with its source: Fear & Greed, BTC dominance, total mcap 24h, funding breadth;
  markets past a STATED line (funding > +0.08% / < −0.03% per 8h, OI > 1.5× / 0.9× 24h volume on > $100k) ordered by how
  far past; positions with computed uPnL (never `unsettled_pnl`) + funding paid/received. No regime score, no "CONF %", no
  liquidation estimates, no LONG FLUSH labels on an account ratio, no advice. **Visual-first** (borst 2026-11-21, same
  rules as /proof; rules in intelTape.mjs, pieces `app/pages/intel/IntelVisuals.tsx`): a strip (Fear/Greed dot · funding
  breadth one mark per market · "past a line" count, uncapped; "Public inputs. Nothing graded here."; sticky on desktop
  only) → markets past a line as cards (number, the line as a tick on a 0 → 3×-line track, × the line; tap = the drawer)
  → the majors (funding NEVER without its percentile vs its own history, ticks 15th / 85th, a STRETCHED badge; the OKX
  account bar kept) → your positions → the table (funding coloured only past its line, OI ÷ vol as a dot on 0 → 3× with
  both lines as ticks, the flag as a badge) → "More" (how to read, dominance + mcap, also active, movers, lines, sources).
  Colour = state only (`SIGNAL.watch` past a line / extreme, ink otherwise); green/red only on your own P&L. Marks are
  dots and ticks, never a filling bar (test-pinned). The Thesis tape strip left 2026-12-23. /intel and /arena skip the connect-wallet wall
  (`PUBLIC_ROUTES`, App.tsx).
