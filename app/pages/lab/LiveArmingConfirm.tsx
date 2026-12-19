// The step before a first live order (borst 2026-12-19, Paper-to-Live Hardening PR 2). Opens when a config would go
// live (AgentView's activate / save): reads the preflight once, then shows exactly what the agent may risk and how to
// stop it, in plain words, with ONE "Go live" button. Rules + words: app/lib/liveArming.mjs. The server refuses the
// same config without this step's confirmation + stamp, so this box is the way in, not decoration.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { C, MONO, UI, SIGNAL } from "@/config/theme";
import { useEscapeKey } from "@/utils/a11y";
import { liveRiskSummary, preflightBlock } from "@/lib/liveArming.mjs";
import { agentRequest } from "@/lib/agentRequest.mjs";
import type { AgentConfig } from "./types";

interface Props {
  apiBase: string;
  walletAddress: string;
  config: AgentConfig;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

type Check = { state: "reading" } | { state: "blocked"; line: string } | { state: "ready" };

export default function LiveArmingConfirm({ apiBase, walletAddress, config, busy, onConfirm, onCancel }: Props) {
  const [check, setCheck] = useState<Check>({ state: "reading" });
  useEscapeKey(() => { if (!busy) onCancel(); });

  useEffect(() => {
    let live = true;
    (async () => {
      const r = await agentRequest(`${apiBase}/agent/${walletAddress}/preflight`, { method: "GET" }, { timeoutMs: 10_000 });
      if (!live) return;
      const { line } = preflightBlock(r.ok ? r.data : null, config);
      setCheck(line ? { state: "blocked", line } : { state: "ready" });
    })();
    return () => { live = false; };
  }, [apiBase, walletAddress, config]);

  const lines = liveRiskSummary(config);
  const body = (
    <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "flex-start", justifyContent: "center", overflowY: "auto", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Go live with real money"
        style={{ margin: "auto", width: "100%", maxWidth: 460, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18 }}>
        <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.12em", color: SIGNAL.watch }}>GO LIVE · REAL MONEY</div>
        <div style={{ fontFamily: UI, fontSize: 15, color: C.text.bright, marginTop: 8, lineHeight: 1.5 }}>
          From now on the agent places real orders on your Orderly account. Here is everything it is allowed to do.
        </div>
        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          {lines.map((l) => (
            <div key={l.key} style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <span style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}>{l.label}</span>
                <span style={{ fontFamily: MONO, fontSize: 13, color: C.text.bright }}>{l.value}</span>
              </div>
              {l.note && <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, marginTop: 4, lineHeight: 1.5 }}>{l.note}</div>}
            </div>
          ))}
        </div>
        <div aria-live="polite" style={{ marginTop: 14, fontFamily: UI, fontSize: 12, lineHeight: 1.5,
          color: check.state === "blocked" ? SIGNAL.watch : C.text.fog }}>
          {check.state === "reading" && "Checking that live trading is open and no stop is in progress…"}
          {check.state === "blocked" && check.line}
          {check.state === "ready" && "Checks passed: live trading is open, no stop is in progress, and the order worker is running."}
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button type="button" onClick={onCancel} disabled={busy} className="nx-tap"
            style={{ flex: 1, minHeight: 40, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 4, color: C.text.fog, fontFamily: UI, fontSize: 13, cursor: busy ? "default" : "pointer" }}>
            Stay on paper
          </button>
          <button type="button" onClick={onConfirm} disabled={busy || check.state !== "ready"} className="nx-tap"
            style={{ flex: 1, minHeight: 40, background: C.accent, border: `1px solid ${C.accent}`, borderRadius: 4, color: C.canvas, fontFamily: UI, fontSize: 13, fontWeight: 600,
              opacity: busy || check.state !== "ready" ? 0.5 : 1, cursor: busy || check.state !== "ready" ? "default" : "pointer" }}>
            {busy ? "Going live…" : "Go live"}
          </button>
        </div>
      </div>
    </div>
  );
  return createPortal(body, document.body);
}
