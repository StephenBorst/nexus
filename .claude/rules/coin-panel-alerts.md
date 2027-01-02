---
paths:
  - "app/components/{MarketDrawer,InspectorSections,CoinPaperRuns,CoinCrowd,OiVenues,PriceAlertsBox,SignalsNavButton,LabPulseChip}.tsx"
  - "workers/nexus-lab-api/{push,webpush,priceWatch,marketWatch,walletWatch}*.mjs"
  - "workers/nexus-lab-api/routes-{market,pulse,bell,push,pricealerts}*.mjs"
  - "app/components/MarketStripBar.tsx"
  - "app/pages/perp/ProView.tsx"
  - "app/lib/watchStore.ts"
  - "app/pages/lab/WatchlistPanel.tsx"
  - "app/lib/{callPulse,coinCrowd,inbox,marketDrawerEvent,marketStrip,oiVenues,priceAlerts,marketAlerts,callHandoff,marketRead,recordShare,sharedJson,signalProgress,signals,unusualMove,watchlist}.*"
  - "workers/nexus-lab-api/{alertBars,routes-oivenues,signal-delivery}.*"
---

# The coin panel, pulse, bell, pushes and price alerts

Named below but no longer in the code (history only): `NotificationBell.tsx`.

- **Lab pulse** (`GET /calls/pulse`, `routes-pulse.mjs`, rule `app/lib/callPulse.mjs`, 5-min KV cache, CORS `*`):
  open calls (entry traded) + graded in 7 days + the last grade + the /proof headline read from the scoreboard's
  own cache (`axisbtCacheKey`). **People and our engine callers counted APART, never blended** (borst 2026-11-05):
  top-level = people, `engines` = the wallets in worker var `ENGINE_CALLER_ADDRESSES` ("Ember", "Ember M", the Bankr scanners' `0xbce4…f432`, our sealed in-house signal `0x76A2…B17B` since 2026-12-26: a sealed read's wallet is always an engine, test-pinned); both house callers (`HOUSE_CALLER_ADDRESS`, `HOUSE_CATALYST_ADDRESS`) left out; no copies. Rows carry the
  caller's display name (`caller`) + `engine`; a week with no people (`showPeople`) leaves the people part out of the strip, the share post, the card and /proof's first paint; `engineRecords` = each engine's all-time graded record (graded, wins, net R; since 2026-11-16 EVERY engine wallet with
  a Lab record gets a row, + `posted` and `lastPostedAt`, pulse v6)
  → /proof's "Our engine callers" fold (losses included, "not a signal service"). Each engine row carries a plain
  line of what it trades (`ENGINE_NOTES` in proofCopy.mjs, keys pinned to `ENGINE_CALLER_ADDRESSES`). Public names (borst
  2026-11-06): `0x3b2c…bfe4` = "Ember", `0x493d…c086` = "Ember M" (Ember's breakout track). `0xd9f7…b449` was "Engine A"
  (STOPPED mid-October 2026; the A/B comparison is CLOSED as not runnable, engine-ab-prereg.md Results 2026-11-07). Since 2026-11-08 it is "Apex Tape", discretionary manual calls (borst 2026-11-07): worker var
  `PERSON_FROM_ADDRESSES` (`addr@ISO`) counts it as a PERSON only for calls with server `publishedAt` ≥ that date; its
  older bot calls count nowhere (`parsePersonFrom`, callPulse.mjs). No engine row for it on /proof. A
  name lives in the wallet's own profile (PUT /profile, its Lab signature), never set by us. Each row shows "last graded Nd
  ago" (`lastAt`), so a quiet engine reads as quiet. A new engine wallet goes in that var, or it counts as a person. Feeds the Trade/Spot strip
  (`LabPulseChip.tsx`, → /proof), the Wire's call rows and the landing hero's record panel. Lab home has NO Calls panel
  (removed borst 2026-11-21: home = Wire → table → risk → Watching → briefing → board). A quiet week shows the last grade's age, never a fake number.
  **Paper run page** (`/proof/paper/:axis`, 2026-11-12, borst: "no running dollar pnl"): `GET /signals/paper-run/:axis`
  (`routes-paperrun.mjs`, rule `app/lib/paperRun.mjs`) = the read's paper wallet as n of 30, TP/SL/time-stop counts and
  each trade's R; NEVER a dollar figure, size, or a sum/average of R until the 30-trade judgment (`paperJudge.mjs`, bps after fees).
  R = move ÷ `sl_percent` (exec stamps it on paper rows from 2026-11-12, record only), else by the contract (TP +1.5,
  SL −1, labelled). Link card from `functions/proof/paper/[axis].js` (live count; no paper wallet = real 404).
  That Function also swaps index.html's boot screen for a static copy of the run (`paperRunSnapshotHtml` + `withSnapshot`,
  pinned to the boot markup by test; React replaces it on mount) and reads lab-api through a 60 s edge cache. The open
  trade is a table row (number, entry, tape; "Open", R "—" until it closes).
  `signals` (pulse v5, `app/lib/signalProgress.mjs`) = reads served TRADEABLE/PAPER with positive exit net + the paper
  wallet's lifetime trade COUNT vs `PAPER_MIN_TRADES` 30 (`paperWallet` on the registration, `readPipeline.mjs`; no state =
  null "unread", never 0; never a paper P&L). The last good {headline, signals} sits in `calls:pulse:board:v1` ≤6h, so a cold
  scoreboard cache no longer blanks the landing. /proof's FeaturedLead prints the same line under the headline.
  **Caller pipeline:** /proof's "𝕏 Share this week's record" posts `recordShareText` (`app/lib/recordShare.mjs`: pulse counts,
  people and engines apart, the cleared read's paper count; unreadable pulse = no link). The post links
  `og.nexustradinglabs.com/share/record?v=<day-hash>` (`recordShareLink`), which unfurls into the 1200×630 card
  `/og/record.png` (`routes-recordshare.mjs`, `recordCard`; counts only, no green/red; an unreadable pulse = an honest
  "counts unavailable" card that claims nothing about the signals) and forwards people to /proof.
- **Market drawer (borst 2026-11-14):** every lens on one coin in one panel. `openMarket("ETH")`
  (`app/lib/marketDrawerEvent.mjs`) from anywhere; `CoinLink` turns a coin name into that tap (Board, Smart Money,
  Forecasts); `MarketDrawer.tsx` is mounted once in App. One request: `GET /intel/market/:coin` (`routes-market.mjs`)
  composes /intel/mispriced, /signals, /smart/consensus, /theses/consensus, /intel/forecasts/:coin,
  /intel/catalysts-board, /calls/pulse and /intel/axis-backtest through the worker's OWN handler in-process (the default
  export is the named `worker` object), 60 s cache, a failing board = that lens unread. Rules `app/lib/marketRead.mjs`:
  inputs only, no tally; each lens prints its nearest graded relative's live grade or "not graded"
  (`fadeGrade.mjs lensGradeLine`). **Market alerts** (`app/lib/marketAlerts.mjs`, runner lab-api `marketWatch.mjs` on
  the */5 cron): "Alert me on ETH" in the drawer; push switch `markets` (OFF by default) + ≤10 coins on the device
  record; fires only on a CHANGE (funding stretched, 2× consensus formed/flipped, forecast ±15 pts, or an UNUSUAL MOVE),
  first look = baseline; tap opens `/lab?tab=intel&market=ETH`. **Unusual move** (borst 2026-11-23, rules
  `app/lib/unusualMove.mjs`, tested): the coin's 4-hour move past its OWN 10th / 90th percentile of 4-hour moves over 90
  days (Orderly hourly bars, overlapping windows, ≥ 500 samples, lines kept 6h per coin in LAB_STORE `move:lines:v1:{COIN}`;
  the move now from the last hourly bars each run, paced). Measured, never the ProjectionBand's bell-curve 25–75% box
  (crossed half the time by construction). Once per side per coin per 4h (`moveDue`, stored as `um` in
  `push:marketseen:v1`); unread bars = no alert. Message says how rare in words + "A move, not a signal." **Speed:** `sharedJson` (`app/lib/sharedJson.mjs`) shares one
  request per URL for 30 s; the FADE line reads `GET /intel/fade-grade` (not the 200 KB scoreboard). Lens reads to
  grade exactly: `docs/research/lens-reads-prereg.md` (A `smart_consensus_2x` signed 2026-11-14, counts from 2026-11-15; B unsigned).
  **Drawer → call** (`app/lib/callHandoff.ts`): "Post a call" asks Long / Short IN the drawer (it never picks one),
  hands off by a call link (`callLink.mjs`), which opens a draft with `sideChosen` (the WATCH gate keeps the trader's pick) + `build` (the Thesis
  Engine builds at the 1.2× ATR stop on arrival, `pendingDraft`), levels of the last coin cleared, no machine note.
  **Watching** (`app/lib/watchlist.mjs`, store `watchStore.ts` key `nx_watchlist_v1`, panel `WatchlistPanel.tsx` above
  the briefing on Lab home): ☆ Watch in the drawer (this device, no wallet/push, ≤10); one request `GET /intel/markets?coins=`
  (routes-market.mjs `handleMarkets`: mispriced + smart + forecasts read once, `marketSnapshot` per coin, 60 s cache);
  each row = price, 24h, the move since the last look + the alerts' changes (`marketTransitions`); first look = baseline;
  tapping a row opens the drawer and marks it seen.
- **Coin drawer polish** (borst 2026-12-24; wins over older lines here on the panel's buttons, history and words): Trade · Post call ·
  Watch + the Bracket ticket button are one pill (`nx-pill-silver`, "first call" is gone). PAPER HISTORY = ONE fold ("76 closed · 19
  strategies"): closed, won / lost, net R, then By strategy (default, best net R first) | Trades. Every R is AFTER taker fees + funding, priced by /proof's
  own `tradeUsd` on its own records (`paperHistory.mjs`): net R over all coins = /proof's All time ÷ $100 (test-pinned). Its own route
  `GET /intel/paper-history/:coin` (one stored build for every coin, 3 min), read while a coin panel is open; never put it on the Wire.
  PAPER RUNS prints the same after-costs R for its last trade, or none. Green / red on an R only. Vol is said only when not NORMAL. Short names =
  `app/lib/strategyNames.mjs` (a new registration adds its line, test-pinned). On screen: strategies, never "reads". **One name map app-wide** (2026-12-24): the
  toasts, `readTitle` (Autopsy, Studies, the weekly card, the share card) and the panel all read it; never build a name from an id.
- **Open interest by venue** (borst 2026-12-24; rules `app/lib/oiVenues.mjs`, route `GET /intel/oi-venues/:coin` `routes-oivenues.mjs`, UI
  `OiVenues.tsx`, tested): Orderly, Hyperliquid and OKX side by side in the coin panel for the 19 recorded coins, never added up. The 24h
  change is in COINS and is "—" until a reading a day back exists; a last reading > 2h old shows its age and no change. Display only.
- **Callers on the coin (borst 2026-11-20, rules `app/lib/coinCrowd.mjs`, `app/components/CoinCrowd.tsx`):** every coin
  panel (drawer + dock) shows "Callers on X · N positioned · M open calls · K takes this week": `GET /theses/symbol/:coin`
  (the Spot strip's route: open positions + active public calls, each caller's graded record via `callerRecordLine`, rows
  → `/feed/trader/:w`) and `GET /takes/hot` filtered to takes whose `sym` names the coin (UNGRADED, labelled). A plain
  count, never a crowd side (test-pinned: no lean / long-short counts); an unread source says "unread", never 0.
- **Trade page read (2026-11-14, `MarketStripBar.tsx` under the LAB strip in `pages/perp/ProView.tsx`, rules
  `app/lib/marketStrip.mjs`):** the coin on screen in one line (funding, smart money, tape) from the drawer's answer
  (`/intel/market/:coin` now carries `facts`, numbers for the same inputs; cache key `intel:market:v2:`); ☆ watches it,
  "Read ETH →" opens the drawer where the grades are. Inputs only, never a side or a grade on the strip.
- **Web Push** (`webpush.mjs`, `push.mjs`, `routes-push.mjs`): on when secret `VAPID_PRIVATE_JWK` is set (make it ONCE:
  a new key breaks every device). Endpoint allowlist (SSRF). Subscribe/topics need `labAuth`. "On" = the server knows
  the device (`POST /push/status`). Pushes: graded calls, fills/TP1, agent opens/closes (lab-api `*/5` cron, which must
  RETURN before the hourly jobs). Service worker `public/push-sw.js`, scope `/push/`, no fetch handler, no cache.
- **Price alerts you set** (borst 2026-11-23: "all three, a switch each" + "Share button"; rules `app/lib/priceAlerts.mjs`,
  tested): a level on a coin, set in the coin panel (`PriceAlertsBox.tsx`, drawer + dock), ≤ `PRICE_ALERTS_MAX` 20 armed a
  wallet, 0.1–50% from the mark the SERVER reads (`alertBars.mjs readMark`); `dir` = above/below from that mark. Routes
  `POST /alerts/price/:wallet[/add|/remove|/channels]` (`routes-pricealerts.mjs`): Lab-signed, the LIST is private too
  (levels say where positions are); list key `palert:{w}` written only there under NexusLock `palert:{w}`; index
  `palert:index` under `palert:index` (full = drops wallets with nothing armed). Runner `priceWatch.mjs` on the */5 cron:
  Orderly's 1-MINUTE bars since its cursor (−2 min, ≤ 6h back) per coin once (mapLimit), so a wick counts; the minute
  the alert was set never counts; fires once (`crossedIn`), stamps `palert:fired:{w}` (runner-only key) BEFORE notifying;
  a coin whose bars didn't load keeps the cursor (re-read next run). Delivery = notification type `price_alert`: the
  panel's list always (the fired row with its minute + price), the phone behind push topic `prices` (ON by default:
  setting an alert is the opt-in) AND the alert's own `channels.phone` (`appendNotification` opts `push:false`), Telegram
  behind `channels.telegram`. **Share** = a button on a fired row (X intent + copy link), never automatic:
  `GET /share/alert?c=&l=&d=&t=` + `/og/alert(.png)` (`routes-alertshare.mjs`) re-read Orderly's 1-minute bars at `t`
  and draw "moved above $X" ONLY if a bar there did (`verifyCross`; an edited link = "didn't move … then", NOT
  VERIFIED); 15-minute closes 18h before → 6h after, the level as a dashed line, the minute as a ring; bone, no
  green/red; a verified check is kept in KV (`palert:share:*`). Facts only: no direction, no advice. The fired alert
  also lands in the bell's **Yours** tab (below).
- **Wallet move alerts** (2026-11-14, `workers/nexus-lab-api/walletWatch.mjs`, */5 cron): a starred Smart Money wallet
  (`sm:wl:{caller}`, index `sm:wl:index` kept by the watchlist POST) opening/closing an Orderly position (`sm:ord:events`,
  the board's hourly diff) → a `wallet_move` note to each watcher with the wallet's X-Ray tier (`recordWords`); bell
  always, phone under push topic `wallets` (OFF by default), ≤5 a run each; cursor `sm:follow:cursor:v1`, first run =
  baseline. Hyperliquid wallets: board only.
- The nav bell is `SignalsNavButton.tsx`. Before adding UI to a component, grep that something mounts it.
  **Yours tab (borst 2026-11-23, rules `app/lib/inbox.mjs`, tested):** the wallet's own `notif:{w}` list (price alerts,
  calls graded / filled / TP1 / +0.5R / expired, agent trades, follows, copies, market + wallet alerts), which NO screen
  read before (`NotificationBell.tsx` was never mounted). Read with `POST /notifications/:w` + the Lab signature, ONLY by
  itself while that signature is already held (`cachedLabAuth`; the bell never prompts), else "Show my alerts" signs
  once; polled 2 min. Badge = unseen signals + unread yours; the bell opens on Yours when something of yours is unread;
  opening the tab marks rows read (`PUT …/read`). Labels = push.mjs TITLES word for word (test-pinned); a tap stays
  in the app (`inboxHref`: the row's own "/" path or its call under the AUTHOR's wallet); a fired price alert carries
  Share on 𝕏 / Copy link (`inboxShare`, the verified card).
  **The bell, graded (v2, borst 2026-11-14, rules `app/lib/signals.mjs`, route `GET /intel/bell` routes-bell.mjs, 60 s
  cache):** every row carries `graded`: READ rows (a registered read with a paper wallet opened a paper trade, or closed
  one in the last 24h; served stage, n of 30, out-of-sample events / mean R / beats-random %) lead; funding rows carry the
  plain fade's live grade as the nearest relative; MOMENTUM = facts + "Not graded"; TIER = from the wallet's X-Ray record.
  No advice copy ("room to run", "lower-risk entry"), no tally, no money-green. **The hourly Telegram push sends ONLY a
  READ row** (`pushPick` / `pushText`, signal-delivery.mjs; reason `no_registered_read_acted` otherwise), never an
  ungraded fade or momentum row.
