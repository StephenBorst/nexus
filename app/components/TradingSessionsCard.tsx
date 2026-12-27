import { lazy, Suspense, useEffect, useState } from "react";
import { useLabWallet } from "@/hooks/useLabAuth";
import { endAllAgentSessions, agentSessionStatus } from "@/pages/lab/agentKeys";
import { errText } from "@/pages/lab/helpers";
import { Button } from "@/components/ui";
import { MonoFacts } from "@/components/MonoFacts";
import { C, S, UI, label, body, hint } from "@/config/theme";

// The trading key row (auth v2 PR 4b-2) loads on demand: its signing code rides no route's first load.
const TradingKeyRow = lazy(() => import("./TradingKeyRow"));

// Settings → trading sessions (auth v2 PR 4a, rules app/lib/agentSession.mjs). The Lab's agent buttons sign
// one 24h trading session a day per wallet and keep it on this device. "End all trading sessions" signs a
// fresh one and ends every older one, wherever it is (a lost phone, a copied browser profile).
// It does NOT switch off the older permanent agent signature: TradingKeyRow's "Old signature" does (4c).

export default function TradingSessionsCard() {
  const wallet = useLabWallet();
  const address = wallet?.address || null;
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 60_000); return () => clearInterval(t); }, []);
  void tick; // re-read once a minute and after the button, so the expiry line stays true
  const status = agentSessionStatus(address);

  async function endAll() {
    if (!address || busy) return;
    setBusy(true); setMsg(null);
    try {
      const r = await endAllAgentSessions(address, wallet);
      setMsg(r.line);
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
      setTick((n) => n + 1);
    }
  }

  return (
    <section className="nx-obsidian-card" style={{ margin: `${S.lg}px auto`, width: "calc(100% - 24px)", maxWidth: 960, minWidth: 0, boxSizing: "border-box", padding: S.lg }}>
      <div style={{ ...label, fontFamily: UI }}>Trading sessions</div>
      <p style={{ ...body, margin: `${S.sm}px 0` }}>
        Your agent buttons sign one trading session a day. It is kept on this device and expires after 24 hours. It
        can manage your agent; it can’t withdraw.
      </p>
      <p style={{ ...body, margin: `0 0 ${S.md}px` }} aria-live="polite"><MonoFacts line={status} /></p>
      <Button className="nx-pill-dark" style={{ borderRadius: 9999, background: undefined, border: undefined, minHeight: 40 }} onClick={endAll} disabled={!address || busy}>
        {busy ? "Waiting for your wallet…" : "End all trading sessions"}
      </Button>
      {msg && <p style={{ ...body, margin: `${S.md}px 0 0` }} role="status">{msg}</p>}
      <p style={{ ...hint, fontFamily: UI, fontSize: 11.5, letterSpacing: 0, textTransform: "none", color: C.text.muted, margin: `${S.md}px 0 0` }}>
        Ends every session this wallet signed before, on any device, and signs a fresh one here. Going live uses the
        session and your trading key below. The older permanent signature has its own switch, under Old signature.
      </p>
      <Suspense fallback={<p style={{ ...body, margin: `${S.lg}px 0 0` }}>Reading your trading key…</p>}>
        <TradingKeyRow />
      </Suspense>
    </section>
  );
}
