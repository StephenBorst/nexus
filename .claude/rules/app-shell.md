---
paths:
  - "app/App.tsx"
  - "app/main.tsx"
  - "app/utils/config.tsx"
  - "app/components/{PhoneBottomNav,CustomLeftNav,NoticeList,SignalsNavButton,MessagesNavButton}.tsx"
  - "app/lib/{bottomNav,launcher,nav,notices}*.mjs"
  - "app/hooks/use{DockedNotice,BottomNavHidden,Nav,TypingFocus}.ts"
  - "app/hooks/useLabStorage.ts"
  - "app/hooks/useXMTP.ts"
  - "app/utils/xmtpUnread.ts"
  - "app/styles/portfolio.css"
  - "app/lib/{connectDrawer,dockedNotice,mercuryShell}.*"
---

# App shell: nav, dock, drawers, notices

- React + Vite + react-router-dom, TypeScript. Orderly SDK (`@orderly.network/*`), `@xmtp/browser-sdk` v7, wagmi.
- Nav + global chrome: `app/utils/config.tsx` (top-nav order by href in `NAV_HREF_ORDER`). Lab storage:
  `app/hooks/useLabStorage.ts` (KV via lab-api). XMTP: `app/hooks/useXMTP.ts` (production), unread `app/utils/xmtpUnread.ts`.
- **Phone nav shell** (borst 2026-12-22; rules `app/lib/bottomNavRules.mjs`, pins `bottomNavContract.test.mjs`, browser gate
  viewport360): wherever Orderly draws its phone header (`useScreen`, ≤ 1023.98px, `NAV_DOCK_QUERY`: phones AND tablets, never beside the desktop header) a floating capsule dock (12px sides, ≤ 480px centred, 10px + inset off the bottom, `--nx-glass*` = 0.90 obsidian + 12px
  blur + a lit rim), five equal tabs with every label shown; solid under reduce-transparency / no blur support. Anything fixed at
  the bottom reads `--nx-nav-offset`; page padding is the scaffold root's alone (`--nx-nav-reserve`). The header's glass sits on
  `::before`, NEVER on the header: backdrop-filter there re-anchors the bell's fixed panel. Language lives in the drawer. The dock and the
  ◆ orb hide while a box has focus and return `TAP_DONE_MS` 300 after it loses it, or they take the tap that caused the blur
  (`useTypingFocus`; viewport360 does the real tap). The bell
  shows a dot: bone = yours, graphite = signals (`bellTone`); counts stay in its panel and its aria-label. The network badge is a
  32px circle, 44px to tap (`.nx-nav-chain`). The dock's Menu tab is the only way into the drawer (no header hamburger). The ◆ orb is hidden
  on a tablet's Trade page as on a phone's. Trade's "← Markets" row is off under 768px in CSS.
- **Orderly's announcements card** (borst 2026-12-31, tested `dockedNotice.test.mjs`): **Trade draws none** (borst 2027-01-01, `nx-perp-route`): it covered the order form. The same rows are the bell's **Notices** tab
  (`app/lib/notices.mjs` + `NoticeList.tsx`, tested `notices.test.mjs`; the scaffold's own list, newest 5, seen per device). On every page that shows the card (`useDockedNotice`: Portfolio, Spot, Markets, Rewards, Points, Messages, Leaderboard, Vaults, Intel, Ops) it is one slim row in the page under
  the header, folded once by its own arrow, covering nothing; the Lab and the proof pages still hide it. Portfolio's skin = `portfolio.css`, loaded and scoped by its
  layout (`html.nx-ptf`), pop-ups included; its digits are Plex Mono by `unicode-range`. An SDK bump that renames a class fails the test.
- **Connect Wallet drawer** (2026-12-26, `connectDrawer.test.mjs`): wallets first, then a hairline, then email / Google / X, and "Connecting moves no funds." under the
  title until a wallet is connected. Its pictures are ours (`public/connect/`), never Orderly's server. All three live in the wallet-connector yarn patch; an SDK bump
  must re-make them. Orderly has no logo for coinbase / magic / exodus / frame / rabby (no connector of ours asks).
- **The two shell drawers** (`mercuryShell.test.mjs`): Menu = fixed head, scrolling links, pinned foot (`.nx-menu-*`). Connect Wallet is Orderly's own
  component, painted by CSS alone, named by its side + width classes; an SDK bump that renames a seam fails the test.
