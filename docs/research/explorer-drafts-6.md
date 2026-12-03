# Explorer reads, batch 6 · settled

**Status (2026-11-30, borst: "Register the two signed reads"):**
- **`oi_trend_confirm`: registered**, counting from 2026-12-01T00:00Z (`batch6-oi-trend-confirm-prereg.md`).
- **`or_squeeze_break`: registered**, counting from 2026-12-01T00:00Z (`batch6-or-squeeze-break-prereg.md`).
- **`eth_lead_lag`, `alt_solo_spike_fade`, `volume_climax_fade`, `funding_flip`: killed.** Their pages stay as the record.

The text below is the batch as it was brought for the decision.

borst 2026-11-30: "Measure the Worker CPU headroom first. Then draft 4–6 new reads, each with its own pre-registration
page, for me to sign or kill. Holdout coins stay held out. New coverage only through new registrations. Bring the
headroom number and the candidates. I decide."

Nothing here is registered. Each read has its own page, unsigned. Code: `workers/nexus-lab-api/explorerDrafts6.mjs`
(off the scoreboard, tested by `explorerDrafts6.test.mjs`). To count: `node tools/explorers/powerCheck.mjs <dir> 60 --batch=6`.

## 1 · CPU headroom (measured 2026-11-30)

- **The scoreboard's cold build:** about **3.4 s** of CPU on the public series (19 coins, local node, three runs: 4.0 /
  3.4 / 3.4 s). Main card ~2.6 s, holdout ~0.5 s, stress + trend studies ~0.2 s. It does not grow with time: the series
  are capped (6,600 OI rows and 2,200 hourly candles a coin), the same build on the 2026-11-21 series also took ~3.4 s.
  The public series leave out CVD, liquidations, smart money and spot CVD, so the live build is a little heavier.
- **The limit:** 30 s of CPU per invocation (the Workers Paid default; no `limits` in lab-api's wrangler.toml). Raising
  it is a billing change: off the table.
- **Live, estimated:** the one live anchor is 2026-11-21, when a cold build hit the limit (error 1102) while the same
  build took 8.3 s locally, so live ≈ 3–3.6× local. That puts today's live build at about **10–12 s**: **roughly 18 s,
  about 60%, of headroom.** The exact number is the line `[scoreboard] rebuilt in N ms` in nexus-lab-api's logs
  (Cloudflare → Workers → nexus-lab-api → Logs). Cloud sessions can't read it.
- **What a read costs:** its generator (5–107 ms a pass across 19 coins for these drafts) plus its grading (batch 5's two
  reads added 57 ms together). A read like the two I recommend adds roughly **0.1 s locally, about 0.3–0.4 s live.** The
  brain runs every registered read on each 5-minute tick for the house paper runs (0.35–0.5 s for 16 reads on Nov 19);
  two more add about 40 ms.
- **So CPU is not the limit.** At this cost there is room for dozens more reads. The real limit is the fluke odds: every
  extra read is another chance for one to clear a bar by luck. The guards stay: out-of-sample only, holdout apart, each
  side against its own random entries, nothing re-tuned.

## 2 · The candidates

All six are on data we record (`oi:hist`, `candle:hist`), none is a mirror of a registered read, and none was dropped
before. Every threshold is relative to the coin's own history. Counts only: no return, hit rate or R of any of them was
computed. The bar is about 100 main-card events in 60 days.

| Read | What it says | Main, 60d | Holdout | Generator | My call |
|---|---|---|---|---|---|
| `oi_trend_confirm` | strong 24h move, OI +3%, funding not crowded → follow | **106** | 44 | 23 ms | **sign** |
| `or_squeeze_break` | tight UTC opening range breaks later that day → follow | **170** | 142 | 13 ms | **sign** |
| `eth_lead_lag` | ETH impulse on a non-BTC hour, lagging alt → follow ETH | 96 | 74 | 77 ms | your call, I lean kill |
| `alt_solo_spike_fade` | alt's p99 hour while BTC is quiet → fade | 4 | 5 | 107 ms | kill |
| `volume_climax_fade` | big run, new extreme on 3× volume, rejected → fade | 19 | 8 | 20 ms | kill |
| `funding_flip` | first funding sign flip after 72h on one side → against the new payers | 21 | 22 | 5 ms | kill |

Pages:
- `docs/research/batch6-oi-trend-confirm-prereg.md`
- `docs/research/batch6-or-squeeze-break-prereg.md`
- `docs/research/batch6-eth-lead-lag-prereg.md`
- `docs/research/batch6-alt-solo-spike-fade-prereg.md`
- `docs/research/batch6-volume-climax-fade-prereg.md`
- `docs/research/batch6-funding-flip-prereg.md`

Each page also lists other settings, counted, in case you want a different one. A setting picked from a count table is
fine: counts are allowed before registering, outcomes are not.

**Overlap.** `oi_trend_confirm` and `or_squeeze_break` each go in `OVERLAP_PAIRS` beside `oi_coil_break` (45 of 106 and
40 of 170 events within a day of it, same coin and side). `eth_lead_lag` sits within a day of `btc_lead_lag` on half its
events: that's the main reason I lean kill.

## 3 · What signing does

One registration PR per signed read, as every batch: the body moves unchanged into `explorerReads.mjs` and onto the
scoreboard, `registeredAt` = the next 00:00 UTC, an entry in `pipeline-stages.json`, its overlap pair, its keyless house
paper run (paper only) and a timed rebuild (`[scoreboard] rebuilt in N ms`). No preset, mode, live path or wallet.
A killed read is deleted from the drafts file; its page stays as the record, with "killed" under Results.
