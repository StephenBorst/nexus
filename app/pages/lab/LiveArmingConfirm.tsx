// The step before a first live order (borst 2026-12-19, Paper-to-Live Hardening PR 2). Opens when a config would go
// live (AgentView's activate / save): reads the preflight once, then shows exactly what the agent may risk and how to
// stop it, in plain words, with ONE "Go live" button. Rules + words: app/lib/liveArming.mjs. The server refuses the
// same config without this step's confirmation + stamp, so this box is the way in, not decoration.
// 4b-3 (borst 2026-12-20): the agent goes live on the wallet's Nexus trading key, so the box reads the key too and
// offers its set-up right here (Arbitrum switch + Orderly's key request + one confirmation, tradingKey.mjs) before
// "Go live" turns on. `keyOnly` = the key step alone (an assisted agent, which manages trades but opens none).
// AgentView loads this file on demand (lazy), so none of it rides /lab's first load.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { L as C, MONO, UI, SIGNAL } from "@/config/theme";
import { useEscapeKey } from "@/utils/a11y";
import { liveRiskSummary, preflightBlock, scaledDailyLoss } from "@/lib/liveArming.mjs";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { keyStepView } from "@/lib/tradingKey.mjs";
import { useLabWallet } from "@/hooks/useLabAuth";
import { errText } from "./helpers";
import LivePreflightCard from "./LivePreflightCard";
import { readKeyRow, registerTradingKey, type KeyRow } from "./tradingKeyClient";
import type { AgentConfig } from "./types";

const SHEEN: import("react").CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };

interface Props {
  apiBase: string;
  walletAddress: string;
  config: AgentConfig;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  keyOnly?: boolean;
  /** Set on a start: the daily loss limit can be edited here, and the flat default is scaled to the balance once. */
  onLossLimit?: (usdc: number) => void;
}

type Check = { state: "reading" } | { state: "blocked"; line: string } | { state: "ready" };

export default function LiveArmingConfirm({ apiBase, walletAddress, config, busy, onConfirm, onCancel, keyOnly = false, onLossLimit }: Props) {
  const scaled = useRef(false);
  const onFree = (free: number) => {
    if (scaled.current || !onLossLimit) return;
    scaled.current = true;
    const next = Number(scaledDailyLoss(config.maxDailyLossUsdc, free));
    if (next !== config.maxDailyLossUsdc) onLossLimit(next);
  };
  const [check, setCheck] = useState<Check>(keyOnly ? { state: "ready" } : { state: "reading" });
  const wallet = useLabWallet();
  const [keyRow, setKeyRow] = useState<KeyRow | null>(null);
  const [keyRead, setKeyRead] = useState(0);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyMsg, setKeyMsg] = useState<string | null>(null);
  const working = busy || keyBusy;
  // Key, balance, markets, price gap (LivePreflightCard): owner only, on the 24h session, before the go-live confirmation.
  const [preflightOk, setPreflightOk] = useState(false);
  useEscapeKey(() => { if (!working) onCancel(); });

  useEffect(() => {
    let live = true;
    setKeyRow(null);
    readKeyRow(walletAddress).then((r) => { if (live) setKeyRow(r); }).catch(() => { if (live) setKeyRow({ state: "unread", line: "Couldn’t read your trading key. Nothing changed: try again in a moment.", warn: null, actions: [], note: null }); });
    return () => { live = false; };
  }, [walletAddress, keyRead]);

  async function setUpKey() {
    if (working) return;
    setKeyBusy(true); setKeyMsg(null);
    try {
      const r = await registerTradingKey(walletAddress, wallet);
      setKeyMsg(r.line);
    } catch (e) {
      setKeyMsg(errText(e));
    } finally {
      setKeyBusy(false);
      setKeyRead((n) => n + 1);
    }
  }

  useEffect(() => {
    if (keyOnly) return;
    let live = true;
    setCheck({ state: "reading" }); // "Checks passed" is about this wallet and these limits only
    (async () => {
      const r = await agentRequest(`${apiBase}/agent/${walletAddress}/preflight`, { method: "GET" }, { timeoutMs: 10_000 });
      if (!live) return;
      const { line } = preflightBlock(r.ok ? r.data : null, config);
      setCheck(line ? { state: "blocked", line } : { state: "ready" });
    })();
    return () => { live = false; };
  }, [apiBase, walletAddress, config, keyOnly]);

  const lines = keyOnly ? [] : liveRiskSummary(config);
  const key = keyStepView(keyRow);
  const canGo = check.state === "ready" && (keyOnly || preflightOk) && key.ok && !working;
  const body = (
    <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !working) onCancel(); }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "flex-start", justifyContent: "center", overflowY: "auto", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label={keyOnly ? "Set up your trading key" : "Go live with real money"}
        className="nx-obsidian" style={{ margin: "auto", width: "100%", maxWidth: 460, padding: 18 }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
        <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.12em", color: SIGNAL.watch }}>{keyOnly ? "TRADING KEY" : "GO LIVE · REAL MONEY"}</div>
        <div style={{ fontFamily: UI, fontSize: 15, color: C.text.bright, marginTop: 8, lineHeight: 1.5 }}>
          {keyOnly
            ? "Assisted mode manages your open trades on Orderly with your Nexus trading key. Set it up once and switch on again."
            : "From now on the agent places real orders on your Orderly account. Here is everything it is allowed to do."}
        </div>
        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          {!keyOnly && onLossLimit && (
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, fontFamily: UI, fontSize: 12, color: C.text.fog }}>
              Daily loss limit (USDC), editable
              <input key={config.maxDailyLossUsdc} type="number" inputMode="decimal" min={1} max={10000} defaultValue={config.maxDailyLossUsdc} disabled={working}
                onBlur={(e) => { const n = Number(e.target.value); if (n > 0 && n !== config.maxDailyLossUsdc) onLossLimit(n); }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                style={{ width: 110, minHeight: 40, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, color: C.text.bright, fontFamily: MONO, fontSize: 16, padding: "0 10px", textAlign: "right" }} />
            </label>
          )}
          {lines.map((l) => (
            <div key={l.key} style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <span style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}>{l.label}</span>
                <span style={{ fontFamily: MONO, fontSize: 13, color: C.text.bright, fontVariantNumeric: "tabular-nums" }}>{l.value}</span>
              </div>
              {l.note && <div style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, marginTop: 4, lineHeight: 1.5 }}>{l.note}</div>}
            </div>
          ))}
        </div>
        {key.line && (
          <div aria-live="polite" style={{ marginTop: 14, borderTop: `1px solid ${C.border}`, paddingTop: 10, fontFamily: UI, fontSize: 12, lineHeight: 1.5,
            color: key.ok || key.reading ? C.text.fog : SIGNAL.watch }}>
            {key.line}
            {(key.register || key.retry) && (
              <div style={{ marginTop: 8 }}>
                <button type="button" onClick={() => { if (key.register) void setUpKey(); else setKeyRead((n) => n + 1); }} disabled={working} className="nx-tap"
                  style={{ minHeight: 40, padding: "0 14px", background: "transparent", border: `1px solid ${C.accent}`, borderRadius: 9999, color: C.text.bright, fontFamily: UI, fontSize: 13, cursor: working ? "default" : "pointer", opacity: working ? 0.5 : 1 }}>
                  {keyBusy ? "Waiting for your wallet…" : key.register ? "Set up trading key" : "Read again"}
                </button>
              </div>
            )}
          </div>
        )}
        {keyMsg && <div role="status" style={{ marginTop: 8, fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.fog }}>{keyMsg}</div>}
        {!keyOnly && <LivePreflightCard apiBase={apiBase} walletAddress={walletAddress} config={config} refresh={keyRead} busy={working} onResult={setPreflightOk} onFree={onFree} />}
        {!keyOnly && (
          <div aria-live="polite" style={{ marginTop: 14, fontFamily: UI, fontSize: 12, lineHeight: 1.5,
            color: check.state === "blocked" ? SIGNAL.watch : C.text.fog }}>
            {check.state === "reading" && "Checking that live trading is open and no stop is in progress…"}
            {check.state === "blocked" && check.line}
            {check.state === "ready" && "Live trading is open, no stop is in progress, and the order worker is running."}
          </div>
        )}
        {!keyOnly && key.ok && (
          <div style={{ marginTop: 8, fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.muted }}>
            Your wallet may ask for one more signature to confirm going live.
          </div>
        )}
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button type="button" onClick={onCancel} disabled={working} className="nx-tap"
            style={{ flex: 1, minHeight: 40, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 9999, color: C.text.fog, fontFamily: UI, fontSize: 13, cursor: working ? "default" : "pointer" }}>
            Stay on paper
          </button>
          <button type="button" onClick={onConfirm} disabled={!canGo} className="nx-tap"
            style={{ flex: 1, minHeight: 40, background: C.accent, border: `1px solid ${C.accent}`, borderRadius: 9999, color: C.canvas, fontFamily: UI, fontSize: 13, fontWeight: 600,
              opacity: canGo ? 1 : 0.5, cursor: canGo ? "pointer" : "default" }}>
            {busy ? (keyOnly ? "Switching on…" : "Going live…") : keyOnly ? "Switch on" : "Go live"}
          </button>
        </div>
      </div>
    </div>
  );
  return createPortal(body, document.body);
}
