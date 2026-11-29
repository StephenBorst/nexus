// ── "The market at the post" — one band, shared by the grader and every page that explains it ──
// When a call is first published the server reads Orderly's mark for that market and locks it on
// the call (`publishMark`, workers/nexus-lab-api/publishMark.mjs). The grader (logic.mjs gradeCall)
// fills a call at the post only if its entry sits within ENTRY_AT_MARK_PCT of that mark; any other
// entry is a resting order that counts once price trades it. The call page prints the same rule,
// so a reader can check the grade without trusting us. Tested in entryAtMark.test.mjs.

/** How far (%) an entry may sit from the mark read at publish and still count as the market. */
export const ENTRY_AT_MARK_PCT = 0.3;

/** True when `entry` is within the band around `mark`. */
export const atMark = (entry, mark) => Math.abs(entry - mark) / mark <= ENTRY_AT_MARK_PCT / 100;

const fmtPx = (n) => (n >= 1 ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Number(n.toPrecision(4)).toString());

/**
 * What the call page says about a call's locked price, or null when the call has none (published
 * before 2026-10-11, or the read failed): those are graded by the posting hour's range instead.
 * @param {{ entryPrice?: number, publishMark?: { px?: number } }} t
 * @returns {{ markText: string, line: string, atMarket: boolean, offPct: number } | null}
 */
export function publishMarkLine(t) {
  const mark = Number(t?.publishMark?.px), entry = Number(t?.entryPrice);
  if (!(mark > 0) || !Number.isFinite(mark) || !(entry > 0)) return null;
  const offPct = Math.round(((entry - mark) / mark) * 10000) / 100;
  const at = atMark(entry, mark);
  const line = at
    ? `Entry within ${ENTRY_AT_MARK_PCT}% of it: filled when posted.`
    : `Entry ${Math.abs(offPct)}% ${offPct < 0 ? "below" : "above"} it: counts once price trades there.`;
  return { markText: `$${fmtPx(mark)}`, line, atMarket: at, offPct };
}

// ── Before Post (borst 2026-11-29: "graded-call contract made visible") ─────────────────────────────────────────────
// The Thesis Engine shows the same band live, from Orderly's mark (the source publishMark reads), and the Post button
// says what will happen: inside the band the entry should fill at the post, outside it the call rests at its entry.
// Both are graded; the words never say otherwise. The server decides with its own mark at the moment of the post.
export const SERVER_MARK_LINE = "Server decides the fill using its own mark at the moment you post.";

/** The band around a mark: entries in [lo, hi] count as filled at the post. null without a usable mark. */
export function postBand(mark) {
  const m = Number(mark);
  if (!(m > 0) || !Number.isFinite(m)) return null;
  return { lo: m * (1 - ENTRY_AT_MARK_PCT / 100), hi: m * (1 + ENTRY_AT_MARK_PCT / 100) };
}

/** "Fills at the post if entry is $0.3091–$0.3109". null without a usable mark. */
export function postBandLine(mark) {
  const b = postBand(mark);
  return b ? `Fills at the post if entry is $${fmtPx(b.lo)}–$${fmtPx(b.hi)}` : null;
}

/** The Post button: "Post call · fills now" / "Post call · rests at $X"; null = no mark or entry (keep the plain label). */
export function postButtonLabel(entry, mark) {
  const e = Number(entry), m = Number(mark);
  if (!(e > 0) || !(m > 0) || !Number.isFinite(e) || !Number.isFinite(m)) return null;
  return atMark(e, m) ? "Post call · fills now" : `Post call · rests at $${fmtPx(e)}`;
}
