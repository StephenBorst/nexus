---
paths:
  - "app/pages/perp/**"
  - "app/lib/{simple,chart,candle}*.mjs"
  - "app/hooks/{useSimpleOrders,useCandles,useTradeMode,useAppResumeReconnect}.ts"
  - ".yarn/patches/**"
  - "app/styles/theme.css"
  - "public/tradingview/chart.css"
  - "app/components/AccountSetupErrors.tsx"
  - "app/components/TradeDeskSwitch.tsx"
  - "app/components/PriceFeedDot.tsx"
  - "app/components/candleEngine.ts"
  - "app/lib/{accountSetupError,marketFees,orderlyFeatures,priceFeedWatch,pricePill,quietMarkets,tradeDesk,fourHourBars,fundingLine,mwaTrace,orderReply,quickTicket,trailStop}.*"
---

# Trade (/perp): Simple, Pro, fees, wallet setup

- **SDK = 3.5.0** (all `@orderly.network/*` aligned; `trading-points` stays 2.0.2). Since 3.3 every SDK feature is ON
  unless explicitly false: **Orderly Predict is OFF** via `features={ORDERLY_FEATURES}` (`app/lib/orderlyFeatures.mjs`,
  test-pinned). Orderly sunset Predict 2026-12-25: 3.5.0 hard-codes `useFeatureEnabled("prediction")` false (the flag is
  @deprecated, kept; the test fails if a later SDK drops the hard-code). `@orderly.network/prediction` is still a
  transitive dep. We never built a Predict screen; `/predict` + `/prediction` 301 to `/perp` (`_redirects`, the only
  permanent redirects, pinned by appRoutes.test.mjs). **Skipped (borst, 2026-11-06): don't pitch or build it.** Read then: BTC 5-min binary rounds, ~1.5% taker
  fee (builder keeps user rate − tier base), US block is the front end's job, settlement can be recorded by hand, likely
  conflicts with Google Play's binary-options rule (our Android app is the live site). After any SDK bump re-check the
  `Transfer.DepositAndWithdraw` injectable (Other chains tab), the build's amplitude/trim guards, and `features` defaults.
- **A market with no trade in 24h never prints $0.00** (borst 2026-12-31, `app/lib/quietMarkets.mjs`, tested): Orderly sends open 0 / close 0 for it, and the SDK printed that. It shows its mark and "--" for
  the change, stays in the full list and in search, and is left out of the New listings card. Two yarn patches (`hooks`, `markets-core`) call the global main.tsx installs; an SDK bump must re-make them.
- **Simple | Pro** (borst 2026-12-23, the /perp redesign; tests `tradeMode`, `candleChart`, `simpleTrade`, `simpleTicket`, `openOrders`): the
  device's pick is `nx_trade_mode_v1`, **Simple is what a device opens on until it taps Pro on the switch** (`setTradeMode(…, false)` = sent
  there for one job, never remembered). `Symbol.tsx` picks `ProView` (Orderly's page
  + the LAB / read / risk strips, which left Layout.tsx) or `SimpleView`; each is its own chunk (`pages/perp/views.ts`, one loader for
  lazy() and the boot preload), so Simple never downloads Orderly's trading page: nothing under Simple may import
  `@orderly.network/trading`, `ui-*` (but `ui-connector`, the connect button) or `markets` (test-pinned). The time-stop reminder brings the whole Bracket Ticket with it, so both views load it through `TimeStopSlot`, only once an account is
  connected. "Can this account trade" = `tradingOn` (simpleTrade.mjs), never `status >= 5`: a QR-linked phone is −1. In every gate `/perp` = Simple and
  `/perp pro` = Pro: the bundle budget, the CLS targets, viewport360 (`checkSimplePhone`, `checkSimpleDesktop`).
  Simple = one header row (coin, mark, 24h, switch) · 1m / 5m / 15m / 1h / 4h / 1D / 1W (opens on 15m) · our SVG candles · ticket · positions · open orders · `Read ETH →`. Nothing
  is stacked above the chart. **From 1024px** (`.nx-simple` grid, index.css): chart and ticket are two panels side by side, positions under the chart,
  the ticket stays in view while they scroll; the window alone sets the chart's height, so nothing the ticket does moves it. Below 1024px, one column.
  TradingView's footer credit is hidden there (`nx-tv-credit`): these candles are ours. **What only Pro can do:**
  opening isolated margin, TWAP, share cards. Copy that sends people to one of those says "in Pro".
  **The ticket** (rules `app/lib/simpleTicket.mjs`; `useSimpleOrders.ts` is the only file that sends): Market | Limit, size = the
  position's VALUE, 25 / 50 / 75 / Max from Orderly's own max-size maths at the leverage picked, one TP / SL row, est. liquidation + fee.
  Two taps place (one if Pro's "Order confirmation" is off; the slippage cap is Pro's setting too, 1% default). The second tap sends
  exactly the order the button names and lapses after 8 s or on any change. Any unread or stale source = no order (`waitingFor`). Leverage
  changes nothing until an order is placed. Cross margin only: an isolated market goes to Pro. TP / SL rides inside the entry as one
  Orderly BRACKET, never a second call. **A lost reply is looked up by our own `client_order_id`, never re-sent and never called "nothing
  placed"**; a 5xx is a lost reply (`orderReply.mjs`, shared with the Bracket Ticket). The result prints ABOVE the button (under it, the
  phone's bottom bar covers it). Close = 1 tap, whole position, market, reduce only, no slippage cap, as Pro. Cancel = 1 tap; an exit is
  named "TP / SL", never as an entry. Account status −1 (a phone linked by QR) can trade (`tradingOn`).
  **A stop on an open position** (borst 2026-12-23; card rules `app/lib/simpleStop.mjs`, box + run `simpleStopRun.mjs`, `StopBox.tsx` loaded on the first
  tap, tested `simpleStop.test.mjs`): each position card has Set a stop / Move stop and, when it can rest right now and beats the stop there, Breakeven.
  **Breakeven = the price that pays back BOTH taker fees, never the entry** (slippage and funding aren't in it). Right before sending, what rests at Orderly is
  read again: a stop that covers the position is EDITED in place (`PUT /v1/algo/order`, its take profit untouched), else ONE position stop is placed; unread =
  nothing sent. "Set" is said only once Orderly's list shows it there. A stop with a limit price, or one that fired = Pro.
  A leg that was switched off keeps its price at Orderly and is NOT an exit (`restingExit`, riskDesk.mjs). No automatic breakeven: Orderly has none, and a tab can't promise one.
  **A take profit on an open position** (borst 2026-12-23; same files, same box: `StopBox exit="tp"`, `profitCard`, `profitBox`, `runRemove`, tested
  `simpleProfit.test.mjs`): Take profit / Move TP, chips +2 / 5 / 10% of the PRICE from your ENTRY (one already passed is off), Remove = 1 tap. **Orderly keeps
  ONE position TP / SL a position, and an edit can't add a leg that isn't there.** So an exit with no leg to move goes in as an order of its own BESIDE what
  rests: a take profit sized (`TP_SL`, the position slot stays free for a stop; but the position slot when the stop is itself sized, since the SDK hands the card
  only the newest sized order), a stop sized when a take profit holds the slot. No take profit action cancels, edits or replaces a stop (1,500 seeded boards).
  Remove cancels the order only when nothing else is armed in it, else switches that one leg off. A sized exit doesn't grow with the position: said when set.
  Not known from here: whether Orderly drops a sized exit by itself once the position is closed.
  **A trailing stop on an open position** (borst 2026-12-24; Orderly's own `TRAILING_STOP`, so it works with the page closed; read in `app/lib/trailStop.mjs`,
  box + run in the same `simpleStop.mjs` / `simpleStopRun.mjs` / `StopBox exit="trail"`, tested `trailStop.test.mjs`): Trail / Move trail, a distance in % (0.1 to 5,
  Orderly's limits) or $, chips 1 / 2 / 3 / 5%, the price it starts at + the P&L there after fees, that level dotted on the chart. It starts at once (no start
  price: Pro has that), closes the whole position at market on the mark, reduce only. A move EDITS the one resting (`PUT`, re-sized if it no longer covers the
  position); an edit can't switch % ↔ $, so the unit is locked until it's removed. A move that would sit past the price now = blocked ("Too tight right now"). It never
  touches a fixed stop: both rest, whichever is hit first closes. **A trailing stop that covers the position IS a stop on every screen** (`positionRisk(row, { orders })`, orders from
  `useTrailingStops`; without them a trailed position reads "no stop"). Its level = the better of Orderly's `extreme_price` and the live mark: pass the mark wherever it is printed.
  Not known from here: whether an edit keeps the recorded high / low, and whether Orderly drops it once the position is closed.
  **Leverage is typed or tapped** (borst 2026-12-23, `leverageBox`): whole numbers, 1 to the market's own max (1 ÷ `base_imr`; 10× on most), printed
  beside the box. Over it = set to the max, said (the box keeps the typed text until it loses focus:
  clamped while typing, a 25 typed after a 100 became 10025 and sent 100×); a fraction rounds down, said; blank = no order, never the account's behind an empty box.
  A coin Orderly has no leverage for starts at 1× (as Pro), and the order sets it.
  **Ticket layout** (borst 2026-12-23): every control in the ticket + the candle sizes has a 44px tap area on a phone (`::after`, no added height: the main
  button must stay above the bottom bar at 360×800). Above the button (2026-12-25): `facts` = Avail · Margin · Est. liq · Fee, each once,
  shown at all times with an account (dashes before a size, so the button stays put) and in the preview only once there is a size; under them `note` = a day of funding, or what the order closes. No wallet = no Positions block. "Confirm Long / Short" wears the side's colour.
  **A link that names no side opens with neither picked** (borst 2027-01-01, `simpleTicket` with `side: null`, tested): Boards, Macro, the coin panel, Q Signals, /intel: any `src=` or
  `view=simple` link without `side=` (`openingSide`, quickTicket.mjs). No order, no exits, no chart lines until Long or Short is tapped. Long is picked only on a plain visit and from
  /markets, whose Trade names it. A board's filter never picks a side (`boardTradeHref`).
  **Quick trade** (borst 2026-12-23): TP +2 / 5 / 10% and SL −1 / 2 / 5% chips = a move of the PRICE from the entry, never of the margin. A tapped one
  follows the price until the order is armed, then stays (`armed`); typing takes over. The $ beside each = after the fee in and the taker fee out.
  Limit opens on today's mark every time; its button is **Mid** only while a live `<symbol>@bbo` pair is in (`useBestPrices`, `midPrice`: never
  rounded across the spread), else it says **Mark**. Avail = the SDK's free collateral, only once the balance is read. **No wallet = a preview**
  (`preview`): 2×, `ASSUMED_TAKER_BPS`, an account holding only this trade's margin, said under the button; it never has a plan, so nothing can be sent.
  **Funding** (`app/lib/fundingLine.mjs`, tested) = one line on the ticket and the position card, "Funding: you pay about $0.40 a day": the rate from
  the 5 s `/futures` rows (the SDK's store is read once a page load), the period the market's own (8, 4 or 1 h). Unread = "Funding —".
  **The line under the chart** (borst 2026-12-25, `marketStats`): 24h vol · OI · funding per 8h, the Lab boards' unit whatever the market's own schedule, + the time to its next payment.
  **Full screen** = our own layer (`.nx-chart-full`; an iPhone has no full screen for part of a page), closed by its × or Esc, everything behind it hidden. The volume bars are a
  muted up / down backdrop put on in candleChart.mjs: `fourHourBars.mjs` is shared with the graders and stays prices only. Unread volume = "—", never 0.
  The Lab's risk panel and Pro's risk line read the same rows (`useRiskDesk(useLiveRows())`).
  **Moving the chart** (borst 2026-12-30; `candleEngine.ts`, `chartView.mjs`, tested; `useCandles.ts`): TradingView Lightweight Charts v5 draws it and owns the gestures, in its own chunk (never
  import `lightweight-charts` anywhere else, or /perp's first load pays for it). Its corner logo is the licence's link to TradingView: keep it. Up / down over the plot scrolls the page until the
  price axis is set by hand; then it moves the candles and Auto (or two taps on the axis) gives the page back. **The library ignores a finger on the price axis while `vertTouchDrag` is off**, so the
  engine turns it on as a touch lands there. Axis = `touch-action: none` always, in CSS. A held finger reads candles, two fingers zoom, two taps reset, → returns to live. Mouse: drag, double click,
  Ctrl / ⌘ + wheel (plain wheel in full screen). O / H / L / C / Vol is one line over the plot. 500 candles first, 900 more a page near the left edge.
  **The candles are Orderly's bars exactly as sent**, re-read every 15 s; the dashed line is the live mark. Never carry the newest bar
  with `/futures` `24h_close`: it lags (47,000 vs a 47,215 bar) and draws a move that never happened. Hours = the viewer's zone, 4h and
  daily = UTC days. **Your levels are drawn on them** (borst 2026-12-23, `app/lib/chartLines.mjs`, tested): entry, liquidation (amber), resting orders
  and their TP / SL, and the ticket's own limit / TP / SL while typed (dotted). Labels sit left on their line; one that would flatten the candles
  (`LINE_STRETCH` 1.8) waits at the edge with an arrow. Only levels that already exist on the page, never a suggested one. Nothing to trade with =
  the button is Deposit; a size over the max prints no liquidation price; an unlisted link goes to the coin's real market or says so.
  **A sized TP / SL covering the whole position IS its stop** (`positionRisk`, riskDesk.mjs, every screen): Simple's own exits carry a size, and read
  as "part of the position" before; more than one resting = "several", never "no stop". The coin's name is never the part of the header that gets cut ("-PERP" goes first). Sides in ink; green / red = price
  moves and P&L. Unread, reading, not enabled and flat are four different lines, never "no positions".
- **An account has two fee sets** (borst 2026-12-26, `app/lib/marketFees.mjs`, tested): crypto (`futures_*_fee_rate`) and RWA (`rwa_*_fee_rate`), both bps on `/v1/client/info`.
  `marketFees(info, symbol, useRwaSymbolsInfoStore())` is the ONE place a rate is picked (Simple's ticket, position cards + Breakeven, the Bracket Ticket): RWA = the market is on Orderly's own
  `/v1/public/rwa/info`, never a list of ours; no RWA rate = the crypto one; list unread = the higher of the two. No other app file may read those fields (test-pinned).
- **Perps | Spot in the Trade tab** (borst 2026-12-24, `app/lib/tradeDesk.mjs`, `TradeDeskSwitch.tsx`, tested): the phone dock's Trade tab holds both
  desks and opens straight on the device's own pick ("Perps first" / "Spot first", `nx_trade_desk_v1`, set only by its button; switching desks never
  changes it). `/token` lights the Trade tab. The switch sits top right and adds NO row to Trade: on a phone Simple | Pro moved beside the candle
  sizes, because a row put the order button under the dock at 360×800 (viewport360 now fails on that). Nothing is drawn from 1024px.
  **Phone and tablet Simple is its own layout** (borst 2026-12-28, back to e807e54 after #1088 to #1096): one header row, no "Perps first" row or LAB strip on
  top, the fold = screen minus the dock. #1088's fuller ticket (order preview, account rows, taller chart) is from 1024px only (`useWide` in SimpleTicket.tsx).
  On a visible height under ~767px the chart shrinks
  (269 down to 220px) so the line under the main button stays above the dock (viewport360 checks 720 to 800). Don't line it up with Spot's card by stacking phone overrides.
  **Spot under 1024px** (borst 2026-12-28): one top row in Simple's header place and height (title left, `Perps | Spot` right, the pill at the same
  coordinates on both desks), no LAB strip, "Perps first" under the swap card, the card's edges on the header row's 12px, the shared dock fade. **On a phone the card
  ends 10px above the dock, exactly where Simple's ticket does** (`.nx-spot-first`, a `min-height` around holdings + card, so holdings use up its spare room and a taller
  form just grows): the controls take the spare height up to a cap, then auto margins split the rest evenly. Markets starts at the fold. No spacer. A coin with no spot pool keeps its short card. A new row in the
  card joins that set, or one gap opens up. Tablets and desktop: as tall as its content. Gate: viewport360 `checkSpotPhone`.
- **Pro on a laptop** (borst 2026-12-23, `.yarn/patches/@orderly.network-trading-*`, two numbers in Orderly's desktop layout): its 1,440px page floor
  is gone and the chart may narrow to 440px (was 540), so the order form fits from 1280px, with a scrollbar and with dragged columns; 1,500px and up
  is unchanged. An SDK bump must re-make the patch: viewport360 fails if a column or a control in the form is cut at 1280 or 1440 (`checkProDesktop`).
- `TradingPage`/`MarketsHomePage` are black boxes: only their props. `disableFeatures={["orderBook"]}` (string literal;
  `key` the page on toggle). Restyle scaffold regions via `classNames={{…}}` + CSS with `!important`.
- **New-wallet setup, cold-phone audit fixes (2026-12-19):** (1) Orderly's connect dialog turns EVERY failed Create
  account / Enable trading into "Something went wrong" (ui-connector `paseErrorMsg` drops the reason).
  `AccountSetupErrors.tsx` (mounted in OrderlyProvider, rules `app/lib/accountSetupError.mjs`) wraps the account
  singleton's `createAccount` / `createOrderlyKey` once and toasts Orderly's OWN `res.message` (network failures named,
  wallet refusals left to the SDK), keeping the last one in `nx_last_setup_error_v1` (step, reason, connector, chain;
  no signature or key). (2) `connector.expired` ("Your previous access has expired", printed for brand-new wallets) and
  `connector.somethingWentWrong` are overridden in `public/locales/extend/en.json`. (4) **Solana on a phone** (borst
  2026-12-25, rules `app/lib/solanaMobile.mjs`, tested; replaced the 2026-12-18 gate and its floating notice): inside Phantom's browser Phantom is the
  normal tile; in any other phone browser the tile reads "Open in Phantom" and opens THIS page there, straight from the tap. **Mobile Wallet Adapter is
  offered on PR previews only** (`isPreviewHost`) until it has connected and enabled trading on a real phone; the Solana library adds its own copy on Android
  when our list has none, so it is hidden by name too. `MwaPanel` + `mwaTrace.mjs` (previews only) name the step it stops on and ask for a new tap when the
  last one went stale (Android opens a wallet app only within seconds of a tap, for signing too); both go once that is settled. **The library's own boxes were dead under
  Orderly's open dialog** (it sets `pointer-events: none` on the body; `watchMwaBoxes`): anything drawn beside that dialog needs `takesTaps`. **Orderly's connector called a
  Solana connect cancelled when approval took over about half a second**: our patch waits for the wallet (`nxSolanaKey`).
  **Why a Solana wallet didn't connect** (`app/lib/solanaConnectError.mjs`, tested): Orderly said "Please switch to a wallet with Solana address." both for an account
  with none and for a wallet the page can't see; each has its own line now, naming the wallet. Phantom is found by its own registration, then `window.phantom.solana`, and
  the shared `window.solana` only when both are missing.
  `.yarn/patches/@orderly.network-wallet-connector-privy-*.patch` carries all four; an SDK bump must re-make it (test-pinned). (5) `/spot` → `/token` 301. (6) WooFi
  opens with `initialLineChartVisible: false` + a disconnected line ("0.0000 is a placeholder").
- PnL posters (`public/pnl/poster_bg_*.png`): keep the left side dark/empty (Orderly overlays text + QR there).
- **Neutral structure on the trade view** (borst 2026-12-11, rules `app/lib/chartTheme.mjs`, tested
  `chartTheme.test.mjs`): every STRUCTURAL colour on the perp page is a true neutral (R = G = B): Orderly's
  `--oui-color-base-*` / fill / gradient-secondary / gradient-neutral triplets in `app/styles/theme.css` (same luminance
  as before, the old `R R R+6` cast removed), the TradingView pane / grid / separator / scale text via `CHART_OVERRIDES`,
  the chart iframe's `--tv-color-*` variables in `public/tradingview/chart.css` (ONE block, pinned equal to `TV_CSS_VARS`;
  the old second block set a purple `#16141c`) and `chartBG` (`#0a0a0a`, also in public/config.js). Green / red ONLY for
  price action: candles, dimmed volume (`CHART_STUDIES_OVERRIDES`), in-chart buy / sell, P&L. config.tsx merges
  `CHART_COLOR_CONFIG` LAST so the SDK's slate defaults never return. `tools/check-palette.mjs` reads these four files too
  (`NEUTRAL_FILES`, no baseline: any tinted structural colour fails).
- **Phone chart scroll** (borst 2026-12-22): `PHONE_CHART_OFF` (chartTheme.mjs) turns off TradingView's vertical touch drag in the
  phone layout, so a thumb on the chart scrolls the page; the desktop wheel still zooms (borst). viewport360 does the real drag.
- **Price-feed pill + watchdog** (borst 2026-12-11; watchdog 2026-12-19, rules `app/lib/priceFeedWatch.mjs`, hook
  `useAppResumeReconnect.ts`, tests `priceFeedWatch.test.mjs` + `pricePill.test.mjs`): Orderly's WS (net 3.5.0) emits only
  `status:change` and has no `getState` / `reconnect`; the old hook listened for `"message"`, so every resume read as
  stale and the pill fired on a healthy feed. Now ticks come from `ws.client.public`'s own `message` event (re-bound on
  `status:change`); every 2 s while visible, a socket silent past the server's 10 s ping (12 s) is closed with the SDK's
  code 3888 (it reopens + re-subscribes), a closed one reopened via `reconnectPublic` after 3 s, backoff 4 → 30 s. Hidden
  time never counts as quiet. The pill ("Live prices paused · tap to retry", the PRICE socket, never the wallet) shows
  only after 15 s quiet in view; after 10 s it folds into a quiet amber dot in the header (`PriceFeedDot.tsx`, left of
  the bell, `pausedView`) that stays until a price message arrives; a tap on either reconnects now + wakes the Lab feed.
  **Private socket too** (borst 2026-12-20): the same watchdog runs on `ws.client.private` (`reconnectPrivate`, own
  backoff; no pill for it). The Bracket Ticket trusts balance + positions only while `useWsStatus` is connected AND the
  private socket was heard within `ACCOUNT_FRESH_MS` 15 s (`accountFresh`, `feedTicks.privateAt`; never heard = stale,
  fail closed). The SDK runtime names are test-pinned against node_modules.
