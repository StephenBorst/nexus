---
paths:
  - "bankr-x402/**"
  - "nexus-trading-labs/**"
  - "docs/bankr-*.md"
  - "workers/nexus-lab-api/{tradeRun,limitRun,exitRun,payGuards,orderProbe}*.mjs"
  - "workers/nexus-lab-api/routes-trade*.mjs"
  - "app/pages/lab/q*.ts"
  - "app/lib/{simOutcome,qpayNote}.*"
---

# Bankr, x402 and trades from chat

- **x402 data (Bankr-hosted, priced in $NEXUS on Base):** `nexus-signals` (50k/req, `/signals`; the read's grade is live, read from `/intel/axis-backtest` on every call
  and carried as `grade` in every response; the listing and README state no grade as current (it moves; a static
  "NOISE" tripped Bankr's check 2026-11-27, test-pinned) and say "not a proven edge";
  **no strategy is on the sold list** (borst 2027-01-01: btc_lead_lag was losing on paper after costs and came off): `SOLD_READS` is empty in `app/lib/soldRead.mjs` + the handler, so `GET /signals/read/:axis` answers 404 `not_sold` and the feed is funding-fade with its live grade. Putting one on = its own PR in both, and it still sells nothing until `live: true`), `nexus-callers` (10k, `/theses/leaderboard`), `nexus-agents-live` (10k,
  `/agents/live`). Handler + config in `bankr-x402/`; changes go live only via `bankr x402 deploy <name>`. Payout = the
  DEPLOYER wallet (Bankr wallet `0xd9f7…b449`, 95% after Bankr's 5%) → sweep it to the Safe (a multisig can't be the
  deployer). Token-demand framing is internal analysis only, never public copy.
- Bankr chat-deploy: `POST /agent/:a/bankr/activate|mode` (spec `docs/bankr-agent-spec.md`). Deposits go to the
  trading balance only; OmniVault is not available to external brokers, don't chase it.
- **appkv (Bankr) is not private:** no credential of any kind goes there. Tracker plan = `docs/bankr-tracker-spec.md`
  (positions from public `/smart/xray`; orders refreshed on demand in chat). `/order-history` answers a refused Orderly
  read with 502 `orderly_error`, never an empty book.
- **Bankr skill:** published at `BankrBot/skills` → `nexus-trading-labs/`; our fork `StephenBorst/skills`. Change it in
  BankrBot first (PR from the fork), then copy the folder back here byte for byte; never copy this folder over theirs
  without diffing. "Signer rejected it" = Bankr's wallet, not our code (test with a trivial sign).
- **Trades from chat** (borst 2026-12-26, steps 3A + 3B + 3C; run `workers/nexus-lab-api/tradeRun.mjs`, routes `routes-trade.mjs`, tested on a failing stand-in Orderly in
  `routes-trade.test.mjs`): `POST /trade` + `/close-position` + `/cancel` + `/order-status` + `/set-sl-tp` + `/trail-stop`. Stop + target go INSIDE the entry (one BRACKET, body pinned to
  Simple's), then the stop is read back over ~6 s; not there = what THIS trade added is closed, reduce-only (409 `closed_no_stop`); a close nobody confirmed = 502
  `check_positions`, never ok. **One trade, once:** the id = wallet + market + side + dollars (or the caller's `clientOrderId`), a lease held 10 min, Orderly's lists searched
  first, and that question comes before margin / stop checks (a retry must never read "nothing was placed"). Leverage is set for the ONE market (without `symbol` Orderly
  changes every market on the account), over its max = lowered and said, refused = no trade. No stop = still placed, with "No stop set". A close is sized from the position.
  **Limit orders** (3B, `limitRun.mjs`): `orderType:"LIMIT"` + `price` (snapped a buy down, a sell up, and said). Stop + target sit inside the order and are judged against the LIMIT price; while it waits they are
  "attached", never "on". An order that doesn't show its stop is cancelled. Part filled at once with no stop seen = the rest cancelled, that part closed. Nobody watches a waiting order: `/order-status` says loudly when a
  fill has no stop to be seen. `/cancel` takes a waiting entry only, never a stop or a position, and says done only when Orderly reads it done. An identical limit still waiting is never placed twice.
  A stop still inside a waiting order is never counted as on, and closing a position leaves it. An unread stop list is "not known", never "no stop".
  **An open position's stops** (3C, `exitRun.mjs`): `/set-sl-tp` sets or MOVES (edit in place, a missing one added beside; this path cancels nothing, so a failed move leaves the old stop). EVERY stop on
  that position goes to the new price, and one must cover all of it. Wrong side of the mark or past liquidation = refused. `stopLoss:"breakeven"` = both taker fees at the market's own rate
  (`marketFees`), refused until the price is past it, and never loosens a better stop. `/trail-stop` `percent` | `distance` = Orderly's `TRAILING_STOP` by Simple's own `runStop`.
  `/close-position` `percent` | `quantity`: reduce only, once per ten minutes (a new `clientOrderId` = again); a misspelled part field is refused, never "close all". Afterwards sized exits + the
  trail are cut to what's left (never a waiting order's), and one Orderly dropped is put back. A full close cancels sized exits + the trail. Chat can never take a stop off.
- **Q Signals (client pays, `app/pages/lab/qpay.ts`):** Quotient 403s datacenter IPs, so the browser calls it directly;
  never build a worker relay. x402 v2 wire: challenge in the `payment-required` header, EIP-3009 typed data, retry with
  `PAYMENT-SIGNATURE` (not `X-PAYMENT`), UTF-8-safe base64. Guards pinned to Base USDC + Quotient's payTo, cap $0.05.
  PRO-gated, explicit load, 15-min cache. Shaper `qshape.ts` mirrors lab-api `quotientSignals`.
  Every failed pull says whether money moved (`app/lib/qpayNote.mjs`): before the signature or a 402 = nothing paid;
  signed then lost = may still settle.
- **MiroShark sims (server pays, `payGuards.mjs`; the card names the credit's fate, `app/lib/simOutcome.mjs`):** our hot wallet signs ONLY Base USDC "exact" to MiroShark's pinned
  receiver for ≤ the credit price; anything else fails closed and refunds. One payment tx buys one product. Credit + cap
  are taken under the lock before paying. Don't delete the pin to "fix" a run.
