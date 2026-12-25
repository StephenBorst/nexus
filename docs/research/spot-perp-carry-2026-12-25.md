# Spot-perp carry: does it beat lending the USDC?

Read-only study, 2026-12-25. Hold the coin, short the same amount of its Orderly perp, collect the funding. No money moved, nothing was built, and nothing
here arms anything. Replay: `tools/backtest/spotCarry.mjs`.

## Answer

$10,000, after all costs, against **4.3% a year** for lending the USDC:

| | Net, full year | 90-day holds that beat 4.3% | Result |
|---|---|---|---|
| ETH as collateral, managed | 10.1% | 82% | Clears the bar. The managing didn't earn it (below) |
| ETH as collateral, left alone | 6.7% | 81% | Misses |
| Gold, 40% cash buffer | 9.5% | 41% | Rejected: one good quarter carried the year |
| NVDA, 60% cash buffer | 6.1% | 100% | Rejected: steady but thin |
| BTC as collateral (WBTC) | 2.4% | 4% | Rejected |

**The hurdle:** DeFiLlama puts Aave V3 Arbitrum native USDC (`aArbUSDCn`) at **4.28%, 30-day APY** (read by borst, 2026-12-25; that site can't be reached from
the session that ran the study). The 4.3% bar stands.

**The bar, set before the replay ran:** at least 3 points over the hurdle on the full record, ahead of the hurdle in at least 75% of rolling 90-day holds, and
no liquidation. It was set after a first look at 90 days of funding, so it isn't fully blind.

**Decision (borst, 2026-12-25):** BTC, gold and NVDA are rejected. The ETH paper book is on hold.

## Data

- Orderly's public funding: 360 days (2025-12-30 to 2026-12-25), 326 for NVDA. Prices: hourly bars for the last ~167 days, daily bars before.
- A falling year: ETH −47%, BTC −43%, NVDA −25%, gold −16%. One year is one sample.
- Funding before costs, a year: gold 14.2%, NVDA 11.5%, ETH 9.8%, BTC 4.6%. BTC's 9.2% over the last 90 days was its best stretch.

## Costs

| | Coin round trip | Perp | Other |
|---|---|---|---|
| ETH (Arbitrum) | 0.61%, quoted | 2.5 bps taker + half spread, each side | gas ~$0.10 a step |
| WBTC (Ethereum) | 1.03%, quoted | same | ~$5 a step, Orderly's own withdrawal fee |
| Gold (XAUT, Ethereum) | 0.69%, quoted. Nothing offered at $50,000 | same | ~$5 a step |
| NVDA token | 0.60%, **assumed** | same | gas ~$0.10 a step |

Quotes: 1Click, 2026-12-25, both directions, $1,000 to $50,000. A good direct pool may be cheaper.

## Track 1: the coin is the collateral (ETH, BTC)

From [Orderly's rules](https://orderly.network/docs/introduction/trade-on-orderly/multi-collateral) and `GET /v1/public/token`:

- ETH and WBTC count at 80% of their value, less on size. WBTC is accepted **on Ethereum only**, not on Arbitrum.
- Orderly converts collateral by force, for a 3.5% fee, at 95% loan-to-value **or** at −$11,000 USDC.
- Any account can settle a losing short into your USDC balance at any time, so the replay charges every loss to it at once.
- With the short equal to the coin, 95% needs the price to go up about fourfold. The −$11,000 comes first, and it is in dollars, so **it caps the size**:

| ETH position | Rally that reaches −$11,000 | 90-day holds that hit it, left alone |
|---|---|---|
| $10,000 | about +110% | 0 of 270 |
| $25,000 | about +44% | 67 of 270 |
| $50,000 | about +22% | 112 of 270 |
| $100,000 | about +11% | 179 of 270 |

## The ETH rule, exactly

Looked at once every funding payment (8 hours), after settling the short's profit or loss into USDC:

1. **USDC under −$7,000:** sell enough ETH to bring USDC back to 0, and buy back the same amount of the short.
2. **USDC over 15% of the ETH's value (and over $102):** spend all of it on ETH, and add the same amount to the short.
3. Otherwise do nothing. The two sides always stay equal.

At $10,000 over the year it made **9 changes** (8 buys, 1 sell) and traded **$20,287 of ETH, about 2 times the account**, with the short moved by the same amount
each time. Opening and closing are extra.

| Date | Move | ETH, $ | ETH price |
|---|---|---|---|
| Jan 31 | buy | 1,517 | 2,533 |
| Feb 4 | buy | 1,323 | 2,201 |
| Feb 6 | buy | 1,725 | 1,823 |
| Jun 6 | buy | 1,598 | 1,583 |
| Sep 21 | sell | 7,203 | 2,757 |
| Oct 15 | buy | 1,564 | 2,378 |
| Nov 10 | buy | 1,713 | 2,021 |
| Nov 20 | buy | 1,461 | 1,755 |
| Dec 5 | buy | 2,183 | 1,412 |

### Were its thresholds picked on this data?

**They were not tuned, but they were not tested on fresh data either.** Both numbers were set by hand before the first run and never changed: −$7,000 to stay clear
of −$11,000, and 15% as a round number. The result is measured on the same 360 days, by someone who had already seen the last 90 days of funding. There is no
holdout, so treat 10.1% as in-sample.

Tried afterwards, 24 other settings (buy back at 5% to 50%, sell at −$3,000 to −$9,000) made 8.9% to 11.6%. The exact numbers matter little.

### Did managing it earn the extra 3.4 points?

**No.** It held a bigger position, and the year suited that.

- Average position: 1.17 times the account managed, 0.73 times left alone. Falling prices shrink the untouched one.
- Funding per dollar held: **9.9% managed, 10.0% left alone.** The same rent on more dollars.
- It did better in only **109 of 270** rolling 90-day holds, and the middle gain was **0.0%**.
- First half of the year: 7.4% managed, 5.3% left alone. Second half: 11.0% managed, **14.1%** left alone.

So the fair reading of ETH is **roughly 7% to 10% a year in this window**, and which end depends on the path of the price. If it is ever tested forward, both
versions have to run side by side.

### What else could end it

- **The rent is mostly a setting.** About 82% of ETH's funding came from payments within 20% of Orderly's built-in 0.01% rate. Orderly can change it.
- Four back-to-back 90-day holds made 4.5%, 6.7%, 13.5% and 5.6%.
- Orderly's docs name no interest on a negative USDC balance, so none is charged here. If there is one, managed ETH pays the most.
- The coin gives up staking yield, and it sits with the exchange.

## Track 2: the coin is held elsewhere (gold, NVDA)

The short needs its own idle USDC on Orderly. A 40% buffer means only 71% of the money earns, a 60% buffer 63%. The replay tops it up by selling a little of
the coin: daily for gold, and only on weekdays at 16:00 UTC for NVDA.

| Buffer | Gold, year | Gold, holds over 4.3% | NVDA, year | NVDA, holds over 4.3% | Jump it survives at its thinnest |
|---|---|---|---|---|---|
| 25% | 10.3% | 52% | 8.1% (liquidated in 15 holds) | 94% | +12% |
| 40% | 9.5% | 41% | 7.3% | 100% | +21% |
| 60% | 8.1% | 37% | 6.1% | 100% | +33% |

- **Gold** earned about 24% a year in its first 90 days, then 8.6%, 8.6% and 15.2%. The perp and the token also drift apart: 0.17% over 90 days in the middle case, 0.6% in the worst twentieth.
- **NVDA at a 40% buffer does reach the return bar, by a hair (7.32% against 7.3%).** It is rejected anyway. NVDA rose 33% inside four days in this data, more than
  that buffer survives at its thinnest. The buffer that does survive earns 6.1%. Its swap cost is a guess, and no token price history was available, so its drift is unmeasured.
- Tokenized equities are also closed to US users (borst, 2026-12-25), which rules NVDA out whatever it earns.

## Not covered

Taxes, a token losing its peg, an exchange or contract failure, and funding in a rising market.
