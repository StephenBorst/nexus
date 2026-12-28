// A finished sentence with its side words in the side's colour: "3 sharps LONG" → LONG is green (borst 2026-12-28).
// Only the word is coloured; the rest keeps the ink around it. Who pays the funding stays neutral (sideWords.mjs).
import { sideColor } from "@/config/theme";
import { sideParts } from "@/lib/sideWords.mjs";

/** `caps` = colour only LONG / SHORT in capitals, for prose that also says "to stay long". */
export function SideWords({ text, caps = false }: { text: string | null | undefined; caps?: boolean }) {
  return <>{sideParts(text, { caps }).map((p, i) => (p.side ? <span key={i} style={{ color: sideColor(p.side) }}>{p.text}</span> : p.text))}</>;
}
