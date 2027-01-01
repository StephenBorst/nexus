// ── /proof/paper/:axis — a strategy's paper run, every trade in R ─────────────────────────────
// Data: GET /signals/paper-run/:axis (rule app/lib/paperRun.mjs). Trades in R, price move only: the dollar total after fees
// and funding is /proof's table (one place, one sum). The link card comes from functions/proof/paper/[axis].js.

import { R_CONTRACT, fullWinR } from "@/lib/rContract.mjs";
import { ArrowRight as LxArrowRight } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { openPaperLink, canRunOnPaper } from "@/utils/agentPrefill";
import { L as C, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { PageMeta } from "@/components/PageMeta";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { otherWords, paperRunLine, tallyWords } from "@/lib/paperRun.mjs";
import { coinWords } from "@/lib/readCoins.mjs";
import { quietAgeText } from "@/lib/quietLine.mjs";
import { useAccount } from "@orderly.network/hooks";
import { ReadBlock } from "@/components/ReadBlock";
import { autopsyHref, AUTOPSY_READS } from "@/lib/shadowLane.mjs";
import { WideStopSection } from "@/components/WideStopSection";
import { WIDE_STOP_READS } from "@/lib/wideStop.mjs";
import { xShareHref } from "@/lib/xShare.mjs";
import { LAUNCHER_CLEAR_DESKTOP, LAUNCHER_CLEAR_PHONE } from "@/lib/pageShell.mjs";
import { SideWords } from "@/components/SideWords";

const ForkSheet = lazy(() => import("@/components/ForkSheet"));

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG; // small labels read at 4.5:1 or better on this canvas
const AGENT_API = "https://og.nexustradinglabs.com";

type Trade = {
  n: number; coin: string; side: "LONG" | "SHORT"; openedAt: string | null; closedAt: string; holdH: number | null;
  entry: number | null; exit: number | null; reason: string | null; outcome: string; movePct: number | null;
  r: number | null; rBasis: "fill" | "contract" | null;
  maeR?: number; mfeR?: number;
  ended?: string; parts?: { px: number; at: string; tape?: string; source?: string }[]; // a trade that closed in two parts
  tape?: { entry: string; exit: string; trigger?: string; entrySource?: string; exitSource?: string };
};
type TapeSummary = { fills: number; judged: number; onTape: number; near: number; off: number; noTrades: number; noData: number; averaged: number; pending: number; triggers?: number; markOnly?: number; line: string | null };
type Run = {
  ok?: boolean; error?: string; axis: string; wallet: string; house?: boolean; unread?: boolean; count: number;
  startedAt: string | null; windowed: boolean;
  tally: { win: number; loss: number; time: number; other: number };
  open: { n?: number; coin: string; side: string; openedAt: string | null; entry?: number | null; tape?: { entry: string; entrySource?: string } } | null; trades: Trade[];
  tape?: TapeSummary;
  contract?: { atrMult: number; rMultiple: number | null; maxHoldH: number; halfAtR?: number; turn?: boolean }; // only on a read with an exit of its own
  quiet?: { text: string; ageMin: number; stale: boolean; checkedAt: number } | null;
};

// Each fill against Orderly's public 1-minute tape (app/lib/paperTape.mjs). Not money: no green or red.
const TAPE_MARK: Record<string, { mark: string; word: string }> = {
  ON_TAPE: { mark: "✓", word: "inside that minute’s price range" },
  NEAR: { mark: "≈", word: "within 0.1% of that minute’s range (the mark is an index, not a trade)" },
  OFF: { mark: "✕", word: "outside that minute’s range" },
  NO_TRADES: { mark: "·", word: "no price bar for that minute" },
  NO_DATA: { mark: "?", word: "Orderly no longer serves that minute" },
  AVERAGED: { mark: "avg", word: "an average of several entries, not one trade" },
  PENDING: { mark: "…", word: "not checked yet (within the hour)" },
};
const tapeMark = (v: string) => TAPE_MARK[v] || TAPE_MARK.PENDING;
// One fill's mark; with a source it links to the exact public Orderly request the check read (an audit link).
function TapeCell({ v, source, label }: { v: string; source?: string; label: string }) {
  const style = { color: v === "OFF" ? SIGNAL.watch : BRIGHT };
  return source
    ? <a href={source} target="_blank" rel="noopener noreferrer" aria-label={`${label}: ${tapeMark(v).word}. Open the Orderly bar it was checked against.`} style={{ ...style, textDecoration: "underline", textDecorationColor: MUTED, textUnderlineOffset: 3 }}>{tapeMark(v).mark}</a>
    : <span style={style}>{tapeMark(v).mark}</span>;
}

const fmtR = (r: number | null) => (r == null ? "unread" : `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R`);
const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—");
const fmtHold = (h: number | null) => (h == null ? "—" : h < 48 ? `${Math.round(h)}h` : `${(h / 24).toFixed(1)}d`);
const EXIT_WORD: Record<string, string> = { TP: "Target", SL: "Stop", TIMEOUT: "Time stop", TURN: "Trend turned" };
const HOUSE_EXIT: NonNullable<Run["contract"]> = { atrMult: R_CONTRACT.atrMult, rMultiple: R_CONTRACT.rMultiple, maxHoldH: R_CONTRACT.maxHoldH };

export default function PaperRunPage() {
  const { axis = "" } = useParams();
  const navigate = useNavigate();
  // The connected wallet, for "your run of this read" (shown only if its paper agent runs this read).
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address ?? null;
  const isMobile = useIsMobile();
  const [run, setRun] = useState<Run | null>(null);
  const [showAllTrades, setShowAllTrades] = useState(false);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");
  useEffect(() => {
    let alive = true;
    setState("loading");
    (async () => {
      try {
        const res = await fetch(`${AGENT_API}/signals/paper-run/${encodeURIComponent(axis)}`);
        if (res.status === 404) { if (alive) setState("missing"); return; }
        const d = (await res.json()) as Run;
        if (!alive) return;
        if (!d?.ok) { setState("failed"); return; }
        setRun(d); setState("ok");
      } catch { if (alive) setState("failed"); }
    })();
    return () => { alive = false; };
  }, [axis]);

  const line = run ? paperRunLine(run) : null;
  const exit = run?.contract ?? HOUSE_EXIT;
  const [forking, setForking] = useState(false);
  const pageUrl = `https://trade.nexustradinglabs.com/proof/paper/${encodeURIComponent(axis)}`;
  const shareText = line ? `${line} Every trade in R. Wins, losses and the stops.` : "";
  const pad = isMobile ? 16 : 32;

  return (
    <div style={{ maxWidth: 920, margin: "0 auto", padding: `${isMobile ? 24 : 48}px ${pad}px ${isMobile ? `${LAUNCHER_CLEAR_PHONE}px` : `calc(var(--nx-safe-bottom, 0px) + ${LAUNCHER_CLEAR_DESKTOP}px)`}`, fontFamily: UI, color: BRIGHT }}>
      <PageMeta title={line ? `${axis} on paper` : "On paper"} description={line || "A read’s paper run, every trade in R."} />
      <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 12 }}>
        <Link to="/proof" style={{ color: FOG, textDecoration: "none" }}>The proof</Link> · On paper
      </div>

      {state === "loading" && <p style={{ color: FOG, fontSize: 15 }}>Reading the paper record…</p>}
      {state === "missing" && <p style={{ color: FOG, fontSize: 15 }}>No paper run for “{axis}”. Every registered read has one; an unlisted read doesn’t.</p>}
      {state === "failed" && <p style={{ color: FOG, fontSize: 15 }}>The paper record couldn’t be read right now. Nothing is shown rather than a guess.</p>}

      {state === "ok" && run && run.unread && (
        <p style={{ color: FOG, fontSize: 15 }}>{axis} on paper: the record is unread right now. Nothing is shown rather than a guess.</p>
      )}

      {state === "ok" && run && !run.unread && (
        <>
          <h1 style={{ margin: 0, fontSize: isMobile ? 28 : 40, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.1 }}>
            {axis} on paper
            <span style={{ display: "block", color: FOG }}>{run.count} {run.count === 1 ? "trade" : "trades"} closed</span>
          </h1>

          <p style={{ margin: "16px 0 0", fontSize: 15, lineHeight: 1.6, maxWidth: 680 }}>
            {tallyWords(run)}
            {run.tally.other ? ` · ${otherWords(run)}` : ""}
            {run.open ? <span style={{ color: FOG }}><SideWords text={` · 1 open: ${run.open.coin} ${run.open.side}, since ${fmtDay(run.open.openedAt)}`} /></span> : null}
          </p>
          {/* Run this on paper (borst 2026-12-04): the visitor's OWN paper agent on this exact rule, one tap + one signature.
              This page's run stays the read's record. */}
          {canRunOnPaper(axis) && <div style={{ marginTop: 16, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px" }}>
            <button type="button" onClick={() => openPaperLink(axis, navigate)}
              style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, minHeight: 44, padding: "0 18px", borderRadius: 8, cursor: "pointer", background: BRIGHT, color: C.canvas, border: `1px solid ${BRIGHT}` }}>
              Run this on paper
            </button>
            <button type="button" className="nx-pill-dark" aria-haspopup="dialog" onClick={() => setForking(true)} style={{ minHeight: 44, padding: "0 18px", borderRadius: 8, fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT }}>Make it yours</button>
            {forking && <Suspense fallback={null}><ForkSheet read={axis} onClose={() => setForking(false)} /></Suspense>}
            <span style={{ fontFamily: UI, fontSize: 13, color: FOG, lineHeight: 1.5, maxWidth: 460 }}>Your own paper agent on this exact rule: simulated fills, no key, one signature. This run stays the public record.</span>
          </div>}
          {/* Its whole signal record, the two switches (running, live), and, with a wallet connected whose paper run IS this
              read, that run beside this one (app/components/ReadBlock.tsx). */}
          <div style={{ marginTop: 16, maxWidth: 720 }}><ReadBlock read={axis} wallet={wallet} size="full" /></div>
          {/* Flat and waiting: why, from the brain's last check (app/lib/quietLine.mjs). Not a grade, not a forecast. */}
          {!run.open && run.quiet && (
            <p style={{ margin: "8px 0 0", fontFamily: MONO, fontSize: 12, lineHeight: 1.6, color: FOG, maxWidth: 680 }}>
              Waiting for the read: <SideWords text={run.quiet.text} /> · {quietAgeText(run.quiet)}.
            </p>
          )}

          <details style={{ marginTop: 24, borderTop: `1px solid ${C.border}`, paddingTop: 14, maxWidth: 720 }}>
            <summary style={{ cursor: "pointer", fontFamily: MONO, fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: FOG, listStyle: "none", display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 9 }}>▶</span> Rules &amp; contract · fixed before the first trade
            </summary>
            <ul style={{ margin: "10px 0 0", paddingLeft: 18, color: FOG, fontSize: 13.5, lineHeight: 1.7 }}>
              <li>Every entry comes from the registered read, as measured, on <SideWords text={coinWords(axis)} />. Paper only. Nothing is armed.</li>
              {exit.turn
                ? <li>Stop = {exit.atrMult}× the coin’s 4-hour ATR at entry. No target. It closes when the daily trend turns, or after {exit.maxHoldH / 24} days, and opens again if the trend still holds. After a stop it waits for the trend to change.</li>
                : exit.halfAtR
                ? <li>Stop = {exit.atrMult}× the coin’s 4-hour ATR at entry. Half closes at {exit.halfAtR}× the stop and the stop moves to break-even. The rest closes at {exit.rMultiple}×, or after {exit.maxHoldH} hours.</li>
                : <li>Stop = {exit.atrMult}× the coin’s 4-hour ATR at entry. Target = {exit.rMultiple}× the stop. A trade that hits neither closes at {exit.maxHoldH} hours. No breakeven stop.</li>}
              <li>R = the price move in the trade’s direction ÷ its stop. {exit.turn ? "" : `+${fullWinR(exit)!.toFixed(2)}R is a full target. `}−1.00R is a full stop.{exit.halfAtR ? " A trade closed in two parts is one trade: its exit price and R are the two together." : ""}</li>
              <li>This page shows the price moves in R, before costs. The dollar total after fees and funding is on the <Link to="/proof" style={{ color: BRIGHT }}>proof table</Link>.</li>
            </ul>
          </details>

          {AUTOPSY_READS.includes(axis) && (
            <p style={{ margin: "18px 0 0", fontSize: 13.5 }}>
              <Link to={autopsyHref(axis)} style={{ color: BRIGHT }}>A look back at its early trades <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 2 }} /></Link>
            </p>
          )}

          {/* The wide stop (exit-wide-stop-prereg.md, signed 2026-12-11): its own run + the
              same events graded on both stops. Shown apart, never combined. */}
          {WIDE_STOP_READS.includes(axis) && <WideStopSection read={axis} />}

          <section style={{ marginTop: 28 }}>
            <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 10 }}>Every trade</div>
            {run.trades.length === 0 && !run.open ? <p style={{ color: FOG, fontSize: 14 }}>No trade yet.</p> : (
              <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
                <table style={{ minWidth: 700, width: "100%", borderCollapse: "collapse", fontFamily: MONO, fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ color: FOG, textAlign: "left" }}>
                      {["#", "Market", "Side", "Opened", "Held", "Entry → exit", "Tape", "Exit", "Against / for", "R"].map((h) => (
                        <th key={h} style={{ padding: "8px 10px 8px 0", fontWeight: 500, borderBottom: `1px solid ${C.border}`, textAlign: h === "R" ? "right" : "left" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {/* The open trade first: its entry and tape check, no P&L and no R until it closes. */}
                    {run.open && (
                      <tr style={{ color: BRIGHT }}>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>{run.open.n ?? run.count + 1}</td>
                        <td style={{ padding: "9px 10px 9px 0" }}>{run.open.coin}</td>
                        <td style={{ padding: "9px 10px 9px 0" }}><SideWords text={run.open.side} /></td>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>{fmtDay(run.open.openedAt)}</td>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>{run.open.openedAt ? `${fmtHold((Date.now() - Date.parse(run.open.openedAt)) / 3600000)} so far` : "—"}</td>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>{run.open.entry ?? "—"} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /> open</td>
                        <td style={{ padding: "9px 10px 9px 0", whiteSpace: "nowrap" }}
                            title={run.open.tape ? `Entry: ${tapeMark(run.open.tape.entry).word}.` : undefined}>
                          {run.open.tape ? (
                            <>
                              <TapeCell v={run.open.tape.entry} source={run.open.tape.entrySource} label="Entry" />
                              <span style={{ color: MUTED }}> <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /> </span>
                              <span style={{ color: FOG }}>—</span>
                            </>
                          ) : <span style={{ color: FOG }}>—</span>}
                        </td>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>Open</td>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>—</td>
                        <td style={{ padding: "9px 0", textAlign: "right", color: FOG }} title="R is read when the trade closes.">—</td>
                      </tr>
                    )}
                    {(showAllTrades ? [...run.trades].reverse() : [...run.trades].reverse().slice(0, 5)).map((t) => (
                      <tr key={t.n} style={{ color: BRIGHT }}>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>{t.n}</td>
                        <td style={{ padding: "9px 10px 9px 0" }}>{t.coin}</td>
                        <td style={{ padding: "9px 10px 9px 0" }}><SideWords text={t.side} /></td>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>{fmtDay(t.openedAt)}</td>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>{fmtHold(t.holdH)}</td>
                        <td style={{ padding: "9px 10px 9px 0", color: FOG }}>{t.entry ?? "—"} → {t.exit ?? "—"}</td>
                        <td style={{ padding: "9px 10px 9px 0", whiteSpace: "nowrap" }}
                            title={t.tape ? `Entry: ${tapeMark(t.tape.entry).word}. Exit: ${tapeMark(t.tape.exit).word}.${t.tape.trigger === "MARK_ONLY" ? " The exit fired on the mark: the 1-minute bars didn’t reach its level." : t.tape.trigger === "TRADED" ? " The 1-minute bars reached the exit’s level." : ""}` : undefined}>
                          {t.tape ? (
                            <>
                              <TapeCell v={t.tape.entry} source={t.tape.entrySource} label="Entry" />
                              <span style={{ color: MUTED }}> <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /> </span>
                              {t.parts?.slice(0, -1).map((p) => <span key={p.at}><TapeCell v={p.tape || "PENDING"} source={p.source} label="First half" /> </span>)}
                              <TapeCell v={t.tape.exit} source={t.tape.exitSource} label="Exit" />
                              {t.tape.trigger === "MARK_ONLY" && <span style={{ color: SIGNAL.watch }}> mark only</span>}
                            </>
                          ) : <span style={{ color: FOG }}>—</span>}
                        </td>
                        <td style={{ padding: "9px 10px 9px 0" }}>{t.ended ? t.ended : t.reason === "TIMEOUT" ? `Time stop (${exit.maxHoldH}h)` : EXIT_WORD[t.reason || ""] || t.reason || "—"}</td>
                        {/* MAE / MFE in R while open, from the hourly tape (app/lib/excursion.mjs). Per trade, never summed. */}
                        <td style={{ padding: "9px 10px 9px 0", color: FOG, whiteSpace: "nowrap" }}
                            title={t.maeR != null ? `Went ${t.maeR.toFixed(2)}R against it and ${(t.mfeR ?? 0).toFixed(2)}R for it while open (hourly bars).` : "No hourly bars to read for this trade."}>
                          {t.maeR != null && t.mfeR != null ? `−${t.maeR.toFixed(2)} / +${t.mfeR.toFixed(2)}` : "—"}
                        </td>
                        <td style={{ padding: "9px 0", textAlign: "right" }}>
                          {fmtR(t.r)}{t.rBasis === "contract" ? <span style={{ color: FOG }}> *</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {run.trades.length > 5 && (
              <button type="button" onClick={() => setShowAllTrades(!showAllTrades)}
                style={{ marginTop: 10, padding: "6px 12px", fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT, background: "transparent", border: `1px solid ${C.borderStrong}`, borderRadius: 6, cursor: "pointer" }}>
                {showAllTrades ? "Show latest 5 trades" : `Show all ${run.trades.length} trades`}
              </button>
            )}
            {run.trades.some((t) => t.rBasis === "contract") && (
              <p style={{ margin: "10px 0 0", color: FOG, fontSize: 12.5, lineHeight: 1.6, maxWidth: 680 }}>
                * Read by the contract (target = +1.50R, stop = −1.00R): these trades closed before each paper row recorded its own stop (from Nov 12). Every later trade shows its R from the fill.
              </p>
            )}
            {run.trades.some((t) => t.maeR != null) && (
              <p style={{ margin: "10px 0 0", color: FOG, fontSize: 12.5, lineHeight: 1.6, maxWidth: 680 }}>
                <span style={{ color: BRIGHT }}>Against / for.</span> How far each trade went against it and for it while open, in R, read from the hourly bars after its entry hour. A measurement only: no rule tightens on it.
              </p>
            )}
            {run.windowed && <p style={{ margin: "8px 0 0", color: FOG, fontSize: 12.5 }}>Showing the last 50 trades of {run.count}.</p>}
            {run.tape && run.trades.length > 0 && (
              <p style={{ margin: "10px 0 0", color: FOG, fontSize: 12.5, lineHeight: 1.6, maxWidth: 680 }}>
                <span style={{ color: BRIGHT }}>Tape check.</span>{" "}
                {run.tape.line ? `${run.tape.line}.` : "No fill checked yet: each one is checked within the hour of its minute closing."}{" "}
                Paper fills are prices our own agent wrote down. Each one is checked against the public 1-minute bar for that minute, and the bar is kept. A bar can move with no trades in it, so this checks the price, not that someone traded there. Tap a mark to open the exact Orderly request it was checked against.{" "}
                <a href={`${AGENT_API}/agent/${run.wallet}/tape`} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>The checks and their sources (JSON)</a>
              </p>
            )}

            {/* Don't trust: verify. One standalone script re-checks this run with public reads only (public/verify/paper-run.mjs). */}
            <div style={{ marginTop: 18, border: `1px solid ${C.border}`, borderRadius: 8, padding: "14px 16px", background: C.surface, maxWidth: 720 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: BRIGHT }}>Check it yourself</div>
              <p style={{ margin: "6px 0 10px", color: FOG, fontSize: 13, lineHeight: 1.6 }}>
                {run.house ? "This run’s wallet is a hash of the read’s name, so no private key for it exists: nobody, us included, can sign for it. " : ""}
                One script, no dependencies, public reads only. It re-fetches every fill’s bar from Orderly itself, re-checks it, and re-derives each trade’s R from its entry, exit and stop.{run.house ? " It checks the wallet hash too." : ""} Read it before you run it.
              </p>
              <pre style={{ margin: 0, padding: "10px 12px", background: C.inset, border: `1px solid ${C.border}`, borderRadius: 6, fontFamily: MONO, fontSize: 12, lineHeight: 1.6, color: BRIGHT, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {`curl -sO https://trade.nexustradinglabs.com/verify/paper-run.mjs\nnode paper-run.mjs ${axis}`}
              </pre>
              <p style={{ margin: "8px 0 0", color: MUTED, fontSize: 12, lineHeight: 1.5 }}>
                Node 18 or newer. Orderly keeps 1-minute bars a few days; for older fills the script re-checks the bar each check kept and says so.{" "}
                <a href="https://github.com/StephenBorst/nexus/blob/main/public/verify/paper-run.mjs" target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>The source</a>
              </p>
            </div>
          </section>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 22, marginTop: 28, fontSize: 13 }}>
            <a href={xShareHref(shareText, pageUrl)} target="_blank" rel="noopener noreferrer" style={{ color: BRIGHT }}>𝕏 Share this run</a>
            <a href={`${AGENT_API}/agent/${run.wallet}/parity`} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>Parity check: does the paper agent trade what the scoreboard measures?</a>
            <a href={`${AGENT_API}/signals/paper-run/${encodeURIComponent(axis)}`} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>The raw record (JSON)</a>
            <Link to="/proof" style={{ color: FOG }}>Back to the proof</Link>
          </div>
          <p style={{ margin: "14px 0 0", color: MUTED, fontSize: 12 }}>{run.house ? <>House paper run {run.wallet}: an id made from the read’s name, so no key exists for it and it trades on paper only.</> : <>Paper wallet {run.wallet}.</>} Started {fmtDay(run.startedAt)}.</p>
        </>
      )}
    </div>
  );
}
