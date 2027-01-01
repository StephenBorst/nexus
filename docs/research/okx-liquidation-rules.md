# Rules for testing OKX's whole liquidation record

Asked for by borst on 2027-01-01, before anyone has looked at a result. They bind every future strategy test on the series #1199
records (`okxliq:{COIN}:{quarter}`, `workers/nexus-lab-api/okxLiq.mjs`). Today that series is recorded and nothing trades on it.

A test must:

1. **Keep the majors apart from the alts.** BTC, ETH and SOL are one test, the other coins another. They are never pooled into one
   result.
2. **Wait for a reclaim, and carry a stop.** Price has to take a level back before the entry. Buying a drop just because it is big and
   full of liquidations is not a test we run.
3. **Beat the same price drop without the liquidations.** The control is the same rule on the same size of price move, with the
   liquidation condition left out. The liquidation version has to do better in the first half of the time and again in the second.
   If it only matches the control, the liquidations added nothing and the idea is dropped.

Put all three in the plan before the first result is read. A strategy that passes still needs its own rules page and starts at zero
trades.

Good to know before starting:

- The series begins on 2027-01-01 and can't be filled in backwards: OKX keeps 24 hours.
- An hour's total is known only once that hour has closed.
- `liq:hist`, which `liquidation_flush_absorb` trades on, is a different and partial record (the newest 100 orders once an hour). The
  two are never mixed in one test.
