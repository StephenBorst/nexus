# Solana dApp Store listing — Nexus Trading Labs

Same app as Google Play (the live site in a Trusted Web Activity), listed on Solana Mobile's dApp Store
(Seeker / Saga). Runbook: `docs/android-app.md` step 6.

Assets in this folder:

| File | Slot | Spec |
|---|---|---|
| `icon-512.png` | App icon | 512×512 PNG. |
| `banner-1200x600.png` | Banner | 1200×600 PNG. Source: `graphic.html?w=1200&h=600`. |
| `feature-graphic-1200x1200.png` | Feature graphic (optional, for featured placement) | 1200×1200 PNG. Source: `graphic.html?w=1200&h=1200`. |
| `../play-store/phone-1-trade.png` … `phone-5-spot.png` | Screenshots 1–5 | 1080×1920. The Play set: one copy, kept in `marketing/play-store/`. |

The store asks for at least 4 screenshots, each at least 1080px on both sides, same orientation. The five are the Play set
(2026-12-23, live captures of the real app; `../play-store/phone-set.cjs` renders them). `graphic.html` loads Manrope from
`public/fonts` and IBM Plex Mono from `node_modules/@fontsource`, so render it from a checkout with
dependencies installed.

## Short description

Trade perps onchain. Watch 30+ strategies run on paper.

## Full description

Nexus is a non-custodial perpetuals trading terminal built on Orderly Network. Connect a Solana or EVM
wallet and trade BTC, ETH, SOL and 140+ markets. Your keys never leave your wallet.

30+ trading strategies run here on paper, in public. The losing ones stay up.

• Write a trade thesis with entry, stop and target, and publish it to the feed.
• Every published call is settled against public price. The record is hash-chained: anyone can recompute it.
• Hand an agent your rules. It runs on paper first, and trades live only when you say so.
• Spot: Solana tokens route through Jupiter. Move USDC to Solana from Arbitrum, Base or Ethereum in one transfer.
• Live marks, funding rates and open positions in one terminal.
• No signup. Connect a wallet and trade.

Trading perpetuals is high risk. Leverage can liquidate your position. Nothing in this app is financial advice.

## Links

- Website: https://nexustradinglabs.com
- App: https://trade.nexustradinglabs.com
- Privacy policy: https://nexustradinglabs.com/privacy
- Support: nexustradinglabs@proton.me
