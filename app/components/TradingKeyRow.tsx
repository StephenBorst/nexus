import { useEffect, useState } from "react";
import { useLabWallet } from "@/hooks/useLabAuth";
import { readKeySettings, registerTradingKey, removeTradingKey, turnOffOldSignature, type KeyRow, type OldSignature } from "@/pages/lab/tradingKeyClient";
import { REMOVE_CONFIRM_LINE, OLD_SIG_CONFIRM_LINE, OLD_SIG_OFF_VIEW } from "@/lib/tradingKey.mjs";
import { errText } from "@/pages/lab/helpers";
import { Button } from "@/components/ui";
import { MonoFacts } from "@/components/MonoFacts";
import { C, S, SIGNAL, UI, label, body, hint } from "@/config/theme";

// Settings → trading key (auth v2 PR 4b-2, rules app/lib/tradingKey.mjs). Loaded on demand by
// TradingSessionsCard. Register / Rotate = the session, Orderly's key request ON ARBITRUM (the wallet is
// switched first), then one confirmation. Remove = the session + one confirmation, asked twice here.
// A Solana wallet gets a plain line and no button. Every string comes finished from keyRowView.
// "Old signature" (4c) = the permanent signature older versions used: one permanent switch, asked twice.

// Obsidian Mercury: undefined lets the pill class paint over Button's inline fill and border.
const darkPill = { borderRadius: 9999, background: undefined, border: undefined, minHeight: 40 };
const heading = { ...label, fontFamily: UI };
const fine = { ...hint, fontFamily: UI, fontSize: 11.5, letterSpacing: 0, color: C.text.muted };
const prose = { ...body, overflowWrap: "anywhere" as const };

export default function TradingKeyRow() {
  const wallet = useLabWallet();
  const address = wallet?.address || null;
  const [row, setRow] = useState<KeyRow | null>(null);
  const [oldRead, setOld] = useState<OldSignature>(null);
  const [offFor, setOffFor] = useState<string | null>(null); // the wallet the server just confirmed off: a re-read can lag a minute
  const [busy, setBusy] = useState(false);
  const [confirmOld, setConfirmOld] = useState(false);
  const [oldMsg, setOldMsg] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    readKeySettings(address).then((r) => { if (live) { setRow(r.row); setOld(r.old); } }).catch(() => { if (live) { setRow(null); setOld(null); } });
    return () => { live = false; };
  }, [address, tick]);

  async function run(job: "register" | "remove") {
    if (!address || busy) return;
    setBusy(true); setMsg(null); setConfirmRemove(false);
    try {
      const r = job === "remove" ? await removeTradingKey(address, wallet) : await registerTradingKey(address, wallet);
      setMsg(r.line);
      if (r.ok && r.data?.oldSignature?.off) setOffFor(address);
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
      setTick((n) => n + 1);
    }
  }

  // A question or an answer about one wallet never carries over to the next.
  useEffect(() => { setConfirmRemove(false); setConfirmOld(false); setMsg(null); setOldMsg(null); }, [address]);

  async function turnOffOld() {
    if (!address || busy) return;
    setBusy(true); setOldMsg(null); setConfirmOld(false);
    try {
      const r = await turnOffOldSignature(address, wallet);
      if (r.ok) { setOffFor(address); return; } // the row itself now says it's off
      setOldMsg(r.line);
      setTick((n) => n + 1);
    } catch (e) {
      setOldMsg(errText(e));
    } finally {
      setBusy(false);
    }
  }

  const old = oldRead && offFor === address ? OLD_SIG_OFF_VIEW : oldRead;
  const actions = row?.actions || [];
  return (
    <div style={{ marginTop: S.lg, paddingTop: S.lg, borderTop: `1px solid ${C.border}` }}>
      <div style={heading}>Trading key</div>
      <p style={{ ...prose, margin: `${S.sm}px 0` }} aria-live="polite">{row ? <MonoFacts line={row.line} /> : "Reading your trading key…"}</p>
      {row?.warn && <p style={{ ...body, color: SIGNAL.watch, margin: `0 0 ${S.sm}px` }} role="status"><MonoFacts line={row.warn} /></p>}
      {actions.length > 0 && !confirmRemove && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: S.sm }}>
          {(actions.includes("register") || actions.includes("rotate")) && (
            <Button variant="primary" style={{ minHeight: 40 }} onClick={() => run("register")} disabled={busy}>
              {busy ? "Waiting for your wallet…" : actions.includes("rotate") ? "Rotate key" : "Register trading key"}
            </Button>
          )}
          {actions.includes("remove") && (
            <Button className="nx-pill-dark" style={darkPill} onClick={() => setConfirmRemove(true)} disabled={busy}>Remove key</Button>
          )}
        </div>
      )}
      {confirmRemove && (
        <div>
          <p style={{ ...body, margin: `0 0 ${S.sm}px` }}>{REMOVE_CONFIRM_LINE}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: S.sm }}>
            <Button className="nx-pill-dark" style={darkPill} onClick={() => run("remove")} disabled={busy}>Yes, remove the key</Button>
            <Button className="nx-pill-dark" style={darkPill} onClick={() => setConfirmRemove(false)} disabled={busy}>Keep it</Button>
          </div>
        </div>
      )}
      {msg && <p style={{ ...body, margin: `${S.md}px 0 0` }} role="status">{msg}</p>}
      {row?.note && <p style={{ ...fine, margin: `${S.md}px 0 0` }}>{row.note}</p>}
      {(actions.includes("register") || actions.includes("rotate")) && (
        <p style={{ ...fine, margin: `${S.sm}px 0 0` }}>
          Your wallet is asked to switch to Arbitrum first: Orderly signs keys there. The key can trade; it can’t withdraw on its own.
        </p>
      )}
      {old && (
        <div style={{ marginTop: S.lg, paddingTop: S.lg, borderTop: `1px solid ${C.border}` }}>
          <div style={heading}>Old signature</div>
          <p style={{ ...body, margin: `${S.sm}px 0` }} aria-live="polite">{old.line}</p>
          {old.warn && <p style={{ ...body, color: SIGNAL.watch, margin: `0 0 ${S.sm}px` }}>{old.warn}</p>}
          {old.canRetire && !confirmOld && (
            <Button className="nx-pill-dark" style={darkPill} onClick={() => setConfirmOld(true)} disabled={busy}>Turn off old signature</Button>
          )}
          {old.canRetire && confirmOld && (
            <div>
              <p style={{ ...body, margin: `0 0 ${S.sm}px` }}>{OLD_SIG_CONFIRM_LINE}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: S.sm }}>
                <Button className="nx-pill-dark" style={darkPill} onClick={turnOffOld} disabled={busy}>Yes, turn it off</Button>
                <Button className="nx-pill-dark" style={darkPill} onClick={() => setConfirmOld(false)} disabled={busy}>Keep it</Button>
              </div>
            </div>
          )}
          {oldMsg && <p style={{ ...body, margin: `${S.md}px 0 0` }} role="status">{oldMsg}</p>}
        </div>
      )}
    </div>
  );
}
