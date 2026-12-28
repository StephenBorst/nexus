// The words that name a side inside a finished sentence (borst 2026-12-28, all of them, no grey sides anywhere):
// long / buy / bull = green, short / sell / bear = red. Pure: it only says which piece names which side; the colour is
// `sideColor` (app/config/theme.ts) and the component is app/components/SideWords.tsx. Tested: sideWords.test.mjs.
//   "betting LONG · 3"         → LONG is a long
//   "4L/1S"                    → 4L is a long, 1S is a short
//   "Crowd over-long"          → over-long is a long: the colour is the side NAMED, never the side it hints you take
//   "longs pay 12%/yr"         → longs is a long: who pays the funding is a side too
//   "as long as", "in short", "a short record"  → not a side at all
const NOT_BEFORE = String.raw`(?<!\b(?:as|how|in|so|fall|falls|fell|cut|them|points)\s)`;
const NOT_AFTER = String.raw`(?!\s+(?:as|of|enough|term|run|list|streak|record|history|gaps?|way|window|answer|time)\b|-(?:press|term|lived|run|dated|and)\b)`;
const WORD = "longs?|shorts?|buys?|sells?|bulls?|bears?|bullish|bearish";
const SIDE_RE = new RegExp(String.raw`(?:[↑↓▲▼]\s*)?${NOT_BEFORE}\b(?:over-)?(${WORD})\b${NOT_AFTER}|\b\d+\s?([LS])\b`, "gi");

/**
 * @param {string|null|undefined} text
 * @returns {{ text: string, side: "LONG"|"SHORT"|null }[]} the same text, cut where a side is named
 */
export function sideParts(text) {
  const s = String(text ?? "");
  /** @type {{ text: string, side: "LONG"|"SHORT"|null }[]} */
  const out = [];
  let at = 0;
  for (const m of s.matchAll(SIDE_RE)) {
    if (m[2] && m[2] !== m[2].toUpperCase()) continue; // "30s ago" is seconds, "30S" is shorts
    if (m.index > at) out.push({ text: s.slice(at, m.index), side: null });
    out.push({ text: m[0], side: /^(l|bu)/i.test(m[1] ?? m[2]) ? "LONG" : "SHORT" });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at), side: null });
  return out;
}
