/**
 * The "PHONE ALERTS" block at the bottom of the ◆ SIGNALS bell (SignalsNavButton — the bell that is
 * actually in the nav; NotificationBell.tsx is not mounted anywhere). Switch alerts on for this device,
 * pick which ones, send a test. Hidden until the server's push key is set (push.mjs).
 */
import { useEffect, useRef, useState } from "react";
import { C } from "@/config/theme";
import { useLabWallet } from "@/hooks/useLabAuth";
import {
  pushStatus, enablePush, repairPush, disablePush, updatePushTopics, sendTestPush, savedTopics,
  type PushStatus, type PushTopics,
} from "@/lib/pushAlerts";

const TOPIC_ROWS: { key: keyof PushTopics; label: string }[] = [
  { key: "calls", label: "Your calls, when settled" },
  { key: "agent", label: "Your agent opens or closes a trade" },
  { key: "following", label: "New calls from callers you follow" },
  { key: "social", label: "Comments, follows, copies" },
  { key: "markets", label: "Coins you watch change (pick them in a coin’s panel)" },
  { key: "wallets", label: "Wallets you star on Smart Money open or close" },
  { key: "prices", label: "Price alerts you set (each alert has its own switch too)" },
];

const label: React.CSSProperties = { fontFamily: "var(--nx-font-ui)", fontSize: 10.5, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: C.text.muted };
const line: React.CSSProperties = { fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.fog, lineHeight: 1.48 };
const btnStyle = (primary: boolean): React.CSSProperties => ({
  color: primary ? C.text.bright : C.text.fog,
  fontWeight: primary ? 600 : 500,
  cursor: "pointer",
});

export default function PushAlertsPanel({ wallet }: { wallet: string | null }) {
  const labWallet = useLabWallet();
  // A fresh object every render: read it through a ref so the status check runs per wallet, not per render.
  const labWalletRef = useRef(labWallet);
  labWalletRef.current = labWallet;
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [topics, setTopics] = useState<PushTopics>(() => savedTopics());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>("");

  useEffect(() => {
    let live = true;
    (async () => {
      let s = await pushStatus();
      // The device thinks it's on but the server has no record of it: re-register quietly with the
      // signature the app already holds (never prompts). If that can't be done, the panel says so.
      if (s === "stale" && wallet && (await repairPush(wallet, labWalletRef.current))) s = await pushStatus();
      if (live) setStatus(s);
    })();
    return () => { live = false; };
  }, [wallet]);

  // Dark until the server can send, and silent while it's still checking.
  if (!status || status === "off-server") return null;

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, okNote = "") => {
    setBusy(true); setNote("");
    try {
      const r = await fn();
      setNote(r.ok ? okNote : r.error || "Something went wrong.");
    } finally {
      setStatus(await pushStatus());
      setBusy(false);
    }
  };

  const toggleTopic = (k: keyof PushTopics) => {
    const next = { ...topics, [k]: !topics[k] };
    setTopics(next);
    if (status === "on" && wallet) run(() => updatePushTopics(wallet, labWallet, next), "Saved.");
  };

  return (
    <div style={{ padding: "12px 15px 14px", borderTop: "1px solid rgba(255,255,255,0.06)", display: "grid", gap: 8 }}>
      <span style={label}>Phone alerts</span>

      {status === "unsupported" && <div style={line}>This browser can’t show alerts. The Android app and Chrome can.</div>}
      {status === "blocked" && <div style={line}>Notifications are blocked for this site. Allow them in the browser’s site settings, then come back.</div>}

      {(status === "off" || status === "stale") && !wallet && (
        <div style={line}>Connect a wallet to get alerts on this device: your calls when settled, your agent’s trades.</div>
      )}

      {status === "on" && !wallet && (
        <>
          <div style={line}>On for this device. Connect a wallet to change which alerts you get.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="nx-pill-silver nx-bell-action" disabled={busy} style={btnStyle(true)} onClick={() => run(sendTestPush, "Test sent.")}>Send test</button>
            <button type="button" className="nx-pill-dark nx-bell-action" disabled={busy} style={btnStyle(false)} onClick={() => run(async () => { await disablePush(); return { ok: true }; }, "Off.")}>Turn off</button>
          </div>
        </>
      )}

      {(status === "off" || status === "stale" || status === "on") && wallet && (
        <>
          <div style={line}>
            {status === "on" ? "On for this device."
              : status === "stale" ? "This device lost its link to alerts. Turn them on again."
              : "Get an alert on this device when:"}
          </div>
          <div style={{ display: "grid", gap: 4 }}>
            {TOPIC_ROWS.map((t) => (
              <label key={t.key} style={{ ...line, display: "flex", gap: 8, alignItems: "center", cursor: busy ? "default" : "pointer" }}>
                <input type="checkbox" checked={topics[t.key]} disabled={busy} onChange={() => toggleTopic(t.key)} style={{ accentColor: C.accent, margin: 0 }} />
                {t.label}
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {status !== "on" ? (
              <button type="button" className="nx-pill-silver nx-bell-action" disabled={busy} style={btnStyle(true)} onClick={() => wallet && run(() => enablePush(wallet, labWallet, topics), "On. Send a test to check.")}>
                {busy ? "Turning on…" : "Turn on"}
              </button>
            ) : (
              <>
                <button type="button" className="nx-pill-silver nx-bell-action" disabled={busy} style={btnStyle(true)} onClick={() => run(sendTestPush, "Test sent.")}>Send test</button>
                <button type="button" className="nx-pill-dark nx-bell-action" disabled={busy} style={btnStyle(false)} onClick={() => run(async () => { await disablePush(); return { ok: true }; }, "Off.")}>Turn off</button>
              </>
            )}
          </div>
        </>
      )}
      {note && <div style={{ ...line, color: C.text.muted }}>{note}</div>}
    </div>
  );
}
