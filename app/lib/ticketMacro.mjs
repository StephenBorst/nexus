// The Bracket Ticket's macro countdown (borst 2026-12-11, proposal #5). One factual line, only while a scheduled
// HIGH-impact US release is 30 minutes away or less: "US CPI in 18m · scheduled high-impact release". Nothing otherwise
// (no placeholder, no height). It reads the regime snapshot's `nextMacro` (GET /intel/regime, the same release the Lab's
// "Macro ACTIVE" label names; calendar source + impact filter live in lab-api regime.mjs highImpactMacro), so the ticket
// and the status bar can't disagree about which release is next.
// A scheduled fact and nothing else: no direction, no volatility forecast, no advice, no liquidation, no flow.
import { releaseName } from "./macroPrints.mjs";

export const TICKET_MACRO_WINDOW_MIN = 30;
const MIN = 60_000;

/**
 * The next release when it is still ahead and within the window, else null (unread, none, already out, further off).
 * @param {any} regime GET /intel/regime as the Lab reads it (undefined / null = unread)
 * @param {number} now ms
 * @returns {{ name: string, at: number, ms: number } | null}
 */
export function macroSoon(regime, now) {
  const next = regime && typeof regime === "object" ? regime.nextMacro : null;
  const at = Number(next?.at);
  if (!next || !Number.isFinite(at) || !Number.isFinite(now)) return null;
  const ms = at - now;
  if (ms <= 0 || ms > TICKET_MACRO_WINDOW_MIN * MIN) return null;
  return { name: releaseName([{ title: String(next.title ?? "") }]), at, ms };
}

/** "18m" · "under 1m". Whole minutes, rounded DOWN (the clock never reads later than it is). */
export function countdownWords(ms) {
  const m = Math.floor(ms / MIN);
  return m < 1 ? "under 1m" : `${m}m`;
}

/** The ticket's one line, or null (render nothing). */
export function macroLine(regime, now) {
  const s = macroSoon(regime, now);
  return s ? `${s.name} in ${countdownWords(s.ms)} · scheduled high-impact release` : null;
}
