// Copy Trades tab (2026-11-14, borst: "Copy Trades tab"): your copies, grouped by the caller you copied. For each:
// their WHOLE graded record from the public feed (losses included, copies out), whether they're on the ranked board
// or why not, and where your copies of them stand. Rules app/lib/copyLeaders.mjs + feedRecord.mjs (tested).
// Never a "copy more" nudge; the record says it. Green/red = P&L and the side of the trade.
//
// 2026-11-26 (borst: "pick up Copy Trades"): a copy is private and the grader grades only public calls, so a copy's
// own status stayed "open" forever. Each copy now reads its ORIGINAL from the public feed (app/lib/copyMatch.mjs):
// the grader's outcome on the caller's plan, what you changed from it, and how late you copied. The caller's risk in
// R (/theses/process, the profile's own source) sits beside the record.
import { ArrowDown as LxArrowDown, ArrowUp as LxArrowUp, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { L as C, MONO, UI, sideColor } from "@/config/theme";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAccount } from "@orderly.network/hooks";
import { useLabStorage } from "@/hooks/useLabStorage";
import { useIsMobile } from "./useIsMobile";
import { STATUS_CONFIG } from "./styles";
import { effectiveStatus } from "./helpers";
import { EmptyState } from "./components";
import { bareTicker } from "@/utils/utils";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { feedRecords, recordLine } from "@/lib/feedRecord.mjs";
import { copyLeaders } from "@/lib/copyLeaders.mjs";
import { findOriginal, originalState, planDrift, driftLine, copyTiming, originalsLine } from "@/lib/copyMatch.mjs";
import { riskLines } from "@/lib/recordRisk.mjs";
import { callRR, fmtRR } from "@/lib/callMath.mjs";
import { CoinLink } from "@/components/CoinLink";

const AGENT_API = "https://og.nexustradinglabs.com";
const px = (v: number) => (Number.isFinite(v) && v > 0 ? `$${v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 2 : 4 })}` : "—");

type Rec = { graded: number; wins: number; netR: number };

export function CopiesView() {
  const isMobile = useIsMobile();
  const { state: accountState } = useAccount();
  const walletAddress = (accountState as { address?: string })?.address ?? null;
  const { theses } = useLabStorage(walletAddress);
  const navigate = useNavigate();
  const [records, setRecords] = useState<Map<string, Rec> | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [ranked, setRanked] = useState<Set<string>>(new Set());
  const [rowsBy, setRowsBy] = useState<Map<string, Record<string, unknown>[]>>(new Map()); // caller → their public calls
  const [risk, setRisk] = useState<Map<string, string[]>>(new Map()); // caller → the grader's risk lines

  const copiedTheses = useMemo(() => theses.filter((t) => t.copiedFromWallet || t.id.startsWith("copy_")), [theses]);

  useEffect(() => {
    if (!copiedTheses.length) return;
    let alive = true;
    (async () => {
      const [feed, board] = await Promise.all([
        sharedJson(`${AGENT_API}/feed`).catch(() => null),
        sharedJson(`${AGENT_API}/theses/leaderboard`).catch(() => null),
      ]);
      if (!alive) return;
      const rows = Array.isArray(feed?.feed) ? feed.feed.filter((t: { resolution?: boolean }) => !t.resolution) : [];
      setRecords(feedRecords(rows) as Map<string, Rec>);
      const nm = new Map<string, string>();
      for (const t of rows as { wallet?: string; displayName?: string }[]) if (t.wallet && t.displayName) nm.set(t.wallet.toLowerCase(), t.displayName);
      setNames(nm);
      setRanked(new Set(((board?.leaderboard ?? []) as { wallet?: string }[]).map((e) => String(e.wallet || "").toLowerCase())));
      const by = new Map<string, Record<string, unknown>[]>();
      for (const t of rows as Record<string, unknown>[]) {
        const w = String(t.wallet || "").toLowerCase();
        if (w) by.set(w, [...(by.get(w) ?? []), t]);
      }
      setRowsBy(by);
      // The grader's own risk in R per caller (the trader profile's source), at most 8 callers.
      const callers = [...new Set(copiedTheses.map((t) => String(t.copiedFromWallet || "").toLowerCase()).filter(Boolean))].slice(0, 8);
      const rk = new Map<string, string[]>();
      await Promise.all(callers.map(async (w) => {
        const p = await sharedJson(`${AGENT_API}/theses/process/${w}`).catch(() => null);
        if (p?.risk) rk.set(w, riskLines(p.risk) as string[]);
      }));
      if (alive) setRisk(rk);
    })();
    return () => { alive = false; };
  }, [copiedTheses.length]);

  const leaders = useMemo(
    () => copyLeaders(copiedTheses, records ?? new Map(), ranked, names) as {
      wallet: string; name: string | null; copies: typeof copiedTheses; mine: { open: number; won: number; stopped: number; invalid: number };
      record: Rec; ranked: boolean; why: string | null;
    }[],
    [copiedTheses, records, ranked, names],
  );

  return (
    <div className="nx-stagger">
      <div style={{ marginBottom: 16, paddingBottom: 12, borderBottom: `1px solid ${C.border}` }}>
        <div style={{ fontSize: 9, color: C.text.muted, fontFamily: MONO, letterSpacing: "0.18em", textTransform: "uppercase", marginBottom: 5 }}>Follow</div>
        <div style={{ fontFamily: UI, fontSize: 24, fontWeight: 600, color: C.text.bright, lineHeight: 1.1, letterSpacing: "-0.02em" }}>
          Copy Trades <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 400, color: C.text.muted, letterSpacing: "0.06em" }}>· {copiedTheses.length} copied</span>
        </div>
        <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, marginTop: 6, lineHeight: 1.5 }}>
          Each caller with their whole public record, losses included, beside your copies of them. A copy is private, so it
          is never settled on its own: each one shows how the original did, and what you changed from it.
        </div>
      </div>

      {copiedTheses.length === 0 ? (
        <EmptyState framed sans message="no copied calls yet" unlock="Hit COPY on any public call in the Feed and it lands here, beside the caller's whole public record." />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {leaders.map((l) => (
            <section key={l.wallet} className="nx-obsidian-card" style={{ padding: isMobile ? "12px 12px 6px" : "14px 16px 8px" }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <button type="button" onClick={() => navigate(`/feed/trader/${l.wallet}`)} className="nx-text-action"
                  style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color: C.text.bright, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
                  {l.name ?? `${l.wallet.slice(0, 6)}…${l.wallet.slice(-4)}`} <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
                </button>
                {l.ranked && <span style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.1em", color: C.canvas, background: C.accent, borderRadius: 999, padding: "2px 8px" }}>RANKED</span>}
              </div>
              <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, marginTop: 4 }}>
                {records ? `Whole record: ${recordLine(l.record)}` : "Reading their record…"}
              </div>
              {records && l.why && <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.muted, marginTop: 2 }}>{l.why}</div>}
              {(risk.get(l.wallet) ?? []).map((line) => <div key={line} style={{ fontFamily: UI, fontSize: 12.5, color: C.text.muted, marginTop: 2 }}>{line}</div>)}
              {(() => {
                const st = l.copies.map((t) => originalState(findOriginal(t, rowsBy.get(l.wallet) ?? [])));
                const line = records ? originalsLine(st) : null;
                return <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginTop: 4, marginBottom: 6 }}>Your copies: {l.copies.length}.{line ? ` ${line}` : ""}</div>;
              })()}
              {l.copies.map((t) => {
                const ticker = bareTicker(t.symbol);
                const orig = records ? findOriginal(t, rowsBy.get(l.wallet) ?? []) as (Record<string, unknown> & { id?: string }) | null : null;
                const os = records ? originalState(orig) : null;
                const drift = orig ? planDrift(t, orig) : [];
                const timing = orig ? copyTiming(t, orig) : null;
                // Your own row: only a status you set by hand (a private copy is never graded); else the original's.
                const own = effectiveStatus(t);
                const cfg = STATUS_CONFIG[own] ?? STATUS_CONFIG.ACTIVE;
                const rr = callRR(t);
                return (
                  <div key={t.id} style={{ padding: "9px 0", borderTop: `1px solid ${C.border}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: isMobile ? "wrap" : "nowrap" }}>
                    <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright }}><CoinLink coin={ticker}>{ticker}</CoinLink></span>
                    <span style={{ fontFamily: MONO, fontSize: 10, color: sideColor(t.direction), border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "2px 8px" }}>{t.direction === "LONG" ? <><LxArrowUp size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />LONG</> : <><LxArrowDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />SHORT</>}</span>
                    <span style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.muted, flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {px(t.entryPrice)} → {px(t.takeProfit1)} · stop {px(t.stopLoss)} · {fmtRR(rr)}
                    </span>
                    {t.actualPnl !== null && t.actualPnl !== undefined && effectiveStatus(t) !== "ACTIVE" && (
                      <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 600, color: t.actualPnl >= 0 ? C.pos : C.neg }}>{t.actualPnl >= 0 ? "+" : "−"}${Math.abs(t.actualPnl).toFixed(2)}</span>
                    )}
                    {own !== "ACTIVE" && <span style={{ fontFamily: MONO, fontSize: 9.5, padding: "2px 8px", borderRadius: 999, background: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color, flexShrink: 0 }}>{cfg.label}</span>}
                  </div>
                  {os && (
                    <div style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, marginTop: 4 }}>
                      <span style={{ color: C.text.bright }}>{os.line}</span>
                      {orig?.id && <> <button type="button" className="nx-text-action" onClick={() => navigate(`/feed/thesis/${l.wallet}/${orig.id}`)}
                        style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: C.text.fog, fontFamily: UI, fontSize: 12.5 }}>See it <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button></>}
                      {orig && <div style={{ color: drift.length ? C.text.fog : C.text.muted }}>{driftLine(drift)}{timing ? ` ${timing}` : ""}</div>}
                    </div>
                  )}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
