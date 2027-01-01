---
paths:
  - "public/.well-known/**"
  - "tools/manifest/**"
  - "tools/android/**"
  - "docs/android-app.md"
  - "app/pages/messages/**"
  - "app/hooks/useXMTP.ts"
  - "app/lib/xmtp*.mjs"
  - "app/utils/xmtpUnread.ts"
---

# Android app and XMTP messages

- **Android** = the live site in a Trusted Web Activity, `com.nexustradinglabs.nexus`, live on Google Play. Runbook
  `docs/android-app.md`. `public/.well-known/assetlinks.json` (3 fingerprints: Play signing, upload, dApp Store, on BOTH packages:
  Play `com.nexustradinglabs.nexus` + dApp Store `com.nexustradinglabs.trade.twa`) —
  regenerate only via `tools/android/assetlinks.mjs`. Solana dApp Store listing in `marketing/solana-dapp-store/`.
- **Manifest:** edit `tools/manifest/manifest.mjs`, never `public/manifest.json` (regenerated on every deploy).
- **XMTP device limit:** every browser/app that turned on messaging is an XMTP installation, capped per wallet. At the
  cap `Client.create` throws "…already registered N/M installations…"; `useXMTP` catches it (`app/lib/xmtpLimit.mjs`) and
  the Messages page offers REMOVE OLD DEVICES: one signature, `Client.revokeInstallations` without a client, keeps the 3
  newest, then enables here.
- **Messages read chat only** (2026-11-15, rules `app/lib/xmtpMessages.mjs`, tested): the hook lists application
  messages (`kind` Application), threads by last activity, previews = the NEWEST message (`lastMessage`, descending);
  the page renders text / a reply's text / the sender's fallback and skips the rest (no "[unsupported content]"). A
  `?dm=` link goes through `dmTarget` + `canMessage` (bad address / your own / not on XMTP = a line or the invite,
  never silent); `re=` via `draftFromLink`. The nav badge = one `syncAll` + each thread's newest inbound message.
