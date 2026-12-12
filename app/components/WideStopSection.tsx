// The wide stop beside a read's house verdict (docs/research/exit-wide-stop-prereg.md, signed 2026-12-11): its wide-stop
// paper run and the same events graded on both stops, from GET /signals/wide-stop/:read. Words: app/lib/wideStopView.mjs.
// Ink only (a stop multiple is not money); this component formats nothing.
import { ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { C } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { wideView, wideJsonHref, WIDE_DOC_HREF } from "@/lib/wideStopView.mjs";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;
const AGENT_API = "https://og.nexustradinglabs.com";
const EVERY_MS = 5 * 60_000;

type Reply = Parameters<typeof wideView>[0];

export function WideStopSection({ read, compact = false }: { read: string; compact?: boolean }) {
  const { data } = useFeed<Reply>(wideJsonHref(AGENT_API, read), { everyMs: EVERY_MS });
  if (data === undefined) {
    return <p style={{ margin: compact ? "8px 0 0" : "28px 0 0", fontFamily: UI, fontSize: 13, color: FOG }}>Reading the wide-stop test…</p>;
  }
  const v = wideView(data);
  const head = { fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase" as const, color: FOG, marginBottom: 10 };
  return (
    <section id="wide-stop" aria-label={v.title}
      style={compact ? { marginTop: 12 } : { marginTop: 28, borderTop: `1px solid ${MUTED}`, paddingTop: 18, maxWidth: 720 }}>
      <div style={head}>{v.title}</div>
      {!compact && <p style={{ margin: "0 0 10px", fontFamily: UI, fontSize: 14, lineHeight: 1.6, color: FOG }}>{v.intro}</p>}
      <p style={{ margin: "0 0 8px", fontFamily: UI, fontSize: compact ? 13.5 : 15, lineHeight: 1.6, color: BRIGHT }}>{v.run}</p>
      {v.badge && <p style={{ margin: "0 0 8px", fontFamily: UI, fontSize: 14, lineHeight: 1.6, color: FOG }}>{v.badge}</p>}
      <ul style={{ margin: 0, paddingLeft: 18, color: FOG, fontFamily: UI, fontSize: compact ? 13 : 14, lineHeight: 1.7 }}>
        {v.part1.map((l) => <li key={l}>{l}</li>)}
      </ul>
      {!compact && <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 13, lineHeight: 1.6, color: FOG }}>{v.apart}</p>}
      <p style={{ margin: "8px 0 0", fontFamily: UI, fontSize: 12.5, display: "flex", flexWrap: "wrap", gap: "6px 18px" }}>
        <a href={WIDE_DOC_HREF} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>
          The signed rules <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 2 }} />
        </a>
        <a href={wideJsonHref(AGENT_API, read)} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>As computed (JSON)</a>
      </p>
    </section>
  );
}
