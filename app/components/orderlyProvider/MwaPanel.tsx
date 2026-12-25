// PR previews only: the step a Mobile Wallet Adapter connection is on, with a Copy button (rules and words app/lib/mwaTrace.mjs).
// Also the one tap Android wants when the last one went stale. Goes when MWA has worked on a real phone.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { C, MONO, UI } from "@/config/theme";
import { PRICE_PILL_TOP } from "@/lib/pricePill.mjs";
import { takesTaps } from "@/lib/solanaMobile.mjs";
import { STEP_WORDS, type createMwaTrace, lastRun, mwaWhere, traceText } from "@/lib/mwaTrace.mjs";

type Step = { t: number; step: keyof typeof STEP_WORDS; detail: string; n: number };

export default function MwaPanel({ trace: mwaTrace }: { trace: ReturnType<typeof createMwaTrace> }) {
  const log = useSyncExternalStore(mwaTrace.subscribe, () => mwaTrace.log) as Step[];
  const waiting = useSyncExternalStore(mwaTrace.subscribe, () => mwaTrace.waiting) as { open: () => void; cancel: () => void } | null;
  const [now, setNow] = useState(Date.now);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const shown = log.length > 0;
  useEffect(() => { if (!shown) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [shown]);
  useEffect(() => { if (box.current) takesTaps(box.current); }, [shown]);
  if (!shown) return null;
  const run = lastRun(log) as Step[], last = run[run.length - 1];
  const copy = () => { void navigator.clipboard?.writeText(traceText(log, navigator.userAgent)).then(() => setCopied(true), () => setCopied(false)); };
  const button: React.CSSProperties = { minHeight: 40, padding: "0 14px", fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.bright };
  return createPortal(
    <div ref={box} role="status" data-mwa-panel="" style={{ position: "fixed", top: PRICE_PILL_TOP, left: 12, right: 12, maxWidth: 420, margin: "0 auto", zIndex: 99999, boxSizing: "border-box", padding: 12, borderRadius: 12, background: C.surface, border: `1px solid ${C.borderStrong}` }}>
      <div style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.bright, lineHeight: 1.4 }}>{mwaWhere(log)}</div>
      <div style={{ margin: "6px 0 8px", maxHeight: 132, overflowY: "auto", fontFamily: MONO, fontSize: 11, lineHeight: 1.55, color: C.text.fog, overflowWrap: "anywhere" }}>
        {run.map((x, i) => <div key={i}>+{((x.t - run[0].t) / 1000).toFixed(1)}s {STEP_WORDS[x.step]}{x.n > 1 ? ` ×${x.n}` : ""}{x.detail ? `: ${x.detail}` : ""}</div>)}
        <div>{Math.max(0, Math.round((now - last.t) / 1000))}s since the last step</div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {waiting && <button type="button" className="nx-pill-silver" onClick={waiting.open} style={button}>Open your wallet</button>}
        {waiting && <button type="button" className="nx-pill-dark" onClick={waiting.cancel} style={button}>Cancel</button>}
        <button type="button" className="nx-pill-dark" onClick={copy} style={button}>{copied ? "Copied" : "Copy steps"}</button>
        {!waiting && <button type="button" className="nx-pill-dark" onClick={() => mwaTrace.clear()} style={button}>Close</button>}
      </div>
    </div>, document.body);
}
