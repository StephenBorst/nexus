// A finished sentence with its side words in the side's colour: "3 sharps LONG" → LONG is green (borst 2026-12-28).
// Only the word is coloured; the rest keeps the ink around it. Anything that isn't text passes through as it is.
import { Fragment, type ReactNode } from "react";
import { sideColor } from "@/config/theme";
import { sideParts } from "@/lib/sideWords.mjs";

/** `svg` = inside an SVG <text>, where the coloured piece must be a <tspan>. */
export function SideWords({ text, svg = false }: { text: ReactNode; svg?: boolean }) {
  if (typeof text !== "string") return <>{text}</>;
  return <>{sideParts(text).map((p, i) => (!p.side ? <Fragment key={i}>{p.text}</Fragment>
    : svg ? <tspan key={i} fill={sideColor(p.side)}>{p.text}</tspan> : <span key={i} style={{ color: sideColor(p.side) }}>{p.text}</span>))}</>;
}
