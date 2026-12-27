import { MONO } from "@/config/theme";

// A status sentence in the UI face, with its short addresses / key ids and UTC times set in monospace.
// The capture group makes every odd part a match.
const FACTS = /(\S{6}…[A-Za-z0-9]{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d\d:\d\d UTC|\d\d:\d\d UTC)/;

export function MonoFacts({ line }: { line: string }) {
  return <>{line.split(FACTS).map((part, i) => (i % 2 ? <span key={i} style={{ fontFamily: MONO, color: "var(--nx-bright)" }}>{part}</span> : part))}</>;
}
