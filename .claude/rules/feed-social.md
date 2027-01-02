---
paths:
  - "app/pages/{feed,trader}/**"
  - "app/lib/{xHandle,xCallImport,xBoard,shareImport,feed,profileRecord}*.mjs"
  - "workers/nexus-lab-api/routes-{feed,social,xhandle,xpost,xboard}*.mjs"
  - "workers/nexus-lab-api/routes-desks*.mjs"
  - "app/components/{XImportDialog,HoldersRoom,GuestPanel}.tsx"
  - "app/pages/lab/CopiesView.tsx"
  - "app/lib/{callPx,callShare,copyMatch,desksAuth,guestPanels,holdersRoom,identityCard,launcherRules,staleReads}.*"
  - "workers/nexus-lab-api/{followAlerts,xImport,kvList}.*"
---

# Feed, X import, profiles, desks

- **Import from X** (borst 2026-12-18, MVP; rules `app/lib/xCallImport.mjs`, dialog `app/components/XImportDialog.tsx`,
  read route `GET /x/post/:id` `routes-xpost.mjs`, tested `xCallImport.test.mjs` + `xImport.test.mjs` + `routes-xpost.test.mjs`):
  "Import from X" on /feed takes a post link (read server-side from api.fxtwitter.com, origin-gated, 20/min/IP, good reads
  cached 10 min; a failure asks for the text) or pasted text, pre-fills coin / side / entry / stop / target (never
  invents one: missing = named; both sides = no side; no target = 1.5R, said; extra targets = the first, said), the trader
  checks every field, and it publishes through `appendToLab` like a Thesis Engine call (`startedFrom: "x-post"`, notes
  empty). **The grade starts at the Nexus post** (server clock + live mark), never the post's time (which is shown, from
  the snowflake id): grading the tweet's time would let anyone import only winners. Nexus can't verify authorship: the
  link is the source, the call is the importer's. `sourcePost` = the canonical `https://x.com/<handle>/status/<id>` only
  (`cleanSourcePost` in labWrite `withCleanSource`; /feed spreads the call), frozen at publish; cards + the call page show
  "From X · @handle ↗". Nothing goes on-chain (anchoring is off): never call it "onchain".
- **Share sheet → Import from X** (borst 2026-12-19; rules `app/lib/shareImport.mjs`, tested `shareImport.test.mjs`): the
  manifest's `share_target` (GET `/feed`, params share_title / share_text / share_url) puts Nexus in the Android share
  sheet. On /feed mount the first valid X status link in share_url → `import` (our own short form, `/feed?import=<link>`)
  → share_text → share_title (Android often puts the link inside the text, with `?s=46&t=…`) opens Import from X with it
  and reads the post once (`XImportDialog initialLink`); nothing posts. Every share param leaves the URL via
  replaceState (a refresh never re-opens it); `?board=` / `?x=` are untouched. No valid link = nothing opens. The Play app
  is a TWA: it shows in the share sheet only after a re-packaged release (`docs/android-app.md`).
- **X handle records + verified authorship** (borst 2026-12-18; rules `app/lib/xHandle.mjs`, routes `routes-xhandle.mjs`,
  page `/feed/x/:handle` `app/pages/feed/XHandle.tsx`, also `/feed?x=@handle`; tests `xHandle.test.mjs` + `routes-xhandle.test.mjs`):
  `GET /x/handle/:handle` = every public imported call naming that handle (any wallet; one row per post, the FIRST Nexus
  post of it), counts, win rate, net R (sum of each closed call's own R), "Community-imported · unverified" unless bound.
  Index from one `lab:*` scan, Cache API 5 min. **Claim:** code = "nexus-" + 10 hex of sha256(wallet|handle|issuedAt),
  24h, in the account's bio or a post FROM it posted after issue; the wallet signs `xClaimMessage` (its own message, not
  the Lab or trading signature; EVM only); `POST /x/claim` reads X via fxtwitter server-side, 6/min/IP + 10/10min/handle,
  X down = 502 "try again", nothing written. Bindings LAB_STORE `xhandles:v1` (strict read, NexusLock `xHandles`; a later
  valid claim by another wallet moves the handle, logged). "Verified author" = the call's wallet IS the bound wallet,
  worked out on read (/feed sets `sourceVerified`; `withCleanSource` drops any stored / client copy). Grading untouched.
- **X link cards** (borst 2026-12-19, rules `app/lib/xHandleMeta.mjs`, tested `xHandleMeta.test.mjs`): `functions/feed/x/[handle].js`
  (`gateXHandlePage`) writes the handle's record into the head from `GET /x/handle/:handle` (edge 60 s, 2.5 s): verified = "@h ·
  Verified on Nexus" + the VERIFIED WALLET'S OWN slice (never the community record); unverified = "Community-imported" + "Unverified:"
  in the description; bindings unread = neither claimed; nothing imported / any failure = "@h on Nexus" + no numbers, always 200.
  `/feed?board=x` gets the board's static card (`gateFeedPage`). **The picture** (borst 2026-12-19): `GET /og/xhandle/:handle(.png)`
  (`routes-xhandlecard.mjs`, view `app/lib/xHandleCard.mjs` `xHandleView`, the ONE split both the words and the picture read):
  mono (cards stay mono), Net R the only green/red; records unread = a plain card that says so, never "no calls". og:image points
  there only when the shown slice has calls (`xHandleImageUrl`, `?v=` = state + numbers: a current `v` cached 1 day, else 60 s).
  **Share on 𝕏** (borst 2026-12-19, `xHandleShareText` / `xHandleShareLink` / `xHandleTweetHref` in xHandleCard.mjs, tested
  `xHandleShare.test.mjs`): beside "Share card" on /feed/x/:handle, X's composer with the post + the PAGE link carrying the card's
  `?v=` (X keeps a card per URL, so a moved record unfurls fresh; the page + Function ignore it). Same split; an unverified post
  names the account with NO "@" (a stranger's share never pings it); offered only when the unfurl has a picture; ≤ 280 with the link.
  **After a claim** (borst 2026-12-19, `claimSharePrompt` in xHandleCard.mjs, tested): the page waits for a re-read AFTER the claim
  (`claimedAt` / `loadedTick`), then: verified for THIS wallet with calls = "𝕏 Share your verified record" (the same post + link);
  verified with no own call = "Import your first call"; the re-read not showing it yet = "Check again". Never judged on the claim reply.
  `/feed?board=x` gets the board's static card (`gateFeedPage`). Image = the site card (no per-handle PNG yet).
- **Verified badge + share tip in Import from X** (borst 2026-12-19; rules `lookupVerified` / `importBadge` / `verifiedOf` /
  `SHARE_TIP` in `app/lib/xHandle.mjs`, route `GET /x/verified/:handle` routes-xhandle.mjs = the binding alone, one KV read,
  no lab:* scan, 503 `verified_unread` when unread; tested): once a link parses, the dialog shows "Post by @handle" and asks
  who holds it, `VERIFY_LOOKUP_MS` 2.5 s max, aborted after; slow / failed / unclaimed = no badge, nothing blocked (fail
  open). "Verified author" ONLY when the connected wallet IS the bound wallet (its one meaning); anyone else importing a
  claimed handle's post sees "Verified on Nexus" + that their import posts as a community import. Display only: grading
  and `sourceVerified` (worked out on read) untouched. With no link yet (and not opened from the share sheet) one line
  says the post can be shared to Nexus from Android's Share menu.
- **Post-claim nudge + posted record line** (borst 2026-12-19; rules `claimNudgeLabel` / `postedRecordLine` in
  `app/lib/xHandle.mjs`, tested): right after a successful claim on /feed/x/:handle the claim box shows one button that
  opens Import from X ("Import your first X post" only when the verified wallet has 0 calls; "another" after; unread =
  "an"). Above it, when the refreshed record shows the wallet already imported from the handle, `earlierImportsLine`:
  "Your 3 earlier imports from @handle now count as verified." (true on read, nothing rewritten; 0 / unread = no line). The dialog's posted state reads the SAME `/x/verified` lookup as the badge: bound wallet = "Counts on @handle’s
  verified record."; another wallet / unclaimed = "Community import: it counts on your record…"; unread = no line
  (never guessed); + "See @handle’s record". Display only: `sourceVerified` is still worked out on read.
- **Verified X authors board** (borst 2026-12-18; rules `verifiedLeaderboard` / `xBoardRowView` in `app/lib/xHandle.mjs`,
  route `GET /x/leaderboard` routes-xhandle.mjs, UI `app/pages/feed/XAuthorsBoard.tsx` = Ranks → "Verified X", beside
  "Callers", never merged): CLAIMED handles only, each on its verified wallet's OWN slice (`handleRecord(...).author`, the
  exact numbers /feed/x/:handle prints; community imports never rank). Ranks from `X_RANK_MIN_CLOSED` 5 closed calls (the
  callers board's floor); below it = "Needs N more closed calls to rank.", unranked. Order Net R → more closed → win rate
  → handle; losses included (no net-positive filter). Same 5-min cached index as /x/handle (`cachedImportIndex`, one
  key); unread bindings / records = 503, never an empty board. A row opens /feed/x/:handle.
  **Its link card** (borst 2026-12-19; view `app/lib/xBoardCard.mjs`, route `GET /og/xboard(.png)` `routes-xboardcard.mjs`, tests
  `routes-xboardcard.test.mjs`): the top 5 ranked by the board's own words (#, @handle, closed, win %, Net R green / red),
  footer "Verified X handles only · Graded from Nexus post time". `/feed?board=x`'s gate (`gateFeedPage`) reads
  `/x/leaderboard` (2.5 s, edge 60 s) and points og / twitter:image at `/og/xboard.png?v=<fnv1a of what's printed>` only
  while ≥ 1 author ranks; empty / error / slow = the site card, words unchanged, never a 500. Cache as /og/xhandle:
  current `v` 1 day, else 60 s; unread = a plain card, PNG failure = SVG.
- **Trader profile** (`/feed/trader/:wallet`, rules `app/lib/profileRecord.mjs`, 2026-11-15): calls = the wallet's own
  published rows from /feed (`profileCalls`: no agent rows, which carry "Nexus Agent", no resolution rows); the WIN RATE /
  AVG R tiles read the grader's record (`/theses/process`, one shared request) like the share card and rank
  (`recordTiles`); no "BEST R:R"; the agent card = LIVE trades booked at the fill, not a graded record.
  `/agents/standing/:addr` takes a 0x address only (it feeds a Supabase `ilike`; "%" summed every wallet).
- **Trade on a Feed card** (borst 2026-12-29, `callTradeHref`, tested): every open call, wallet connected or not, opens /perp with its coin + side; the caller's levels never ride. Prices on a
  call go through `callPx` (`app/lib/callPx.mjs`), never `toFixed(2)`: PUMP read "$0.00".
- **Feed's top** (borst 2026-12-25): no hero, rule sentence or watch-only banner. Row 1 = Feed | Ranks · sort pill · Import; row 2 = search · Filters. On a
  phone or tablet the floating ◆ is off on `/feed` itself (it sat on the cards) and a ◆ sits in the controls (`launcherRules.mjs`); pages under /feed keep it.
- **The Feed draws its newest 20 at once** (borst 2026-12-31, `app/lib/feedFirst.mjs`, tested): `GET /feed?page=first` = those 20, each caller's WHOLE record, the total; served from a stored
  copy rebuilt behind the visitor (30 s). This device keeps the last one (`nx_feed_first_v1`). `/feed` itself loads behind it, from its own copy (next line). Only the plain newest-first list may be drawn from
  the first page: a search, filter, sort or Ranks waits for the whole feed. A failed read is said, with Retry. Like / comment counts are asked for the calls on screen only (the server answers 200 at most).
- **The whole `/feed` is kept for a minute** (2027-01-02, `workers/nexus-lab-api/feedCache.mjs`, tested): < 30 s served, < 60 s served + rebuilt behind, older = built while they wait (the page reads it once
  per visit, so an older copy would never be corrected). **A call just posted is never missing for its poster**: a save that changes what the public sees calls `stampFeedChanged` AFTER the save, and for 60 s
  every read is fresh and nothing is stored. A new write that changes a card (call, name, picture, verified mark, copy count) must stamp too. Grades, agent trades and resolutions don't: ≤ 60 s behind.
  A build with an unread part is never stored. Don't add `/feed` to `PUBLIC_JSON_CACHE_MAP`: a browser would keep it and the poster's stamp couldn't reach it.
- **Feed honesty pass** (borst 2026-11-28, pinned by `app/lib/feedHonesty.test.mjs`): Contested = who holds each side +
  each side's own graded record (no weighted split bar, no "% split", no "◆ LONGS have the record here · edge");
  Contrarians = average R against the crowd's lean + the gap vs their with-crowd calls (no "edge"); trader cards show
  "Against the crowd +XR · N", "Bigger calls +XR vs smaller" and the best market-state slice WITH its average and count
  (no Fader / Calibrated badges, no "Plan N" 0–100 score); no desk score or profile BOARD SCORE (`ORDER_LINES`); the
  sort is "Most copied" (was "Trending"); low leverage in ink (sides and takes wear their colour since 2026-12-28).
- **Ranks:** only graded callers, in the grader's order, then emerging unranked. No self-scored REP anywhere; Rep Score
  code is deleted. Merit ranks (`rankCaller`): Signal / Sharp / Apex. Identity card = `app/lib/identityCard.mjs` on
  `loadIdentity`; no badge unless the grader gave one.
- **Copy Trades tab** (`CopiesView.tsx`, borst 2026-11-26, rules `app/lib/copyMatch.mjs`, tested): a copy is PRIVATE and
  the grader grades only public calls, so a copy never gets its own grade (the tab used to say "3 open" forever). Each
  copy reads its ORIGINAL from /feed (`findOriginal`: the `copiedFromId` both copy modals save since 2026-11-26, else the
  caller's public call with the same coin / side / entry / stop posted before the copy) and shows the grader's outcome in
  words (`originalState`), what you changed from the caller's plan (`planDrift` / `driftLine`: "the original's grade is
  the caller's plan, not yours"), how late you copied and whether its entry had already traded (`copyTiming`), and per
  caller "Their originals: …" (`originalsLine`) + the grader's risk lines from `/theses/process/:w` (`riskLines`).
- Orderly's trading API is private per account; the public dashboard indexer
  (`orderly-dashboard-query-service.orderly.network`) is not (Smart Money uses it).
- **Stale reads** (2026-11-21, `app/lib/staleReads.test.mjs`): the call page, the trader profile and the sim status poll
  guard every write after a fetch (`live` / `stop`), so tapping from one call / trader / run to the next before the
  first read lands never shows the first one's data on the second's page.
- **Desks never take the trading signature** (2026-11-28, `routes-desks.mjs`, tests `routes-desks.test.mjs` +
  `app/lib/desksAuth.test.mjs`): they used to verify `walletSig` = 'nexus-trading-key-v1' (the key seed), signed through an
  injected wallet and cached in sessionStorage. Now the Lab signature only; a body carrying `walletSig` is refused (400
  `trading_signature_refused`, never read); every mutation under NexusLock `LOCK_KEYS.desks`; leave refuses a non-member.
- Notification text names the author the server FINDS (`verifiedAuthor`) and the stored market/side, never the body's.
- **Holders gate:** `POST /feed/holders {address, ts, sig}` (since 2026-11-27; GET = 405, the signature used to ride in
  the URL) = signed challenge (`holdersRoomMessage`, one copy in `app/lib/holdersRoom.mjs`, shared.mjs re-exports it) +
  on-chain `balanceOf ≥ OPERATOR_MIN`; `OPERATOR_MIN` must match the frontend OPERATOR tier (50M). No Base RPC answer =
  503 `balance_unread`, never "not a holder". `lab:*` paged to the end (`kvList.mjs listAllKeys`), the built feed kept
  60 s (`feed:holders:v1`). The room (`HoldersRoom.tsx`, rules holdersRoom.mjs, tested) signs with the CONNECTED
  wallet's provider (`useLabWallet`), an unread balance says so (never "LOCKED"), the lock names your balance + what's
  left, and each row shows levels, the note and "The author marks it: …. Not graded." (holders calls are private, so
  the grader never grades them); R:R in ink.
- **Logged-out Holders Room** (2026-11-21; Quick Trade's guest panel left with Quick Trade, 2026-12-11, `app/components/GuestPanel.tsx`, `app/lib/guestPanels.test.mjs`):
  what the tab does + the next step instead of one line. Holders tiers read `TIER_THRESHOLDS` (Operator = the room,
  Architect = + PRO while held, Oracle = the badge, no extra access); "no yield, no revenue share" stays.
- `/agents/live` (uPnL from public marks; humans opt in via signed `POST /live/publish`, ~6-min TTL), Desks (score =
  members' graded calls via `computeCallerStats`), `LiveAlerts`. Sparse at cold start by design.
- **After publish (2026-11-06):** the Thesis Engine shows "Your BTC long is live." + "𝕏 Share your call" (same links as the
  card's 𝕏 SHARE: `callShareLinks` in `app/lib/callShare.mjs`, the call's OG page) until "Not now".
- **Follow → new-call alert (2026-11-06, `followAlerts.mjs`):** after a save commits, each call it published for the first
  time (`sealed.newlyPublished`; public, not holders-only, not a copy; ≤3 per save) notifies the author's followers (scan of
  `follows:*`, ≤200 per call) as `followed_call` ("kai posted a call: ETH SHORT", links the AUTHOR's call via
  `thesisWallet`). Both publish paths (`PUT /lab`, `/theses/index`). Phone push only behind its own topic `following`
  ("New calls from callers you follow"), OFF by default (`DEFAULT_TOPICS`). Telegram links use `thesisWallet` too.
