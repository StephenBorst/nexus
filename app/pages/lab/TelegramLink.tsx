/**
 * Link Telegram — the deep link carries a one-time code, never the wallet address.
 *
 * The bot used to link whatever address it was sent, so anyone could send "/start <your wallet>"
 * and take your agent alerts. Now the wallet signs (its Lab signature, the same one saves use), the
 * worker hands back a code that lasts 10 minutes and links once (workers/nexus-lab-api/
 * routes-telegram.mjs), and only then does the "Open Telegram" link appear: two taps, because a
 * link opened after an await is blocked by most phone browsers.
 */
import { ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { useState } from "react";
import { sendSigned, useLabWallet } from "@/hooks/useLabAuth";
import { AGENT_API, TG_BOT } from "./agentTypes";
import { LAB_SIGNAL as SIGNAL } from "@/config/theme";

type Ready = { url: string; command: string };

const btn = {
  fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, textDecoration: "none",
  color: "#ededf0", minHeight: 36, padding: "0 14px", borderRadius: 9999,
  flexShrink: 0, cursor: "pointer",
} as const;

export function useTelegramLink(wallet: string) {
  const labWallet = useLabWallet();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setError(null);
    const r = await sendSigned(`${AGENT_API}/tg/link`, "POST", wallet, labWallet, { wallet });
    setBusy(false);
    if (!r) { setError("Sign with your wallet to make a link."); return; }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d?.url) { setError(d?.reason === "wrong_signer" ? "Switch your wallet to this account." : "Couldn't make a link. Try again."); return; }
    setReady({ url: d.url, command: d.command });
  };
  return { busy, ready, error, start };
}

/** The Agent tab card's control: Link → sign → Open Telegram, with the /start fallback. */
export function TelegramLinkPanel({ wallet, linked }: { wallet: string; linked: boolean }) {
  const { busy, ready, error, start } = useTelegramLink(wallet);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {linked && !ready && (
          <a href={`https://t.me/${TG_BOT}`} target="_blank" rel="noopener noreferrer" className="nx-pill-dark" style={btn}>Manage <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a>
        )}
        {ready ? (
          <a href={ready.url} target="_blank" rel="noopener noreferrer" className="nx-pill-dark" style={btn}>Open Telegram <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a>
        ) : (
          <button type="button" className="nx-pill-dark" onClick={start} disabled={busy} style={{ ...btn, opacity: busy ? 0.6 : 1 }}>
            {busy ? "Sign in wallet…" : linked ? "Link another chat" : "Link Telegram"}
          </button>
        )}
      </div>
      {(ready || error) && (
        <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #232327", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", width: "100%" }}>
          {error ? (
            <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: SIGNAL.watch, lineHeight: 1.45 }}>{error}</span>
          ) : ready && (
            <>
              <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: "#a1a1aa", lineHeight: 1.45, flex: 1, minWidth: 150 }}>
                Works once, for 10 minutes. Link not opening Telegram? Open <b style={{ color: "#ededf0" }}>@{TG_BOT}</b> in Telegram and send this:
              </span>
              <button
                type="button"
                className="nx-pill-dark"
                onClick={() => {
                  navigator.clipboard?.writeText(ready.command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {});
                }}
                style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, fontWeight: 600, color: copied ? "#ededf0" : "#d4d4d8",
                  minHeight: 34, padding: "0 12px", borderRadius: 9999, flexShrink: 0 }}>
                {copied ? "Copied ✓" : "Copy /start command"}
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}

/** The small ALERTS button on an active call card: same flow, one line. */
export function TelegramAlertsButton({ wallet }: { wallet: string }) {
  const { busy, ready, error, start } = useTelegramLink(wallet);
  const style = { fontFamily: "var(--nx-font-ui)", fontSize: 11, fontWeight: 600, color: "#ededf0", textDecoration: "none", minHeight: 36, padding: "0 12px", borderRadius: 9999, flexShrink: 0 } as const;
  if (ready) return <a href={ready.url} target="_blank" rel="noopener noreferrer" className="nx-pill-dark" style={style} title="Works once, for 10 minutes">Open Telegram <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a>;
  return (
    <button type="button" className="nx-pill-dark" onClick={start} disabled={busy} title={error || "Telegram alerts for this wallet"} style={{ ...style, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>
      {busy ? "Sign…" : error ? "Alerts · Retry" : "Alerts"}
    </button>
  );
}
