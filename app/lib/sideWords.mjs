// The words that name a side inside a finished sentence (borst 2026-12-28: long = green, short = red, everywhere).
// Pure: it only says which piece names which side; the colour is `sideColor` (app/config/theme.ts) and the
// component is app/components/SideWords.tsx. Tested: sideWords.test.mjs.
//   "betting LONG · 3"         → LONG is a long
//   "4L/1S"                    → 4L is a long, 1S is a short
//   "Crowd over-long"          → over-long is a long: the colour is the side NAMED, never the side it hints you take
//   "longs pay 12%/yr"         → nothing: who pays the funding stays neutral, always
const SIDE_RE = /(?:[↑↓▲▼]\s*)?\b(?:over-)?(longs?|shorts?)\b(?!\s+(?:are\s+)?pay(?:s|ing)?\b)|\b\d+([LS])\b/gi;

/**
 * @param {string|null|undefined} text
 * @param {{ caps?: boolean }} [opts] caps = only LONG / SHORT in capitals (prose that also says "to stay long")
 * @returns {{ text: string, side: "LONG"|"SHORT"|null }[]} the same text, cut where a side is named
 */
export function sideParts(text, { caps = false } = {}) {
  const s = String(text ?? "");
  /** @type {{ text: string, side: "LONG"|"SHORT"|null }[]} */
  const out = [];
  let at = 0;
  for (const m of s.matchAll(SIDE_RE)) {
    const word = m[1] ?? m[2];
    if (word !== word.toUpperCase() && (caps || m[2])) continue;
    if (m.index > at) out.push({ text: s.slice(at, m.index), side: null });
    out.push({ text: m[0], side: /^l/i.test(word) ? "LONG" : "SHORT" });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at), side: null });
  return out;
}
