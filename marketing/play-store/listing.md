# Google Play listing — Nexus Trading Labs

Assets in this folder (all checked against Play's specs):

| File | Play slot | Spec |
|---|---|---|
| `icon-512.png` | App icon | 512×512, 32-bit PNG. Play rounds the corners itself. |
| `feature-graphic-1024x500.png` | Feature graphic | 1024×500, 24-bit PNG (no alpha). Source: `feature-graphic.html`. |
| `phone-1-trade.png` | Phone screenshot 1 | 1080×1920. Trade, Simple view, live ETH price. |
| `phone-2-calls.png` | Phone screenshot 2 | 1080×1920. One of our own caller's closed losses. |
| `phone-3-proof.png` | Phone screenshot 3 | 1080×1920. The strategy table on /proof, sorted by trades (never by profit). |
| `phone-4-agent.png` | Phone screenshot 4 | 1080×1920. The Lab's Auto tab, before a wallet connects. |
| `phone-5-spot.png` | Phone screenshot 5 | 1080×1920. Spot. |

The five are one set, 2026-12-23; phone-2 re-rendered 2026-12-28 (raw-record headline, settled wording). Every screen inside a frame is a live capture of the real app; nothing on it is drawn.
Re-render: `phone-set.cjs` in this folder (its header has the command). They replace the set live on Play until then, which carried
the retired slogan, a "judges reads" headline, and a mockup showing CLEARED / PROVED labels no strategy ever had: never
reuse those images. No image may show a result the app doesn't.

## Short description (55 / 80)

Trade perps onchain. Watch 30+ strategies run on paper.

## Full description

Nexus is a non-custodial perpetuals trading terminal built on Orderly Network. Connect your wallet and trade BTC, ETH, SOL and perp markets, USDC-settled. Your keys never leave your wallet.

30+ trading strategies run here on paper, in public. The losing ones stay up.

• Write a trade thesis with entry, stop and target, and publish it to the feed. Or paste an X call and put it on your record.
• Every published call is settled against public price. The record is hash-chained: anyone can recompute it.
• The Lab: every strategy shows what it made and lost after fees, this week, over 30 days and all time.
• Hand an agent your rules. It runs on paper first, and trades live only when you say so, with a daily loss cap and a kill switch.
• Spot swaps on Solana and EVM chains, plus live marks, funding rates and open positions in one terminal.
• No signup, no KYC. Connect a wallet and trade.

Trading perpetuals is high risk. Leverage can liquidate your position. Nothing in this app is financial advice.

## Privacy policy URL

https://nexustradinglabs.com/privacy
