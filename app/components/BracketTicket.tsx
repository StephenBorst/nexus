// THE BRACKET TICKET (borst 2026-12-11, proposal #4; PR 2 on screen, PR 3 places it). One tap from a Hero Table row's
// "Bracket" or the coin panel's own button. It reads the 4h ATR, the mark, this market's order rules and your Orderly
// account, then shows the house contract's levels, the size your dollar risk buys and your book after the trade.
// Place → a confirm step (the run in words + Orderly's liquidation estimate) → the run (bracketExec.runBracket): the Lab
// signature, this market's leverage, the market entry, the fill read back, the stop/target, the graded call. Every
// number and word comes from app/lib/bracketView.mjs + bracketExec.mjs; this file formats nothing and computes nothing.
// The button is on only when every source reads AND is fresh; one run per opening (a ref lock, never re-armed). An
// entry left without its stop/target is an alert box, never a quiet line, with a one-tap reduce-only close. Ink only
// (no green / red: nothing here is P&L), one column so it fits a 360 px phone.
import { useEffect, useRef, useState } from "react";
import { C, MONO, UI, RADIUS, sideColor } from "@/config/theme";
import { useBracketTicket } from "@/hooks/useBracketTicket";
import { useBracketExec, type BracketPlan } from "@/hooks/useBracketExec";
import { useReadBlock } from "@/components/ReadBlock";
import { bracketGuardrail } from "@/lib/bracketGuardrail.mjs";
import { useLabSnapshot } from "@/hooks/useLabSnapshot";
import { readLabels } from "@/lib/agentShowcase.mjs";
import {
  ticketView, frameRead, leverageChoices, tickPrice, RISK_CHOICES, DEFAULT_RISK_USD, DEFAULT_LEVERAGE,
} from "@/lib/bracketView.mjs";
import { clampLeverage } from "@/lib/bracketTicket.mjs";
import { RiskWarning } from "@/components/RiskWarning";
import { coinLabel } from "@/lib/ticker.mjs";
import { submitLock, confirmLines, outcomeView, closeResult, brokenRunView, CONFIRM_TTL_MS } from "@/lib/bracketExec.mjs";
import { errText } from "@/pages/lab/helpers";
import { AgentExitMap } from "@/pages/lab/AgentExitMap";
import { exitMapProps } from "@/lib/bracketExitMap.mjs";
import { useRegime } from "@/pages/lab/RegimeLine";
import { SideWords } from "@/components/SideWords";

type Outcome = { tone: "ok" | "alarm" | "info"; title: string; lines: string[]; close: { qty: number; label: string } | null };
type RunResult = { side: "LONG" | "SHORT"; coin: string } & Record<string, unknown>;
// The last run's words per market, kept for the page's life: a ticket closed while its run finished shows it on reopen.
const lastRuns = new Map<string, { view: Outcome; side: "LONG" | "SHORT"; coin: string }>();

type Side = "LONG" | "SHORT";
type Line = { label: string; value: string; note?: string };

const label: React.CSSProperties = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.muted };
// A side pick stays dark, so its green / red reads (green on a bone fill fails contrast): the pick is the bright rim.
const sideChip = (on: boolean, s: Side): React.CSSProperties => ({ ...chip(false), flex: 1, color: sideColor(s), fontWeight: on ? 700 : 500, background: on ? C.surface : "transparent", border: `1px solid ${on ? C.accent : C.borderStrong}` });
const chip = (on: boolean): React.CSSProperties => ({
  minHeight: 40, minWidth: 48, padding: "8px 12px", borderRadius: RADIUS.md, cursor: "pointer", fontFamily: UI, fontSize: 13.5, fontWeight: 600,
  background: on ? C.accent : "transparent", color: on ? C.canvas : C.text.bright, border: `1px solid ${on ? C.accent : C.borderStrong}`,
});

function Rows({ rows }: { rows: Line[] }) {
  return (
    <div>
      {rows.map((r) => (
        <div key={r.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, padding: "6px 0", borderTop: `1px solid ${C.border}`, flexWrap: "wrap" }}>
          <span style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}><SideWords text={r.label} /></span>
          <span style={{ textAlign: "right", marginLeft: "auto" }}>
            <span style={{ display: "block", fontFamily: MONO, fontSize: 14, color: C.text.bright }}><SideWords text={r.value} /></span>
            {r.note && <span style={{ display: "block", fontFamily: UI, fontSize: 11.5, color: C.text.muted }}><SideWords text={r.note} /></span>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** `initialSide` = a side the TRADER tapped before the ticket opened (a bracket link's pick=1); null = none picked. */
export function BracketTicket({ coin, symbol, read = null, initialSide = null, market = null, onClose }: { coin: string; symbol: string; read?: string | null; initialSide?: Side | null; market?: Record<string, unknown> | null; onClose?: () => void }) {
  const [side, setSide] = useState<Side | null>(initialSide);
  const [risk, setRisk] = useState<string>(String(DEFAULT_RISK_USD));
  const [levText, setLevText] = useState<string>(String(DEFAULT_LEVERAGE));
  const [ack, setAck] = useState(false);
  const [confirm, setConfirm] = useState<BracketPlan | null>(null);
  const [inFlight, setInFlight] = useState(false);
  const [stepWords, setStepWords] = useState<string | null>(null);
  const [done, setDone] = useState<{ view: Outcome; side: "LONG" | "SHORT"; coin: string } | null>(() => lastRuns.get(symbol) ?? null);
  const [closeMsg, setCloseMsg] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const lock = useRef(submitLock());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const r = useBracketTicket(symbol);
  const exec = useBracketExec(symbol);
  const block = useReadBlock({ read });
  const { part } = useLabSnapshot();
  const regime = useRegime();
  const levs = leverageChoices(r.rules?.maxLeverage ?? null) as number[];
  // typed or tapped, whole numbers, held to 1..this market's max (clampLeverage); null = nothing usable yet, so no plan
  const lv = clampLeverage(levText, r.rules?.maxLeverage ?? null, coinLabel(coin));
  const leverage = lv.value;

  const exhaustion = side ? bracketGuardrail(market, side) : null;
  const v = ticketView({
    coin, symbol, side, riskUsd: risk, leverage,
    hourly: r.hourly, mark: r.mark, rules: r.rules, freeCollateral: r.freeCollateral, takerFeeBps: r.takerFeeBps, liqFor: r.liqFor,
    rows: r.rows, orders: r.orders, equity: r.equity, funding: r.funding, periods: r.periods, account: r.account, loading: r.loading,
    read: frameRead(read, block, readLabels(part("board"))),
    regime, stale: r.stale, inFlight, started: lock.current.used || !!done, confirming: !!confirm,
  });
  const fmt = (p: number) => tickPrice(p, r.rules?.quote_tick ?? null) as string;
  // Tier 2 of the risk warning: one extra tick before Confirm. It resets when the confirm step opens or closes and on any change to the typed risk, the leverage, the side or the market.
  const needAck = v.riskWarn.tier === 2 && !ack;
  useEffect(() => { setAck(false); }, [confirm, risk, levText, side, symbol]);
  // The liquidation estimate for the exact order the confirm step shows, on this ticket’s own market (bracketLiqEst.mjs).
  const liq = confirm ? r.liqFor(confirm) : null;
  const conf = confirm ? confirmLines({ ...confirm, currentLeverage: exec.currentLeverage, liqText: liq?.price ? fmt(liq.price) : null }, liq) : null;

  // The confirm step is for the price it showed: it lapses (the levels were for an older mark).
  useEffect(() => {
    if (!confirm) return;
    const id = window.setTimeout(() => setConfirm(null), CONFIRM_TTL_MS);
    return () => window.clearTimeout(id);
  }, [confirm]);
  // Leaving the page mid-run asks first: the stop/target goes on only while this page runs.
  useEffect(() => {
    if (!inFlight) return;
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [inFlight]);

  function openConfirm() {
    const plan = v.plan as BracketPlan | null;
    if (!v.button.enabled || !plan || !plan.side) return;
    setConfirm(plan);
  }
  async function place() {
    // still ready, still fresh, not blocked by the liquidation line, and the one run this ticket gets
    if (!confirm || !v.ready || conf?.blocked || needAck || !lock.current.take()) return;
    const plan = confirm;
    setConfirm(null);
    setInFlight(true);
    setCloseMsg(null);
    try {
      const o = (await exec.run(plan, (_k, words) => { if (mounted.current) setStepWords(words); })) as RunResult;
      const view = outcomeView(o, fmt) as Outcome;
      const rec = { view, side: plan.side, coin: v.coin };
      lastRuns.set(symbol, rec);
      if (mounted.current) setDone(rec);
      // closed mid-run: an alarm can't wait for the ticket to reopen
      else if (view.tone === "alarm") window.alert(`${view.title}\n\n${view.lines.join("\n")}`);
    } catch (e) {
      // the run broke somewhere unexpected: an entry may already be open, so it is said as an alarm, never dropped
      const view = brokenRunView(v.coin, errText(e)) as Outcome;
      const rec = { view, side: plan.side, coin: v.coin };
      lastRuns.set(symbol, rec);
      if (mounted.current) setDone(rec); else window.alert(`${view.title}\n\n${view.lines.join("\n")}`);
    } finally {
      lock.current.release();
      if (mounted.current) { setInFlight(false); setStepWords(null); }
    }
  }
  // A new ticket only by a tap (the last run's words go; a position it left open still blocks a second bracket).
  function startOver() {
    if (inFlight) return;
    lastRuns.delete(symbol);
    lock.current = submitLock();
    setDone(null);
    setCloseMsg(null);
  }
  async function closeNow() {
    if (!done?.view.close || closing) return;
    setClosing(true);
    const { reply, error } = await exec.close(done.side, done.view.close.qty);
    setCloseMsg(closeResult(reply, error, { coin: done.coin, qty: done.view.close.qty }) as string);
    setClosing(false);
  }

  return (
    <section aria-label={`Bracket ticket on ${v.coin}`} className="nx-fade-in"
      style={{ padding: "12px 0 14px", borderBottom: `1px solid ${C.border}` }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={label}>Bracket ticket</span>
        <span style={{ fontFamily: UI, fontSize: 15, fontWeight: 700, color: C.text.bright }}><SideWords text={v.heading.title} /></span>
        {v.heading.chip && <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.canvas, background: C.accent, borderRadius: RADIUS.sm, padding: "2px 6px" }}>{v.heading.chip}</span>}
        {onClose && <button type="button" onClick={onClose} disabled={inFlight} aria-label="Close the ticket" style={{ marginLeft: "auto", background: "none", border: "none", color: C.text.muted, fontFamily: UI, fontSize: 13, cursor: inFlight ? "not-allowed" : "pointer", minHeight: 32 }}>Close</button>}
      </div>
      <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog, marginTop: 4 }}><SideWords text={v.heading.line} /></div>
      {v.macro && <div role="status" style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.5, color: C.text.bright, marginTop: 6 }}>{v.macro}</div>}
      {exhaustion && <div role="status" style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.5, color: C.text.bright, marginTop: 6 }}><SideWords text={exhaustion} /></div>}

      <div style={{ ...label, marginTop: 12, marginBottom: 6 }}>Side</div>
      <div role="group" aria-label="Side" style={{ display: "flex", gap: 8 }}>
        <button type="button" aria-pressed={side === "LONG"} onClick={() => setSide("LONG")} style={sideChip(side === "LONG", "LONG")}><SideWords text={`Long ${v.coin}`} /></button>
        <button type="button" aria-pressed={side === "SHORT"} onClick={() => setSide("SHORT")} style={sideChip(side === "SHORT", "SHORT")}><SideWords text={`Short ${v.coin}`} /></button>
      </div>
      {v.sidePrompt && <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.muted, marginTop: 6 }}><SideWords text={v.sidePrompt} /></div>}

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
      <RiskWarning warn={v.riskWarn} />

      <div style={{ ...label, marginTop: 12, marginBottom: 6 }}>Leverage</div>
      <div role="group" aria-label="Leverage" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 4, border: `1px solid ${C.borderStrong}`, borderRadius: RADIUS.md, padding: "0 10px", minHeight: 40, background: C.inset }}>
          <input aria-label="Leverage, whole number" inputMode="numeric" value={levText} onChange={(e) => setLevText(e.target.value)}
            onBlur={() => { if (lv.value !== null) setLevText(String(lv.value)); }}
            style={{ width: 40, background: "transparent", border: "none", outline: "none", color: C.text.bright, fontFamily: MONO, fontSize: 14, textAlign: "right" }} />
          <span style={{ fontFamily: MONO, fontSize: 14, color: C.text.fog }}>×</span>
        </label>
        {levs.map((n) => (
          <button key={n} type="button" aria-pressed={leverage === n} onClick={() => setLevText(String(n))} style={chip(leverage === n)}>{n}×</button>
        ))}
      </div>
      {lv.helper && <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 4 }}><SideWords text={lv.helper} /></div>}
      {lv.note && <div role="status" style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.bright, marginTop: 4 }}><SideWords text={lv.note} /></div>}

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
      {v.fees && (
        <>
          <div style={{ ...label, marginTop: 14, marginBottom: 2 }}>After fees</div>
          <Rows rows={[v.fees.row]} />
          {v.fees.warn && <div style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.bright, marginTop: 4 }}><SideWords text={v.fees.warn} /></div>}
        </>
      )}
      {v.liqNote && <div role="status" style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.bright, marginTop: 8 }}><SideWords text={v.liqNote} /></div>}
      {v.impact && (
        <>
          <div style={{ ...label, marginTop: 14, marginBottom: 4 }}>Your book after this trade</div>
          {v.impact.lines.map((l: string) => <div key={l} style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.55, color: C.text.bright, overflowWrap: "anywhere" }}><SideWords text={l} /></div>)}
          {v.impact.flags.map((f: string) => <div key={f} style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.bright, marginTop: 4 }}><SideWords text={f} /></div>)}
        </>
      )}
      {v.impactNote && <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginTop: 8 }}><SideWords text={v.impactNote} /></div>}
      {(v.plan || v.previewPlan) && (() => {
        const exitProps = exitMapProps(v.plan || v.previewPlan, r.mark);
        return (
          <div style={{ marginTop: 12 }}>
            <div style={{ ...label, marginBottom: 2 }}>Exit map & time stop</div>
            {exitProps && (
              <AgentExitMap
                position={exitProps.position}
                config={exitProps.config}
                isMobile={true}
              />
            )}
            <div style={{ fontFamily: UI, fontSize: 11.5, lineHeight: 1.45, color: C.text.muted, marginTop: 6 }}>
              Orderly has no native time stop. If price reaches neither level, the call is settled at hour 168’s close; the position stays open until you close it.
            </div>
          </div>
        );
      })()}

      {(v.reading || v.unread || v.stale || v.accountNote || v.blockers.length > 0) && (
        <div role="status" style={{ marginTop: 12, padding: "10px 12px", border: `1px solid ${C.borderStrong}`, borderRadius: RADIUS.md, background: C.inset }}>
          {v.reading && <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, lineHeight: 1.5 }}>{v.reading}</div>}
          {v.unread && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, lineHeight: 1.5 }}>{v.unread}</div>}
          {v.stale && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, lineHeight: 1.5, marginTop: v.unread ? 4 : 0 }}>{v.stale}</div>}
          {v.accountNote && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, lineHeight: 1.5, marginTop: v.unread ? 4 : 0 }}><SideWords text={v.accountNote} /></div>}
          {v.blockers.map((b: string) => <div key={b} style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, lineHeight: 1.5, marginTop: 4 }}><SideWords text={b} /></div>)}
        </div>
      )}

      {!done && (
        <button type="button" onClick={openConfirm} disabled={!v.button.enabled} aria-disabled={!v.button.enabled}
          style={{ width: "100%", marginTop: 12, minHeight: 44, borderRadius: RADIUS.md, fontFamily: UI, fontSize: 14, fontWeight: 700,
            cursor: v.button.enabled ? "pointer" : "not-allowed",
            background: v.button.enabled ? C.accent : "transparent", color: v.button.enabled ? C.canvas : C.text.muted,
            border: v.button.enabled ? `1px solid ${C.accent}` : `1px dashed ${C.borderStrong}` }}>
          {v.button.label}
        </button>
      )}
      {!done && !confirm && !inFlight && <div style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.muted, marginTop: 6 }}><SideWords text={v.live} /></div>}

      {confirm && conf && (
        <div role="group" aria-label="Confirm the bracket" style={{ marginTop: 12, padding: "12px 12px 10px", border: `1px solid ${C.text.bright}`, borderRadius: RADIUS.md, background: C.inset }}>
          <div style={{ ...label, color: C.text.bright, marginBottom: 6 }}>Confirm · this places real orders</div>
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            {conf.lines.map((l: string) => <li key={l} style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.bright, marginBottom: 4 }}><SideWords text={l} /></li>)}
          </ol>
          <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog, marginTop: 6 }}><SideWords text={conf.liq} /></div>
          <RiskWarning warn={v.riskWarn} confirm ack={ack} onAck={setAck} />
          {conf.blocked && <div role="alert" style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, lineHeight: 1.5, color: C.text.bright, marginTop: 6 }}><SideWords text={conf.blocked} /></div>}
          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <button type="button" onClick={place} disabled={!!conf.blocked || !v.ready || needAck}
              className={conf.blocked || !v.ready || needAck ? undefined : "nx-pill-silver"}
              style={{ flex: "1 1 160px", minHeight: 44, borderRadius: 9999, fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: conf.blocked || !v.ready || needAck ? "not-allowed" : "pointer",
                ...(conf.blocked || !v.ready || needAck ? { background: "transparent", color: C.text.muted, border: `1px solid ${C.borderStrong}` } : { color: C.text.bright }) }}>
              Confirm · place it
            </button>
            <button type="button" onClick={() => setConfirm(null)}
              style={{ flex: "1 1 100px", minHeight: 44, borderRadius: 9999, fontFamily: UI, fontSize: 14, fontWeight: 600, cursor: "pointer", background: "transparent", color: C.text.bright, border: `1px solid ${C.borderStrong}` }}>
              Back
            </button>
          </div>
        </div>
      )}

      {inFlight && (
        <div role="status" aria-live="polite" style={{ marginTop: 12, padding: "10px 12px", border: `1px solid ${C.borderStrong}`, borderRadius: RADIUS.md, fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.bright }}>
          {stepWords || "Starting…"} Keep this panel open.
        </div>
      )}

      {done && (
        <div role={done.view.tone === "alarm" ? "alert" : "status"}
          style={{ marginTop: 12, padding: "12px 12px 10px", borderRadius: RADIUS.md, background: C.inset,
            border: done.view.tone === "alarm" ? `2px solid ${C.text.bright}` : `1px solid ${C.borderStrong}` }}>
          <div style={{ fontFamily: UI, fontSize: done.view.tone === "alarm" ? 15 : 14, fontWeight: 800, lineHeight: 1.4, color: C.text.bright }}><SideWords text={done.view.title} /></div>
          {done.view.lines.map((l: string) => <div key={l} style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: done.view.tone === "alarm" ? C.text.bright : C.text.fog, marginTop: 6 }}><SideWords text={l} /></div>)}
          {done.view.close && !closeMsg && (
            <button type="button" className="nx-pill-silver" onClick={closeNow} disabled={closing}
              style={{ width: "100%", marginTop: 10, minHeight: 44, borderRadius: 9999, fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: closing ? "not-allowed" : "pointer", color: C.text.bright }}>
              <SideWords text={closing ? "Closing…" : done.view.close.label} />
            </button>
          )}
          {closeMsg && <div role="status" style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, lineHeight: 1.5, color: C.text.bright, marginTop: 8 }}><SideWords text={closeMsg} /></div>}
          <button type="button" onClick={startOver}
            style={{ width: "100%", marginTop: 10, minHeight: 40, borderRadius: RADIUS.md, fontFamily: UI, fontSize: 13, fontWeight: 600, cursor: "pointer", background: "transparent", color: C.text.fog, border: `1px solid ${C.borderStrong}` }}>
            {done.view.tone === "alarm" ? "I’ve handled it · start a new ticket" : "Start a new ticket"}
          </button>
        </div>
      )}
    </section>
  );
}

export default BracketTicket;
