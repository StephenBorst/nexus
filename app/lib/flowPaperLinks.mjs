// FLOW MAP paper-read deep links (borst 2026-12-20, Part A). A pinned coin whose point carries `paperReads` ([{ axis, side }], #842)
// gets one small link per read, straight to that read's paper run (/proof/paper/:axis). Pure: reads only what the point already
// holds. `paperReads` may be absent, null or junk (a cached intel:flow:v1 body from before #842 has none), and then there is simply
// nothing to link, never an error. A description of where to look, never a call.
import { readTitle } from "./agentShowcase.mjs";

/**
 * @typedef {Object} FlowPaperLink
 * @property {string} axis the read's id
 * @property {"LONG" | "SHORT" | null} side the side the read holds on this coin, when it says one
 * @property {string} key unique within one coin
 * @property {string} href the in-app path of the read's paper run
 * @property {string} label the chip text: the read's name, plus its side
 * @property {string} aria the spoken label
 */

// An axis id is a lowercase slug (level_reclaim, oi_div_reversal_4h): anything else is never put into a path.
const AXIS = /^[a-z0-9][a-z0-9_]{0,63}$/;

/**
 * The paper-run links for one point, in the order the point lists its reads. A read with no usable axis is skipped; the same
 * axis and side twice is one link.
 * @param {{ paperReads?: unknown } | null | undefined} point a Flow Map point (may be missing, or lack paperReads)
 * @returns {FlowPaperLink[]}
 */
export function flowPaperLinks(point) {
  const reads = point && Array.isArray(point.paperReads) ? point.paperReads : [];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {FlowPaperLink[]} */
  const out = [];
  for (const r of reads) {
    const axis = r && typeof r.axis === "string" ? r.axis.trim() : "";
    if (!AXIS.test(axis)) continue;
    const side = r.side === "LONG" || r.side === "SHORT" ? r.side : null;
    const key = `${axis}:${side ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const name = readTitle(axis);
    out.push({
      axis, side, key,
      href: `/proof/paper/${axis}`,
      label: side ? `${name} · ${side === "LONG" ? "Long" : "Short"}` : name,
      aria: `Open the ${name} paper run${side ? `, ${side.toLowerCase()} read` : ""}`,
    });
  }
  return out;
}
