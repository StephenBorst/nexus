---
paths:
  - "vite.config.ts"
  - "app/main.tsx"
  - "index.html"
  - "tools/perf/**"
  - "app/components/orderlyProvider/**"
  - "app/pages/lab/labTabs.lazy.ts"
  - "app/hooks/privySolana.ts"
  - "app/lib/{labBoot,labReserve,labTabSplit,routePreload,seoGate,solanaAdapterLazy,walletBoot,bootLayer,deferredMount,jsqrLazy,walletSuspense}.*"
  - "tools/{amplitudeOptOut,firstLoadTrims}.*"
  - "tools/viewport/lateChunk.*"
  - "workers/nexus-lab-api/routes-labboot.*"
---

# First load, bundle budget and layout shift

- Minified build; `vendorChunk()` puts the entry's static node_modules graph in one `vendor` chunk (never a catch-all
  node_modules rule). `public/_headers` `/assets/*` needs `! Cache-Control`.
- `firstLoadTrims()` (vite.config.ts): sha256-only crypto shim, lodash-es for two importers, Amplitude autocapture
  stand-in (top-level client only). Importer allowlists, guarded by `tools/firstLoadTrims.test.mjs`. What's left is
  Orderly's SDK tree: no free trims remain.
- `amplitudeOptOut()` turns Orderly's Amplitude default tracking + IP off at build; the build fails if the SDK's init
  changes (`tools/amplitudeOptOut.test.mjs`).
- **Phone first load, Phase 1** (borst 2026-12-16, benchmark `tools/perf/phoneLoad/`): every route waits behind the
  wallet connector (Privy, ~614 KB gzip) in `OrderlyProvider`'s Suspense. (1) The landing route's chunks start right after
  config.js, beside it: `ROUTE_LOADERS` in main.tsx = ONE `shareLoad` loader per lazy() route component AND the boot
  preload (`routeChunksFor`, `app/lib/routePreload.mjs`; a failed preload is dropped, lazy() retries fresh; test-pinned
  to main.tsx). (2) The copilot, coin drawer and LiveAlerts mount via `scheduleDeferredMount` (`app/lib/deferredMount.mjs`):
  after window `load` AND no `.nx-loading` spinner on screen AND idle (dynamic imports don't hold `load` back), cap 30 s,
  or at once on an intent event (`nexus:market` / `nexus:bracket` / `nexus:assistant-ask` / `-open`). An ask / open before
  the copilot mounts is parked (`catchAssistantIntents`) and replayed when it goes live (`assistantLive`); the drawer
  already takes a parked coin tap.
- **Phone first load, Phase 2: the wallet loads on demand** (borst 2026-12-16): Privy + wagmi + WalletConnect / AppKit +
  web3-onboard + the Solana adapters (~0.9 MB gzip) load on a logged-out visitor's first wallet action, not at boot.
  Who boots it as before = `walletAtBoot` (`app/lib/walletBoot.mjs`, tested + pinned to the installed SDKs): kill switch
  `VITE_LAZY_WALLET` in public/config.js not "true", unreadable storage, a returning session (`RETURNING_KEYS`: Orderly's
  stored address / wallet-info / link-device / oauth intent, Privy tokens, wagmi, Solana `walletName`, the MWA cache;
  `orderly:connectorKey` naming a connector; `wagmi.store` with a connection; a Privy cookie), a `privy_oauth_*` return,
  or a PHONE with an injected wallet (in-app wallet browsers). Decided once at OrderlyProvider's first render. Otherwise
  `DeferredPrivy` (`orderlyProvider/deferredWallet.tsx`) fills Orderly's `WalletConnectorContext` with a stand-in whose
  wallet reads `undefined`, NEVER null (Orderly's app provider disconnects a stored account on a null wallet, removing
  its address); `connect` / `setChain` download the real `privyConnector` (same component, same props), swapped in
  inside `flushSync` the microtask the modules evaluated (the Privy package registers its header account menu at load,
  which works only inside its provider). Everything under OrderlyProvider remounts once (URL + storage survive); the
  tap is replayed on the real header Connect button (`WalletIntentSlot`), else the real `connect()`. A pill says
  "Loading wallet…" / "Couldn’t load the wallet · tap to retry". `/token` reads Privy's Solana fields via
  `usePrivySolana` (`app/hooks/privySolana.ts`, filled inside the Privy provider): no app file outside the connectors
  may import the wallet stack (test-pinned). Probe: `tools/perf/phoneLoad/walletProbe.cjs`.
- **Phone first load, Phase 3a** (borst 2026-12-17, `app/lib/labTabSplit.test.mjs`): every non-default Lab tab (Thesis,
  Agent, Smart Money, Flow, Analytics, Trading log, Copies, Holders, every deep board + the raw table) is its own chunk
  (`app/pages/lab/labTabs.lazy.ts`, one `shareLoad` loader backs lazy() AND the prefetch), fetched one at a time once the
  page has loaded and gone idle (`scheduleDeferredMount`, skipped on Data Saver); Runs stays static. viem loads on the first
  $NEXUS balance read (`loadViem`, useNexusTier.ts). `THESIS_DRAFT_KEY` lives in `app/lib/thesisDraft.mjs` (assistantTools
  re-exports it). /lab route JS 622 → 266 KB gzip, /perp and "/" 594 → 531 KB; the rest of /perp's viem is the TWAP
  panel's signer (agentKeys → injectedWallet), left as is.
  **Lab parts** (borst 2026-12-22, `LAB_PART_LOADERS`): the graded-record strip, time-stop reminder, briefing + board fold, creator
  earnings, PRO card, ⌘K and paper toasts are their own chunks too, each in its own Suspense (never one that would blank the page).
- **Phone first load, Phase 3b: the /lab boot layer** (borst 2026-12-17, tests `app/lib/labBoot.test.mjs` +
  `workers/nexus-lab-api/routes-labboot.test.mjs`): `functions/lab` → `gateLabPage` (seoGate.mjs) reads `GET /lab/boot`
  (`routes-labboot.mjs`, rules `app/lib/labBoot.mjs`: the regime line + note, `/intel/wire`'s `pipeline.line`, the Runs
  Active view's count + top 6 coin groups, `builtAt`; ~1 KB; each part in-process via `readPart`, 2 s, Cache API 60 s;
  an unread part = null + named in `unread`, a stale regime left out) with the 2.5 s budget and draws it
  (`labBootSnapshot.mjs`) as a FIXED layer BEFORE `<div id="root">` (`bootLayer.mjs withBootLayer`): React never touches
  it (no hydration, no mismatch, no spinner flash), text only (no links / buttons, no green/red). Removed by
  `dismissBootLayer()` in a `useLayoutEffect` on the Lab's first commit, the crash screen's and the onboarding modal's;
  a CSS animation hides it after `BOOT_LAYER_CAP_S` 30 s whatever happens. Any failure = the page as before. /proof
  still swaps inside #root (proofSnapshot.mjs): moving it to the layer is its own PR.
- **Orderly's Solana wallet adapter loads when a Solana wallet connects** (borst 2026-12-25, `app/lib/solanaAdapterLazy.mjs`, `SOLANA_ADAPTER_IMPORTERS`,
  tested against the real adapter): it brought LayerZero, Anchor and Metaplex to every visitor; −168 KB gz on every route (/perp 1,007 → 839). The budget came down with
  it and leaves ~25 KB a route (`--write --room 20`). Orderly's own
  code still makes every signature, read and deposit; the stand-in only waits for it, and refuses if the wallet changed meanwhile. An SDK bump that adds a
  method fails its test.
- **Per-route bundle budget** (borst 2026-12-18, `tools/perf/bundleBudget.mjs`, tested; PR check "Bundle budget"): the build
  writes `build/bundle-graph.json` (`bundleGraphPlugin`, `tools/perf/bundleGraph.mjs`; beside build/client, never
  deployed); per route (/lab /proof /intel /perp and `/perp pro`, `ROUTES` = the lazy() layout + page in main.tsx, test-pinned) the JS a
  cold load downloads before drawing = entry + route chunks + their static imports, raw + gzip 9. Fails past
  `tools/perf/bundleBudget.json` + max(0.6%, 4 KB gz / 16 KB raw) (6 to 8 KB gz of room a route; 1.5% until 2026-12-22); intended growth = `--write` on purpose; `--breakdown
  /lab` = by package (estimate). At writing /lab 1,118 KB gz, Pro 1,375 (since 2026-12-23 /perp opens on Simple: 1,014); ~865 KB of every route is the shared vendor
  chunk (Orderly hooks/ui/scaffold, ethers, Solana + LayerZero via the default Solana adapter, Amplitude, markdown-it via
  ui-notification). No Trade-only widget (trading, order entry, positions, TradingView, prediction, transfer) reaches /lab.
  **jsqr trim** (same day, `app/lib/jsqrLazy.mjs`, `JSQR_LAZY_IMPORTERS`): ui-scaffold's link-device QR decoder loads on the
  scanner's first frame (null = "no code this frame", the loop retries; pinned in firstLoadTrims.test.mjs): −46 KB gz on
  every route.
  **markdown-it, lazy** (borst 2026-12-22, `.yarn/patches/@orderly.network-ui-notification-*`): Orderly's announcement parser
  loads with the first announcement: plain text at once, then the cards redraw (`useMarkdownParser`), −46 KB gz on every route. An
  SDK bump must re-make the patch (`tools/lazyAnnouncementParser.test.mjs`; live card `tools/viewport/announcement.mjs`, 360px workflow).
  **Chunk ties flip** (2026-12-20): Rollup files a module shared by many lazy chunks into one of them by a tie-break that
  moves with small graph changes (the same commit measured 1135 then 1129 KB on /lab). `wirePipeline.mjs` (on /lab's first
  load) imported proofLayout + readTable for the worker-only status line, so /proof's helpers sometimes rode in with it
  (+7 KB gz); `pipelineStatus` now lives in `app/lib/wireStatus.mjs` (test-pinned). A budget jump from an unrelated change:
  diff `routeFiles` of two `bundle-graph.json`s for moved `src`, then cut the import edge, never `--write`.
  **One source, two builds** (2026-12-22): `readPipeline.mjs` + `pipelineRecords.mjs` ride on /perp's first load in some builds
  and not in others (1,381,114 vs 1,379,193 gz, nothing changed). A baseline is the larger of the two; never report a size
  change under ~2 KB without comparing builds that landed the same way.
- **/lab layout shift** (borst 2026-12-17, `app/lib/labReserve.mjs`, tested): on a phone with an empty store /lab scored
  CLS 0.61 (Pixel 5, Slow 4G, recorded og data): the status bar returned null until a read landed, then appeared 114 px
  tall, and the Hero Table's one-line "Reading every market…" became a 1,361 px table that pushed the Wire out of view.
  The status bar now renders while reading ("Regime · reading…" / "reading…") and holds its loaded height in EVERY
  state, lines centred (`STATUS_BAR_MIN_H` 152 phone / 71 desktop; collapsing on unread jumped the page, CLS 0.73 with og
  down). The Hero Table's reading line holds `HERO_READING_MIN_H_MOBILE` 520 on a phone only while reading (its failure
  line stays compact). A board added above the Wire on a phone needs the same treatment.
  **Second pass** (borst 2026-12-22, all pinned by `labReserve.test.mjs`): the tape strip draws before its prices (it pushed the
  page down 24 px); the status bar's title column is a fixed 330 px (its numbers slid); under `LAB_WIDE_PX` 1280 the Hero Table
  holds one screen while reading (0.42 at 1024 px); a missing coin logo keeps its slot; Manrope is preloaded in index.html (late,
  it rewrapped text). Desktop 0.049 → 0.001, phone 0.036 → 0.001.
- **/perp + /proof layout shift** (borst 2026-12-22, rules labReserve.mjs + the `.nx-trade-hold` block in index.css, tested): the
  chart, order book and tab row hold their loaded height ONLY while Orderly's widgets are empty, so a chart the trader collapsed or
  dragged never leaves a gap; the chart's hold reads the SDK's own saved height. /proof's paper-run card and table hold while
  reading, never after a failure. Measure with `tools/perf/phoneLoad/cls.mjs` (target ≤ 0.1). A small control on a phone gets `nx-hit`
  (an invisible tap area, no layout change); Orderly's chart arrow gets 52×36 and Trade's
  checkboxes 24×30 the same way (the most that overlaps no neighbour); a sideways-scrolling strip gets `nx-fade-edge`.
  **CI gate** (borst 2026-12-22, `tools/perf/phoneLoad/clsGate.mjs`, rules `clsRules.mjs`, tested; a step of the 360px workflow): /perp,
  `/perp pro` and /lab phone + tablet (820×1180) + desktop, /proof phone + desktop, median CLS < 0.05, offline on `clsFixtures.json.gz`. A new endpoint on those pages = `--record`; a
  real jump = hold the space, never a higher budget.
  **Trade's LAB / PAPER strip on a phone** (2026-12-22, `LAB_STRIP_ROW_H` in labReserve.mjs, pinned by wirePipeline.test.mjs): two rows
  of exactly 26 px, LAB then PAPER (+ the call button), data or no data; a row never wraps. The PAPER row always says something
  (`coinStripShort`: reading / unread / "no active read on ETH"). #911's wrapping rows grew 26 to 52 px and scored up to 0.37.
  Orderly swaps its phone and desktop pages at 1024 px, not 768: a Trade hold for the phone page runs to 1023.98 px (tablets).
- **Late page chunk, connected wallet** (borst 2026-12-22, `tools/viewport/lateChunk.mjs`, a step of the 360px workflow): the
  page freeze seen on Settings was every route. A page's lazy chunk suspended past the wallet providers, so React rebuilt the
  uncommitted wallet tree in a loop (wagmi reconnects during render). `{props.children}` now has its own Suspense INSIDE
  `OrderlyAppProvider` (pinned by `app/lib/walletSuspense.test.mjs`); never move or drop it.
