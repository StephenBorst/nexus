// The Briefing's lead read, as the hero signal bar needs it (PR 3, borst 2026-12-20). Pure, display only: it re-cuts text the
// briefing builders already produce (app/pages/lab/briefing.ts) and never changes what they say or rank.

const HEADLINE = /^([A-Z0-9]{2,12}) · (FADE (?:LONG|SHORT)|WATCH)(?: · ([+\-−]?\d+)%\/yr)?$/;

/**
 * Split a briefing headline like "DOGE · FADE SHORT · +11%/yr" into the parts the hero lays out on their own: the symbol,
 * the play, and the annualised funding number. Null for any title that is not exactly that shape (a plain sentence stays a
 * sentence); the rate is null when the headline carries none (an unread rate is never shown as 0%).
 * @param {string | null | undefined} title
 * @returns {{ symbol: string, action: string, actionable: boolean, value: string | null, unit: string | null } | null}
 */
export function splitHeadline(title) {
  const m = HEADLINE.exec(String(title ?? "").trim());
  if (!m) return null;
  const [, symbol, action, n] = m;
  return { symbol, action, actionable: action !== "WATCH", value: n == null ? null : `${n}%`, unit: n == null ? null : "/yr" };
}

const GRADE_SENTENCE = /^The plain funding fade measures\b/;

/**
 * The hero's subtitle: the item's detail without the sentence that states the plain funding fade's live grade. The Board's
 * "How this works" panel carries that sentence once; every other sentence (the rule is not graded yet, which callers lean,
 * your own record) stays. Falls back to the full detail if stripping would leave nothing.
 * @param {string | null | undefined} detail
 * @returns {string}
 */
export function heroSubtitle(detail) {
  const full = String(detail ?? "").trim();
  if (!full) return "";
  const kept = full.split(/(?<=[.!?])\s+/).filter((s) => !GRADE_SENTENCE.test(s));
  return kept.length ? kept.join(" ") : full;
}

/**
 * The one link two tiles can share. Returns it only when every tile has an action and they all point at the same label and
 * tab; otherwise null, and each tile keeps its own link.
 * @param {{ action?: { label: string, tab?: string } }[] | null | undefined} items
 * @returns {{ label: string, tab: string } | null}
 */
export function sharedAction(items) {
  const list = Array.isArray(items) ? items : [];
  const acts = list.map((i) => i?.action).filter((a) => a && a.tab);
  if (acts.length < 2 || acts.length !== list.length) return null;
  const first = acts[0];
  return acts.every((a) => a.tab === first.tab && a.label === first.label) ? { label: first.label, tab: String(first.tab) } : null;
}
