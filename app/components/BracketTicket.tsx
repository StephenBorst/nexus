// THE BRACKET TICKET (borst 2026-12-11, proposal #4; PR 2 of 4: on screen, reads + preview, NO orders). One tap from a
// Hero Table row's "Bracket" or the coin panel's own button. It reads the 4h ATR, the mark, this market's order rules and
// your Orderly account, then shows the house contract's levels, the size your dollar risk buys and your book after the
// trade. Every number and word comes from app/lib/bracketView.mjs (rules in bracketTicket.mjs); this file formats
// nothing and computes nothing. Any source that doesn't read is named. The button is OFF: placing orders is the next PR.
// Ink only (no green / red: nothing here is P&L), sides in ink, one column so it fits a 360 px phone.
import { useState } from "react";
import { C, MONO, UI, RADIUS } from "@/config/theme";
import { useBracketTicket } from "@/hooks/useBracketTicket";
import { useReadBlock } from "@/components/ReadBlock";
import { useLabSnapshot } from "@/hooks/useLabSnapshot";
import { readLabels } from "@/lib/agentShowcase.mjs";
import {
  ticketView, frameRead, leverageChoices, RISK_CHOICES, DEFAULT_RISK_USD, DEFAULT_LEVERAGE,
} from "@/lib/bracketView.mjs";

type Side = "LONG" | "SHORT";
type Line = { label: string; value: string; note?: string };

const label: React.CSSProperties = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.muted };
const chip = (on: boolean): React.CSSProperties => ({
  minHeight: 40, minWidth: 48, padding: "8px 12px", borderRadius: RADIUS.md, cursor: "pointer", fontFamily: UI, fontSize: 13.5, fontWeight: 600,
  background: on ? C.accent : "transparent", color: on ? C.canvas : C.text.bright, border: `1px solid ${on ? C.accent : C.borderStrong}`,
});

function Rows({ rows }: { rows: Line[] }) {
  return (
    <div>
      {rows.map((r) => (
        <div key={r.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, padding: "6px 0", borderTop: `1px solid ${C.border}`, flexWrap: "wrap" }}>
          <span style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>{r.label}</span>
          <span style={{ textAlign: "right", marginLeft: "auto" }}>
            <span style={{ display: "block", fontFamily: MONO, fontSize: 14, color: C.text.bright }}>{r.value}</span>
            {r.note && <span style={{ display: "block", fontFamily: UI, fontSize: 11.5, color: C.text.muted }}>{r.note}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

export function BracketTicket({ coin, symbol, read = null, onClose }: { coin: string; symbol: string; read?: string | null; onClose?: () => void }) {
  const [side, setSide] = useState<Side | null>(null);
  const [risk, setRisk] = useState<string>(String(DEFAULT_RISK_USD));
  const [lev, setLev] = useState<number>(DEFAULT_LEVERAGE);
  const r = useBracketTicket(symbol);
  const block = useReadBlock({ read });
  const { part } = useLabSnapshot();
  const levs = leverageChoices(r.rules?.maxLeverage ?? null) as number[];
  const leverage = levs.includes(lev) ? lev : levs[levs.length - 1];

  const v = ticketView({
    coin, symbol, side, riskUsd: risk, leverage,
    hourly: r.hourly, mark: r.mark, rules: r.rules, freeCollateral: r.freeCollateral,
    rows: r.rows, equity: r.equity, funding: r.funding, periods: r.periods, account: r.account, loading: r.loading,
    read: frameRead(read, block, readLabels(part("board"))),
  });

  return (
    <section aria-label={`Bracket ticket on ${v.coin}`} className="nx-fade-in"
      style={{ padding: "12px 0 14px", borderBottom: `1px solid ${C.border}` }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={label}>Bracket ticket</span>
        <span style={{ fontFamily: UI, fontSize: 15, fontWeight: 700, color: C.text.bright }}>{v.heading.title}</span>
        {v.heading.chip && <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.canvas, background: C.accent, borderRadius: RADIUS.sm, padding: "2px 6px" }}>{v.heading.chip}</span>}
        {onClose && <button type="button" onClick={onClose} aria-label="Close the ticket" style={{ marginLeft: "auto", background: "none", border: "none", color: C.text.muted, fontFamily: UI, fontSize: 13, cursor: "pointer", minHeight: 32 }}>Close</button>}
      </div>
      <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog, marginTop: 4 }}>{v.heading.line}</div>

      <div style={{ ...label, marginTop: 12, marginBottom: 6 }}>Side</div>
      <div role="group" aria-label="Side" style={{ display: "flex", gap: 8 }}>
        <button type="button" aria-pressed={side === "LONG"} onClick={() => setSide("LONG")} style={{ ...chip(side === "LONG"), flex: 1 }}>Long {v.coin}</button>
        <button type="button" aria-pressed={side === "SHORT"} onClick={() => setSide("SHORT")} style={{ ...chip(side === "SHORT"), flex: 1 }}>Short {v.coin}</button>
      </div>
      {v.sidePrompt && <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.muted, marginTop: 6 }}>{v.sidePrompt}</div>}

      <div style={{ ...label, marginTop: 12, marginBottom: 6 }}>Dollars you’re willing to lose</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 4, border: `1px solid ${C.borderStrong}`, borderRadius: RADIUS.md, padding: "0 10px", minHeight: 40, background: C.inset }}>
          <span style={{ fontFamily: MONO, fontSize: 14, color: C.text.fog }}>$</span>
          <input aria-label="Risk in dollars" inputMode="decimal" value={risk} onChange={(e) => setRisk(e.target.value)}
            style={{ width: 72, background: "transparent", border: "none", outline: "none", color: C.text.bright, fontFamily: MONO, fontSize: 14 }} />
        </label>
        {RISK_CHOICES.map((n: number) => (
          <button key={n} type="button" aria-pressed={risk === String(n)} onClick={() => setRisk(String(n))} style={chip(risk === String(n))}>${n}</button>
        ))}
      </div>
      <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 4 }}>{v.riskCap}</div>

      <div style={{ ...label, marginTop: 12, marginBottom: 6 }}>Leverage</div>
      <div role="group" aria-label="Leverage" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {levs.map((n) => (
          <button key={n} type="button" aria-pressed={leverage === n} onClick={() => setLev(n)} style={chip(leverage === n)}>{n}×</button>
        ))}
      </div>

      {v.levels.length > 0 && (
        <>
          <div style={{ ...label, marginTop: 14, marginBottom: 2 }}>Levels</div>
          <Rows rows={v.levels} />
        </>
      )}
      {v.size.length > 0 && (
        <>
          <div style={{ ...label, marginTop: 14, marginBottom: 2 }}>Size</div>
          <Rows rows={v.size} />
        </>
      )}
      {v.impact && (
        <>
          <div style={{ ...label, marginTop: 14, marginBottom: 4 }}>Your book after this trade</div>
          {v.impact.lines.map((l: string) => <div key={l} style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.55, color: C.text.bright, overflowWrap: "anywhere" }}>{l}</div>)}
          {v.impact.flags.map((f: string) => <div key={f} style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.bright, marginTop: 4 }}>{f}</div>)}
        </>
      )}
      {v.impactNote && <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginTop: 8 }}>{v.impactNote}</div>}
      {v.timeStop && <div style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.muted, marginTop: 10 }}>{v.timeStop}</div>}

      {(v.reading || v.unread || v.accountNote || v.blockers.length > 0) && (
        <div role="status" style={{ marginTop: 12, padding: "10px 12px", border: `1px solid ${C.borderStrong}`, borderRadius: RADIUS.md, background: C.inset }}>
          {v.reading && <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, lineHeight: 1.5 }}>{v.reading}</div>}
          {v.unread && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, lineHeight: 1.5 }}>{v.unread}</div>}
          {v.accountNote && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, lineHeight: 1.5, marginTop: v.unread ? 4 : 0 }}>{v.accountNote}</div>}
          {v.blockers.map((b: string) => <div key={b} style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, lineHeight: 1.5, marginTop: 4 }}>{b}</div>)}
        </div>
      )}

      <button type="button" disabled aria-disabled="true"
        style={{ width: "100%", marginTop: 12, minHeight: 44, borderRadius: RADIUS.md, fontFamily: UI, fontSize: 14, fontWeight: 600, cursor: "not-allowed", background: "transparent", color: C.text.muted, border: `1px dashed ${C.borderStrong}` }}>
        {v.button.label}
      </button>
      <div style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.muted, marginTop: 6 }}>{v.preview}</div>
    </section>
  );
}

export default BracketTicket;
