// ── Agent leaf components ──
// Extracted from AgentView.tsx (god-file split). Self-contained, prop-driven pieces
// with no dependency on AgentView's state — they were the easy 100 lines to lift out
// of a 2.4k-line file, and lifting them makes both independently readable.
//
// ⚠️ Mechanical move: markup and behavior are unchanged from what shipped.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Collapsible } from "./Collapsible";
import type { AgentTrade } from "./types";
import { agentCardStyle, agentLabelStyle, agentHelperStyle, agentInputStyle } from "./styles";
import { fmtUsdCompact, fmtUsdCompactAbs, fmtUsdExact, fmtUsdLoss } from "@/lib/fmtUsd.mjs";
import { paperBlotter, tradeNotional, holdHours } from "@/lib/paperStats.mjs";
import { slippageSummary, slippageLine } from "@/lib/slippage.mjs";
import { bareTicker } from "@/utils/utils";
import { AGENT_API } from "./agentTypes";
import { SIGNAL } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { graduation, paperRecordShare } from "@/lib/paperGraduation.mjs";
import PaperRecordShareButton from "@/components/PaperRecordShareButton";

/**
 * Number input that holds its own text state so you can clear/edit freely
 * (empty, "0.", "1.2" mid-type) without the controlled value snapping back to 0
 * or fighting the cursor. Commits a valid number as you type; normalizes on blur.
 */
export function NumberField({ value, onCommit, min, max, step }: {
  value: number; onCommit: (n: number) => void; min?: number; max?: number; step?: number;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  return (
    <input
      type="number"
      inputMode="decimal"
      value={text}
      min={min} max={max} step={step}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseFloat(e.target.value);
        if (!isNaN(n)) onCommit(n);
      }}
      onBlur={() => {
        const n = parseFloat(text);
        const final = isNaN(n) ? (min ?? 0) : n;
        onCommit(final);
        setText(String(final));
      }}
      style={{ ...agentInputStyle, width: "70%" }}
    />
  );
}

/**
 * An opt-in agent guardrail: label, explanation, ON/OFF. Three of these were
 * copy-pasted in the config tab (tape filter, smart-money filter, volatility-scaled
 * stops) — identical markup differing only in copy and accent, which is how the
 * fourth one would have been written too.
 *
 * One accent, no prop: every guardrail toggle is bone. The smart-money one shipped
 * GREEN, which broke the design law that green means P&L and nothing else — an ON
 * switch is not a profit. Unified here deliberately (the preceding refactor commit
 * preserved the drift so the restyle wouldn't hide inside a mechanical change).
 */
export function AgentToggleCard({ label, description, on, onToggle }: {
  label: string;
  description: React.ReactNode;
  on: boolean;
  onToggle: () => void;
}) {
  const accent = "#ededf0";
  return (
    <div style={agentCardStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <div style={agentLabelStyle}>{label}</div>
          <div style={{ ...agentHelperStyle, marginTop: 6 }}>
            {description}
          </div>
        </div>
        <button onClick={onToggle}
          style={{
            flexShrink: 0, cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 11, borderRadius: 4, padding: "6px 16px",
            background: on ? `${accent}15` : "#08090b",
            border: `1px solid ${on ? accent : "#232327"}`,
            color: on ? accent : "#71717a",
          }}>
          {on ? "On" : "Off"}
        </button>
      </div>
    </div>
  );
}

// ─── Agent Track Record (shared by live + paper) ─────────
export function AgentTrackRecord({ title, accent, trades: tradesProp, paper, onReset, summary, resetAt }: {
  title: string;
  accent: string;
  trades?: AgentTrade[] | null;
  paper?: boolean;
  onReset?: () => void;
  // state.paper_reset_at — when the clean record starts. An empty record with no stamp
  // still needs RESET, or the parity check has no start time to count from.
  resetAt?: number | null;
  // Server-side FULL aggregate (all trades, not the last-50 the GET ships). When
  // present it drives the headline numbers so a long-running agent's record isn't
  // undercounted; falls back to computing from `trades` (paper has no server side).
  summary?: { trades: number; winRate: number; netPnl: number; avgWin: number; avgLoss: number; firstTradeAt?: number } | null;
}) {
  // Normalize ONCE at the boundary: a fresh wallet has no agent state at all, and this
  // component reads .length/.filter/.map on `trades` in a dozen places. One undefined
  // prop would take down the whole Lab route (react-router errorElement), so the prop
  // is coerced here rather than guarded at every use site.
  const trades = Array.isArray(tradesProp) ? tradesProp : [];
  const useSummary = !!summary && Number.isFinite(summary.trades) && (summary.trades ?? 0) > 0;
  const tr = useSummary ? summary!.trades : trades.length;
  const wr = useSummary ? summary!.winRate : (trades.length ? (trades.filter((t) => t.pnl > 0).length / trades.length) * 100 : 0);
  const net = useSummary ? summary!.netPnl : trades.reduce((s, t) => s + t.pnl, 0);
  const winsArr = trades.filter((t) => t.pnl > 0);
  const lossArr = trades.filter((t) => t.pnl <= 0);
  const avgWin = useSummary ? summary!.avgWin : (winsArr.length ? winsArr.reduce((s, t) => s + t.pnl, 0) / winsArr.length : 0);
  const avgLoss = useSummary ? summary!.avgLoss : (lossArr.length ? lossArr.reduce((s, t) => s + Math.abs(t.pnl), 0) / lossArr.length : 0);
  const sinceMs = useSummary && summary!.firstTradeAt
    ? summary!.firstTradeAt
    : (trades.length ? Math.min(...trades.map((t) => new Date(t.opened_at).getTime() || Date.now())) : 0);
  const since = sinceMs ? new Date(sinceMs).toLocaleDateString() : null;
  const startsAt = !since && resetAt ? new Date(resetAt).toLocaleString() : null;
  // Paper has no server-side aggregate, so `trades` IS the record — but exec caps
  // paper_trades at the last 50 (rolling). Past the cap, these stats are a rolling
  // window (and `since` is just the oldest RETAINED trade, not the record start), so
  // label it honestly rather than imply a lifetime total. Auto-off if a summary lands.
  const rolling = !!paper && !useSummary && trades.length >= 50;
  // Lifetime = a server-accrued aggregate exists, so the tiles are the REAL record and
  // `trades` is just the rolling window exec still retains. Say both, plainly.
  const lifetime = !!paper && useSummary;

  return (
    <div style={{ ...agentCardStyle, borderColor: tr > 0 ? (net >= 0 ? "#33333a" : "#4a1e22") : "#232327" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ ...agentLabelStyle, color: accent }}>{title}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {since && <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#71717a" }}>{lifetime ? `lifetime · since ${since}` : rolling ? `last 50 · since ${since}` : `since ${since}`}</span>}
          {startsAt && <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#71717a" }}>record starts {startsAt}</span>}
          {onReset && (tr > 0 || !resetAt) && (
            <button type="button" className="nx-pill-dark" onClick={onReset} style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11, fontWeight: 600, minHeight: 30, padding: "0 12px", color: "#d4d4d8", letterSpacing: "0.04em" }}>RESET</button>
          )}
        </div>
      </div>
      {tr === 0 ? (
        <div style={{ color: "#71717a", fontFamily: "var(--nx-font-ui)", fontSize: 11, marginTop: 8, lineHeight: 1.6 }}>
          {paper
            ? <>No paper trades yet. Switch to Paper and activate. Simulated fills against live prices.</>
            : <>No live record yet. Stats start at the first trade. <strong style={{ color: "#a1a1aa" }}>Start small.</strong></>}
        </div>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(108px, 1fr))", gap: 12, marginTop: 8 }}>
            {[
              // COMPACT value + exact-in-title. A 6-figure P&L ("+$148617.53") is wider than
              // a tile track at phone width, so it overflowed and ran into the next value
              // ("+$148617.5376.0%"). minWidth:0 + nowrap keeps every cell inside its lane.
              { label: "NET P&L", value: fmtUsdCompact(net), exact: fmtUsdExact(net), color: net >= 0 ? "#3ecf8e" : "#f7525f" },
              { label: "WIN RATE", value: `${wr.toFixed(1)}%`, exact: "", color: wr >= 50 ? "#3ecf8e" : "#f7525f" },
              { label: "TRADES", value: String(tr), exact: "", color: "#d4d4d8" },
              { label: "AVG WIN", value: fmtUsdCompactAbs(avgWin), exact: fmtUsdExact(avgWin), color: "#ededf0" },
              { label: "AVG LOSS", value: fmtUsdLoss(avgLoss), exact: fmtUsdLoss(avgLoss, { compact: false }), color: "#f7525f" },
            ].map(({ label, value, exact, color }) => (
              <div key={label} style={{ minWidth: 0 }}>
                <div style={{ ...agentLabelStyle, fontSize: 9 }}>{label}</div>
                <div title={exact || undefined} style={{ color, fontFamily: "var(--nx-font-mono)", fontSize: 16, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{value}</div>
              </div>
            ))}
          </div>
          {lifetime && (
            <div style={{ marginTop: 8, fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#71717a" }}>
              last {trades.length} · rolling <span style={{ color: "#71717a" }}>— the window exec retains; totals above are lifetime</span>
            </div>
          )}
          <div style={{ marginTop: 10, fontFamily: "var(--nx-font-ui)", fontSize: 9, color: "#71717a", lineHeight: 1.5 }}>
            {paper
              ? (lifetime
                  ? "Simulated. LIFETIME totals, accrued once per close. Paper never touches the exchange. Not a guarantee."
                  : rolling
                  ? "Simulated. The last 50 paper trades, not a lifetime total. Paper never touches the exchange. Not a guarantee."
                  : "Simulated. Paper never touches the exchange. Not a guarantee.")
              : "⚠ Past performance does not guarantee future results. Only deploy what you can afford to lose. Start small."}
          </div>
        </>
      )}
    </div>
  );
}

// ── AFTER COSTS — the paper record re-read with fees + funding ───────────────
// Paper P&L is the price move only. A live account also pays a taker fee on both legs and
// funding while it holds. The worker re-reads the whole record (GET /agent/:a/paper-costs,
// app/lib/paperCosts.mjs) and this prints it beside the gross. Display only.
type PaperCosts = { ok: boolean; trades: number; feeBps: number; feeSource: "account" | "assumed"; grossUsd: number; feesUsd: number; fundingUsd: number; fundingMissing: number; netUsd: number; lifetimeTrades: number | null };

/**
 * Live execution cost: each exchange-confirmed fill vs the mark it was decided on (app/lib/slippage.mjs,
 * exec's state.live_slip). Nothing shows until a live order has filled: paper has no slippage to measure.
 */
export function LiveSlippageLine({ slip }: { slip?: unknown }) {
  const s = slippageSummary(Array.isArray(slip) ? slip : []);
  const line = slippageLine(s);
  if (!line) return null;
  return (
    <div style={{ ...agentCardStyle, borderColor: "#232327" }}>
      <div style={{ ...agentLabelStyle, color: "#d4d4d8" }}>LIVE EXECUTION</div>
      <div style={{ marginTop: 8, fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", lineHeight: 1.5 }}>{line}.</div>
      <div style={{ marginTop: 6, fontFamily: "var(--nx-font-ui)", fontSize: 9, color: "#71717a", lineHeight: 1.5 }}>
        From Orderly’s own fill for each order. Paper fills at the mark, so it shows none of this.
      </div>
    </div>
  );
}

/** The after-costs re-read, one request shared by the cost line and the paper-record card (sharedJson). */
function usePaperCosts(address?: string | null, refreshKey?: string | number): { c: PaperCosts | null; read: boolean } {
  const [st, setSt] = useState<{ c: PaperCosts | null; read: boolean }>({ c: null, read: false });
  useEffect(() => {
    if (!address) { setSt({ c: null, read: false }); return; }
    let live = true;
    sharedJson(`${AGENT_API}/agent/${address.toLowerCase()}/paper-costs?r=${encodeURIComponent(String(refreshKey ?? ""))}`)
      .then((j: PaperCosts | null) => { if (live) setSt({ c: j && j.ok ? j : null, read: true }); });
    return () => { live = false; };
  }, [address, refreshKey]);
  return st;
}

/**
 * The user's own paper record (app/lib/paperGraduation.mjs): n of 30, then after fees and funding. It
 * replaced READY TO GO LIVE?, which offered "Go autonomous" after 5 trades of fee-free paper P&L. It never offers
 * AUTONOMOUS; past the bar with a positive net it offers ASSISTED (signals only).
 */
export function PaperRecordCard({ address, refreshKey, lifetimeTrades, trades, stop, onAssisted }: { address?: string | null; refreshKey?: string | number; lifetimeTrades: number | null; trades?: AgentTrade[] | null; stop?: { maxDailyLossR?: number; maxDailyLossUsdc?: number } | null; onAssisted: () => void }) {
  const { c, read } = usePaperCosts(address, refreshKey);
  const g = graduation({ lifetimeTrades, costs: read ? c : null });
  if (!g || (g.stage === "UNREAD" && !read)) return null;
  // Past the bar with a positive after-costs net the record can be shared as an image; anywhere else this is null.
  const share = paperRecordShare({ lifetimeTrades, costs: read ? c : null, trades: trades ?? [], stop: stop ?? null });
  return (
    <div style={{ ...agentCardStyle, borderColor: "#33333a" }}>
      <div style={{ ...agentLabelStyle, color: "#ededf0" }}>{g.title}</div>
      <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, lineHeight: 1.6, marginTop: 8 }}>{g.line}</div>
      {g.offerAssisted && (
        <button onClick={onAssisted} style={{ marginTop: 12, background: "transparent", border: "1px solid #ededf0", borderRadius: 4, color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "8px 16px", cursor: "pointer" }}>
          Switch to Assisted
        </button>
      )}
      {share && <div style={{ marginTop: 12 }}><PaperRecordShareButton card={share} /></div>}
    </div>
  );
}

export function PaperCostLine({ address, refreshKey }: { address?: string | null; refreshKey?: string | number }) {
  const { c } = usePaperCosts(address, refreshKey);
  if (!c || !c.trades) return null;
  const mono = { fontFamily: "var(--nx-font-mono)", fontSize: 11 } as const;
  const usd = (v: number) => fmtUsdExact(Math.abs(v)).slice(1);   // "$1.23", sign added below
  const signed = (v: number) => `${v >= 0 ? "+" : "−"}${usd(v)}`;
  const span = c.lifetimeTrades && c.lifetimeTrades > c.trades ? `last ${c.trades} of ${c.lifetimeTrades} trades` : `${c.trades} trades`;
  return (
    <div style={{ ...agentCardStyle, borderColor: "#232327" }}>
      <div style={{ ...agentLabelStyle, color: "#d4d4d8" }}>AFTER COSTS · {span}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", marginTop: 8, ...mono, color: "#a1a1aa" }}>
        <span>gross <span style={{ color: c.grossUsd >= 0 ? "#3ecf8e" : "#f7525f" }}>{signed(c.grossUsd)}</span></span>
        <span>fees <span style={{ color: "#d4d4d8" }}>−{usd(c.feesUsd)}</span></span>
        <span>funding <span style={{ color: "#d4d4d8" }}>{c.fundingUsd > 0 ? "−" : c.fundingUsd < 0 ? "+" : ""}{usd(c.fundingUsd)}</span></span>
        <span><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /> net <span style={{ color: c.netUsd >= 0 ? "#3ecf8e" : "#f7525f", fontWeight: 600 }}>{signed(c.netUsd)}</span></span>
      </div>
      <div style={{ marginTop: 8, fontFamily: "var(--nx-font-ui)", fontSize: 9, color: "#71717a", lineHeight: 1.5 }}>
        Fee {c.feeBps} bps per side on entry and exit, {c.feeSource === "account" ? "the account's rate" : "assumed (the scoreboard's rate)"}.
        Funding is an estimate from the recorded hourly rates{c.fundingMissing ? `; ${c.fundingMissing} trade${c.fundingMissing === 1 ? "" : "s"} had no recorded rate and ${c.fundingMissing === 1 ? "is" : "are"} left out of it` : ""}.
        The record above stays the price move only.
      </div>
    </div>
  );
}

// ── PAPER BLOTTER — how trades actually END ──────────────────────────────────
// "Why are losses bigger than wins?" is unanswerable from a net number. This prints the
// distribution instead: which exit closes each loss, where wins die on the scale-out
// ladder, and avg win vs avg loss at the CURRENT position size only — mixing an old fat
// notional into avg$ makes it meaningless. Read-only: retuning TP/SL is a separate call.
export function PaperBlotter({ trades: tradesProp, currentNotional, maxHoldHours }: { trades?: AgentTrade[] | null; currentNotional?: number | null; maxHoldHours?: number | null }) {
  const trades = Array.isArray(tradesProp) ? tradesProp : [];   // see AgentTrackRecord
  const b = paperBlotter(trades, { currentNotional: currentNotional ?? null, maxHoldHours: maxHoldHours ?? null });
  if (!b.n) return null;
  const isRedProfitExit = (t: AgentTrade) => (t.reason === "TP" || t.reason === "TP_PARTIAL") && t.pnl <= 0;

  const Chips = ({ label, parts, tone }: { label: string; parts: { label: string; n: number; pct: number }[]; tone: string }) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
      <span style={{ ...agentLabelStyle, fontSize: 9, minWidth: 74 }}>{label}</span>
      {parts.length === 0
        ? <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#71717a" }}>none yet</span>
        : parts.map((p) => (
            <span key={p.label} style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>
              {p.label} <b style={{ color: tone }}>{p.pct}%</b> <span style={{ color: "#71717a" }}>({p.n})</span>
            </span>
          ))}
    </div>
  );

  // Tucked behind a toggle like the Lab's other deep sections (collapsed by default, remembered).
  // The one-line summary rides in the subtitle so the closed state still says something.
  return (
    <Collapsible title="Paper blotter" subtitle={`how trades end · ${b.n} closed · ${b.winRate}% win · window`}
      shortTitle="Paper blotter" shortSub={`${b.n} closed · ${b.winRate}% win`} storageKey="nx_paper_blotter_open">
    <div style={agentCardStyle}>

      {b.staleWindow && b.sizeDrift && (
        <div style={{ marginTop: 8, padding: "6px 8px", border: `1px solid ${SIGNAL.watch}30`, borderRadius: 3, color: SIGNAL.watch, fontFamily: "var(--nx-font-ui)", fontSize: 10, lineHeight: 1.5 }}>
          ⚠ These rows are not this agent. Typical retained size is {fmtUsdCompactAbs(b.sizeDrift.medianNotional)} notional
          vs {fmtUsdCompactAbs(b.sizeDrift.currentNotional)} now — the window describes an older configuration, so every
          percentage below is about a setup you are no longer running.
        </div>
      )}

      {b.anomalies.n > 0 && (
        <div style={{ marginTop: 8, padding: "6px 8px", border: `1px solid ${SIGNAL.watch}30`, borderRadius: 3, color: SIGNAL.watch, fontFamily: "var(--nx-font-ui)", fontSize: 10, lineHeight: 1.5 }}>
          ⚠ {b.anomalies.n} profit-labelled exit{b.anomalies.n === 1 ? "" : "s"} closed RED
          {b.anomalies.byExit.length ? ` (${b.anomalies.byExit.map((x: { label: string; n: number }) => `${x.label} ${x.n}`).join(" · ")})` : ""}
          {b.anomalies.worst ? `, worst ${fmtUsdCompact(b.anomalies.worst.pnl)}` : ""}.
          <span style={{ color: "#a1a1aa" }}> A take-profit bucket points at the fill diverging from the price that triggered the exit; a TP1/TP2 bucket points at the ladder/remainder path.</span>
        </div>
      )}

      <Chips label="LOSSES END" parts={b.lossByExit} tone="#f7525f" />
      <Chips label="WINS END" parts={b.winByExit} tone="#3ecf8e" />

      {b.atSize && (
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
          <span style={{ ...agentLabelStyle, fontSize: 9, minWidth: 74 }}>AT SIZE</span>
          {b.atSize.n === 0 ? (
            // No sample ⇒ say so. An averaged empty set renders "$0.00", which reads as a
            // real measurement of trades that don't exist.
            <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: SIGNAL.watch }}>
              no trades at {fmtUsdCompactAbs(b.atSize.notional)} notional yet
              <span style={{ color: "#71717a" }}> — all {b.atSize.excluded} retained rows are at other sizes</span>
            </span>
          ) : (
            <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>
              {fmtUsdCompactAbs(b.atSize.notional)} notional · avg win <b style={{ color: "#3ecf8e" }}>{b.atSize.avgWin == null ? "—" : fmtUsdCompactAbs(b.atSize.avgWin)}</b>
              {" · "}avg loss <b style={{ color: "#f7525f" }}>{b.atSize.avgLoss == null ? "—" : fmtUsdLoss(b.atSize.avgLoss)}</b>
              {" · "}<span style={{ color: "#71717a" }}>{b.atSize.n} trades{b.atSize.excluded ? `, ${b.atSize.excluded} at other sizes excluded` : ""}</span>
            </span>
          )}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
        <span style={{ ...agentLabelStyle, fontSize: 9, minWidth: 74 }}>HOLD</span>
        <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>
          win <b style={{ color: "#ededf0" }}>{b.avgHoldWinH.toFixed(1)}h</b> · loss <b style={{ color: "#ededf0" }}>{b.avgHoldLossH.toFixed(1)}h</b>
          {b.overHold ? (
            <>
              {" · "}<span style={{ color: "#71717a" }}>cap {b.overHold.cap}h</span>
              {b.overHold.n > 0 && (
                <span style={{ color: SIGNAL.watch }}> · {b.overHold.n} outlived it (max {b.overHold.maxH.toFixed(1)}h)</span>
              )}
            </>
          ) : null}
        </span>
      </div>

      {/* Dense row table — scrolls on mobile rather than clipping (inline-style app). */}
      <div style={{ marginTop: 10, overflowX: "auto", maxHeight: 280, overflowY: "auto" }}>
        <div style={{ minWidth: 420 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 0.5fr 0.7fr 0.7fr 0.9fr 0.5fr", gap: 6, padding: "0 0 4px", borderBottom: "1px solid #232327", fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#71717a" }}>
            <span>MARKET</span><span>SIDE</span><span style={{ textAlign: "right" }}>NOTIONAL</span>
            <span style={{ textAlign: "right" }}>P&L</span><span>EXIT</span><span style={{ textAlign: "right" }}>HOLD</span>
          </div>
          {trades.map((t) => {
            const n = tradeNotional(t), h = holdHours(t);
            const lvl = Number.isFinite(Number(t.tp_level)) ? `TP${Number(t.tp_level)}` : null;
            return (
              <div key={t.id} style={{ display: "grid", gridTemplateColumns: "1fr 0.5fr 0.7fr 0.7fr 0.9fr 0.5fr", gap: 6, padding: "4px 0", borderBottom: "1px solid #121417", fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>
                <span style={{ color: "#d4d4d8" }}>{bareTicker(t.symbol)}</span>
                <span style={{ color: t.direction === "LONG" ? "#3ecf8e" : "#f7525f" }}>{t.direction === "LONG" ? "L" : "S"}</span>
                <span style={{ textAlign: "right" }}>{n == null ? "—" : fmtUsdCompactAbs(n)}</span>
                <span style={{ textAlign: "right", color: t.pnl >= 0 ? "#3ecf8e" : "#f7525f" }}>{fmtUsdCompact(t.pnl)}</span>
                <span style={{ color: isRedProfitExit(t) ? "#f7525f" : "#71717a" }} title={isRedProfitExit(t) ? "profit-labelled exit that closed red" : undefined}>
                  {isRedProfitExit(t) ? "⚠ " : ""}{lvl ?? t.reason}
                </span>
                <span style={{ textAlign: "right", color: "#71717a" }}>{h == null ? "—" : `${h.toFixed(1)}h`}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ marginTop: 8, fontFamily: "var(--nx-font-ui)", fontSize: 9, color: "#71717a", lineHeight: 1.5 }}>
        Distribution over the retained window (not lifetime). Exit names are exec&apos;s own:
        stop / time / trail / breakeven / take-profit / scale-out, plus external-flip for a webhook close.
      </div>
    </div>
    </Collapsible>
  );
}
