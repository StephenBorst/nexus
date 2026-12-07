// Plain-fact confluence on the Hero Table (borst 2026-12-07, synthesis pass step 3). lab-api computes the string; the page
// only draws it. Pure and tested (heroConfluence.test.mjs). Nothing here grades, ranks, scores or adds a signal: it counts
// the paper trades the registered reads already hold on a coin and says so in one finished line.
//
// A coin gets a line only when 2+ INDEPENDENT reads hold a paper trade the same way:
//   - independent = distinct axis ids; two axes joined by a declared overlap pair (OVERLAP_PAIRS: a parent and its
//     one-sided read, or one rule on two windows) are ONE bet and count once, chained pairs included;
//   - an axis that holds both sides on the coin votes for neither;
//   - one side with 2+ emits that side; both sides with 2+ (a conflict) emits nothing, never "mixed";
//   - the 4h regime (GET /intel/regime) is never a read: it only names itself on the line, and is left off when it is
//     unread or stale.
// No line = no key: the caller omits the field, there is no fallback copy.
import { coinRuns } from "./wirePipeline.mjs";

export const CONFLUENCE_MIN = 2; // independent reads that must agree before a coin gets a line

/**
 * @param {{ reads: Array<{ axis: string, side: string }>|null, regime?: any, pairs?: Array<[string, string]> }} input
 * @returns {string|null} e.g. "2 reads short · 4h regime DOWN", or null (the caller omits the field)
 */
export function confluenceLine({ reads, regime = null, pairs = [] }) {
  if (!Array.isArray(reads)) return null;
  const sideOfAxis = new Map(); // axis id -> LONG | SHORT | "BOTH" (an axis that disagrees with itself votes for neither)
  for (const r of reads) {
    const axis = String(r?.axis || "");
    const s = String(r?.side || "").toUpperCase();
    if (!axis || (s !== "LONG" && s !== "SHORT")) continue;
    sideOfAxis.set(axis, sideOfAxis.has(axis) && sideOfAxis.get(axis) !== s ? "BOTH" : s);
  }
  // one bet = a connected set of axes joined by a declared pair
  const root = new Map([...sideOfAxis.keys()].map((a) => [a, a]));
  const find = (a) => { while (root.get(a) !== a) a = root.get(a); return a; };
  for (const [x, y] of Array.isArray(pairs) ? pairs : []) if (root.has(x) && root.has(y)) root.set(find(x), find(y));
  const bets = new Map(); // root -> the sides that bet holds
  for (const [axis, s] of sideOfAxis) {
    const k = find(axis);
    bets.set(k, new Set([...(bets.get(k) || []), ...(s === "BOTH" ? ["LONG", "SHORT"] : [s])]));
  }
  const votes = { LONG: 0, SHORT: 0 };
  for (const sides of bets.values()) if (sides.size === 1) votes[[...sides][0]]++;
  const agreeing = Object.keys(votes).filter((k) => votes[k] >= CONFLUENCE_MIN);
  if (agreeing.length !== 1) return null;
  const side = agreeing[0];
  const trend = !regime || regime.stale ? null : regime.trend?.state;
  const regimeWord = trend === "UP" || trend === "DOWN" ? ` · 4h regime ${trend}` : "";
  return `${votes[side]} reads ${side.toLowerCase()}${regimeWord}`;
}

/**
 * Adds `confluence` (one finished string) to each coin's FIRST hero row and to inspect[COIN]; every other row and coin is
 * returned untouched, with no key. Paper runs unread = no line.
 * @param {{ hero: { rows: any[] }, inspect: Record<string, any> }} built heroTable()'s output
 * @param {{ sc?: any, paperRuns?: Record<string, any>|null, regime?: any, pairs?: Array<[string, string]>, now?: number }} input
 */
export function withConfluence(built, { sc = null, paperRuns = null, regime = null, pairs = [], now = Date.now() } = {}) {
  const runsRead = !!paperRuns && typeof paperRuns === "object" && Object.keys(paperRuns).length > 0;
  if (!runsRead) return built;
  const lines = new Map();
  for (const [coin, entries] of Object.entries(coinRuns(sc || {}, paperRuns, now))) {
    const line = confluenceLine({ reads: entries.filter((e) => e.open).map((e) => ({ axis: e.axis, side: e.open.side })), regime, pairs });
    if (line) lines.set(coin, line);
  }
  if (!lines.size) return built;
  const placed = new Set();
  const rows = built.hero.rows.map((r) => {
    if (!lines.has(r.coin) || placed.has(r.coin)) return r;
    placed.add(r.coin);
    return { ...r, confluence: lines.get(r.coin) };
  });
  const inspect = { ...built.inspect };
  for (const [coin, line] of lines) if (inspect[coin]) inspect[coin] = { ...inspect[coin], confluence: line };
  return { hero: { ...built.hero, rows }, inspect };
}
