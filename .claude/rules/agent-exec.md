---
paths:
  - "workers/nexus-agent-exec/**"
  - "workers/nexus-agent-brain/**"
  - "app/pages/lab/AgentBreakers.tsx"
  - "app/lib/{agentEntryRules,agentGuardrails,marketSnapshot,slippage,autoPause,quietLine,tradeReason,twapGate}.*"
  - "workers/nexus-lab-api/routes-kill.*"
---

# The agent order path: exec, brain, kill, caps, live orders

- **nexus-agent-exec**: 1-min cron, enters/monitors/closes. Stamps `ops:exec:heartbeat`; `GET /health`.
  **Two passes a minute** (borst 2026-12-26, Tier 1 PR F; `passes.mjs`, tested on the deployed worker in `passes.test.mjs`): `* * * * *` = live agents, then TWAP; `*/2` + `1-59/2` = the paper bots on
  their own run, own limits and price cache. The live run handles every wallet that isn't SURELY paper (`needsLivePass`: a real position, unsaved trade or stop to cancel keeps a paper config there; unread = live). The
  paper pass is claimed from NexusLock (`agentPaperPass`, never released): the paper schedule WAITS for a taken claim, then holds it 55 s; the live run never waits, takes it only when free 10 s in, after its
  own work, for 45 s (a new cron takes up to 15 min to start, and a paper record must not lose minutes). **Cloudflare starts each schedule at its own second of the minute** (about :40 for the live one): never let
  one run be turned away by another's claim, or it stays out for good (2026-12-26: 71 min, no pass missed). Lock down = the paper schedule still runs, the live run doesn't take over. Stamps, on /health and in the ops monitor: `paper` = the pass was done, by either run; `paper_schedule` = by its own schedule. A test of paper on the worker uses a paper cron.
- **nexus-agent-brain**: 5-min cron, writes `agent:signal:{addr}` and the hourly history series. Its price/OI delta is
  measured from `market:prev:{symbol}` only when that snapshot is ≤ 12 min old (`prevSnapshotUsable`, shared rule
  `app/lib/marketSnapshot.mjs`; lab-api's `/signals` rows and trend-regime OI use it too, rows carry `delta_fresh`);
  candles are fetched only when the last closed bar is missing (`candleFetchDue`); the heartbeat stamps completed runs only.
  When no market fires, `agent:signal.reason` carries the grouped sit-out reasons (`quietReason`, brain `logic.mjs`, 2026-11-13:
  "no signal · 11 of 11 markets: …", plus markets unread that tick), so "switched off" and "nothing qualified" differ.
  Shown (2026-11-14, `app/lib/quietLine.mjs`): the agent card's scanning box (AgentView, `last_signal`) and the paper run
  page while flat (`quiet` on `GET /signals/paper-run/:axis`), with the check's age; > 20 min old = "the brain may be down".
- **Ownership:** `agent:state:{addr}` is written ONLY by exec. The brain writes ONLY `agent:signal:{addr}`. Kill = a
  dedicated `agent:kill:{addr}` (lab-api sets, exec consumes). lab-api GET merges the signal into the state response.
- **Every mutation** (`PUT /agent`, `PUT /agent/config`, `DELETE`, `kill`, `bankr/activate|mode`, `pending/:id/*`,
  `paper/reset`, `test-signal`, webhook enable/rotate/disable) needs `walletSig` = sign_message('nexus-trading-key-v1')
  in the JSON BODY, checked by `requireOwner`. Never via query string. Only `GET /agent/:a` (+ read routes) is public.
  A new mutation without `requireOwner` is a bug.
- **Keys:** AES-256-GCM at rest under `AGENT_ENC_KEY` (same value on lab-api + exec), `v1:<iv>:<ct>`. Bankr path:
  `seed = SHA-256(walletSigBytes)` → `bs58Encode(seed)`; never address-only. AUTONOMOUS needs `confirm:"GO LIVE"`.
- **Orderly signing:** `@noble/ed25519 signAsync` + `bs58` (not `crypto.subtle`), base64url signature, `orderly-key` =
  `ed25519:` + bs58(derived pubkey). GET = `application/x-www-form-urlencoded`, POST = JSON. POST `/v1/client/leverage`
  before each order. Step size/min notional from `/v1/public/info/{symbol}` (not `/futures`). `/trade` must check
  `orderResult.success`. Off-chain EIP-712: registration/AddOrderlyKey verifyingContract = the all-C sentinel
  `0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC`; withdraw passes `0x6F7a338F2aA472838dEFD3283eB360d4Dff5D203` in the body.
- **Qty:** snap with `parseFloat((steps*baseTick).toFixed(decimals))` (plain floor×tick → -1104); ceil one step if the
  value dips under min_notional; guard base_min. -1101 = margin too close to balance (keep a buffer;
  `capitalPerTrade ≈ floor(freeCollateral*0.6)`). Orderly position rows have no uPnL field: compute it.
- **Kill order** (`nexus-agent-exec/killSwitch.mjs`, lab-api `routes-kill.mjs`): the route only sets
  `agent:kill:{addr}` (and puts the wallet back on `agent:users`); it never deletes the key or the list entry. Exec closes
  WITH the key, then stops + deletes it. **An unconfirmed close is tried every tick for good** (2026-12-26; it used to give up after 10 and delete the key): flag + key stay, owner + ops are told at try 10,
  then hourly. Only with NO key stored does it stop at once, record kept, both told.
- **No key, no close** (2026-12-26): a live close that can't be sent is never booked (`tradingKeyOf`). An open trade whose key is missing keeps its record; owner + ops are told after 2 minutes, then hourly.
- **exec deploys before lab-api** (deploy.yml, test-pinned): lab-api writes requests only exec acts on.
- **Tick order** (`processUser`, pinned by `nexus-agent-exec/tickOrder.test.mjs`): kill → active/config → webhook CLOSE →
  manage the open position → finish a DEACTIVATE → adopt a ghost → daily caps → entries. **Daily caps gate entries only** (fixed 2026-11-06:
  the cap check used to run first, so the day's last allowed trade went unmanaged until the 24h reset).
- **Circuit breakers** (borst 2026-12-13, PR 1 of the guardrails plan; rules `app/lib/agentGuardrails.mjs`, tested; UI
  `app/pages/lab/AgentBreakers.tsx` = the Agent tab's "Circuit breakers" fold): two OPT-IN risk breakers on a user's
  agent, every field optional, unset/0 = off, so a saved config behaves as before. `maxDailyLossR` = no new entries once
  the rolling day's closes reach −N R (exec's day from `last_reset`, NEVER UTC midnight; needs `riskPerTradeUsd`, the only
  sizing with a known R); `maxConsecutiveLosses` + `cooldownHours` = no new entries for H hours after N losing closes in
  a row (loss = whole-position P&L < 0; then the count restarts). lab-api checks bounds on the 3 body config paths (400
  `guardrail_invalid`); exec counts at every booked close (`guardAfterClose`: `daily_r`, `loss_streak`, `cooldown_*`,
  zero extra KV reads) and gates next to the daily caps (`evaluateAgentGuardrails`, entries only, every intent; pinned
  by tickOrder.test.mjs). Why it held = `state.last_skip` (`holdUpdate`: written once per hold, never per tick), said on
  "What your agent is doing" (`holdLine`, the same verdict) + blueprint line 4. Parity replays the same counters
  (`pauseWindows` + the pause exec recorded, `recordedPause`): misses read `LOSS_STREAK` / `DAILY_LOSS_R`, never DRIFT.
  House runs set none (test-pinned). They read closed trades only, never the market: **market filters (macro window,
  BTC trend, vol, funding exhaustion, weekends) are NOT breakers**; each is a read, graded by its own pre-registered
  study before any switch ships (PR 2), and brain/exec still import no regime (regime.test.mjs).
- **Reconcile:** exec reads the live position first; exchange flat ⇒ clear the stale record. On a read error it manages
  on cached data, never clears. An Orderly ERROR answer (`success:false`: rate limit, expired/removed key) is a read error,
  never "flat" (`exchangePositionQty` / `exchangePositionRows`, exec `logic.mjs`; fixed 2026-11-06).
- **Exits** (`evaluateExit`, exec `logic.mjs`): SL → TIMEOUT → trail before TP; `takeProfits` ladder OVERRIDES
  `tpPercent` (`normTakeProfits`); DCA has its own monitor path. Exit vocabulary: `SL · TIMEOUT · TRAIL · BE · TP ·
  TP_PARTIAL · KILLED · WEBHOOK_CLOSE · NO_STOP · OUTSIDE · LIQUIDATED` (no "signal flip").
  **`DELISTED`** (borst 2026-12-22, `nexus-agent-exec/delisted.mjs`, tested on the deployed worker): a PAPER position in a
  market Orderly delisted closes at the last mark read, after 10 unbroken minutes of BOTH a strict 2xx `success:true` with no
  `data` on `/v1/public/futures/{symbol}` AND its absence from a whole `/v1/public/info` list. Any other answer (429, 5xx,
  timeout, challenge, short list) restarts the count. LIVE positions are never touched by it. The judge counts the trade as one
  of the 30 at that price; its exit tape check is NO_DATA (final after 3 days).
- **Live orders** (borst 2026-12-24; `nexus-agent-exec/liveOrder.mjs`, `backstop.mjs`, tested on the deployed worker against a failing
  Orderly in `liveExecution.test.mjs`). A new live order goes through `sendOrder`, never a bare POST (test-pinned; TWAP slices are the
  one exception left):
  - **No stop, no position.** Right after a live fill exec rests a reduce-only Orderly position stop (`POSITIONAL_TP_SL`, STOP_LOSS child,
    CLOSE_POSITION, mark trigger) at 1.5× the stop distance beyond the entry, and READS IT BACK. Not confirmed in 5 tries / 20 s = the
    position is closed at market in the same tick (`protectOrClose`, exit reason `NO_STOP`), kept in `state.live_incidents`, sent to the
    owner and the ops chat; an unconfirmed close is retried every tick (`pos.close_progress`). Adopted and DCA positions too: a DCA stop
    sits past the whole ladder (`dcaStopPct`). exec's own stop still closes first; targets stay exec's, not resting orders.
  - **One order a signal.** `client_order_id` = a hash of agent + strategy + market + side + the signal's own time. Orderly refuses a repeated
    id only while the first order is OPEN, so an entry also needs: the wallet lock, the id lock (`holdLease`, lab-api's NexusLock; FAILS
    CLOSED), state re-read under the lock, and Orderly read as flat with nothing resting (`entryBlock`; unread = no entry). A lost reply is
    looked up, never re-sent. `agent:entry:{addr}` is written before the POST so the next tick (or KILL) can finish it (`recoverEntry`).
  - **Booked = executed.** Size and price are Orderly's; a market order's unfilled part is cancelled. Exits are sized to
    what is open, reduce-only, and a close in several orders is booked once.
  - A stop the owner set holds Orderly's one slot per market + side: recorded `foreign`, never cancelled. A failed cancel queues in
    `state.backstop_cleanup` and blocks the next live entry there; KILL sweeps the queue before deleting the key.
  - **The stop is looked for again every 3 minutes** (borst 2026-12-24, `recheckStop`, `stopStillThere`): gone, or its leg switched off = put
    back or the position is closed (`NO_STOP`); an owner who moved it keeps it; it fired = one tick to read flat; an unread list is never
    "gone" (asked every tick, said once at 15 min). Stop placements keep 1.1 s apart: Orderly takes ONE `POST /v1/algo/order` a second.
  - **2 forced closes (`NO_STOP`) in 24h = the agent switches itself off**, once flat (`app/lib/autoPause.mjs`: `state.forced_closes`,
    `state.auto_pause`). Only its owner turns it on again; the count stays, so a third inside the day pauses it at once.
  - **TWAP is closed for everyone** (`TWAP_OPEN` false, `app/lib/twapGate.mjs`, borst 2026-12-26) until its slices use `sendOrder`; a running one is stopped by exec. Once open again it is
    still never beside a live agent: refused both ways round by lab-api, asked by exec before every slice (unread = no slice). An agent that is off never blocks one.
  - **A closed live trade is never lost** (`tradeLog.mjs`): a `reason` the table refuses is saved as `SL` with the real one in `strategy`, and every
    reader puts it back (`restoreReason`, `app/lib/tradeReason.mjs`; `/agents/ledger` serves the stored word, its hash covers it); a row
    the database didn't take waits in `state.unsaved_trades` and is sent again after asking whether it landed. A wallet stays on
    `agent:users` until it is saved. Optional SQL:
    `docs/runbooks/agent-trades-reason.sql`.
- lab-api needs `SUPABASE_URL` / `SUPABASE_ANON_KEY` for History reads.
- `test-signal` and the Force button are DEV/PAPER-only. Feed bridge: `PUBLISH_AGENT_FEED=true` (real trades only).
- Multi-strategy concurrency = one Orderly sub-account per strategy, after a proven edge (deferred).
- **Which entries an agent may open** (borst 2026-12-26, Tier 1 PR A; rules `app/lib/agentEntryRules.mjs`, tested on the deployed exec in `liveExecution.test.mjs` 1f). House paper
  runs skip every line of this (`isHousePaper`): their records are frozen. (1) **A waiting direct order holds everything else**: no strategy, webhook or copy entry. Ended unfilled
  (expired / cancelled / refused / not filled) or closed on Orderly = the agent switches off, unless `resumeSignals`; `DELETE directive` marks it CANCELLED for exec, never deletes an armed
  one. `state.activated_at` (stamped by all three ways on) = an older order never switches it off again. (2) **Only `config.symbols`, for every source**; an empty list = none, except a paper `EXTERNAL`
  agent (Arena). (3) **Direct orders** stay inside the agent's own margin + leverage, stop 0.25 to 5%. (4) `capsRefusal` also holds a live agent's leverage (1 to 20), stop and hold to the
  Agent tab's own ranges (test-pinned). (5) **OI_DIV_4H never trades live** (`PAPER_ONLY_MODES`; Basis fade and REGISTERED_READ are open to Assisted and Live since 2026-12-29): no route stores it live, exec opens nothing for it; stepping down to ASSISTED always works. (6) **TWAP is
  closed for everyone** (`TWAP_OPEN` false, twapGate.mjs) until its slices go through `sendOrder`: exec stops a running one. lab-api refuses first, exec asks again: exec's check is the one that counts.
- **Every live loss counts, and no live trade risks more than the day has left** (borst 2026-12-26, Tier 1 PR B; tested on the deployed exec, `liveExecution.test.mjs` 1g + 1h). LIVE only: no
  paper record's size or count changed. (1) **A close the agent didn't make** (Orderly's stop, its owner by hand, a liquidation; `nexus-agent-exec/outsideClose.mjs`) is read from Orderly's `/v1/trades`, then
  `/v1/position_history`, and booked like any other: daily P&L, losing streak, `agent_trades` (reason `SL` when a resting stop fired, `OUTSIDE`, `LIQUIDATED`), callback. Part closed by hand = its own row.
  Until it can be read the record stays (`position.gone`) and nothing opens; after 10 min the loss counts at the worst price known, never a gain, never on the public record. (2) **Before any live
  order** (`dailyBudget.mjs`): loss at its own stop + 3 bps each way must fit in `maxDailyLossUsdc` + the day's P&L; too big = made smaller (`position.cut`, a DCA ladder whole), too small to
  place = `last_skip` `daily_budget`, and a direct order ends. It bounds the loss at the STOP, not a gap past it; the day's P&L itself is price only, no fees. (3) **One close, one row:** `logAgentTrade` asks the
  record for the closing order's id before it writes; `state.last_entry_cid` keeps an old entry note from being booked twice.
- **Entry safety** (borst 2026-12-26, Tier 1 PR D; LIVE only, no paper record changed; tested on the deployed exec, `liveExecution.test.mjs` 1j). (1) **One bad price closes nothing**
  (`nexus-agent-exec/priceCheck.mjs`): an exit on price needs Orderly's public price AND the price it gives our own position to agree; a jump over 5% is read twice; apart = no price exit, and on the
  third minute our own position's price decides. A real crash both agree on still exits the same minute. The time limit, KILL and the resting stop never wait. (2) **Before every live order that adds**
  (entry, DCA order; `entryQuality.mjs`, unread = no order): price near its index (3%) and its order book (1%), $10,000+ traded in 24h, the position ≤ 5% of that, spread ≤ 30 bps, the
  size fits the book both ways within 30 bps, and a 0.5% `slippage` cap on the order. **An exit never carries a cap.** (3) Leverage above the market's own max is lowered and said; Orderly refusing it =
  no order (the reply used to be ignored). (4) The stop resting on Orderly must sit within 90% of the way to liquidation (Orderly's formula, pinned to `bracketLiqEst`). (5) Delisted = no live entry, owner +
  ops told. A held entry is kept once an hour as `last_skip` `by:SYMBOL`; a waiting direct order's owner is told. No whale rule: that would be a read of its own.
- **Live rows book the exchange's fill, not the mark** (since 2026-11-06): after each live market order (entry, DCA add, partial TP, close) exec books the size Orderly EXECUTED at its `average_executed_price` (`sendOrder`), else the mark. The position carries `entry_fill`
  ("exchange" | "mark" | "paper"). Rows before this date are mark-priced (no slippage shown). Paper is unchanged.
- **Live slippage** (borst 2026-11-13, `app/lib/slippage.mjs`): at each live market order (entry, DCA add, partial,
  close) exec records the exchange fill vs the mark it decided on, bps signed so + = paid worse, in `state.live_slip`
  (last 100; only `source:"exchange"` fills, a mark fallback is unknown, never 0). `GET /agent/:a/slippage` + the
  Lab's LIVE EXECUTION line. Record only, nothing trades on it; paper has none by construction.
