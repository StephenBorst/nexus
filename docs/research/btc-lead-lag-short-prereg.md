# btc_lead_lag_short · one-sided read

**SIGNED · registered.** Signed by borst in session on 2026-12-06 (about 00:34 MST, 07:34 UTC). Drafted 2026-12-05
(borst: "draft Move A (btc_lead_lag_short pre-registration page) as a separate PR … so I can review and sign it").
**Out-of-sample events start at 2026-12-07T00:00:00Z**, the next 00:00 UTC after the signing. The registration PR wired
it (below).
Stages and bars are as in `docs/research/read-pipeline.md`, including "Each side on its own"
(`docs/research/pipeline-if-then.md`).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why

`btc_lead_lag` (btc-lead-lag-prereg.md, registered from 2026-11-08) is the only read at the PAPER stage. Its two sides
read very differently since registration (scoreboard built 2026-12-05 00:53 UTC, the frozen R contract):

| Side | Main card | Holdout | Random entry, same side (main / holdout) | Beat its own random (main / holdout) |
|---|---|---|---|---|
| LONG | 66 events, −0.24R, 30% win | 47 events, −0.20R, 32% win | −0.39R / −0.31R | 87.5% / 78.3% |
| SHORT | 140 events, +0.61R, 62% win | 113 events, +0.54R, 59% win | +0.46R / +0.32R | 94.5% / 99.0% |

**What the numbers say, read plainly.** Most of the gap between the sides is the market, not the read. Over the same
window a random short earned +0.46R and a random long lost 0.39R on the main card (BTC fell; the scoreboard's tide since
26 Aug: random long −0.26R, random short +0.30R). Measured against its own side's random entry, each side beat it by
about the same amount on the main card: **+0.15R for the longs and +0.15R for the shorts.** On the holdout the shorts
lead (+0.21R vs +0.11R). So a short-only read is not a sharper read on the evidence so far. It is the same read with the
tide behind it.

**What this read is, and isn't.** A directional variant to test forward: the parent's event on one side, graded on new
data against its own side's random entry. It is NOT a finding that the long side is broken. The longs lost money in a
falling market, as random longs did, and beat random longs by the same margin the shorts beat random shorts. In a rising
market the same numbers could run the other way, so the parent stays two-sided and the long side stays live inside it.

**Why register it anyway, if borst signs.** Two honest reasons, and one that is not:
- It tests a claim the parent can't: that the read's SHORT side, alone, beats random shorts on new data. The parent is
  judged pooled; a weak side can hide inside a strong one.
- A paper run that takes only shorts is a different, smaller bet to judge at 30 trades, if borst would only ever trade
  that side.
- **Not a reason:** "shorts made more money." In a falling market every short does. The bars below judge it against
  random shorts, so the tide alone can't carry it to a stage, and the CLEARED badge needs its 30 paper trades to beat
  90% of 300 random entries on the same coins and side.

**These numbers were read by outcome.** So none of them counts. The read starts at zero on its first counted day and
earns every stage on new events only. The table is why it is proposed, not evidence for it.

**The multiple-testing cost, stated once.** This side was picked after looking at both sides of one read on two coin
sets: four looks. The forward count is the test.

## Shared terms

- **Grading.** The R contract every read uses: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. A one-sided read is
  judged on its own side's random result (random entries on the same coins, the same side, the same hours).
- **Universe.** Main card = `RECORDED_COINS`. Holdout = `HOLDOUT_COINS`, graded apart, never pooled; BTC rides the
  holdout line as context only, as for the parent.
- **In-sample history.** Whatever the scoreboard shows for this rule before its first counted day decides nothing.

## The rule

`btc_lead_lag`'s exact event (btc-lead-lag-prereg.md: BTC's 1h return at or above the 90th percentile of its own
30-day |1h return|, an alt that moved less than 0.75 of it in the same direction, followed toward BTC at the close of
that bar). **Only the events where BTC's move was DOWN, so the read goes SHORT.** An up impulse fires nothing. Every
threshold, window and cooldown is the parent's, unchanged.

**Body (built only after signing).** `btcLeadLagShortEvents` in `workers/nexus-lab-api/explorerReads.mjs`:
`btcLeadLagEvents` filtered to SHORT through the shared run (`sharedRun`), so it can't drift from the parent and costs
no second pass of the generator.

## Overlap

Every event of this read is one of its parent's: one bet, never stacked. At registration it joins `OVERLAP_PAIRS` as
`btc_lead_lag × btc_lead_lag_short`.

## Count-only power check · 2026-12-05

From the same scoreboard (counts, no outcome needed): the parent's SHORT side fired 140 times on the main card and 113
on the holdout in the 26 days since 2026-11-08, about 5.4 and 4.3 a day. At that pace the first bar (30 out-of-sample
events) takes about a week on each line. The pace follows the market: in a rising month BTC's down impulses are rarer,
so it would slow.

## What signing starts (each its own PR, after the signature)

1. The registration: the body above, the read in `app/lib/readPipeline.mjs` from the counted day, `OVERLAP_PAIRS`, its
   fingerprint (`app/lib/readFingerprints.mjs`), `docs/research/pipeline-stages.json` + the timeline's first event, and
   this page pinned above Results by a sha256 test.
2. Its house paper run (`app/lib/housePaper.mjs`), which needs its OWN signed judgment page (the signed house-runs pages
   name their runs and can't grow), the same rules word for word.

## What this page doesn't do

Nothing trades this read: no brain mode, preset, wallet or money change. `btc_lead_lag` keeps its registration, stage,
paper wallet, judgment page and draft live plan unchanged, and is still judged on both sides.

## Sign-off

Signed: borst, in session, Dec 6, 2026 (about 00:34 MST, wallet connected as the Treasury Safe owner). Counted start:
2026-12-07T00:00:00Z.

## Results

_None yet._
