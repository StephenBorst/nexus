---
paths:
  - "app/pages/lab/{ThesisView,LiveRead,CallStarts,RiskDeskPanel}.tsx"
  - "app/components/{BracketTicket,TimeStopReminder,PositionRiskLine,PositionCallButton}.tsx"
  - "app/hooks/{useBracketTicket,useBracketExec,useRiskDesk}.ts"
  - "app/lib/{bracket,quickCall,riskDesk,thesis}*.mjs"
  - "app/lib/callHandoff.ts"
  - "app/lib/{callLink,positionCall,quickTradeGuard,coinRegime,ticketMacro,timeStopReminder}.*"
  - "workers/nexus-lab-api/routes-market.*"
---

# Thesis Engine, Bracket Ticket, hand-offs, risk desk

Named below but no longer in the code (history only): `QuickTrade.tsx`, `TradeChart.tsx`, `quickTradeRules.mjs`.

- **Risk desk (2026-11-15, rules `app/lib/riskDesk.mjs`, read `app/hooks/useRiskDesk.ts`):** the connected account's
  open positions from the SDK (position stream, collateral, est. funding, each market's `funding_period`), in the
  browser only (test-pinned: no fetch). Per position: liquidation % away (≤5 = warn, ≤10 = watch), what the resting
  full stop loses (a stop past liquidation never fires = warn, and counts as uncapped), funding $/day. The book: exposure
  ×, net, at your stops % of account, same-side bunching. Lab home "YOUR OPEN RISK" (`RiskDeskPanel.tsx`, pure
  `RiskDeskView`) + the Trade line under the market read (`PositionRiskLine.tsx`). Facts, never advice or a grade.
- **Bracket Ticket after-fees line (borst 2026-12-20; `app/lib/bracketNetRR.mjs`, tested `bracketNetRR.test.mjs`):** a read-only
  row under Size: reward to risk before and after a round-trip taker fee, and a quiet note (in ink: this component is pinned ink-only, no amber) when the fees at the stop are
  25%+ of the stop distance ("Fees eat ~28% of your stop distance."). Pure math on the levels already shown; it feeds nothing
  in `ready`, `button`, `plan` or the freshness gate. The rate is the connected account's own taker rate on that market (bps; `accountTakerBps` in
  `bracketNetRR.mjs`), worded "At your X bps taker rate". Not connected, loading, missing or invalid, it falls back to `ASSUMED_TAKER_BPS`
  (paperCosts.mjs, 3 bps a side) and says "Estimate". A failed or missing read is never a 0 fee, and the rate never reaches `ready`,
  `button`, `plan` or the stale-source gate. Entry, stop and target all fill at market on Orderly, so all three legs take the
  taker rate; slippage and funding are not in it. Descriptive only: no verdict on the trade.
- **Bracket Ticket (borst 2026-12-11, proposal #4; rules `app/lib/bracketTicket.mjs`, tested; PR 1 of 4 = rules only):**
  one tap from a Hero Table row / the coin drawer to a live trade on the HOUSE CONTRACT (1.2× 4h ATR-14 stop via the ONE
  ruler `gradedExitLevelsFromHourly`, 1.5R target, 168h time stop), levels snapped AWAY from the entry, size = dollar risk
  ÷ stop distance snapped DOWN (cap `RISK_PER_TRADE_MAX_USD`; a market minimum / margin over 95% of free collateral =
  a refusal naming the smallest risk that works), the book after by `riskDesk`'s own math (`bookImpact`). Submit stays
  off until every source reads (`TICKET_SOURCES`: ATR, mark, market rules, free collateral, positions; each unread one
  named, `unreadLine`); blocked on a venue market (the grader reads plain PERP_X_USDC) or a position already open in that
  market (Orderly keeps one position TP/SL per market). A read is NAMED only when CLEARED (`ticketFrame`); otherwise
  "House contract" + the read's stage as an unnamed fact. Orderly bodies (`ticketOrders`): a MARKET entry tagged
  `nexus_bracket` + ONE reduce-only POSITIONAL_TP_SL (TP + SL children, CLOSE_POSITION, mark trigger; the SL child is
  exec's `backstopOrder` field for field, test-pinned). The call (`ticketCall`): the traded levels, `timeStopH: 168`,
  `startedFrom: "bracket-ticket"` (in `CALL_SOURCES`). Orderly has no time-stop order: `timeStopLine` says so.
  **PR 2, on screen (borst 2026-12-11; words `app/lib/bracketView.mjs`, reads `app/hooks/useBracketTicket.ts`, UI
  `app/components/BracketTicket.tsx`, tested `bracketView.test.mjs`):** a Hero Table row's "Bracket" (`openBracket(coin,
  axis)`, marketDrawerEvent.mjs: parks the coin, opens the panel, `takePendingTicket`) or the coin panel's own button opens
  the ticket first in the panel's scroll. Reads: hourly bars (`/tv/history`, 120h, t in SECONDS for the ruler), the
  market's rules (`/v1/public/info/{symbol}`, max leverage = 1 ÷ base_imr), the mark of exactly that symbol from the live
  feed, the account from the SDK (a balance counts only once trading is enabled AND holdings loaded: the SDK reports 0
  before that; positions once the stream loaded). Loading = "Reading …", failed = `unreadLine`. Side picked by the trader
  (never by the ticket), risk $10 default + chips, leverage 3× default (chips ≤ the market's max). The place button is
  ALWAYS disabled ("Place bracket · not live yet", test-pinned) and nothing in the ticket or its hook posts. Ink only, the
  component formats nothing (test-pinned).
  **PR 3, live (borst 2026-12-11, after his phone check; run + words `app/lib/bracketExec.mjs`, hands
  `app/hooks/useBracketExec.ts`, tested `bracketExec.test.mjs`):** Place → a confirm step (the run in words, Orderly's
  liquidation estimate for the exact order (`bracketLiqEst.mjs`, below); a stop past it, or an unread estimate, blocks) that lapses after 30 s → `runBracket`:
  the Lab signature FIRST (declined = nothing placed) → this market's leverage when it differs (refused = nothing placed)
  → PR 1's MARKET entry via `useMutation("/v1/order")`, `success === true` checked (an HTTP refusal = nothing placed; NO
  answer = "may have reached Orderly", never "nothing placed") → the fill read back from `GET /v1/orders` (FILLED +
  average price; cancelled with nothing executed = nothing open) → PR 1's ONE position stop/target (2 tries) → read back
  from `GET /v1/algo/orders` (our STOP_LOSS trigger exactly; a refused place found resting = placed) → the call via
  `appendToLab` on a CONFIRMED fill only (entry = the fill). **Entry filled + stop/target not placed = UNPROTECTED**: an
  alert box (`role="alert"`, 2 px bone border, never a quiet line) naming market, side, size, fill price and Orderly's
  refusal + a one-tap reduce-only market close of exactly the fill (`closeOrder`); a fill already past a level gets no
  bracket and no call, said; a run that throws = "CHECK YOUR X POSITION NOW". Submit is on only when all five sources
  read AND are fresh (`staleSources`: mark ≤ 20 s, ATR ≤ 15 min with the newest bar ≤ 3h, rules ≤ 2h, balance +
  positions only while Orderly's websocket is connected), one run per opening (`submitLock`, a ref; "Start a new ticket"
  is a tap), Close disabled + beforeunload while in flight, and a run finished after the ticket closed is kept per market
  for the page's life (an alarm also pops `window.alert`). Ink only; the component formats nothing (test-pinned).
  **PR 4, the 168h reminder** (borst 2026-12-11; rules + words `app/lib/timeStopReminder.mjs`, UI
  `app/components/TimeStopReminder.tsx` under the Lab's status bar + under the Trade page's risk line, tested
  `timeStopReminder.test.mjs`): Orderly has no time-based close, so from `APPROACH_H` 24h before the grader's time stop
  (bar 0 = posting hour, or the fill hour for a resting entry; due = hour 168's close) a call whose `startedFrom` is
  `bracket-ticket` (now on `/theses/status` rows, callStatus.mjs) AND an open Orderly position that is that call's (plain
  PERP_X_USDC, same side, average open within `MATCH_PCT` 0.5% of the entry) shows coin, side, hours since opening, the
  UTC due time, a two-tap reduce-only market close of exactly the open size (`closeOrder`) and a Trade link; "Hide for 12
  hours" per device (`nx_timestop_hidden_v1`). No match = silence (closed, flipped, another position: never a guess);
  positions unread (not trading-enabled, websocket down) = one plain line per near call, never a reminder; calls unread =
  a line only when a position is open. A graded row counts only with exitReason TIME. Elapsed hours round DOWN. Ink only.
  **Macro countdown line** (borst 2026-12-11, proposal #5; rules `app/lib/ticketMacro.mjs`, tested `ticketMacro.test.mjs`): inside the
  ticket, ONE line while a scheduled HIGH-impact US release is ≤ 30 min away ("US CPI in 18m · scheduled high-impact release";
  minutes round DOWN, "under 1m" last), nothing otherwise (no placeholder, no height; hidden once the ticket has started). It reads
  the regime snapshot's `nextMacro` through the Lab's ONE regime feed (`useRegime`, GET /intel/regime), so it names the same
  release the status bar's Macro label does; unread / none / already out = nothing. A scheduled fact only: no volatility call,
  direction, liquidation or flow, and it gates nothing (the view is identical with or without it, test-pinned).
  **One tap from the Wire and the Flow map** (borst 2026-12-12; rules `app/lib/bracketHandoff.mjs`, tested `bracketHandoff.test.mjs`):
  a Wire row about ONE plain market now (a read's paper trade, a stretched funding, a trend row, a wallet move, a volume
  surge: `BRACKET_WIRE_KINDS`) carries "Bracket <COIN>" on its kind line (no added height), and the Flow map's selected coin
  carries it beside "Open <COIN> →". Both call `openBracket(coin, read)`, the Hero Table's handoff: the coin panel opens with the
  ticket open, a READ row pins its read (named on the ticket only when CLEARED), and NO side is ever passed (the ticket asks).
  News, graded calls, macro prints, your own calls and venue-suffixed markets offer nothing.
  **The Lab's one order path** (borst 2026-12-11, PR C): Quick Trade is retired and the Thesis Engine's "Trade it" opens
  this ticket (`bracketReady`, quickCall.mjs); nothing else in the Lab posts to `/v1/order`.
- **One-tap hand-offs (borst 2026-12-05, Lab upgrade Phase 2; rules `app/lib/callLink.mjs`, tested `callLink.test.mjs`):**
  every board that starts a call opens ONE link, `/lab?tab=thesis&call=<market>&side=…[&pick=1]&src=<source>&<facts>`
  (`callHref` / `parseCallLink`; `handOffCall` in callHandoff.ts writes it), so reload + back land on the same draft.
  `call` = the EXACT listed key (`PERP_NATGAS_USDC_mythos` keeps its suffix + case; boards resolve server keys with
  `resolvePerpSymbol` first), the form shows the bare coin. `pick=1` = the trader tapped the side on the board (drawer,
  table, Forecast Divergence's pickers): it commits and the bracket builds on arrival. A board's lean (Smart Money
  consensus + live feed, Crowd vs smart money) is a SUGGESTION: silver text, outlined in dashed fog, committed only by the
  trader's tap, which builds at 1.2× H4 ATR (`atrOnArrival` sets the stop knob). The source's numbers ride as `FACT_KEYS`
  facts and show as "STARTED FROM" by a fixed template (`startedFromLine`, no verdict words, test-pinned); they reach the
  note only on "Add to note" (our words never land in a permanent call by themselves). Smart Money's old "◆ plan" wrote a
  sentence into the note with flat 3% / 6% levels and Positioning's "Draft a call" wrote one too: both gone.
  **What-you-saw facts + Proof + the Bracket link** (borst 2026-12-11, PR B; tests `app/lib/handoffFacts.test.mjs`): Every
  market (`f8` funding %/8h, `ov` OI ÷ volume), the coin panel (`fy` funding %/yr) and Proof carry the regime at the tap
  (`regimeFacts`: `bt` / `vl` / `mc` from `/intel/regime`, nothing when stale or unread) as "STARTED FROM" facts only; both
  screens re-read every live number on arrival. **Proof is a source** (`proof`): a /proof row whose read holds an open
  paper trade (`openCoin` / `openSide` on `/signals/paper-counts`, cache `paper:counts:v4`) offers "Call X" (the read's
  side OUTLINED, never `pick=1`) and "Bracket X"; its line never names the read ("a read at Still testing holds a paper
  SHORT on SOL … A stage, not a result."), no read id rides a call link. **Bracket link** `/lab?bracket=<market>&side=…
  [&pick=1]&src=…[&read=…]` (`bracketHref` / `parseBracketLink`): the Lab opens the panel with the ticket once per link;
  a side reaches the ticket only with pick=1 (`openBracket(…, side)` + `takePendingTicketSide`, `initialSide`); an open
  ticket is never remounted by a later link; the ticket names a read only when CLEARED (`ticketFrame`), no number rides.
  **`startedFrom`** = the source id on the call record: the client sends it, lab-api keeps only a `CALL_SOURCES` id
  (`withCleanSource` in labWrite.mjs prepareSeal) and the first publish freezes it with the call (callLock.mjs). For a
  later graded split of people's own records by where they started; nothing reads it yet.
  **Venue-suffixed markets can't be posted as calls:** the grader reads plain `PERP_<COIN>_USDC` only. The Thesis Engine's
  market list is plain markets only (it used to list `PERP_NATGAS_USDC_mythos` as "NATGAS" and post a call on the
  nonexistent `PERP_NATGAS_USDC`, never graded); a venue-only coin (or a linked one, `postable:false`, even before the
  list loads) says "trades only as a venue market … can't be posted yet". Grading them is its own server PR.
  **Run this on paper = ONE link** `/lab?tab=agent&paper=<read>` (`paperHref`, `openPaperLink` in agentPrefill.ts): the
  Wire's paper card, `/proof/paper/:axis` and /proof's read table rows open it; the Lab runs `runReadOnPaper` once a
  wallet is connected and until then keeps the param + a note ("Connect a wallet to run … on paper"). Every registered
  read can run on paper as the visitor's own run (the Shelf's rule); the run PAGE link needs the read's own run
  (`paper || paperRun(axis, null)`), so NY open drive (session_momentum) shows no dead link.
- **The Thesis Read = ONE request** (borst 2026-12-11, PR A; rules `app/lib/thesisRead.mjs`, tested): `LiveRead.tsx` reads
  `GET /intel/market/:coin?with=read` (routes-market.mjs adds `READ_SOURCES`: smart board, beta, liqmap, flow,
  liquidations, positioning, persistence, in-process; own cache key `intel:market:v2:{COIN}:read`; the drawer's answer
  without `with` is unchanged). It used to fire ~10 requests. A board that failed is named (`readUnreadLine`: "Couldn’t
  read: liquidation map."), the whole request failing says so, never "nothing on it". Only the advice POST (levels) and
  Deribit (blocks the worker) stay in the browser. **"Regime" = only the Lab bar's market regime:** the grader's per-coin
  label (`classifyRegime`, 48 hourly bars) prints as the coin's own window (`app/lib/coinRegime.mjs`: "ETH’s own last 48h:
  trending down, volatile (−3.2%).") in the Read's grading preview and the Advisor, never "ETH is in a downtrend".
- **Quick Call (Thesis Engine, 2026-11-14, `app/lib/quickCall.mjs`):** a call posts on its levels alone (`callReady` =
  coin + committed side + `callInvalidReason` clean, the reason shown in plain words); account size is optional; an unsized
  call saves size 0. **A real trade = the Bracket Ticket** (borst 2026-12-11, PR C): "Trade it · Bracket X" opens the ticket
  on the coin with the committed side (`bracketReady`: coin, side, a plain listed market; a venue market is refused). The
  ticket trades the HOUSE CONTRACT at market, not the call's levels (the line under the button says so), and posts its own
  call on a confirmed fill. The Thesis Engine places no order of its own (no `/v1/order`, test-pinned); custom-level
  orders live on the Trade page. Order: coin → side → levels (2×2 on a phone) → stop/target
  knobs → the Read as one foldable line (`LiveRead foldable`, `nx_read_open`; folded on a phone, still reads for the
  WATCH gate) → optional size → Post. The Sim folds to one line.
  **Starting points + facts before Post** (borst 2026-11-21, rules `app/lib/callStart.mjs`, UI `CallStarts.tsx`): with no
  coin, chips from your watchlist, markets past the Intel tape's funding lines (by how far past) and coins with an open
  public call (people / engines counted apart); a chip fills the SYMBOL only, never a side (test-pinned). Above Post,
  "Before you post · facts, not advice": stop vs the live H4 ATR (< 1× = inside one ordinary 4h bar, > 4× = wide),
  filled at the post or resting (the grader's `ENTRY_AT_MARK_PCT` vs the mark the build read), the stop as % of margin
  at the sized leverage (≥ 80% flagged), and the trader's own graded record on the coin.
  **The fill band, live** (borst 2026-11-29, rules `postBand` / `postBandLine` / `postButtonLabel` / `SERVER_MARK_LINE` in
  entryAtMark.mjs, tested): above Post, "Fills at the post if entry is $0.3091–$0.3109 · mark $0.31 live" from Orderly's
  mark (`useLivePrices`, 5 s, the source publishMark reads; else the build's mark); the button says "Post call · fills
  now" inside the band, "Post call · rests at $X" outside; one line under it: "Server decides the fill using its own
  mark at the moment you post." Entry still defaults to the mark. Never "graded" vs "regular": both are graded.
  **No side until the trader picks one** (borst 2026-11-21, `app/lib/thesisSide.test.mjs`): `dirArmed` starts false; a
  side is committed only by a tap (Quick Call or Fine-tune, both via `pickSide`) or a `sideChosen` draft. A draft that
  only suggests a side (board fade, copilot, pasted thesis) shows it outlined (`suggestedDir`); the WATCH gate only
  un-arms; a new coin clears the pick. The Read waits for a side.
  **Hardening (2026-11-21):** a Quick Call build is dropped if the coin changed while the mark was in flight (it used to
  write the old coin's price onto the new call). (Its own live order, and the "entry resting with no stop" line, left with
  PR C: the Bracket Ticket's UNPROTECTED alarm covers that case.)
- **Position → call (Trade, 2026-11-05):** `PositionCallButton.tsx` sits at the right end of the Trade strip, only when the
  wallet holds a position in the market on screen; one tap opens the Thesis Engine with a draft (`app/lib/positionCall.mjs`):
  side from the position, ENTRY = the mark at the tap (never the average open price: a call starts when posted), stop/target
  = the position's TP/SL only when on the right side of the mark (else dropped, the note says so). No size/P&L in the draft.
  The trader publishes; nothing auto-posts. No position but a resting limit ENTRY (LIMIT/POST_ONLY, not reduce-only,
  newest) → "Post your ETH limit buy as a call" (`orderCallDraft`): entry = the order's EXACT price (never rounded), counted
  once price trades there like the order; the note says a published call is permanent (cancelling the order won't cancel it).
- **Lab Quick Trade: RETIRED** (borst 2026-12-11, PR C): the Bracket Ticket is the Lab's ONE order path. QuickTrade.tsx,
  TradeChart.tsx and quickTradeRules.mjs are deleted (`quickTradeGuard.test.mjs` pins them gone); `MAX_BUFFER` 0.95 moved
  to bracketTicket.mjs. The rules it taught stay in the ticket: this market's leverage set first (a refusal stops the
  run), Orderly's own liquidation estimate, `success` read before saying "placed".
- **Bracket Ticket liquidation note (borst 2026-12-20).** `app/lib/bracketLiqCheck.mjs`, pure: the liquidation estimate (`bracketLiqEst.mjs`, the confirm step’s source) against the ticket’s stop. One ink-only line under After fees, only when the stop is past the estimate or 90% or more of the way from entry to it; nothing otherwise, and nothing when the estimate is unread or on the wrong side of the entry. No leverage formula. It is never an input to `ready`, `button`, `plan` or the stale-source gate, and the confirm step’s hard block (`bracketExec.confirmLines`) is separate; `bracketLiqCheck.test.mjs` pins all of it.
- **Bracket Ticket liquidation estimate (borst 2026-12-23).** `app/lib/bracketLiqEst.mjs`, tested: Orderly’s open-position formula (`positions.liqPrice`, `@orderly.network/perp`, pinned to the version the SDK’s hooks use) on the account right after the fill, from the ticket’s OWN market only: its mark, its margin rules (`/v1/public/info`), your collateral, your other cross positions, the taker fee. One source for the note and the confirm step (`liqFor`, useBracketTicket). Price · none (covered to zero, doesn’t block) · UNREAD (named, BLOCKS the confirm step). **Never read `useOrderEntry`’s estimate in the ticket:** it is priced by a page-wide `orderbook:update` event that names no market (nothing emits it on /lab, so the block never fired; on /perp it is the page’s coin), and it reads too far away on shorts. Never mount `useOrderbookStream` there: it writes into the page’s own order form.
