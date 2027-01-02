---
paths:
  - "app/pages/token/**"
  - "workers/nexus-lab-api/{spot,jupFee,keyProxy}*.mjs"
  - "workers/nexus-lab-api/routes-{spotbest,flashcheck,xcsettle}*.mjs"
  - "app/lib/{flash,near,jup,sol,spot,xc}*.mjs"
  - "app/lib/spotReport.ts"
  - "app/lib/{mobileMoney,swapNotice,typingTarget}.*"
---

# Spot: swaps, Flash, cross-chain, Solana

- **Reads for the pair are keyed on chain + address, never the `pair` object** (borst 2027-01-02, `spotEffects.test.mjs`): the 25 s price refresh makes a new object, and `[pair]` re-read the chart, route and
  liquidation map each time. The chart, funding read and liquidation levels re-read on their own minute; a failed swap quote is tried again every 25 s (no quote = no in-app Buy). The whole feed (557 KB) is
  read only for the Public calls tab and a 4H / 1D chart's call marks; 5m and 1H marks come from the newest 20 calls.
- **Orderly SDK has no spot.** In-app spot = routers + the user's signature.
- **EVM swap = spanDEX** (`spotQuote.mjs`, `@spandex/core` 0.11.1 pinned): Nordstern always + 0x via `SafeZeroX` when
  `ZEROX_API_KEY` is set (key in a header). Fee `SPOT_FEE_BPS=10` → borst.eth, `feeApplied` only when the provider
  confirms it. The worker drops any quote that spends ≠ the asked amount, approves another token, or carries native
  value, and any whose approve target ≠ swap target ≠ a router read live for that chain (`app/lib/spotRouters.mjs`
  `pinnedRouter`: Nordstern on 1/8453/42161/10/137, 0x AllowanceHolder on 1/8453/42161/137; Robinhood 4663 none yet =
  deep link only; a provider moving its router = "no in-app route" until added). Signing lives ONLY in
  `app/pages/token/swapExec.ts` (exact-amount approve against OUR USDC, value 0, chain check, the same router pin at
  plan time and again right before the approve, receipt status). `ZEROX_API_KEY` IS set (2026-11-12: 0x answered dust
  quotes Nordstern refused); 0x simply loses on price at normal sizes. Fabric is dead (shut down 2026-09-16). Previews (no wallet) quote for `PREVIEW_SWAPPER`
  `0x…10000`: 0x refuses any taker ≤ `0x…ffff` (the old `0x…dEaD` kept 0x out of every preview until 2026-10-31).
- **Flash (Definitive)**: ticket `FlashSpotButton.tsx`, orders `FlashOrders.tsx`, proxy routes whitelisted by
  `flashUpstream`. Every order signs the same `FlashOrder` (the trigger price is NOT signed). Guards: deadline per
  type, swapper = recipient = wallet, spend ≤ size + 1 unit, no permits, approvals capped by `approvalPlan` (open
  orders share one allowance), bracket approval sent and capped, balance check, stop triggers checked against FLASH's
  price. Fee `FLASH_FEE_BPS=10` on /quote and /order; builder code `FLASH_ATTRIBUTION_CODE` on /order only.
  **Check a settled order (read-only):** `GET /flash/settlement[/<orderId>]?funderAddress=0x…` (no id = the wallet's
  newest filled order; `routes-flashcheck.mjs`, rules `app/lib/flashSettlement.mjs`, ERC-8021 parse checked against ox).
  `fee` = our bps asked on the order AND paid per fill (`integratorFeeNotional` ÷ `notional`, ±1.5 bps or 1¢);
  `code` = our builder code at the END of each settlement tx's calldata (Base RPC). PASS / FAIL / PENDING / UNREAD /
  NOT_BASE; an unreadable tx is never a PASS.
- **Flash on Solana — guard core only, NOT wired to any screen (2026-10-28):** `app/lib/flashSvm.mjs` (tested on a real
  quote fixture). A Solana order = an SPL Approve to Flash's delegate (`FLASH_SVM_DELEGATE` pinned from a real quote) +
  an Ed25519 signature over `DFS|m=<mint>|t=<total>|h=<hash>`; the hash binds the user's OUTPUT account and needs OUR
  Definitive Solana trading group id (ask Definitive with our org id). No group = refuse (fail closed). Flash's default
  Solana approval is UNLIMITED (u64 max): request `forceMinimalAllowance`; prebuilt `setupTxs` / `sponsoredDelegateTx`
  are never signed. The ticket gets built once the group id is in and the first real quote's hash matches.
- **NEAR Intents 1Click** (`CrossChainCard.tsx`, `app/lib/nearIntents.mjs checkQuote`): verify the signature against
  the pinned key AND the signed request (our recipient/refund, pinned assets incl. canonical BTC
  `1cs_v1:btc:native:coin`, exact amount, ≤100 bps, no memo, deadline). Build the deposit tx from `XC_ASSETS`, never the
  response. Fee 10 bps asked (5 bps ours) → borst.eth's intents.near balance (recipient must be an EOA). Quotes go via
  `POST /xc/quote` with `ONE_CLICK_JWT`, falling back to direct. **`quoteRequest.deadline` is NOT signed** (the SDK hash
  merges request + quote and `quote.deadline` overwrites it): the card passes the deadline it asked for
  (`intent.deadline`) and the guard uses that, never the reply's copy. Refusal sweep: `nearIntents.attack.test.mjs`
  (every signed field tampered/injected/removed, real signed quotes for someone else's swap, unsigned fields).
- **1Click settlement, proven on-chain** (since 2026-11-05): `GET /xc/settlement?depositAddress=` (`routes-xcsettle.mjs`,
  read-only, own per-IP budget) takes the signed quote 1Click's status echoes (re-verified, same deposit address), reads
  each listed tx from its own chain (EVM Transfer logs of the PINNED token / native value to the signed recipient,
  Solana token-balance deltas by owner+mint, BTC outputs) and judges vs the SIGNED `minAmountOut` (refund: sent −
  signed `refundFee`), never the status's amounts (`app/lib/nearSettlement.mjs`). Only DELIVERED / REFUNDED are
  settled; UNREAD / UNPROVEN / CONFIRMING are never green. The card shows green "Delivered · confirmed on <chain>"
  only on DELIVERED to the recipient it sent the quote for (`settlementLine`). **Native coin paid inside a contract
  call** (2026-11-05): `debug_traceTransaction` callTracer (only CALL/SELFDESTRUCT value, nothing under a reverted
  frame) else a balance diff across the block, only if no other tx in that block touches the address; else UNPROVEN.
  The row's `method` says which (direct / trace / balance); the proof is memoised in LAB_STORE `xc:credit:*` (7 days)
  by tx + block HASH (`kvMemo`). **Finality:** Ethereum `finalized`; Base/Arbitrum `safe` (falls back to `finalized`;
  no tag known = not final). The card re-checks ~30 min (15 s × 8, then 60 s) and re-opens itself while a check is
  open (`hasTransferInFlight`); INCOMPLETE_DEPOSIT keeps polling (it refunds by the deadline). "Copy receipt"
  (`settlementReceipt` / `receiptWanted`) appears on SHORT / mismatch / UNPROVEN / FAILED / INCOMPLETE / timed out.
- **1Click FROM Solana** (2026-11-05): SOL / USDC on Solana are send options when a Solana signer is connected (the Spot
  page's `solProvider`). The ONE signer is `app/pages/token/xcSolSend.ts`; rules in `app/lib/solDeposit.mjs` (tested, with
  web3.js as referee). SOL = one System transfer; USDC = ATA create-idempotent for the deposit address (1Click's Solana
  deposit addresses are fresh owners) + one TransferChecked. Only System / SPL Token / ATA programs, v0, no lookup tables,
  payer = wallet. Simulated on the exact bytes via `/sol/rpc`: deposit side gains the amount, USDC drops ≤ the amount, SOL
  drops ≤ amount (SOL) + 0.01 SOL. After signing the bytes must still decode to ours (`checkSignedDeposit`: only a capped
  compute-budget price may be added); we send them. Refunds go to the Solana wallet. Solana→Solana is refused (a swap).
  An EVM destination with no EVM wallet = a typed address, strict EIP-55. Mainnet dry run (no signing) passed 2026-11-05.
- **Fund my trading account** (card chip, or `navigate("/token", { state: { xcFund: true } })`): USDC to the trading
  account's own wallet (EVM account → USDC Arbitrum; Solana account → USDC Solana). Once the delivery is DELIVERED to
  that wallet (`depositHandoff`), "Deposit to your trading account" opens Orderly's dialog by its registered id
  `DepositAndWithdrawWithDialogId` (`@orderly.network/ui` modal; `/portfolio` if it isn't registered).
  **"Other chains" tab inside Orderly's own Deposit / Withdraw window** (2026-11-05): an Orderly plugin
  (`app/components/orderlyProvider/xcDepositPlugin.tsx`, registered via `OrderlyAppProvider plugins={XC_PLUGINS}`)
  intercepts the SDK's injectable `Transfer.DepositAndWithdraw` and adds one `extraTabs` entry (`withFundTab`,
  `app/lib/xcFundTab.mjs`, tested: once, keeps others). The tab moves nothing: it closes the window and opens the card in
  fund mode (`/token` + `{ xcFund: true }`). Same tab in the mobile sheet. SDK upgrade: re-check that target name.
- **Card polish** (2026-11-05, rules in `app/lib/xcCardKit.mjs`, tested): live "You'll receive ≈" from a signed DRY quote
  ~0.6 s after typing (`checkPreview`: signature, dry, same assets + amount; never a deposit address; Review still runs
  checkQuote); balance of the sent asset read on ITS chain (EVM public RPCs, Solana `/sol/rpc`) + Max (`maxSendable`:
  tokens whole, native keeps `GAS_RESERVE`), over-balance blocks Review; 1Click's errors in plain words
  (`quoteErrorText`, "try at least N" is base units of the asset SENT); progress timeline (`xcSteps`, last step = the
  on-chain proof); Recent transfers on this device (`nx_xc_history_v1`, `pushHistory`, 5 max, receipts).
- **Solana swap (Jupiter) — the ONE signer is `app/pages/token/solSwapExec.ts`**, BUY (SOL or USDC → token) and SELL
  (token → USDC), Jupiter `/build` via our `/swap/jup/*` proxy, RPC via our `/sol/rpc`. Pre-sign, on the exact bytes it signs
  (re-fetched fresh right before signing): quote bound to our mints + amount; slippage ≤ 300 bps and the quote's
  minimum respects it (`checkMinOut`); fee payer = the wallet; top-level programs allowlisted; every instruction outside
  Jupiter's program has a swap's shape (`instructionShapeRefusal`, jupBuild.mjs: ATA create for the wallet, wrap/sync/
  close its own wSOL account; Approve / SetAuthority / Assign / any transfer out refused: the balance-only simulation
  can't see them); the reply's lookup tables match the chain (`altClaimRefusal`, read via `/sol/rpc`); simulation must
  succeed and, from simulated balances, SOL drop ≤ SOL input + 0.02 SOL, input-token accounts drop ≤ the typed amount
  (`checkSpend`, summed across all the wallet's accounts for that mint), the wallet's OWN output accounts gain ≥ the
  minimum (`checkReceive`; first-buy account derived under the mint's own program, classic SPL or Token-2022). Every
  read fails CLOSED (2026-10-27; the receive check used to fail open and USDC/sell spends weren't checked). Pure checks
  in `app/lib/solSwapGuards.mjs` (tested). The result screen shows ✓ only on an on-chain confirmation (`swapOutcome`);
  a timeout reads "Submitted, not confirmed yet · check Solscan". Dry-run any change on a real swap without signing:
  quote + swap for a public wallet, `simulateTransaction`, run the checks.
- **Our fee on Solana swaps** (`workers/nexus-lab-api/jupFee.mjs`, tested): Jupiter v1 `platformFeeBps` on /quote +
  our `feeAccount` on /swap, set by the worker only (browser values dropped). Jupiter takes no cut on v1 (V2 /order
  would keep 20% with a 50 bps floor; V2 enterprise needs a deal). Fee mint: USDC if either side is USDC, else wSOL.
  `JUP_FEE_BPS` (10) + `JUP_FEE_ACCOUNT_USDC` / `_WSOL` (token-account addresses) in wrangler.toml; an account must be
  an initialized token account of the right mint (RPC, cached 10 min) or that fee is off. `GET /swap/jup/fee-status`.
  Price reads pass `nofee=1`. Client refuses a quote with `platformFee.feeBps` > 100 and shows a "Nexus fee" row.
  Fee wallet `6uB2ugTM4m7P1BpEG6pLAc2B327nb75JUqVE6svoMRWT` (borst), USDC account `Fqqax7…wagKr` (never close it). wSOL
  account = the wallet's ATA `5vG1TD…FK38` (set 2026-11-14 for SOL buys; ON once it exists on-chain, see
  fee-status `on.solBuys`; collect by transfer, closing it turns the SOL-buy fee off). **LIVE since 2026-10-29** (`JUP_FEE_LIVE="true"`, borst, after a passing dry run).
  Set it to anything else = STAGED: only quotes tagged `feetest=1` carry the fee (use that for dry runs of a change).
- **Jupiter Swap API V2 `/build` (since 2026-10-31; v1 "Metis" is unmaintained).** `GET /swap/jup/build` (proxy,
  `jupBuildParams`: whitelisted params, our `platformFeeBps` + `feeAccount` set server-side, payer/destination/tip/
  version never forwarded) returns the quote + RAW instructions + the worker's `nexus {feeBps, feeAccount}` echo. The
  signer checks the response first (`app/lib/jupBuild.mjs checkBuild`, tested on real replies: mints/amount/ExactIn/
  slippage/min out, only the wallet signs, no tip, v0, compute-budget price only and clamped, our fee ≤ 100 bps with
  our account IN the swap instruction), then assembles the v0 tx itself (`compileBuild`: wallet pays, limit from a
  measuring simulation × 1.2, ≤ 1232 bytes) and runs the simulate guards on the exact bytes. Price reads (SOL/USD,
  the no-wallet preview) use `/build` with `PRICE_TAKER` (an empty key) + `nofee=1`. The v1 `/swap/jup/quote|swap`
  routes still exist but nothing in the app calls them. Real-code dry run: bundle solSwapExec.ts with esbuild and
  give `executeSolBuy` a provider whose `signTransaction` throws.
- **Spot ledger** (`workers/nexus-lab-api/spotLedger.mjs`, tested; since 2026-10-28) → the "Spot" box on `/ops/revenue`
  (`spot` in its reply, last 30 days). Counts only what's proven: Flash = the proxy logs each accepted order id
  (`spot:flash:{id}`, with the funder only until booked) and the hourly job books final orders from Flash (one trade +
  fills' notional + our `integratorFeeNotional`, on the last fill's day); spanDEX / Jupiter / NEAR = the app calls
  `POST /spot/fill {route, id, chainId?}` (`app/lib/spotReport.ts`, fire-and-forget) after a confirmed trade and the
  worker books it only if the receipt is 0x1 / the signature is confirmed / NEAR: `settleDeposit` finds the signed
  minimum on-chain at the recipient (DELIVERED or CONFIRMING; the card reports once the check shows it); WooFi = widget OPENS
  (the widget reports no fills). Each id once (`spot:fill:{route}:{id}`), day totals `spot:day:{YYYY-MM-DD}` under a
  NexusLock lease. No wallet address is stored.
- **Best price (EVM USDC buys):** `GET /spot/best?chain=&tokenOut=&amount=` (`routes-spotbest.mjs`, rule
  `app/lib/spotBest.mjs`) quotes spanDEX (preview, our fee on) and a Flash market quote (our key + fee, no funder) and
  compares each router's own "you receive". Flash prices its gas in; for spanDEX the worker takes off an estimate
  (live `eth_gasPrice` × `SWAP_GAS_UNITS` 200k + the OP-stack L1 fee upper bound on Base/Optimism, in ETH at Orderly's
  ETH mark, converted at the quote's own rate), so both are "after gas". Approval gas isn't counted (both need one).
  Any unreadable part (or Polygon, POL unpriced) = no estimate and the line says "Flash incl. gas". Under 5 bps =
  "about the same". Cached 20 s, origin-gated. **Routing (2026-11-14):** the line also picks the router the main BUY
  opens (`routeFor`, same file, tested): Flash only when both quoted THIS ticket (result keyed to chain+token+amount)
  and Flash nets ≥ SAME_BPS more after gas (or spanDEX gas eats its output); a tie or anything missing stays spanDEX.
  Flash opens its own ticket on a market order (`FlashSpotButton openNonce`), which quotes again; "or buy via spanDEX"
  stays one tap. The pick signs nothing. Both routers carry our 10 bps, so it never weighs our revenue.
- **Phone layout of the money screens** (2026-11-14, pinned by `app/lib/mobileMoney.test.mjs`): swap errors render through
  `SwapNotice.tsx` (rules `app/lib/swapNotice.mjs`): a guard refusal reads "Stopped before your wallet signed. Nothing
  moved." + the precise reason + the venue link as a button; no route → the venue link; reverted / cancelled / input
  keep their own line. Tickers in money buttons go through `tickerLabel` (> 10 chars = 9 + "…"). Confirm dialogs
  (EVM + Solana swap, Cross-chain review) scroll: backdrop `overflowY:auto`, dialog `margin:auto`, never a centred
  clip. The ◆ orb steps aside while a text field has focus (`useTypingFocus`, `app/lib/typingTarget.mjs`). Phone pass
  harness: Playwright at 360/412 px against `vite`, DexScreener fixtures, og relayed with the app's origin.
- **Key proxies** (`keyProxy.mjs`): `/flash/*`, `/swap/jup/*`, `/xc/quote` accept only our origins + per-IP budgets.
- **Discovery** rules in `app/lib/spotDiscovery.mjs` (recent views, address search, real-market floors incl. padded/thin
  pools, safe logo hosts, read brief, callers line). No long/short split on callers until the board has a net-positive caller.
  Recent views follow other tabs (2026-11-22): the Spot page re-reads `nx_spot_viewed_v1` on another tab's `storage` write
  (`viewedChanged`) and when it comes back into view; a coin opened from the Lab in another tab used to need a reload.
  **Solana buy dots** (2026-12-18): a confirmed Solana buy now lights its Recent chip's buy dot like an EVM buy
  (`recordSolBuy` / `readSolBuys` in spotDiscovery.mjs, store `nexus_spot_sol_buys_<wallet>`, base58 kept exactly; written only
  after `executeSolBuy` confirms). EVM recents in holdings.ts stay EVM-only (they feed the balanceOf probe).
- Local live checks: Node's fetch ignores HTTPS_PROXY here; use `NODE_USE_ENV_PROXY=1`.
