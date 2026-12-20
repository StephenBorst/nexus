import { useEffect, useState } from "react";
import { useLabWallet } from "@/hooks/useLabAuth";
import { readKeyRow, registerTradingKey, removeTradingKey, type KeyRow } from "@/pages/lab/tradingKeyClient";
import { REMOVE_CONFIRM_LINE } from "@/lib/tradingKey.mjs";
import { errText } from "@/pages/lab/helpers";
import { Button } from "@/components/ui";
import { C, S, SIGNAL, label, body, hint } from "@/config/theme";

// Settings → trading key (auth v2 PR 4b-2, rules app/lib/tradingKey.mjs). Loaded on demand by
// TradingSessionsCard. Register / Rotate = the session, Orderly's key request ON ARBITRUM (the wallet is
// switched first), then one confirmation. Remove = the session + one confirmation, asked twice here.
// A Solana wallet gets a plain line and no button. Every string comes finished from keyRowView.

export default function TradingKeyRow() {
  const wallet = useLabWallet();
  const address = wallet?.address || null;
  const [row, setRow] = useState<KeyRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    readKeyRow(address).then((r) => { if (live) setRow(r); }).catch(() => { if (live) setRow(null); });
    return () => { live = false; };
  }, [address, tick]);

  async function run(job: "register" | "remove") {
    if (!address || busy) return;
    setBusy(true); setMsg(null); setConfirmRemove(false);
    try {
      const r = job === "remove" ? await removeTradingKey(address, wallet) : await registerTradingKey(address, wallet);
      setMsg(r.line);
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
      setTick((n) => n + 1);
    }
  }

  const actions = row?.actions || [];
  return (
    <div style={{ marginTop: S.lg, paddingTop: S.lg, borderTop: `1px solid ${C.border}` }}>
      <div style={label}>Trading key</div>
      <p style={{ ...body, margin: `${S.sm}px 0` }} aria-live="polite">{row ? row.line : "Reading your trading key…"}</p>
      {row?.warn && <p style={{ ...body, color: SIGNAL.watch, margin: `0 0 ${S.sm}px` }} role="status">{row.warn}</p>}
      {actions.length > 0 && !confirmRemove && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: S.sm }}>
          {(actions.includes("register") || actions.includes("rotate")) && (
            <Button onClick={() => run("register")} disabled={busy}>
              {busy ? "Waiting for your wallet…" : actions.includes("rotate") ? "Rotate key" : "Register trading key"}
            </Button>
          )}
          {actions.includes("remove") && (
            <Button variant="ghost" onClick={() => setConfirmRemove(true)} disabled={busy}>Remove key</Button>
          )}
        </div>
      )}
      {confirmRemove && (
        <div>
          <p style={{ ...body, margin: `0 0 ${S.sm}px` }}>{REMOVE_CONFIRM_LINE}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: S.sm }}>
            <Button onClick={() => run("remove")} disabled={busy}>Yes, remove the key</Button>
            <Button variant="ghost" onClick={() => setConfirmRemove(false)} disabled={busy}>Keep it</Button>
          </div>
        </div>
      )}
      {msg && <p style={{ ...body, margin: `${S.md}px 0 0` }} role="status">{msg}</p>}
      {row?.note && <p style={{ ...hint, margin: `${S.md}px 0 0` }}>{row.note}</p>}
      {(actions.includes("register") || actions.includes("rotate")) && (
        <p style={{ ...hint, margin: `${S.sm}px 0 0` }}>
          Your wallet is asked to switch to Arbitrum first: Orderly signs keys there. The key can trade; it can’t withdraw on its own.
        </p>
      )}
    </div>
  );
}
