---
paths:
  - "app/pages/lab/{agentKeys,agentLive,tradingKeyClient}.ts"
  - "app/components/Trading*.tsx"
  - "workers/nexus-lab-api/{agentAuth,agentMutations,sessionCaller,socialAuth,tradingSigner,v2Keys,keyInUse,seedVault,revokedTrading,settlePnl,withdrawV2}*.mjs"
  - "workers/nexus-lab-api/v1*.mjs"
  - "workers/nexus-lab-api/routes-{key,session,account,removekey}*.mjs"
  - "app/pages/lab/LiveArmingConfirm.tsx"
  - "app/lib/{agentRequest,agentSession,agentSig,agentWalletScope,labAuth,liveArming,tradingKey,tradingSession}.*"
  - "workers/nexus-lab-api/{agentCallback,liveArmingRoutes,edgeFetch,labAuthScope}.*"
---

# Signatures, sessions and trading keys

- **Paper → live arming** (borst 2026-12-19, PR 2 "Paper-to-Live Hardening"; rules `app/lib/liveArming.mjs`, box
  `app/pages/lab/LiveArmingConfirm.tsx`, tests `liveArming.test.mjs`, `agentRequest.test.mjs`,
  `workers/nexus-lab-api/liveArmingRoutes.test.mjs`): going live opens ONE confirm step (daily loss limit, trades a day,
  margin × leverage, markets, how to KILL, no withdrawals) after one read of `/agent/:a/preflight` (pending kill, live
  pause, order worker; unread = blocked). PUT /agent + PUT /agent/config store an AUTONOMOUS config only with
  `confirm:"GO LIVE"` + `armingStamp` of exactly that config (`needsLiveConfirm`: paper → live, a stopped agent, or a
  live limit change; a live save with the same numbers needs none) and valid caps (`capsRefusal`); a pending kill 409s
  ANY activation (it used to delete the kill flag); Bankr activate / mode run the same check. exec gates entries with
  `entryCapBlocked` (a live config with a missing / invalid cap = held, `limits_invalid`; `dailyCapBlocked` compared
  against undefined and never blocked; the backtest still calls `dailyCapBlocked`). Agent requests go through
  `agentRequest` (20 s, no answer = "may have gone through", re-read); KILL has its own busy flag. After arming,
  `firstOrderLine` says whether the first live order is waiting / held / filled.
- **One wallet per Agent tab** (borst 2026-12-21; rules `app/lib/agentWalletScope.mjs`, tested): `AgentView` = `AgentPanel` keyed
  by the normalized Orderly address, so a switch or disconnect starts from zero; every agent read carries a wallet scope
  (`live()` asked before anything is applied or a hand-off consumed). The go-live box shows AND sends one frozen
  `goLiveSnapshot` (never the form behind it); `snapshotRefusal` compares its wallet with Orderly's address and the signing
  wallet's on open, on each render, on confirm and right before each request (they differ on an unsupported chain).
- **Agent signing on phones** (borst 2026-12-19, PR 3; rules `app/lib/agentSig.mjs`, tested `agentSig.test.mjs`):
  `getAgentSig(address, wallet)` signs 'nexus-trading-key-v1' through the CONNECTED wallet (`useLabWallet()`, as
  `signLabAuth` does), so WalletConnect / embedded wallets can Activate and KILL; the injected extension is only the
  fallback when no provider is passed. It used to read `window.ethereum` only ("No wallet found" on every phone over
  WalletConnect). Plain lines: connect / switch / EVM-only (a Solana account) / declined / no answer after 120 s (the
  button frees). Every call site passes the wallet and none touches `window.ethereum` (Arena keeps one address
  fallback), test-pinned. Server unchanged. The fixed message is still a forever-credential: moving agent actions to
  the auth v2 session is PR 4.
- **Agent on the 24h trading session** (borst 2026-12-20, auth v2 PR 4a; rules `app/lib/agentSession.mjs`, wrappers
  `agentAuthed` / `getAgentSession` / `endAllAgentSessions` in `app/pages/lab/agentKeys.ts`, tested `agentSession.test.mjs`):
  the Lab signs ONE trading session (tradingSession.mjs, 24h) per wallet a day, kept in localStorage
  (`nx_trading_session_v1:{addr}`, reused until 10 min before expiry) and sends it as `session` (NEVER beside walletSig:
  `pick_one_auth`) for paper activate, paper / assisted config saves, autocopy, deactivate, KILL, paper directives +
  cancel, strategies, webhook, paper reset, test signal, pending, TWAP cancel. A 401 `session_required` clears it and
  re-signs ONCE; 400 `v2_keys_off` stops with `SESSIONS_OFF_LINE` (4c, next).
  Settings
  (`/portfolio/setting`, `TradingSessionsCard.tsx`) shows this device's session + "End all trading sessions" (a fresh
  session → `POST /v2/session/end-all`, stored only once taken).
- **Old signature off (auth v2 PR 4c, borst 2026-12-23;** rules `v1Retire.mjs` + `revokedTrading.mjs`, tested
  `v1Retire4c.test.mjs`**):** the Lab never signs, sends or caches 'nexus-trading-key-v1' (pinned, `agentSig.test.mjs`;
  `signAgentMessage` has no default text). The block (`v1RetiredRefusal`) FAILS CLOSED: an unread `v1off:{addr}` (one
  retry) = 503 `v1_state_unread` for any v1 signature; sessions never wait on it. It and the leaked-wallet list also check
  the wallet a body NAMES (the trading routes hash the bytes without recovering, so a stray character got past) and the
  block reads `sig` on /balance + /positions. `v1KeyInUse`: any unread record, or a live agent on the old key even when
  flat, blocks a retire. Lab retire = `POST /v2/key/retire-old` (session + `key.retire-old` confirmation, Settings "Old
  signature", permanent): the old key's public half is on record (`user:{addr}`), so it is removed at Orderly (signed by the
  trading key), confirmed, then flagged; the old message is never signed again. Registering a trading key does it by itself
  ONLY when no `user:` record exists (one with a record may trade through Bankr chat, which stops working once off). The
  server still takes walletSig from every other wallet (the Bankr skill). KILL + DEACTIVATE (`isStopRequest`) take a valid
  session even with `AUTH_V2_KEYS` off, and so does TWAP cancel (borst 2026-12-23); starting a TWAP does not.
- **Trading key in Settings** (borst 2026-12-20, auth v2 PR 4b-2; rules `app/lib/tradingKey.mjs`, wrapper
  `app/pages/lab/tradingKeyClient.ts`, row `app/components/TradingKeyRow.tsx` loaded LAZILY by `TradingSessionsCard`,
  tested `tradingKey.test.mjs`): the card's "Trading key" row reads `GET /v2/key/:wallet` + the agent's `maxHoldHours`
  and offers Register / Rotate / Remove. Register = the 24h session → `/v2/key/begin` → `wallet_switchEthereumChain` to
  Arbitrum (0xa4b1; 4902 adds it; eth_chainId read back, a wallet that stayed put is refused) → `eth_signTypedData_v4` on
  the server's AddOrderlyKey → THEN `/auth/challenge` `key.register` (it lives 120 s) → `/v2/key/complete`. Remove = the
  session + `key.remove`, asked twice on screen; `agent_position_open` / `twap_active` worded. Expiry warning from
  max(3 days, max hold + 1 day) before expiry, printing BOTH dates in UTC ("New entries pause …, key expires …"); hold
  unread = says so, no pause date. A Solana wallet gets `SOLANA_LINE`, no button. Signs only via the connected provider
  (`injected: null`; no `window.ethereum`, test-pinned); asks only key.register / key.remove / key.retire-old; KILL stays on the session
  with no confirmation (pinned).
- **Going live on the session + trading key** (borst 2026-12-20, auth v2 PR 4b-3; rules `sendAgentLive` in
  `app/lib/agentSession.mjs`, wrapper `app/pages/lab/agentLive.ts` loaded ON DEMAND, key step `keyStepView` in
  tradingKey.mjs; tests `agentSession.test.mjs`, `agentSig.test.mjs`, `tradingKey.test.mjs`): ASSISTED / AUTONOMOUS
  activation, AUTONOMOUS config saves (Agent tab + the feed's autocopy) and live directives send `{session}`; a 401
  `challenge_required` gets ONE confirmation (`confirmAction`, actions `CONFIRM_ACTIONS` = key.register / key.remove / key.retire-old /
  agent.activate / agent.config / agent.mode, never KILL) sent beside the same session; a refused session re-signs once;
  `v2_keys_off` = a plain line, nothing live (4c removed the walletSig + browser key path). 409 `key_required` / `key_expired` opens the trading-key step: inside the go-live box (`LiveArmingConfirm`,
  now lazy) for AUTONOMOUS, the same box with `keyOnly` for ASSISTED; "Go live" stays off until the key reads active.
  The browser's Orderly key is no longer sent on the session path (the agent stores a pointer to `v2key`). TWAP start,
  backtest / sweep / validate, Simulate, Arena register and the creator claim ride the session (`agentAuthed`, live=false,
  `walletAddress` in the body); the Smart Money watchlist syncs only with a session already on this device
  (`readStoredSession`, never a prompt). agentKeys deletes any leftover `nexus_agent_sig_*`. **Key Remove** (lab-api
  `keyInUse.mjs`) also refuses 409 `agent_live` while an agent pointing at the key is on in a live mode, even flat, and
  `key_use_unread` when a record can't be read (it used to read a failed get as "free").
- **Lab signature** (`labSaveMessage`, `app/lib/labAuth.mjs`; EVM or Solana; valid 24h; body only, never stored, never
  in a URL) is required for: Lab writes + full read (`PUT /lab`, `DELETE /lab/.../thesis`, `PUT /profile`, `POST
  /lab/:a/read`), comments, reactions, takes, follows, notifications (read = `POST /notifications/:w`; GET 401),
  push subscribe/topics, the Telegram link, `/ops/revenue`, desks (create / join / leave, `routes-desks.mjs`, since
  2026-11-28). `socialAuth.mjs provenWallet`; client `useLabAuth` / `sendSigned`. `labAuthScope.test.mjs` fails if a new
  file accepts it or a use isn't named in the message. The Bankr skill's copy of the message must match word for word.
  **Message v2 (2026-11-28):** the text now ends "…phone alerts, Telegram link and desk membership." The worker also
  accepts the frozen older text (`labSaveMessageV1`) everywhere it named the use (`legacyOk`, default true), so day-old
  signatures and the Bankr skill's copy keep working; desks refuse it (`legacyOk: false`, reason `resign`). The browser
  caches a signature with its text version (`m`, `LAB_AUTH_MESSAGE_VERSION`) and never reuses an older one. Update the
  Bankr skill's copy in BankrBot before ever dropping `labSaveMessageV1`.
- **Trading signature** 'nexus-trading-key-v1' seeds agent keys: body only (`/positions`, `/balance` refuse it in a URL).
  Nothing stores a seed (`scrubStoredSeeds` removes old ones; a test fails if index.js writes `seed`).
  `/account-snapshot` is retired (410). `/proxy/register-key` stores only on `success === true` with the SIGNED key.
  It is a fixed message, so a wallet's signature never changes or expires: a leaked copy can't be rotated by
  re-signing. **Revoked wallets** = worker var `REVOKED_TRADING_WALLETS` (addresses, never the signature):
  `revokedTrading.mjs` refuses their signature in front of every route (403 `trading_signature_revoked`), and the
  Bankr register/deposit flows by `walletAddress`; withdrawals and `/balance` + `/positions` stay open. It doesn't stop
  the derived key at Orderly directly: withdraw, then `POST /proxy/bankr-remove-key {walletAddress, bankrApiKey}`
  (`routes-removekey.mjs`: Bankr signs as the owner, refuses `withdraw_first` while funds or positions remain, removes
  the key at Orderly signed by itself, confirms with the public key lookup; never returns the signature).
  Listed: `0xd9f7…b449` (until a new signing message is live).
- **Auth v2** (`docs/auth-v2-spec.md`, signed off 2026-10-27): random Orderly keys registered via `AddOrderlyKey` (30 days,
  one per wallet) + a 24h trading session that derives nothing. Built step by step; step 1 = `app/lib/tradingSession.mjs`
  (one message builder for client and worker) + `routes-session.mjs` (`checkTradingSession`; `POST /v2/session/end-all`
  ends every session issued before the caller's, the stamp `auth:sessions-after:{addr}` only moves forward). No live
  route accepts a session yet. **`AUTH_V2_KEYS = "true"` in lab-api wrangler.toml since 2026-11-06 (borst):
  additive, v1 walletSig unchanged; test on 0xd9f7…b449's way back before the skill moves.** Step 2 (built 2026-10-31): `v2Keys.mjs` +
  `routes-key.mjs`: random 32-byte keys, AddOrderlyKey `read,trading`, 30 days, sealed in `v2key:{addr}` (NOT
  `agent:key`); `/v2/key/begin|complete|remove` (session; complete/remove also need the challenge, always on) and
  `/v2/key/bankr-register`; rotation removes the old key signed by the new one; NexusLock `LOCK_KEYS.v2Key`. Nothing
  reads the stored key until step 3. #14 is closed into the spec (challenge = §C; `/trade` + kill session-only).
  Step 3a (built 2026-10-31, same flag): the 10 trading routes accept `{walletAddress, session}` and sign with the stored
  key (`tradingSigner.mjs v2Signer`: 409 `key_required` / `key_expired`); v1 `walletSig` branch unchanged beside it;
  `/trade` dropped its per-trade challenge. Step 3c (built 2026-11-03, same flag, `withdrawV2.mjs`): `/proxy/bankr-withdraw`
  uses the stored key for a wallet WITH a `v2key` record (Bankr signs only the Withdraw, which must recover to the
  wallet); `/withdraw/prepare|submit` take a session, submit always needs the `withdraw` challenge bound to the signed
  units. A `read,trading` key can drive a withdrawal the wallet signs (Orderly's SDK registers that scope) but can't
  withdraw alone. Second switch `AUTH_V1_REGISTER_OFF="true"` (`v1Registration.mjs`, unset): `/proxy/bankr-register` →
  the v2 Bankr registration, `/derive-key` + `/proxy/register-key` → 410, `/register-orderly-key` → the v2 page
  (`GET /v2/session/new` mints the unsigned session). Flip it when the Bankr skill moves (step 4), not before: the skill
  trades with walletSig. Step 3b (built 2026-11-06, same flag, `agentAuth.mjs` + exec `agentKey.mjs`): agent + TWAP
  mutations take a session too; going live with one stores a POINTER `{v:2, ref:"v2key"}` in `agent:key` / `twap:key`
  (never the secret) once `v2key:{addr}` is active; exec follows it to the current key (a missing key throws, so closes
  retry), opens nothing whose max hold ends after `expiresAt`, alerts daily from 3 days out; kill has no challenge.
  Session path, always on: arming AUTONOMOUS or raising capital/leverage needs the §C challenge (`configChallengeNeeded`,
  `sessionChallenge`); `/v2/key/remove` refuses under a live agent position or active TWAP (`keyInUse.mjs`).
  Next = step 4, the Bankr skill PR.
  **PR 4b-1 (borst 2026-12-20, `sessionCaller.mjs` `sessionOrV1Caller`, tested `sessionCaller.test.mjs`):** the identity-only
  routes that took walletSig alone (`/wargame`, `/agent/backtest`, `/agent/backtest/sweep`, `/agent/validate`, `/arena/register`,
  `POST /smart/watchlist`, `/creator/claim`) also take `{walletAddress, session}` (AUTH_V2_KEYS); walletSig unchanged beside it.
  KILL is pinned as owner proof only, never the confirmation challenge. 4b-2 (Settings key row) and 4b-3 (screens + going live) and 4c (the old signature off) are built; next = the Bankr skill.
- **Settle PnL** (`workers/nexus-lab-api/settlePnl.mjs`, read from Orderly's SDK 2026-11-06): GET `/v1/settle_nonce` (key-signed)
  → the WALLET signs EIP-712 `SettlePnl {brokerId, chainId, settleNonce, timestamp}` on the on-chain domain (`0x6F7a…D203`)
  → POST `/v1/settle_pnl {signature, message+chainType "EVM", userAddress, verifyingContract}`. An empty `{}` settles nothing
  (every path did that until 2026-11-06). Bankr withdraws settle via Bankr's signature (`runSettle`; a failed settle =
  502 `settle_failed`, nothing re-sent). `/settle-pnl`: `bankrApiKey` = one call; else prepare (typed data) → submit
  `{message, signature}`. Orderly's -1117 ("no PNL to settle") = nothing to settle, not a failure (`nothingToSettle`:
  runSettle stage `nothing`, /settle-pnl 200 `nothingToSettle:true`, the withdraw retry carries on; 2026-11-09, live on
  0xd9f7…b449). The code-78 retry sizes from `/v1/positions` `free_collateral`, never the holding; `withdrawnAmount`
  = what Orderly accepted (0 on a refusal).
- **Telegram:** `POST /tg/link {wallet, labAuth}` → one-time code; `/start <address>` links nothing. Webhook secret
  derived from `TELEGRAM_TOKEN`; check `GET /tg/status` after a deploy.
- Never put a wallet key or signature in a routine or a scheduled task.
- **A live agent's daily limits** (borst 2026-12-24, `configChallengeNeeded`, tested): on the session path, raising `maxDailyLossUsdc`, `maxTradesPerDay` or
  `maxDailyLossR` (or switching that one off) needs the fresh confirmation signature, like size and leverage; lowering never does. **Restarting
  a stopped live agent needs it too, settings unchanged** (`runningConfig`: a route that switches an agent on compares with what is RUNNING, null when
  stopped or unread, never with the stored config). `paper/reset` zeroes the
  day's counts only for a PAPER agent (`paperReset.mjs`): nothing else in lab-api may touch a running day. The old walletSig path has no such
  step (the Bankr skill still uses it): it closes when the skill moves.
- **Security pass** (borst 2026-12-24, tested `unsignedRequests`, `agentCallback`, `requestBody`, `securityHeaders`): lab-api has NO Orderly account of its
  own and never reads one: a trading request with no session or walletSig = 401. A push-callback secret + URL never
  leave the server: reads say `callbackSet: true`, a save that sends the mark back keeps them, `callbackUrl: ""` turns them off (`agentCallback.mjs`; every new
  reply that carries a config or a strategy goes through it). A directive or a chat activation waits for a pending kill in ANY mode. An unreadable `v2key`
  record = 503 `key_unread`, never "no key" (`readKeyRecord`). Every proxy that carries one of our keys goes through `keyProxyGate` (our own pages + a per-IP
  budget). Bodies are capped before the signature gates read them (1 MB; Lab record 10 MB, chart 2 MB). Security headers go on in `edgeFetch.mjs`, once.
