# Read pre-registration template

**Ready for sign-off by borst (2026-12-18). Not signed yet.** Once signed, every NEW read pre-registration
(`docs/research/<name>-prereg.md`) is drafted from this page, and `app/lib/preregTemplate.test.mjs` fails on a new page
without the "Expected after fees, each side" section. Pages that existed before this template are left exactly as signed
(`LEGACY_PREREG_PAGES` in that test); nothing here re-opens a signed page, a rule, a bar or a stage.

**Why the new section** (`docs/research/fails-cross-read-2026-12-18.md`, the four FAILs read together): the pages so far
said what a read should BEAT (random entries on the same side) but never what each side should EARN after costs. Three of
the four judged runs had longs that beat ≥ 96% of random longs on the record and still lost money after fees on paper, in
a tape where random longs lost too. Beating random says a side lost less than chance. The paper verdict asks whether it
made money. A page now states both up front, so a side that does one and not the other is read for what it is.

How to use it: copy everything below the line into `docs/research/<name>-prereg.md`, replace each `<…>`, delete the
guidance lines in *italics*, and keep the headings in this order. Counts only before signing: no return, hit rate or R of
the rule is computed on any data until it is registered.

---

# `<read_name>` · pre-registration

**DRAFT · unsigned.** *Once signed: "**SIGNED.** Signed by borst in session on <date> ("<his words>"). **Out-of-sample
events start at <next 00:00 UTC after the registration PR merges>**."*

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

*The question it asks, in plain words, and why it isn't another read with a new name (the side mix, the market it was
drafted in). Name the drafts counted beside it and what happened to them.*

## Shared terms

- **Code.** *The generator, its file, and that it moves unchanged from the draft file on registration.*
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit
  line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges.
- **Holdout.** Graded separately on the holdout coins from registration, never pooled into the main card.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random
  entries. Nothing here loosens any of them.
- **Brain + house run.** *Paper only via `REGISTERED_READ`; the house run needs its own signed judgment page.*

## The rule

*Every number written before any count, and not changed after it. Sides: LONG when …, SHORT when … (or "one-sided:
<side> only"). Stamp time, cooldown, inputs and their series.*

## The contract

*Which contract trades it (the frozen outright contract unless a separate signed page says otherwise) and what that
means for each side in a falling and a rising tape.*

## Overlap

*Same coin + side within 24h of each registered read's event vs the same with events shifted 3 days (chance). The
`OVERLAP_PAIRS` lines the registration PR adds.*

## Count-only power check · <date>

*Events in 60 days on the main card (bar: about 100), longs %, each 30-day half, per coin, holdout. Counts only.*

## Expected after fees, each side

*Required. Fill in BOTH lines; a one-sided read writes "not traded" on the other. These are stated expectations from the
rule's mechanics, written before any return is computed. They license nothing, change no bar and are never a gate: the
frozen bars and the signed paper-judgment rules judge the read exactly as before. They exist so a side that beats random
and still loses after costs is read as that, not as support.*

The cost every trade pays: 2.5 bps taker on entry + 2.5 bps on exit (5 bps round trip), plus the funding paid while held
(collected funding counts against the cost), the same net the paper verdict uses (`net = move − fees − funding`).

- **Long:** expected to earn <sign and rough size in bps per trade after fees and funding, e.g. "more than +10 bps"> because
  <the mechanism>. Funding at entry, by construction: <pays / collects / either>. In a falling tape: <what it should still
  do>.
- **Short:** expected to earn <…> because <…>. Funding at entry, by construction: <…>. In a rising tape: <…>.
- **Cost hurdle (count-only):** median stop distance on the counted events = <N> bps, so 5 bps of fees = <5 ÷ N> R a
  trade, and on the 1.5R contract a side needs a win rate above <(1 + fees in R) ÷ 2.5> to clear fees before funding
  (time exits ignored). *Stop distances come from the price tape at each event (1.2× H4 ATR-14), not from any outcome.*
- **If a side beats random but ends ≤ 0 after fees:** it is said as "beat random entries, lost money after costs" and
  is not read as support for the side.

## Cost

*Scoreboard CPU: the generator per pass, the whole board before / after (`tools/perf/scoreboardCpu.mjs`).*

## What the registration PR must also do

*Fingerprint, `pipeline-stages.json`, the timeline's first event, brain wiring + parity, the house run (its own signed
judgment page), the `OVERLAP_PAIRS` lines.*

## Sign-off

*borst's words, in session, with the date.*

## Results

(Append below. Never edit above this line.)
