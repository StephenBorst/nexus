// ── The read block: stage + what it still needs + your run vs the read's own run, in one place (borst 2026-11-28) ──────
// One block on every surface that talks about a registered read: its Shelf card (compact), its /proof/paper page (full)
// and the Agent tab (full). Built only from what the board already reads, so it can't disagree with it:
//   - the LIVE stage = the served `pipeline.reads[]` row (/intel/axis-backtest), never the watcher's recorded snapshot;
//   - its group (cleared / lead / testing) = boardGroupOf (signalCard.mjs), the same rule the board sorts by, so CLEARED
//     here means the board's CLEARED (a promotion lock or the failing label holds it back, as on the board);
//   - what it still needs = readChecklist (the served gates → PIPELINE_RULES → the CLEARED stretch);
//   - your run vs the read's own run = GET /agent/:a/gap (executionGap.mjs), only with a connected wallet whose paper run
//     IS this read, never on the read's own wallet.
// Numbers only, no comparative words. The block's output is plain data so a one-line summary can later be a pure
// function of it (no second computation). Pure; tested in readBlock.test.mjs.

import { readChecklist, STAGE_NAME } from "./readChecklist.mjs";
import { boardGroupOf } from "./signalCard.mjs";
import { PAPER_MIN_TRADES, STAGES } from "./readPipeline.mjs";
import { NO_STAGE_LINE, GAP_SIGN_LINE } from "./executionGap.mjs";

export const NOT_REGISTERED_LINE = "Not a registered read: no stage, no bars.";
export const BLOCK_UNREAD_LINE = "The scoreboard couldn’t be read right now. Nothing is shown rather than a guess.";
export const MINE_UNREAD_LINE = "Your run couldn’t be read right now.";
/** Compact (Shelf card): the head line + this many open rows, the rest behind "Show all". */
export const COMPACT_ROWS = 2;
/** Full: at most this many paired trades listed. */
export const PAIRS_SHOWN = 5;

/** The stage word the block (and the Shelf chip) prints: CLEARED, else the board's stage name; a failing label says so. */
export function blockStageWord(reg, cleared) {
  if (!reg || !STAGES.includes(reg.stage)) return null;
  if (cleared) return "CLEARED";
  const failing = Array.isArray(reg.failing) && reg.failing.length > 0;
  return failing ? `${STAGE_NAME[reg.stage]} · failing` : STAGE_NAME[reg.stage];
}

/** Whether the block needs the read's recorded judgment: the Shelf's rule (30+ paper trades, or at Tradeable / Paper). */
export function judgmentNeeded(reg, paper) {
  if (!reg) return false;
  if (reg.stage === "PAPER" || reg.stage === "TRADEABLE") return true;
  return Number(paper?.count) >= PAPER_MIN_TRADES;
}

/** A /signals/paper-judge/:axis reply as the checklist reads it: the body, the 404 "no_judgment" body, else null (unread). */
export function judgmentFromReply(status, body) {
  if (!body || typeof body !== "object") return null;
  if (status >= 200 && status < 300) return body;
  if (status === 404 && body.error === "no_judgment") return body;
  return null;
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
 * @param {{ read: string|null, reads: object[]|null|undefined, judgment?: object|null, paper?: object|null,
 *           locks?: Record<string, object>, wallet?: string|null, gap?: object|"failed"|null }} o
 *   `reads` = the served pipeline.reads (null/undefined = the scoreboard is unread).
 * @returns {{ kind: "unread", read: string|null } | { kind: "none", read: string|null, line: string } |
 *   { kind: "read", read: string, stage: string, stageWord: string, group: "cleared"|"lead"|"testing", cleared: boolean,
 *     failing: boolean, head: string, rows: object[], mine: object|null }}
 */
export function readBlock({ read, reads, judgment = undefined, paper = null, locks = {}, wallet = null, gap = null } = {}) {
  if (!read) return { kind: "none", read: null, line: NOT_REGISTERED_LINE };
  if (!Array.isArray(reads)) return { kind: "unread", read };
  const reg = reads.find((r) => r && r.axis === read) || null;
  if (!reg || !STAGES.includes(reg.stage)) return { kind: "none", read, line: NOT_REGISTERED_LINE };
  const list = readChecklist({ reg, judgment, paper, locks });
  const group = boardGroupOf(reg, slimJudgment(judgment), locks);
  const cleared = group === "cleared";
  return {
    kind: "read", read, stage: reg.stage, stageWord: blockStageWord(reg, cleared), group, cleared,
    failing: Array.isArray(reg.failing) && reg.failing.length > 0,
    head: list.head, rows: list.rows, mine: mineFor(read, wallet, gap),
  };
}

// The judgment as isCleared reads it (usePaperJudgments' slim shape), from the raw reply.
function slimJudgment(j) {
  if (!j || j.ok === false) return null;
  return {
    recorded: j.recorded === true, verdict: j.verdict,
    random: j.randomCheck?.verdict ?? j.random, randomPct: j.randomCheck?.pctBeaten ?? j.randomPct ?? null,
  };
}

/**
 * What one size shows. Compact = the head + the next COMPACT_ROWS open rows (no group headers) + your run as counts and
 * its line; full = every row in its group + your run with its pairs. `allRows` = compact's "Show all" (rows in full,
 * your run still compact).
 */
export function blockView(block, size = "full", { allRows = false } = {}) {
  if (!block || block.kind === "unread") return { kind: "unread", line: BLOCK_UNREAD_LINE };
  if (block.kind === "none") return { kind: "none", line: NOT_REGISTERED_LINE };
  const compact = size === "compact";
  const open = block.rows.filter((r) => r.state === "open" || r.state === "unread");
  const rows = compact && !allRows ? open.slice(0, COMPACT_ROWS) : block.rows;
  const groups = [];
  if (!compact || allRows) {
    for (const r of rows) {
      const g = groups.find((x) => x.name === r.group);
      if (g) g.rows.push(r); else groups.push({ name: r.group, rows: [r] });
    }
  }
  const m = block.mine;
  const mine = !m ? null : m.unread ? { unread: true, line: MINE_UNREAD_LINE } : {
    runs: m.runs, line: m.line, noStage: NO_STAGE_LINE, house: m.house,
    ...(compact ? {} : { pairs: m.pairs, note: m.note, sign: GAP_SIGN_LINE }),
  };
  return {
    kind: "read", read: block.read, stage: block.stage, stageWord: block.stageWord, group: block.group, cleared: block.cleared,
    head: block.head, line: blockLine(block), rows, groups, hidden: block.rows.length - rows.length, total: block.rows.length, mine,
  };
}

// ── The one-liner (borst 2026-11-28): the block in one plain sentence, a pure function of the block's own rows ──────────
// Where the read stands, the next thing it needs (the first row not yet met, in the block's order, with that row's own
// numbers) and how many requirements are left before CLEARED. A failing label or a promotion lock is said first, from
// their own rows. CLEARED reads back its recorded numbers. Nothing here is computed twice: every number comes from a row.
const firstClause = (s) => String(s || "").split(" · ")[0];

/**
 * @param {ReturnType<typeof readBlock>} block
 * @returns {string}
 */
export function blockLine(block) {
  if (!block || block.kind === "unread") return BLOCK_UNREAD_LINE;
  if (block.kind === "none") return NOT_REGISTERED_LINE;
  const rows = Array.isArray(block.rows) ? block.rows : [];
  const row = (k) => rows.find((r) => r.key === k);
  if (block.cleared) {
    const n = row("paper:count"), fees = row("paper:afterfees"), rnd = row("paper:random");
    const parts = [n && `${firstClause(n.line)} paper trades judged`, fees && fees.line, rnd && `${firstClause(rnd.line).replace(/ under it$/, "")} random entries under it`].filter(Boolean);
    return `CLEARED. ${parts.join("; ")}.`;
  }
  const holds = [row("hold:failing") && "failing the 100-event check", row("hold:lock") && "locked after falling back a stage"].filter(Boolean);
  const stage = holds.length ? `${STAGE_NAME[block.stage]}, ${holds.join(" and ")}.` : `${STAGE_NAME[block.stage]}.`;
  const next = rows.find((r) => r.state !== "met" && !r.key.startsWith("hold:")) || rows.find((r) => r.state !== "met");
  const left = rows.filter((r) => r.state !== "met").length;
  if (!next) return `${stage} Nothing left to measure right now.`;
  return `${stage} Next: ${next.title} (${next.line}). ${left} requirement${left === 1 ? "" : "s"} left before CLEARED.`;
}
