// The go-live check inside the go-live box: POST /agent/:address/live-check, shown as pass / warn / block rows.
// A block (or an unread answer) holds "Go live"; a warning never does. Rows + rules: app/lib/liveCheckView.mjs.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { L as C, MONO, UI, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { liveCheckView, monoParts, type LiveCheckView } from "@/lib/liveCheckView.mjs";
import { useLabWallet } from "@/hooks/useLabAuth";
import { agentAuthed } from "./agentKeys";
import { errText } from "./helpers";
import type { AgentConfig } from "./types";

const SHEEN: import("react").CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };

interface Props {
  apiBase: string;
  walletAddress: string;
  config: AgentConfig;
  refresh: number;
  busy: boolean;
  onResult: (passed: boolean) => void;
  onFree?: (free: number) => void;
}

export default function LivePreflightCard({ apiBase, walletAddress, config, refresh, busy, onResult, onFree }: Props) {
  const onFreeRef = useRef(onFree);
  onFreeRef.current = onFree;
  const [report, setReport] = useState<LiveCheckView | "reading" | { error: string }>("reading");
  const [again, setAgain] = useState(0);
  const wallet = useLabWallet();
  const walletRef = useRef(wallet);
  walletRef.current = wallet;

  useEffect(() => {
    let current = true;
    setReport("reading");
    onResult(false);
    (async () => {
      try {
        const r = await agentAuthed(walletAddress, walletRef.current, false, (auth) => agentRequest(`${apiBase}/agent/${walletAddress}/live-check`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ config, ...auth }),
        }, { timeoutMs: 20_000, fallback: "Couldn’t run the go-live check." }));
        if (!current) return;
        const view = r.ok ? liveCheckView(r.data) : null;
        setReport(view ?? { error: r.ok ? "Couldn’t read the go-live check." : String(r.line) });
        onResult(!!view && !view.blocked);
        const free = r.ok ? (r.data as { items?: { id?: string; n?: { free?: number } }[] } | null)?.items?.find((i) => i.id === "funds")?.n?.free : undefined;
        if (typeof free === "number") onFreeRef.current?.(free);
      } catch (e) {
        if (current) setReport({ error: errText(e) });
      }
    })();
    return () => { current = false; };
  }, [apiBase, walletAddress, config, refresh, again, onResult]);

  return (
          <section aria-label="Go-live check" aria-live="polite" className="nx-obsidian" style={{ marginTop: 14, padding: 12 }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.fog }}>PRE-FLIGHT</div>
            {report === "reading" ? (
              <div style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, marginTop: 6, lineHeight: 1.5 }}>Checking your key, balance, markets and price gap…</div>
            ) : "error" in report ? (
              <div style={{ fontFamily: UI, fontSize: 12, color: SIGNAL.watch, marginTop: 6, lineHeight: 1.5 }}>{report.error}</div>
            ) : report.rows.map((row) => (
              <div key={row.key} style={{ display: "flex", gap: 10, padding: "8px 0", borderTop: `1px solid ${C.border}`, marginTop: 6, alignItems: "baseline" }}>
                <span style={{ fontFamily: MONO, fontSize: 10, width: 40, flexShrink: 0, color: row.status === "block" ? C.text.bright : row.status === "warn" ? SIGNAL.watch : C.text.fog }}>{row.status.toUpperCase()}</span>
                <div style={{ minWidth: 0, fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: row.status === "pass" ? C.text.fog : C.text.bright, overflowWrap: "anywhere" }}>
                  <div style={{ fontWeight: 600 }}>{row.label}</div>
                  {monoParts(row.line).map((part, i) => (i % 2 ? <span key={i} style={{ fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>{part}</span> : part))}
                  {row.id === "key" && row.status !== "pass" && (
                    <div><Link to="/portfolio/setting" style={{ color: C.text.bright, textDecoration: "underline", display: "inline-block", padding: "6px 0" }}>Open Settings → Trading key</Link></div>
                  )}
                </div>
              </div>
            ))}
            {report !== "reading" && ("error" in report || report.blocked) && (
              <button type="button" onClick={() => setAgain((n) => n + 1)} disabled={busy} className="nx-tap"
                style={{ marginTop: 8, minHeight: 40, padding: "0 14px", background: "transparent", border: `1px solid ${C.border}`, borderRadius: 9999, color: C.text.bright, fontFamily: UI, fontSize: 13, cursor: "pointer" }}>
                Check again
              </button>
            )}
          </section>
  );
}
