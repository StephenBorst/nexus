// ── The read block: is it running, is it live, its record so far, and your run vs its own (borst 2026-11-28 / 12-23) ────
// One block on every surface that talks about a registered read: /proof's row, its /proof/paper page and the Agent tab.
//   - running / stopped and live = the registry's two hand-set switches, as served on `pipeline.reads[]`;
//   - its record = the same row's plain numbers on new data (readPipeline.mjs readStats): facts, no verdict;
//   - your run vs the read's own run = GET /agent/:a/gap (executionGap.mjs), only with a connected wallet whose paper run
//     IS this read, never on the read's own wallet.
// Pure; tested in readBlock.test.mjs.

import { OWN_RUN_LINE, GAP_SIGN_LINE } from "./executionGap.mjs";
import { vsRandom } from "./separateBets.mjs";

export const NOT_REGISTERED_LINE = "Not a registered strategy, so it has no public record.";
export const BLOCK_UNREAD_LINE = "The scoreboard couldn’t be read right now. Nothing is shown rather than a guess.";
export const MINE_UNREAD_LINE = "Your run couldn’t be read right now.";
export const LIVE_LINE = "Switched live by hand.";
export const PAPER_ONLY_LINE = "Paper only: it isn’t switched live.";
/** Full: at most this many paired trades listed. */
export const PAIRS_SHOWN = 5;

const num = (x) => typeof x === "number" && Number.isFinite(x);
const fmtR = (r) => `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R`;
const day = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null; };

/** "Running" / "Stopped", + " · Live" only when the registry switched it live. One copy of the words. */
export const statusWordOf = (reg) => (!reg ? null : reg.status === "stopped" ? "Stopped" : reg.live === true ? "Running · Live" : "Running");

/** Its record on new data in one line: "85 signals since Nov 8 · average +0.31R · beat 71% of random tries over 40 separate bets". */
export function recordLine(reg) {
  const n = reg?.numbers;
  if (!n) return "Its record is unread right now.";
  const since = day(reg.registeredAt);
  const parts = [`${n.events || 0} ${n.events === 1 ? "signal" : "signals"}${since ? ` since ${since}` : ""}`];
  if (n.events > 0 && num(n.meanR)) parts.push(`average ${fmtR(n.meanR)}`);
  const vs = vsRandom(n).record; // the same number and words as /proof's column
  if (vs) parts.push(vs);
  return parts.join(" · ");
}

// The connected wallet's run of this read: only its own read, never the read's own wallet, hidden without a wallet.
function mineFor(read, wallet, gap) {
  if (!wallet || gap === undefined || gap === null) return null;
  if (gap === "failed") return { unread: true };
  if (!gap || gap.self || gap.read !== read) return null;
  return {
    runs: gap.runs || null, line: gap.line || null, note: gap.note || null, house: !!gap.house, refWallet: gap.refWallet || null,
    pairs: Array.isArray(gap.pairs) ? gap.pairs.slice(0, PAIRS_SHOWN) : [],
  };
}

/**
 * @param {{ read: string|null, reads: object[]|null|undefined, wallet?: string|null, gap?: object|"failed"|null }} o
 *   `reads` = the served pipeline.reads (null/undefined = the scoreboard is unread).
 * @returns {{ kind: "unread", read: string|null } | { kind: "none", read: string|null, line: string } |
 *   { kind: "read", read: string, live: boolean, stopped: boolean, statusWord: string|null, record: string, mine: object|null }}
 */
export function readBlock({ read, reads, wallet = null, gap = null } = {}) {
  if (!read) return { kind: "none", read: null, line: NOT_REGISTERED_LINE };
  if (!Array.isArray(reads)) return { kind: "unread", read };
  const reg = reads.find((r) => r && r.axis === read) || null;
  if (!reg) return { kind: "none", read, line: NOT_REGISTERED_LINE };
  const stopped = reg.status === "stopped";
  return { kind: "read", read, live: !stopped && reg.live === true, stopped, statusWord: statusWordOf(reg), record: recordLine(reg), mine: mineFor(read, wallet, gap) };
}

/** What one size shows. Compact leaves out the paired trades. */
export function blockView(block, size = "full") {
  if (!block || block.kind === "unread") return { kind: "unread", line: BLOCK_UNREAD_LINE };
  if (block.kind === "none") return { kind: "none", line: NOT_REGISTERED_LINE };
  const m = block.mine;
  const mine = !m ? null : m.unread ? { unread: true, line: MINE_UNREAD_LINE } : {
    runs: m.runs, line: m.line, own: OWN_RUN_LINE, house: m.house,
    ...(size === "compact" ? {} : { pairs: m.pairs, note: m.note, sign: GAP_SIGN_LINE }),
  };
  return { kind: "read", read: block.read, statusWord: block.statusWord, live: block.live, line: block.record, money: block.live ? LIVE_LINE : PAPER_ONLY_LINE, mine };
}
