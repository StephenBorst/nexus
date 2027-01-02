---
paths:
  - "app/pages/lab/{index,Layout,LabHeader,BoardPills,DeepBoard,CommandPalette,TradeLog,AnalyticsView,PaperToasts,RunsBoard}.tsx"
  - "app/hooks/{useLabFeed,useLabSnapshot}.ts"
  - "app/lib/{lab,ticker,tradeLog,pnlCalendar}*.mjs"
  - "app/hooks/useLivePrices.ts"
  - "app/lib/{visiblePoll,feedWhole}.*"
  - "app/components/CoinLogo.tsx"
  - "app/components/FeedAgeLine.tsx"
  - "app/lib/{analyticsRules,conviction,feedSources,intelLenses,livePrice,mobilePolish5,paperToasts,proofTab,terminalCommand,handoffFacts,lastCopy,mythosLinks,teaser,trendCheck}.*"
---

# The Lab: tabs, layout, one client feed, log and analytics

Named below but no longer in the code (history only): `ConvictionScanner.tsx`, `LabPipelineBar.tsx`, `PaperCoinChips.tsx`, `StrategyShelf.tsx`.

- **Nothing polls for nobody** (borst 2027-01-02; `app/lib/visiblePoll.mjs`, tested): a public board reads through `useFeed`; any other repeat read uses
  `pollWhileVisible(fn, ms)` (no tick in a hidden tab, one read on return), never a bare `setInterval` over a fetch.
  - **The price list** (`useLivePrices.ts`, 59 KB a read) polls every 5 s only while a screen is subscribed and the tab shows. A page that needs it once, or once a minute
    (/intel, /analyze, Spot's movers), calls `readLiveRows()`: `useLiveRows()` there would start the 5 s poll. No file downloads its own copy of the list.
  - **`/agents/live`**: `useFeed(LIVE_URL, { everyMs: LIVE_EVERY_MS, valid: liveOk })`, one read every 30 s for the page. LiveAlerts adds `whileHidden: notificationsOn`
    (`liveNotify.mjs`): in a hidden tab it keeps reading only for a person who turned browser notifications on AND whose browser still grants them, asked on every tick. Nothing else gets that exception.
  - **/feed** loads only its first page (28 KB); `needsWholeFeed` (`feedWhole.mjs`, tested) says what asks for the whole 557 KB: a search, filter, sort, other view, Show more, or a first page that can't be
    read. `chase` takes a number (ms): a first page built over a minute ago is asked for again in seconds.
- **Lab clean-up** (borst 2026-12-23, "simplify and clean up the lab"; no new views or bots): each fact has one home. The story
  bar shows on Runs and Proof only; Flow and every tool get the slim bar (`LabStatusBar slim`: the regime alone,
  `SLIM_BAR_MIN_H`, test-pinned). Agreement prints in its card only, not in the bar. The Thesis Engine opens on Quick Call: the
  "Pick a play" door (a one-tap draft of the ungraded fade, side included) and the recipe card are gone. The hidden
  `?deploy=` links run through ONE effect (`setupForDeploy`). Code only tests imported was deleted, so a name an older line here
  gives for the old board, Shelf, lead cards or tape strip may no longer exist: grep before relying on it.
- **One-row Lab, simple /proof** (borst 2026-12-22, #922; wins over every older line here about the Lab's Runs / Proof / Tools modes,
  its status bar or family strip, and /proof's open-board layout): the Lab has ONE tab row, Boards (home) · Flow · Smart · Call ·
  Auto, More = Copy · Log · Stats · Holders (`app/lib/labModes.mjs`), and no story block. `LabStatusBar`, `FamilyStrip` and
  `First30` are deleted. Runs folded into Proof: old `?tab=intel|runs|home|shelf` links land there (a phone goes to /proof), where a
  "Runs" fold holds `RunsBoard` + the Wire. **A Runs link that names a coin (`&market=` / `&play=`: price + market alerts) stays in
  the Lab on Boards**, or a phone drops the coin (test-pinned). Your open risk (`RiskDeskPanel`) tops Boards; nothing without a
  position. Call's log opens on ACTIVE. **/proof** = story → Runs (folded) → families → the read table (`ReadTable`) → In shadow →
  "Behind the table" (leads, vs random, paper wallets, `SignalBoard`). The open board (`OpenBoard`) lives in `RunsBoard` only.
  Screens say "measured"; stage bars, locks, CLEARED and the live-money gate are unchanged.
- **One home per read** (borst 2026-12-11, PR A of the Lab synthesis audit; tests `smartLayout`, `conviction`,
  `thesisRead`, `coinRegime`): stretched funding lives on the Crowd fee board (+ per coin in the coin panel; the table
  column stays); Smart Money's scan (`ConvictionScanner.tsx`) is DELETED, a link (`/lab?lens=funding`) under its More
  fold (`conviction.mjs` stays: the copilot's get_conviction). Smart Money's consensus card = ONE line "WHERE TRACKED
  TRADERS AGREE" (the 2× rule unchanged, each coin a `CoinLink` into its panel, no second Ask / Share / Draft / ⚡ per
  coin) + a link to Crowd vs top wallets (`/lab?lens=positioning`). Market snapshot lost its INTEL / NEWS toggle (News
  is its own pill). "graded on-chain" is gone from Smart Money's copy dialog (anchoring is off).
- **Lab polish PR 1 (borst 2026-12-04):** tabs read Intel · Smart Money · Thesis Engine (ids unchanged; header "Nexus
  Thesis Engine"). **One price:** the tape (`NexusTicker`), the market table and the coin panel read ONE live feed
  (`useLiveRows`, useLivePrices.ts: Orderly futures every 5 s, our orderly-proxy only when Orderly fails); rules
  `liveMark` / `liveChange24h` in `app/lib/livePrice.mjs` (tested); the table / panel fall back to their own build's copy.
  The tape re-picks its 18 markets once a minute, prices move live. Coin logos (`CoinLogo.tsx`, Orderly's public logos,
  hidden on error) in the table's Coin column and the panel header. Dark thin scrollbars everywhere (index.css, grayscale
  only). The Wire's news = `wireNewsKeep` (wire.mjs): crypto feeds + the Fed always, CNBC / MarketWatch only CRYPTO / DEFI
  / MACRO or a named market; the full headlines board stays unfiltered. Lab home's briefing + board sit under one "More"
  fold (`nx_lab_more_open`).
- **Lab polish PR 2 (borst 2026-12-04):** the table: the intro line lives in "What the columns mean" (`TABLE_INTRO`);
  Prediction bets + News leave the column row (`INLINE_COLUMNS`, `tableColumns`) and ride a row as small tags only where
  non-zero (`rowBadges`); Top wallets carry a lean dot on a short track (`leanPoint`, `LeanMark`: short left, long
  right, in the side's colour since 2026-12-28); the coin cell a 24h range dot from the live feed's `24h_low` / `24h_high` (`rangePoint`,
  `RangeMark`); funding / OI-vs-volume past their stated line sit in a soft amber pill (`SIGNAL.watchBg` + `LINE.watch`),
  funding adds the Intel tape's "stretched long / short" (`fundingWord`). The venue gap has no stated line, so no tint.
  No "Crowded" / "Spot-Led" cues (ungraded; test-pinned). The Wire: four chips (`WIRE_CHIPS`: Reads & calls · Markets ·
  News · All; Markets carries wallet moves; the finer filters stay for get_wire), nothing new = one small "● Live" line
  (`quietNow`, `nx-pulse`, still under reduced motion) instead of the lead + marker; the paper card and Latest paper trades
  stay; state-change rows carry a quiet hairline rule, news rows none; a macro release within the hour has a brighter
  time. **Run this on paper** (`runReadOnPaper` / `canRunOnPaper`, agentPrefill.ts): on `/proof/paper/:axis` and each
  row of the Wire's paper card, the Shelf's exact config loaded + started in one tap (one signature); a visitor's own
  run, never judged.
- **Mobile polish 5 (borst 2026-12-05, pinned by `app/lib/mobilePolish5.test.mjs`):** ONE ticker label
  (`coinLabel`, `app/lib/ticker.mjs`): a Mythos market's key `NATGAS_USDC_MYTHOS` prints "NATGAS" on Crowd fee, Crowd vs
  smart money, every `CoinLink`, the agent's scanning line and the copy dialog; DISPLAY ONLY, the key stays the key and a
  read uses the row's own `symbol` (`perpSymbolOf`; the Crowd fee board's Trade link + chart used to build a dead
  `PERP_NATGAS_USDC_MYTHOS_USDC`). Smart Money + its trader sheet: sides in a neutral pill (`SIDE_PILL`), the
  word in its side's colour. The ✦ Meet Nexus teaser: never on a phone by the viewport OR the physical screen (`teaserAllowed` /
  `isPhoneScreen`, `app/lib/teaser.mjs`: "Desktop site" mode reports a desktop viewport), once per device
  (`nexus_ai_teased`, ≤ 12 s). The Thesis Engine's form + output stack on the same rule (`stackCols`). The agent tab names a
  read with no paper agent ("18 of 19 registered reads run their own paper agent (Session momentum has none)",
  `paperRows(...).missing`). Exchanges folds an unread venue's column (`venueColumns`, crossFunding.mjs) and names it above.
  **Follow-up (borst's phone check, 2026-12-05, `app/lib/mythosLinks.test.mjs`):** Trade links resolve against the listed
  markets (`resolvePerpSymbol`: the plain PERP_X_USDC when listed, else the ONE listed market with that label): the coin
  panel's Trade and the palette's "Trade NATGAS" open `PERP_NATGAS_USDC_mythos`; `tradePath` passes a full symbol
  through. The Crowd fee board lists a row by its own symbol and shows Spot only for a plain pair (`hasSpotPair`). The
  missing read is named as the board names it (`readLabels`) and the line also sits under the Strategy Shelf's intro.
- **⌘K command line (2026-11-20, rules `app/lib/terminalCommand.mjs`, `CommandPalette.tsx`):** a coin ("eth", "$ETH",
  "spx500") → its drawer (every lens + "News on ETH", `NewsWire compact`) or Trade; a 0x address → its X-Ray; "news" /
  "wire". A coin the news wire knows leads; any other ticker-shaped word comes after the menu's own matches.
- **Proof tab (borst 2026-12-11, replaced the Shelf tab; `app/lib/proofTab.test.mjs`, `labModes.test.mjs`):** the Lab's third
  mode renders `/proof`'s OWN page (`ProofPage embedded`, lazy-loaded from `pages/proof`), not a copy: one table, one
  order, `Paper →` on each row (`/lab?tab=agent&paper=<read>`, the same one-tap paper run the Shelf's Clone made).
  **Trend check on each row** (borst 2026-12-11, PR B; rules `app/lib/trendCheck.mjs`, tested `handoffFacts.test.mjs`): the
  row's detail prints the signed trend study's own answer (`trendCheckLine` from the board's `trendGate`: "Trend check: no
  difference with vs against BTC’s 4h trend (judged Dec 10)." / "collecting · 4 with / 68 against …" / unread; nothing for a
  read outside the study). **Dimming is built and switched off** (`regimeFit`): a row dims only when ITS study verdict is
  AGAINST_WORSE AND the read is one-sided AND BTC's 4h trend now (`/intel/regime`, not stale) is against that side. No
  regime dimming without that graded verdict; never a sort or a filter.
  `embedded` leaves out only what the Lab already says above it: the headline + share row (`FeaturedLead`) and the
  table's own status line (the Lab's status bar prints "0 cleared · 3 leads · …"); the embedded page adds no second
  sheen. /proof stays the public URL whole (link cards, boot snapshot, sitemap untouched). Old `?tab=shelf` / `?mode=shelf`
  links land on the Proof tab (`ALIAS`). The status bar's "Full record →" switches to the Proof tab (a real link to
  `/lab?tab=proof` too) and is gone while the tab is open. **Direction pills** (All · Long · Short · Both,
  `DIRECTION_FILTERS` / `filterByDirection` / `readDirection` in readTable.mjs, one copy the Shelf reads too) sit in the
  table's toolbar on /proof and in the Lab: they only drop rows, the board's / the sort's order stays; "Both" is its own
  pill so a two-sided read never hides. The Shelf block is gone from the Agent tab too (cleanup PR, borst 2026-12-11): one link to Proof stays, and Proof's `Paper →` is
  the one-tap paper start. `StrategyShelf.tsx` is deleted (cleanup PR, borst 2026-12-11); its rules stay in `app/lib/strategyShelf.mjs` because `agentPrefill.ts` (Proof's `Paper →`) still calls `shelfConfig`.
- **The Lab's modes (borst 2026-12-06, Lab synthesis pass PR 2; Flow added 2026-12-11 as its own tab; rules `app/lib/labModes.mjs`, tests
  `labModes.test.mjs` + `paperToasts.test.mjs`):** Runs · Flow · Proof · Tools (Proof replaced Shelf 2026-12-11, below), one tab row (`LabTabs`), the tab ids unchanged so
  every link lands (`tabFromParams`: `?tab=` (mispriced / gaps → smart) → `?mode=` → `?lens=` = Tools · Market boards →
  `?paper=` = the Auto trader → Runs). **Runs** = the live Wire (never folded; no open-runs card since 2026-12-10, so the
  open runs aren't said twice) + the **Hero Table** (`HeroTable.tsx`, a dumb renderer of `/intel/table`
  `hero`: no sort / filter / Math, test-pinned; "Show all" only reveals served rows) on `TERMINAL_COLUMNS` (two columns,
  the Wire on a sticky left rail; stacked on a phone, the Hero Table first (borst 2026-12-10), then the Wire), then risk, Watching and the More fold.
  **Desktop fit** (borst 2026-12-11, PR C, `app/lib/labDesktopFit.test.mjs`; measured at 1440 / 1280 / 1024 / 800 / 360, no
  sideways scroll on any tab): the mode tabs ride the title's row (`LabTitleBar tabs`, desktop only; a phone keeps title →
  numbers → tabs), a connected account's six numbers sit in their own strip under the header, the rail is
  `clamp(272px, 23vw, 336px)` so the Wire's four chips fit one row (desktop pills 6px 10px, gap 6), Hero Table rows pad
  8 px, the engine name is one line (ellipsis + title) and the action column is `auto`. 1440×900 shows 11 rows (was 7). A row tap =
  `openMarket(coin, axis)`: the drawer (440 px + scrim, a bottom sheet on a phone) pins that read first (`pinnedRead`,
  `takePendingRead`). The drawer adds `InspectorSections.tsx` under the paper card: Raw numbers (`inspect[COIN].raw`) →
  PRO presets (non-PRO = `ProLockNote`, PRO = `deployToAgent` on PAPER) → **Advanced, collapsed by default** (each read's
  rule + the graded exit read-only, "frozen by fingerprint"; tuning = the agent's own sizing / caps, a link) → Recent
  paper fills (each its own R, MAE/MFE, tape). **Proof** (was Shelf) = /proof's own page, see "Proof tab" below. **Tools** = Smart Money · Thesis Engine · Auto trader (Quick Trade retired 2026-12-11, PR C: old `?tab=quicktrade` links land on Runs),
  More = Market boards (every deep board + the raw market table) · Copy Trades · Holders · Trading Log · Analytics. The
  status bar (`LabStatusBar`) = the regime + the strategies' line ("0 cleared · 1 lead · 15 still testing", the Wire's
  `pipeline`); LabPipelineBar.tsx and PaperCoinChips.tsx are deleted. The raw table lost its column pills and its "Paper
  open" chip. **Paper toasts** (`PaperToasts.tsx`, rules `paperToasts.mjs`): a new paper open / close from the Wire's
  `paperRecent` (first read = baseline, ≤ 3, 6 s, a tap opens the drawer on that read). The Thesis Engine's grading band
  stays (borst). No grade, verdict, exit or data moved.
- **Live Spine: ONE client feed (borst 2026-12-10 phase 1, 2026-12-11 S2; $0, no new infra; rules `app/lib/labFeed.mjs`,
  hook `app/hooks/useLabFeed.ts`, sources `app/lib/feedSources.mjs`, tests `labFeed.test.mjs` + `labFeedWiring.test.mjs`):**
  every public board the Lab and /proof show is read with `useFeed(url, {everyMs, copyKey, valid, stamp})`: one request +
  one timer per URL per page (the shortest interval asked), NOTHING fetched in a hidden tab, every watched URL refreshed
  at once on visibilitychange / `resume` / `pageshow` / `online` / the app's resume reconnect (`wakeLabFeed`). A saved copy
  (lastCopy.mjs) draws at once, marked "saved copy from N ago"; a failed read never replaces data. `FeedAgeLine.tsx` says
  the age: "updated 2m ago", "… · couldn’t refresh, retrying" (the last read failed), "… · couldn’t refresh" after 3
  intervals (amber), and an unread board says so in words, never "none yet" / 0. ONE url + copy key + check per board in
  feedSources (Wire `nx_wire_last_v1`; table `nx_table_last_v1`, shared by the Hero Table, raw table and Inspector;
  scoreboard `nx_proof_board_last_v1`, aged by its own `asOf` via `stamp`). On it: the Wire, Hero Table, status bar,
  regime line, paper toasts, the coin paper card + history, the drawer's Inspector, the raw market table, /proof (its
  eight boards every 5 min, `PROOF_EVERY_MS`), the graveyard, the carry sleeve, `usePaperJudgments`. A
  moved file has no `sharedJson`, `setInterval` or lastCopy call of its own (test-pinned).
  **`chase`** (borst 2026-12-29, Flow only): the worker serves an up-to-1h-old copy while it rebuilds (`swrServe`), so a reply over two intervals old is asked for again after 8 s, then 20 s.
  **S3: `GET /lab/snapshot`** (borst 2026-12-11; rules `app/lib/labSnapshot.mjs`, route `workers/nexus-lab-api/routes-labsnapshot.mjs`,
  hook `app/hooks/useLabSnapshot.ts`, tests `labSnapshot.test.mjs` + `routes-labsnapshot.test.mjs`): the Strategy Shelf,
  every read block and the logged-out agent preview read ONE request, every 2 min (`SNAPSHOT_EVERY_MS`). Parts, read
  in-process through the worker's own handlers: `board` (/intel/axis-backtest slimmed by `slimBoard`, 382 → 32 KB, Shelf
  rows / names / read blocks identical, test-pinned), `counts`, `halt`, `live` (a count), `judge.<read>` (for each read
  `judgmentNeeded` names). Each part has a sha256 etag; the client sends `?have=name:etag,…` (a query param, no CORS
  preflight); an unchanged part = `{unchanged}`, all unchanged = a bodiless 304. A source that fails / times out (8 s) /
  answers off-shape = `{unread, reason}`, never empty or dropped; the client keeps that part's last data, marked
  (`partStale`, said on screen). Per-request `asOf` stamps are left out of parts so etags hold. Good reads are shared via
  Cloudflare's free per-location Cache API (board/counts/live 60 s, halt 30 s, judgments 5 min; a slow judgment fills it
  after the request gave up); a failed read is never cached. `/agents/live` now names `unread: ["humans"]` when the
  opted-in list won't read (it used to drop them silently). The feed speaks it via `watch(url, {request, merge})`.
- **No lens strip (borst 2026-11-20, "fold the old lens strip into the table and the coin drawer"):** Lab home's chip
  strip is gone. `app/lib/intelLenses.mjs` is now the BOARD registry (ids kept so `/lab?lens=<id>` still opens one): each
  board has a `home` (`wire` = All headlines, The week ahead, World events; `table` = Funding / Venues / Positioning /
  Forecasts, each also behind its column's "Full board →", + Q Signals and the Market tape) and opens under the table
  (`DeepBoard.tsx`, one at a time, Close). Per coin, every one is already a lens in the drawer. Test-pinned: no
  `<IntelLenses`, every board rendered, every opener at its home.
- **Folds (2026-11-05):** Lab home's Briefing (`nexus_briefing_collapsed`, folded unless the viewer chose "0") and Board
  (`nx_board_open`) start folded. Spot's Cross-chain card is folded (`nx_xc_open`) but opens itself for a bridge prompt
  (`xcPreset`) or a transfer still moving (`hasTransferInFlight`: tracking only runs while the card is mounted).
  Header "Total value" reads "Orderly balance" (`common.totalValue` in `public/locales/extend/en.json`; also the SDK's
  trade/portfolio asset panels, same number).
- **Trading Log tab** (`TradeLog.tsx`, borst 2026-11-26, rules `app/lib/tradeLog.mjs`, tested): the account's closed
  Orderly positions (`/v1/position_history?limit=500`, realized P&L as Orderly reports it) by local day. One win rule
  everywhere (P&L > 0; $0 = flat, in neither filter); the calendar card = the MONTH on screen (`monthStats`; it used to
  print all-time P&L beside the month's days); TODAY works; prices via `fmtPrice` (4 sig figs under $1, never "$0.00");
  search = coin, "2026-11-05" / "nov 5" / "11/5", or a month; the day view = net, best / worst trade, net per coin, hold
  time; `coverageLine` names Orderly's 500 cap. Direction in its side's colour, no decorative dots, no filling bar.
  **One summary, three views** (borst 2026-12-18): the list view's bar, the calendar's month and /portfolio read ONE rule,
  `daySummary` / `listSummary` / `dayAmount` in `app/lib/pnlCalendar.mjs` (P&L, win %, days, green / red / flat; a $0 day or
  total = flat "$0.00", never green; a row with no close time counts nowhere); `monthStats` is gone. Parity on 400 seeded
  trade sets in `pnlCalendar.test.mjs`.
- **Analytics tab** (`AnalyticsView.tsx`, borst 2026-11-26, rules `app/lib/analyticsRules.mjs`, tested): rows sorted
  oldest → newest once (`chronological`; the curve + bars plotted Orderly's own order under an "oldest → newest"
  label); every dollar signed (`perfRows`: avg loss / worst trade used to print "$13.70"); NO Sharpe / Sortino (uneven
  dollar trades; YOUR RECORD carries expectancy / PF / payoff / drawdown); best hours = hours with ≥ `SLICE_MIN_TRADES`
  trades by net $ (`peakHours`; one lucky trade used to top it), the strip in ink by count; weekdays vs weekends with
  "—" for none (`weekSplit`); win rates in ink; ONE strengths / leaks list (WHERE THE MONEY GOES; the edge card's own
  3-trade list is gone); the 500 cap named (`coverageLine`). The deep fold's PERFORMANCE ANALYSIS card is gone (dupes).
