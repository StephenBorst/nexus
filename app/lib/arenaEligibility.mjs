// Arena's paper-record badge. The server's board rule (AGENT_BOARD: enough trades over enough days, net-positive) marks an agent
// board-eligible. That is a different bar from the Proof paper run, which has no bar at all: every strategy runs and shows its whole record. The badge says which one it is
// and links to Proof, so the two pages stop reading as a contradiction. The rule itself is the worker's and is not read here.

export const BOARD_ELIGIBLE_LABEL = "Board-eligible";
export const BOARD_ELIGIBLE_NOTE = "Meets the Arena board rule. The strategies on Proof are a separate record.";
export const BOARD_ELIGIBLE_HREF = "/proof";

/**
 * Shared Arena leaderboard comparator (API + UI):
 * 1) Live graded records outrank paper (higher live netPnl, then live score).
 * 2) Paper board-eligible agents outrank non-eligible agents.
 * 3) Agents with at least 1 graded paper close outrank ungraded agents.
 * 4) Higher graded paper netPnl outranks lower netPnl (positive beats negative).
 * 5) Ties break by paper score, then newer createdAt.
 * @param {any} a
 * @param {any} b
 * @returns {number}
 */
export function compareArenaAgents(a, b) {
  const aLive = (a?.live?.trades ?? 0) > 0;
  const bLive = (b?.live?.trades ?? 0) > 0;
  if (aLive !== bLive) return bLive ? 1 : -1;
  if (aLive && bLive) {
    const livePnl = (b.live.netPnl ?? -Infinity) - (a.live.netPnl ?? -Infinity);
    if (livePnl !== 0) return livePnl;
    const liveScore = (b.live.score ?? 0) - (a.live.score ?? 0);
    if (liveScore !== 0) return liveScore;
  }

  const aEligible = Boolean(a?.paper?.qualify?.eligible);
  const bEligible = Boolean(b?.paper?.qualify?.eligible);
  if (aEligible !== bEligible) return bEligible ? 1 : -1;

  const aGraded = (a?.paper?.trades ?? 0) > 0;
  const bGraded = (b?.paper?.trades ?? 0) > 0;
  if (aGraded !== bGraded) return bGraded ? 1 : -1;
  if (aGraded && bGraded) {
    const pnlDiff = (b.paper.netPnl ?? -Infinity) - (a.paper.netPnl ?? -Infinity);
    if (pnlDiff !== 0) return pnlDiff;
    const scoreDiff = (b.paper.score ?? 0) - (a.paper.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
  }

  return (b?.createdAt ?? 0) - (a?.createdAt ?? 0);
}
