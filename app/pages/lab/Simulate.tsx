// ── SIMULATION (Miroshark) — pay-per-sim, polls to completion ─────────────────
// Shared across the Lab (THE READ, the Mispriced fade, the Conviction Scanner, any setup).
// Runs the paid Miroshark sim via our x402 proxy (POST /wargame {run:true, walletSig}). It's
// PAY-PER-SIM: 1 credit ($1) per run — the run is gated on the wallet's sim-credit balance,
// so it's self-funding (users buy credits in USDC/$NEXUS; the operator's wallet does the x402).
// The run is ASYNC → we poll /wargame/status, stream live progress, then link the report.
// Synthetic — a thinking tool to pressure-test the trade, NEVER a signal. Two-step + gated.
// A paid run outlives the card (app/lib/simRuns.mjs): reopening it resumes the poll.
import { ArrowUpRight as LxArrowUpRight, X as LxX } from "lucide-react";
import { useState, useEffect } from "react";
import { useAccount } from "@orderly.network/hooks";
import { C } from "@/config/theme";
import { simRunKey, loadSimRun, saveSimRun } from "@/lib/simRuns.mjs";
import { AGENT_API } from "./agentTypes";
import { agentAuthed } from "./agentKeys";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { useLabWallet } from "@/hooks/useLabAuth";
import { notQueuedText, noReplyText, runFailedText } from "@/lib/simOutcome.mjs";
import { apiErrorText } from "@/lib/apiError.mjs";

const MF = "var(--nx-font-mono)";
const SIM_RECEIVER = "0x06cD9c281E6ab09906B46a10e059F2770EfdE49A"; // subs/AI/sim revenue receiver
type SimResult = { scenario?: string; enabled?: boolean; ran?: unknown; error?: string; disclaimer?: string; job?: { status_url?: string; data?: { status_url?: string } } };
type Prog = { stage?: string; progress?: number; message?: string };
type Done = { shareUrl?: string; message?: string; error?: string; note?: string };
type SavedRun = { statusUrl: string; startedAt: number; done?: Done };
// localStorage can throw on access (private mode, blocked site data) — never let that break a run.
const store = (): Storage | null => { try { return window.localStorage; } catch { return null; } };
const loadRun = (key: string | null) => loadSimRun(store(), key) as SavedRun | null;
const saveRun = (key: string | null, run: SavedRun) => saveSimRun(store(), key, run);

export function Simulate({ body, label = "◆ Simulate", wallet: walletProp }: { body: Record<string, unknown>; label?: string; wallet?: string | null }) {
  // Callers that don't pass a wallet (the macro board) still run for a connected user.
  const { state: acct } = useAccount();
  const wallet = walletProp || (acct as { address?: string })?.address?.toLowerCase() || null;
  const labWallet = useLabWallet(); // the connected wallet signs (WalletConnect / embedded too)
  const key: string | null = simRunKey(wallet, label, body);
  const [saved, setSaved] = useState<SavedRun | null>(null);
  const [state, setState] = useState<"idle" | "building" | "preview" | "running" | "done">("idle");
  const [res, setRes] = useState<SimResult | null>(null);
  const [statusUrl, setStatusUrl] = useState<string | null>(null);
  const [prog, setProg] = useState<Prog | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [credits, setCredits] = useState<number | null>(null);
  const [price, setPrice] = useState(1);
  const [needBuy, setNeedBuy] = useState(false);
  const [buyChain, setBuyChain] = useState<"arbitrum" | "base">("arbitrum");
  const [buyTx, setBuyTx] = useState("");
  const [buyMsg, setBuyMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshCredits = () => { if (wallet) fetch(`${AGENT_API}/sim/credits/${wallet.toLowerCase()}`).then((r) => r.json()).then((d) => { setCredits(Number(d?.credits) || 0); if (d?.priceUsd) setPrice(Number(d.priceUsd)); }).catch(() => {}); };

  const build = () => {
    setState("building");
    fetch(`${AGENT_API}/wargame`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((d: SimResult) => { setRes(d); setState("preview"); refreshCredits(); })
      .catch(() => { setRes({ error: "couldn't build the scenario" }); setState("preview"); });
  };

  const runPaid = async () => {
    if (!wallet) { setNeedBuy(false); setDone({ error: "connect a wallet to run a simulation" }); setState("done"); return; }
    setState("running"); setProg(null); setDone(null); setNeedBuy(false);
    // The wallet is proven by the 24h trading session (auth v2 PR 4b-3; /wargame takes it since 4b-1), not the
    // permanent signature. walletSig only if the server has sessions switched off.
    let r: { ok: boolean; status: number; data: unknown; unknown?: boolean };
    try {
      r = await agentAuthed(wallet, labWallet, false, (auth) => agentRequest(`${AGENT_API}/wargame`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, run: true, walletAddress: wallet, ...auth }),
      }, { timeoutMs: 60_000 }));
    } catch (e) { setDone({ error: notQueuedText(e instanceof Error && e.message ? e.message : "A signature is needed to run") }); setState("done"); return; }
    if (r.unknown) { setDone({ error: noReplyText() }); setState("done"); refreshCredits(); return; }
    const d = (r.data || {}) as SimResult & { credits?: number };
    const su = d?.job?.status_url || d?.job?.data?.status_url;
    if (d?.ran === "queued" && su) { const run = { statusUrl: su, startedAt: Date.now() }; saveRun(key, run); setSaved(run); setStatusUrl(su); return; } // → polling effect
    if (r.status === 402) { setCredits(0); setNeedBuy(true); setState("preview"); return; } // out of credits → buy
    setDone({ error: notQueuedText(d?.error) }); setState("done");
  };

  const verifyBuy = () => {
    const tx = buyTx.trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) { setBuyMsg("Paste a valid transaction hash (0x…)."); return; }
    setBusy(true); setBuyMsg("Verifying payment on-chain…");
    fetch(`${AGENT_API}/sim/credits/verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ txHash: tx, chain: buyChain }) })
      .then((r) => r.json()).then((d) => {
        setBusy(false);
        if (d?.ok) { setCredits(Number(d.credits) || 0); setBuyMsg(`✓ Added ${d.added} credit${d.added === 1 ? "" : "s"}. ${d.credits} total. Run it.`); setNeedBuy(false); setBuyTx(""); }
        else setBuyMsg(apiErrorText(d, "verification failed"));
      })
      .catch(() => { setBusy(false); setBuyMsg("verify failed. Try again"); });
  };

  useEffect(() => { refreshCredits(); }, [wallet]); // eslint-disable-line react-hooks/exhaustive-deps

  // A run this wallet paid for on this scenario: still going → reopen on its progress.
  useEffect(() => {
    const run = loadRun(key);
    setSaved(run);
    if (run && !run.done) { setStatusUrl(run.statusUrl); setProg(null); setDone(null); setState("running"); }
  }, [key]);

  // Poll the async run to completion, streaming live progress.
  useEffect(() => {
    if (!statusUrl || state !== "running") return;
    let stop = false, tries = 0;
    const tick = async () => {
      if (stop) return;
      try {
        const j = await fetch(`${AGENT_API}/wargame/status?url=${encodeURIComponent(statusUrl)}`).then((r) => r.json());
        if (stop) return; // this run was replaced or the card closed while the read was in flight
        const x = (j && j.data) || {};
        setProg({ stage: x.current_stage, progress: x.progress, message: x.message });
        const finish = (d: Done) => { const run = { statusUrl, startedAt: saved?.startedAt ?? Date.now(), done: d }; saveRun(key, run); setSaved(run); setDone(d); setState("done"); };
        if (x.status === "completed" || x.completed_at) { finish({ shareUrl: x.share_url, message: x.message }); refreshCredits(); return; }
        if (x.status === "failed" || x.error) { finish({ error: runFailedText(x.error) }); return; }
      } catch { /* transient. Keep polling */ }
      // Not an error: the run is still going and stays saved. Reopening the card picks it up.
      if (++tries > 90) { setDone({ note: "Still running. Reopen this card later to pick it back up." }); setState("done"); return; }
      if (!stop) setTimeout(tick, 5000);
    };
    tick();
    return () => { stop = true; };
  }, [statusUrl, state]); // eslint-disable-line react-hooks/exhaustive-deps

  if (state === "idle") {
    const idleBtn = (
      <button type="button" onClick={build} className="nx-press"
        style={{ color: C.text.fog, background: "transparent", border: `1px solid ${C.borderStrong}`, borderRadius: 3, padding: "3px 10px", fontFamily: "var(--nx-font-ui)", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}
        title="Pressure-test this trade — 25 AI agents react across markets and communities over 10 rounds (1 credit)">{label}</button>
    );
    if (!saved || saved.done?.error) return idleBtn;
    const small = { color: C.text.muted, background: "transparent", border: "none", padding: 0, fontFamily: MF, fontSize: 9.5, cursor: "pointer", textDecoration: "none", whiteSpace: "nowrap" } as const;
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {idleBtn}
        {!saved.done
          ? <button type="button" onClick={() => { setStatusUrl(saved.statusUrl); setProg(null); setDone(null); setState("running"); }} style={small}>sim running · resume</button>
          : saved.done.shareUrl ? <a href={saved.done.shareUrl} target="_blank" rel="noopener noreferrer" style={small}>last report <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a> : null}
      </span>
    );
  }

  const linkBtn = { color: C.text.bright, background: "transparent", border: `1px solid ${C.borderStrong}`, borderRadius: 3, padding: "4px 12px", fontFamily: MF, fontSize: 10.5, cursor: "pointer", textDecoration: "none", display: "inline-block" } as const;

  return (
    <div style={{ width: "100%", marginTop: 8, border: `1px solid ${C.border}`, borderRadius: 6, background: C.inset, padding: "10px 12px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
        <span style={{ color: C.text.fog, fontFamily: MF, fontSize: 9, letterSpacing: "0.14em" }}>◆ SIMULATION</span>
        {credits != null && <span style={{ color: C.text.muted, fontFamily: MF, fontSize: 9 }}>{credits} credit{credits === 1 ? "" : "s"}</span>}
        <button type="button" onClick={() => { setState("idle"); setStatusUrl(null); setNeedBuy(false); }} style={{ marginLeft: "auto", color: C.text.muted, background: "transparent", border: "none", fontFamily: "var(--nx-font-ui)", fontSize: 12, cursor: "pointer" }}><LxX size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></button>
      </div>

      {state === "building" && <div style={{ color: C.text.muted, fontFamily: MF, fontSize: 10 }}>building scenario…</div>}

      {res?.scenario && state !== "building" && (
        <div style={{ color: C.text.bright, fontSize: 12, lineHeight: 1.5, marginBottom: 8 }}>{res.scenario}</div>
      )}

      {/* Buy-credits panel — shown when out of credits (manual txHash verify, same rail as PRO). */}
      {needBuy && (
        <div style={{ border: `1px solid ${C.borderStrong}`, borderRadius: 5, padding: "9px 10px", marginBottom: 8 }}>
          <div style={{ color: C.text.bright, fontFamily: MF, fontSize: 10.5, fontWeight: 700, marginBottom: 5 }}>Out of sim credits — 1 credit (${price}) per run</div>
          <div style={{ color: C.text.fog, fontSize: 11, lineHeight: 1.5, marginBottom: 7 }}>
            Send {buyChain === "arbitrum" ? `≥ ${price} USDC on Arbitrum` : `≥ $${price} of $NEXUS on Base`} to <span style={{ color: C.text.bright, wordBreak: "break-all" }}>{SIM_RECEIVER}</span> (${price} = 1 credit, buy any amount), then paste the tx below.
          </div>
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            {(["arbitrum", "base"] as const).map((ch) => (
              <button key={ch} onClick={() => setBuyChain(ch)} style={{ ...linkBtn, fontSize: 9.5, padding: "3px 9px", color: buyChain === ch ? C.text.bright : C.text.faint, borderColor: buyChain === ch ? C.borderStrong : C.border, cursor: "pointer" }}>{ch === "arbitrum" ? "USDC · Arbitrum" : "$NEXUS · Base"}</button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <input value={buyTx} onChange={(e) => setBuyTx(e.target.value)} placeholder="0x… transaction hash" spellCheck={false}
              style={{ flex: 1, minWidth: 160, background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 3, padding: "5px 8px", color: C.text.bright, fontFamily: MF, fontSize: 10 }} />
            <button type="button" onClick={verifyBuy} disabled={busy} className="nx-press" style={{ ...linkBtn, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}>Verify payment</button>
          </div>
          {buyMsg && <div style={{ color: buyMsg.startsWith("✓") ? C.pos : C.text.fog, fontFamily: MF, fontSize: 9.5, marginTop: 6, lineHeight: 1.4 }}>{buyMsg}</div>}
        </div>
      )}

      {state === "preview" && (res?.enabled
        ? <button type="button" onClick={runPaid} className="nx-press" style={{ ...linkBtn, cursor: "pointer" }}>▶ Run simulation{credits != null && credits > 0 ? " (1 credit)" : ""}</button>
        : <div style={{ color: C.text.muted, fontFamily: MF, fontSize: 9.5, lineHeight: 1.5 }}>Live simulation is switching on shortly. Check back.</div>)}

      {state === "running" && (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span className="nx-live-dot" style={{ flexShrink: 0 }} />
            <span style={{ color: C.text.fog, fontFamily: MF, fontSize: 10 }}>{prog?.stage ? `${prog.stage}…` : "running simulation — 25 agents reacting hour by hour…"}</span>
            {typeof prog?.progress === "number" && <span style={{ marginLeft: "auto", color: C.text.bright, fontFamily: MF, fontSize: 10, fontWeight: 700 }}>{prog.progress}%</span>}
          </div>
          {typeof prog?.progress === "number" && (
            <div style={{ height: 3, background: C.border, borderRadius: 2, overflow: "hidden", marginBottom: 6 }}>
              <div style={{ height: "100%", width: `${Math.max(3, prog.progress)}%`, background: C.pos, transition: "width 0.5s ease" }} />
            </div>
          )}
          {prog?.message && <div style={{ color: C.text.muted, fontFamily: MF, fontSize: 9, lineHeight: 1.5 }}>{String(prog.message).slice(0, 140)}</div>}
        </div>
      )}

      {state === "done" && (done?.note
        ? <div style={{ color: C.text.fog, fontFamily: MF, fontSize: 10, lineHeight: 1.5 }}>{done.note}</div>
        : done?.error
        ? <div style={{ color: C.neg, fontFamily: MF, fontSize: 10 }}>{done.error}</div>
        : (
          <div>
            <div style={{ color: C.pos, fontFamily: MF, fontSize: 11, fontWeight: 700, marginBottom: 6 }}>✓ Simulation complete</div>
            {done?.message && done.message !== "completed" && <div style={{ color: C.text.bright, fontSize: 12, lineHeight: 1.55, marginBottom: 8 }}>{String(done.message)}</div>}
            {done?.shareUrl && <a href={done.shareUrl} target="_blank" rel="noopener noreferrer" style={linkBtn}>View full report <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a>}
          </div>
        ))}

      <div style={{ color: C.text.muted, fontFamily: MF, fontSize: 8.5, lineHeight: 1.5, marginTop: 8 }}>{res?.disclaimer || "Synthetic simulation. A thinking tool to pressure-test the trade, not a signal."}</div>
    </div>
  );
}
