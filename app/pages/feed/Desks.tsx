// ◆ DESKS — teams ("clans") ranked by their COMBINED verifiable record.
// A desk's score = the aggregate of its members' public-price-graded calls (same
// trustless grading as the caller board) — so a desk can't fake its rank either.
// Create / join / leave are signed with the Nexus LAB signature (sendSigned: the connected wallet's provider, so
// WalletConnect and the Android app work), one desk per wallet (enforced server-side, routes-desks.mjs).
// Never the trading signature ('nexus-trading-key-v1', which seeds agent keys): this file used to sign it through an
// injected wallet, cache it, and send it here (fixed 2026-11-28; pinned by app/lib/desksAuth.test.mjs).
import { StripHead } from "@/components/ui/StripHead";
import { ORDER_LINES } from "@/lib/proofCopy.mjs";
import { useEffect, useState } from "react";
import { sendSigned, useLabWallet } from "@/hooks/useLabAuth";
import { LAB_SIGNAL as SIGNAL } from "@/config/theme";

const API_BASE = "https://og.nexustradinglabs.com";
const green = "#ededf0";

type Desk = {
  id: string; name: string; rank: number; members: number;
  calls: number; hitRate: number; avgR: number; totalR: number; score: number;
};

export default function Desks({ walletAddress }: { walletAddress: string | null }) {
  const wallet = useLabWallet();
  const [desks, setDesks] = useState<Desk[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [myDeskId, setMyDeskId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = () =>
    fetch(`${API_BASE}/desks`).then((r) => r.json())
      .then((d) => setDesks(Array.isArray(d?.desks) ? d.desks : []))
      .catch(() => setDesks([]));
  useEffect(() => { load(); }, []);

  // One signed POST through sendSigned (the Lab signature in the body; a 401 clears the cached one so the next tap
  // re-signs). null = the wallet didn't sign: nothing was sent.
  async function act(path: string, extra: Record<string, unknown>, okMsg: string) {
    if (!walletAddress) { setMsg("Connect your wallet first."); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await sendSigned(`${API_BASE}${path}`, "POST", walletAddress, wallet, { walletAddress, ...extra });
      if (!res) { setMsg("Sign the Nexus Lab message to change your desk. Nothing was changed."); return; }
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.ok) { setMsg(okMsg); setMyDeskId(d?.desk?.id ?? null); setName(""); setCreating(false); await load(); }
      else if (d.error === "already_in_desk") { setMyDeskId(d.deskId || null); setMsg("You’re already in a desk. Leave it first."); }
      else if (res.status === 401) setMsg("The signature was refused or ran out. Tap again to sign. Nothing was changed.");
      else if (d.error === "busy") setMsg("Another desk change is in flight. Try again.");
      else setMsg(d.hint || d.error || "That didn’t go through. Nothing was changed.");
    } catch (e) { setMsg((e as Error)?.message || "error"); }
    finally { setBusy(false); }
  }

  const create = () => { const n = name.trim(); if (n) void act("/desks", { name: n }, `Created “${n}”. Recruit your desk.`); };
  const join = (id: string) => act(`/desks/${encodeURIComponent(id)}/join`, {}, "Joined the desk.");
  const leave = (id: string) => act(`/desks/${encodeURIComponent(id)}/leave`, {}, "Left the desk.");

  // Keep the 0-desk empty state quiet until someone asks to start one (or real desks exist).
  if (desks === null) return null;
  if (desks.length === 0 && !creating) {
    return (
      <div style={{ marginTop: 10, marginBottom: 6 }}>
        <button
          type="button"
          onClick={() => setCreating(true)}
          style={{
            background: "none",
            border: "none",
            padding: "4px 0",
            fontFamily: "var(--nx-font-ui)",
            fontSize: 12.5,
            color: "#71717a",
            cursor: "pointer",
            textDecoration: "underline",
            textDecorationColor: "#33333a",
            textUnderlineOffset: 3,
          }}
        >
          Start a desk
        </button>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 16 }}>
      <StripHead
        title="Desks"
        sub={ORDER_LINES.desks}
        right={desks.length === 0 ? (
          <button
            type="button"
            onClick={() => { setCreating(false); setMsg(null); }}
            style={{ background: "none", border: "none", padding: "4px 0", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: "#71717a", cursor: "pointer" }}
          >
            Cancel
          </button>
        ) : undefined}
      />

      {/* Create */}
      <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
        <input
          className="nx-input"
          value={name} onChange={(e) => setName(e.target.value)} placeholder="Name your desk" maxLength={40}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button className="nx-btn nx-btn-primary" onClick={create} disabled={busy || !name.trim()} style={{ flexShrink: 0 }}>Create desk</button>
      </div>
      {msg && <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: SIGNAL.watch, marginBottom: 8 }}>{msg}</div>}

      {/* Leaderboard */}
      {desks.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {desks.map((d) => (
            <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 8, background: "#050608", border: "1px solid #232327", borderRadius: 12, padding: "8px 10px", overflowX: "auto" }}>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#52525b", flexShrink: 0, width: 22 }}>#{d.rank}</span>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, fontWeight: "bold", color: "#fff", flexShrink: 0 }}>{d.name}</span>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#71717a", flexShrink: 0 }}>{d.members}👤</span>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", flexShrink: 0 }}>{d.calls} calls · {d.hitRate}% · {d.totalR >= 0 ? "+" : ""}{d.totalR}R</span>
              {myDeskId === d.id
                ? <button onClick={() => leave(d.id)} disabled={busy} style={{ marginLeft: "auto", flexShrink: 0, background: "transparent", color: "#f7525f", border: "1px solid #33333a", borderRadius: 999, padding: "5px 9px", fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Leave</button>
                : <button onClick={() => join(d.id)} disabled={busy} style={{ marginLeft: "auto", flexShrink: 0, background: "#181b20", color: green, border: "1px solid #33333a", borderRadius: 999, padding: "5px 9px", fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Join</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
