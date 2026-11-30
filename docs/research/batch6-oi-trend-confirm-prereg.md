# `oi_trend_confirm` · pre-registration

**DRAFT · not registered · unsigned.** Batch 6 (borst 2026-11-30: "draft 4–6 new reads, each with its own
pre-registration page, for me to sign or kill"). Index: `docs/research/explorer-drafts-6.md`.

**My recommendation:** **sign.** 106 events in 60 days at the drafted setting, a cheap generator (23 ms a pass), and a mechanism no registered read tests (rising OI *with* a strong move).

If signed: out-of-sample events start at the next 00:00 UTC after the signature is recorded under Results. Everything
above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

Two registered reads look at open interest during a move. `oi_div_reversal` fades a big move made on **falling** OI
(positions closing, so the move has no fuel). `oi_coil_break` follows OI building into a **flat** tape. Nobody tests the
plain case in between: a strong move that new positions are piling into, while funding says the crowd isn't paying up
for it yet. The claim: fresh money that isn't crowded keeps pushing.

Every threshold is relative to the coin's own month: the move is ranked against the coin's own 24h moves and funding
against its own funding. The only fixed number is the 3% OI rise, the same threshold `oi_div_reversal` already uses for
the fall.

## Shared terms

- **Code.** The rule is `oiTrendConfirmEvents` in `workers/nexus-lab-api/explorerDrafts6.mjs`. It is a draft: the scoreboard does not
  import it, nothing trades it, and `explorerDrafts6.test.mjs` fails if either changes. The only thing that runs it is the
  count-only power check (`node tools/explorers/powerCheck.mjs <dir> 60 --batch=6`). On signing, the body moves
  **unchanged** into `explorerReads.mjs` and onto the scoreboard; a changed rule after that is a new name.
- **Grading.** Entries graded on the frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the
  as-traded graded-exit line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after signing. The scoreboard will grade the recorded
  history the moment it goes live; that is in-sample and decides nothing. No return, hit rate or R of this rule was
  computed for this page: the counts below are counts.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card. SUI's main-card events are left out of the out-of-sample grade, as for every read.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`): Lead = 30 out-of-sample
  events, mean R > 0, halves agree; Edge = beats 95% of random entries on its side (each side with ≥ 20 events beats
  ≥ 50% of its own random replays), holdout 30 events at 80%; Tradeable = graded exit nets > 0 over 30 trades; Paper =
  a paper run; CLEARED = 30 paper trades net positive after fees that also beat 90% of 300 random entries. The
  100-event check is a label, never a retirement. Nothing here loosens any of them.
- **Brain + house run.** A signed read joins `REGISTERED_READ` (paper only) and gets a keyless house paper run in the same
  PR, as every registered read does. No preset, live mode or wallet.

## The rule

Decided at an `oi:hist` row (hour h) that has a row exactly 24 hours earlier:
- **Strong move.** The 24h price change ranks at or above the **80th percentile** of the coin's |24h change| over the
  prior 30 days (mid-rank, at least 360 hourly samples).
- **Fresh money.** Open interest rose **≥ 3%** over the same 24 hours.
- **Not crowded.** For a move up, funding at h ranks at or below the **70th percentile** of the coin's own prior 30 days
  of funding; for a move down, at or above the **30th** (at least 360 samples).
- **The trade.** Follow the move: up → LONG, down → SHORT. Stamped at the row's time. Cooldown 24h per coin.

## Count-only power check · 2026-11-30

Public series read 2026-11-30 (`/agent/oi-history`, `/agent/candle-history`), last 60 days, 11 main-card coins
(BTC ETH SOL XRP DOGE BNB ARB AVAX LINK HYPE WLD) and the 8 holdout coins. The bar, as in every batch: about **100 events
in 60 days** on the main card. Counts only.

| Setting | Main (60d) | Longs | Holdout (recorded) |
|---|---|---|---|
| **move ≥ p80 · OI +3% · 24h cooldown** (drafted) | **106** | 35 | 44 |
| OI +5% | 95 | 31 | 38 |
| move ≥ p90 | 58 | 18 | 31 |
| 12h cooldown | 136 | 43 | 56 |

- Per coin at the drafted setting: BTC 15 · ETH 13 · SOL 12 · XRP 10 · DOGE 6 · BNB 5 · ARB 5 · AVAX 8 · LINK 9 ·
  HYPE 19 · WLD 4. All 106 land on a gradeable hour.
- Last 90 days: 134 (48 longs). Short-heavy because the last two months fell; the side split is judged each side on
  its own, as the bars say.

## Overlap

Same coin and side within 24h of a registered read's event (60 days, main card): `oi_coil_break` 45 of 106,
`oi_div_reversal` 9 of 106, never the same hour as either. `bb_rsi_momentum` 69 of 106, but that read fires about 4 times
a day, so most of that is its base rate. **Add `oi_trend_confirm × oi_coil_break` to `OVERLAP_PAIRS`** in the
registration PR: a coil that breaks often becomes a strong move on rising OI, so the two are partly one bet.

## Cost

About **23 ms** a generator pass on all 19 coins (local node). One sliding 30-day window per series, O(n · window), per
the scoreboard's CPU rule. Brain: one more read in `REGISTERED_READ`.

## Sign-off

(Unsigned. borst signs here, or kills it.)

## Results

(Append below. Never edit above this line.)
