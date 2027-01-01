---
paths:
  - "functions/**"
  - "public/_redirects"
  - "public/sitemap.xml"
  - "tools/brand/**"
  - "workers/nexus-lab-api/og*.mjs"
  - "workers/nexus-lab-api/routes-*{card,share}*.mjs"
  - "app/lib/{appRoutes,brand,routeMeta,seoGate,shareMeta}.*"
---

# Page meta, link previews and share cards

- New app route = two lines in `public/_redirects` (`appRoutes.test.mjs`); unknown paths 404 via `404.html`; the call
  permalink Function fails open on anything but a 404.
- **Page meta** (2026-11-12): `app/lib/routeMeta.mjs` = ONE title/description per indexed route (/proof /lab /feed /arena
  /analyze /token /intel). `functions/<route>/index.js` writes it into the HTML head (`gateRoutePage`, seoGate.mjs, the call
  pages' `injectCallMeta`; fail open) for crawlers + X/Telegram previews; the tab title = the route's `<PageMeta route=… />` (main.tsx, Helmet).
  `public/sitemap.xml` is generated from it (test-pinned); robots.txt points at it. A new indexed route = all four.
  /proof's Function also swaps the boot screen for a static header from `GET /calls/pulse` (`gateProofPage` →
  `app/lib/proofSnapshot.mjs`, 60 s edge cache): the served headline (null = the no-claim default), paper COUNT, the bar
  line (`PROOF_BAR_LINE`, one copy with FeaturedLead), people and engines apart. Unreadable pulse = boot screen, fail open.
  /analyze's Function swaps it for the X-Ray frame (`gateAnalyzePage` → `app/lib/xraySnapshot.mjs`, no fetch): the header
  (`XRAY_TITLE` etc., one copy with the page) + for `?address=0x…` that wallet and an "Analyzing…" block over empty
  placeholders. It claims nothing about the wallet (no grade, no money); only a well-formed 0x address is echoed.
  **Share previews hardened (borst 2026-12-11, `app/lib/shareMeta.test.mjs`):** index.html carries ONE set of og / twitter tags and
  never says "anchored on Arbitrum" (anchoring is OFF); `/proof`'s card URL carries the UTC day (`dailyImage`, `?v=YYYY-MM-DD`: the
  record card shows that day's counts and X keeps a card by its URL), as does the paper run's. A read's autopsy has its own Function
  (`functions/proof/paper/[axis]/autopsy.js`, `gateAutopsyPage` / `autopsyMeta`): the page's own title, the recorded verdict as a fact
  + `AUTOPSY_NOTE` ("a description, not a result"), a real 404 + noindex with no autopsy yet, fail open. In route mode `PageMeta` adds only
  the tab title (the Function already wrote description + og; Helmet appends, so a second og:title would duplicate / conflict
  under /proof/paper/*). App.tsx's Helmet emits no og / twitter.
  **Link cards for the timeline and the graveyard** (borst 2026-12-12, `app/lib/proofLinkCards.test.mjs`): `/proof/timeline` and
  `/proof/graveyard` each carry their own title, description and the dated record card (`PROOF_SUBPAGES` in routeMeta.mjs, read
  by `routeMetaFor` and `gateRoutePage`; Functions `functions/proof/timeline.js` + `graveyard.js`; the pages' `PageMeta route=…` adds
  only the tab title). They are sub-pages of /proof, so they are NOT in `ROUTE_META` or the sitemap.
  **Words that name a retired concept** (2026-12-12 sweep): a verified on-chain record link reads "On-chain record" (never
  "Anchored on Arbitrum"; anchoring is OFF), the Agent tab's REGISTERED_READ blurb points to the Proof tab (no "Strategy Shelf"), the
  Pro data-API line says "public leaderboard", the copilot's agents tool says "hash-chained ledger (not anchored on-chain)".
- **Hero-look share cards** (borst 2026-11-23): the thesis card (`og/thesis/:wallet/:id.png`) and the Arena agent card
  (`/og/arena/:wallet.png`) match the brand hero (`public/embed-mini.png`, a Grok-owned render, 1200x630): the Nexus mark (`ogMark.mjs`, 60×72 PNG from
  `public/logo-mark.png`) + "NEXUS TRADING LABS", the silk streak as SVG gradients (bone/bright at an opacity only, no
  grain), a mono headline (IBM Plex Mono since #1122; og cards are mono-only since PR #593 — the serif headline and the lab-api Data module
  import of the `public/fonts/` file are gone), numbers in mono. Green/red only on the settled WIN/LOSS and the Arena net P&L. Notes = ≤ 2 lines broken between words,
  "…" when cut (`quoteLines`); levels under $1 print 4 significant figures (`cardPrice`). Same URLs, titles and
  descriptions; X keeps an already-shared card's old picture. Board, read, record and X-Ray cards stay mono
  (`ogCards.test.mjs` pins both).
  `ogCards.test.mjs` enforces card colours.
- Share previews render from `tools/brand/previews.html`; bump the image `?v=` after a change (X caches by URL).
- Tokens in `app/config/theme.ts` (`C`), mirrored by the landing `:root`; share cards read `app/lib/brand.mjs`.
