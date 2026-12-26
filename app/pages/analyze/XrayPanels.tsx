import { C } from "@/config/theme";
// Wallet X-Ray panels: the time-window grade, the decay row, the copy gate, and the
// open-positions panel. All grading rules live in @/lib/xrayGrade.mjs (tested) — this
// file only renders them. The grade is shown as its parts; there is no single score.
import { ArrowDown as LxArrowDown, ArrowRight as LxArrowRight, ArrowUp as LxArrowUp, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { copyGateProgress, XRAY_WINDOWS, fmtPf, liqDistancePct, closedWord, closedText } from "@/lib/xrayGrade.mjs";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const BONE = "#ededf0";
const POS = "#3ecf8e", NEG = "#f7525f", WARN = "#fbbf24";
const FOG = "#a1a1aa", MUTED = "#71717a", FAINT = "#52525b", BRIGHT = "#f4f4f5";
const BORDER = "#232327", SURFACE = "#141416";

const label: CSSProperties = { fontFamily: MONO, fontSize: 9, letterSpacing: "0.18em", textTransform: "uppercase", color: FOG };
const card: CSSProperties = { padding: "16px 18px", marginBottom: 22 };
const sheen: CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };
const pillOff: CSSProperties = { background: "none", border: `1px solid ${BORDER}` };

export type WindowKey = "24H" | "7D" | "30D" | "ALL";
export const WINDOW_KEYS = XRAY_WINDOWS.map((w) => w.key) as WindowKey[];

export type WindowGrade = {
  key: WindowKey; min: number; closed: number; need: number; net: number; fills?: number; openNet?: number;
  status: "ACCRUING" | "GRADED";
  wins?: number; losses?: number; winRate?: number; pf?: number;
  avgWin?: number; avgLoss?: number; expectancy?: number;
};
export type WatchedWin = { key: WindowKey; covered: boolean; coveredDays: number; net?: number; stale?: boolean };
export type DecayCell = { key: string; status: "GRADED" | "ACCRUING"; pf: number | null; closed: number; need?: number };
export type Gate = { pass: boolean; evidence: { source: string; label: string }[]; reasons: string[]; watchedDays?: number | null };

export const usd = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}K` : a.toFixed(2);
  return `${n < 0 ? "-" : ""}$${s}`;
};
const signed = (n: number) => `${n >= 0 ? "+" : ""}${usd(n)}`;
const px = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n) || n <= 0) return "—";
  return n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 1 }) : n >= 1 ? n.toFixed(2) : n.toPrecision(4);
};

// ── THE GRADE — window tabs + components + decay row ─────────────────────────
export function WindowGradeCard({
  hasTape, grades, active, onPick, fellBack, partialKeys, watched, decay, note }: {
  hasTape: boolean;
  grades: Record<WindowKey, WindowGrade> | null;
  active: WindowKey;
  onPick: (k: WindowKey) => void;
  fellBack: boolean;
  partialKeys: WindowKey[];
  watched: Record<WindowKey, WatchedWin> | null;
  decay: DecayCell[] | null;
  note: string | null; // what the count leaves out (countNote)
}) {
  const g = grades?.[active] ?? null;
  const w = watched?.[active] ?? null;
  const minFor = XRAY_WINDOWS.find((x) => x.key === active)?.min ?? 20;
  return (
    <div className="nx-obsidian nx-fade-in" style={card}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={label}>◆ THE RECORD · BY WINDOW</div>
        <div role="tablist" style={{ display: "flex", gap: 4 }}>
          {WINDOW_KEYS.map((k) => {
            const on = k === active;
            return (
              <button key={k} role="tab" aria-selected={on} onClick={() => onPick(k)} className={on ? "nx-pill-silver" : undefined}
                style={{
                  ...(on ? null : pillOff),
                  fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, cursor: "pointer",
                  padding: "5px 10px", borderRadius: 3, color: on ? BRIGHT : FOG }}>
                {k}
              </button>
            );
          })}
        </div>
      </div>

      {fellBack && active === "ALL" && (
        <div style={{ fontFamily: MONO, fontSize: 10, color: MUTED, marginBottom: 10 }}>
          30D has too few closed positions to read. Showing ALL. Tap 30D to see it accruing.
        </div>
      )}

      {hasTape && g ? (
        g.status === "GRADED" ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))", gap: 12 }}>
            {[
              { l: "NET", v: signed(g.net), c: g.net >= 0 ? POS : NEG },
              { l: "CLOSED POSITIONS", v: g.closed.toLocaleString("en-US"), c: BRIGHT },
              { l: "WIN RATE", v: `${(g.winRate ?? 0).toFixed(0)}%`, c: BRIGHT },
              { l: "PROFIT FACTOR", v: fmtPf(g.pf), c: (g.pf ?? 0) > 1 ? POS : NEG },
              { l: "AVG WIN / LOSS", v: `${usd(g.avgWin ?? 0)} / ${usd(g.avgLoss ?? 0)}`, c: FOG },
              { l: "EXPECTANCY", v: signed(g.expectancy ?? 0), c: (g.expectancy ?? 0) >= 0 ? POS : NEG },
            ].map((s) => (
              <div key={s.l}>
                <div style={{ ...label, fontSize: 8, letterSpacing: "0.12em" }}>{s.l}</div>
                <div style={{ fontFamily: MONO, fontSize: 15, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: s.c, marginTop: 2 }}>{s.v}</div>
              </div>
            ))}
          </div>
        ) : (
          <div>
            <div style={{ fontFamily: UI, fontSize: 18, fontWeight: 700, color: FOG }}>ACCRUING</div>
            <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED, marginTop: 4 }}>
              {closedText(g)} in {active} · {minFor} needed
              {g.closed > 0 ? ` · ${signed(g.net)} net so far (a fact, not a rating)` : ""}
            </div>
          </div>
        )
      ) : (
        <div>
          {w?.covered && w.net != null ? (
            <div style={{ marginBottom: 12 }}>
              <div style={{ ...label, fontSize: 8, letterSpacing: "0.12em" }}>REALIZED PNL · {active}</div>
              <div style={{ fontFamily: MONO, fontSize: 24, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: w.net >= 0 ? POS : NEG, marginTop: 2 }}>
                {signed(w.net)}
              </div>
            </div>
          ) : null}
          <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED }}>
            Orderly totals · no Hyperliquid tape
          </div>
        </div>
      )}

      {/* Money taken on positions that aren't closed yet is in no count above, so it is said (the copy lock reads it too). */}
      {hasTape && g && Math.abs(g.openNet ?? 0) >= 1 && (
        <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED, marginTop: 10 }}>
          Not in the numbers above: <span style={{ color: (g.openNet ?? 0) > 0 ? POS : NEG }}>{signed(g.openNet ?? 0)}</span> booked on positions still open.
        </div>
      )}
      {hasTape && note && <div style={{ fontFamily: MONO, fontSize: 10.5, color: MUTED, marginTop: 10, lineHeight: 1.5 }}>{note}</div>}

      {hasTape && partialKeys.includes(active) && (
        <div style={{ fontFamily: MONO, fontSize: 10, color: WARN, marginTop: 10 }}>
          partial tape. Hyperliquid serves only a wallet&apos;s 10,000 most recent fills, and {active} reaches back before them. Counted on what&apos;s served.
        </div>
      )}

      {/* The Orderly side can't be windowed per position — only off the watched record. */}
      {watched && (
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: FOG, marginTop: 12, borderTop: `1px solid ${BORDER}`, paddingTop: 10 }}>
          <span style={{ color: MUTED }}>ORDERLY · WATCHED · {active}</span>{"  "}
          {w?.covered && w.net != null ? (
            <span style={{ color: w.net >= 0 ? POS : NEG, fontWeight: 700 }}>{signed(w.net)} realized</span>
          ) : w?.stale ? (
            <span style={{ color: MUTED }}>— record stopped updating</span>
          ) : (
            <span style={{ color: MUTED }}>— watched {Math.floor(w?.coveredDays ?? 0)}d, not enough to cover {active}</span>
          )}
        </div>
      )}

      {hasTape && decay && (
        <div style={{ marginTop: 12, borderTop: `1px solid ${BORDER}`, paddingTop: 10, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontFamily: MONO, fontSize: 11 }}>
          <span style={{ ...label, fontSize: 8 }}>EDGE DECAY · PF</span>
          {decay.map((d, i) => (
            <span key={d.key} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              {i > 0 && <span style={{ color: MUTED }}><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></span>}
              <span title={d.status === "GRADED" ? closedWord(d.closed) : `${closedWord(d.closed)} · needs ${d.need} more`}>
                <span style={{ color: MUTED }}>{d.key} </span>
                {d.status === "GRADED"
                  ? <b style={{ color: (d.pf ?? 0) > 1 ? POS : NEG }}>{fmtPf(d.pf)}</b>
                  : <span style={{ color: MUTED }}>accruing</span>}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ── SHARE ─────────────────────────────────────────────────────────────────────
// Shares the crawler-friendly /share/xray link (real meta + the 30D card), not the SPA URL:
// X/Discord/Telegram don't run JS, so the SPA's own tags never unfurl. Humans who open the
// link land straight on /analyze. Mobile → the OS share sheet; everywhere else → clipboard.
// No tracking params, no auto-posting.
export const xrayShareUrl = (address: string) => `https://og.nexustradinglabs.com/share/xray/${address.toLowerCase()}`;

export function ShareXrayButton({ address, isMobile }: { address: string; isMobile: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const url = xrayShareUrl(address);
  const flash = (s: "copied" | "manual") => {
    setState(s);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), s === "copied" ? 2000 : 8000);
  };
  const onShare = async () => {
    if (isMobile && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try { await navigator.share({ title: "Wallet X-Ray", url }); return; }
      catch (e) { if ((e as { name?: string })?.name === "AbortError") return; /* else fall through to copy */ }
    }
    try { await navigator.clipboard.writeText(url); flash("copied"); }
    catch { flash("manual"); } // no clipboard permission → show the link to copy by hand
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <button onClick={onShare} className="nx-btn" title="Share this x-ray. The link unfurls with the 30D record card"
        style={{ padding: "4px 11px", fontSize: 12, borderColor: state === "copied" ? BONE : undefined, color: state === "copied" ? BONE : undefined }}>
        {state === "copied" ? "Link copied ✓" : "↗ Share"}
      </button>
      {state === "manual" && (
        <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link"
          style={{ fontFamily: MONO, fontSize: 10, color: FOG, background: "#08080a", border: `1px solid ${BORDER}`, borderRadius: 3, padding: "3px 6px", width: 260, maxWidth: "70vw" }} />
      )}
    </span>
  );
}

// ── OPEN THIS EDGE ON NEXUS — the gated CTA ──────────────────────────────────
export function EdgeGateCard({ gate, children }: { gate: Gate; children?: ReactNode }) {
  return (
    <div className="nx-obsidian nx-fade-in" style={{ ...card, borderLeft: `3px solid ${gate.pass ? BONE : BORDER}` }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
      <div style={{ ...label, marginBottom: 8 }}>{gate.pass ? "⚡ OPEN THIS EDGE ON NEXUS" : "⚡ COPY LOCKED"}</div>
      {gate.pass ? (
        <div style={{ fontFamily: MONO, fontSize: 11, color: FOG, marginBottom: 12 }}>
          {gate.evidence.map((e) => e.label).join(" · ")}
        </div>
      ) : (() => {
        const progress = copyGateProgress(gate);
        return (
          <>
            <ul style={{ margin: "0 0 8px", paddingLeft: 16, fontFamily: MONO, fontSize: 11, color: FOG, lineHeight: 1.7 }}>
              {gate.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <div style={{ margin: "8px 0 12px", maxWidth: 480 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: MONO, fontSize: 10, color: MUTED, marginBottom: 4 }}>
                <span>PROGRESS TO COPY GATE</span>
                <span>{progress.text}</span>
              </div>
              {progress.pct != null && (
                <div style={{ width: "100%", height: 6, background: "rgba(255, 255, 255, 0.08)", borderRadius: 3, overflow: "hidden" }}>
                  <div style={{ width: `${progress.pct}%`, height: "100%", background: C.accent, borderRadius: 3 }} />
                </div>
              )}
              <div style={{ fontFamily: UI, fontSize: 11, color: MUTED, marginTop: 6, lineHeight: 1.4 }}>
                Requires 20 closed positions / watched days, net positive PnL, and profit factor &gt; 1.0. A position closed in many pieces counts once.
              </div>
            </div>
          </>
        );
      })()}
      {children}
    </div>
  );
}

// ── OPEN POSITIONS ────────────────────────────────────────────────────────────
export type PosRow = {
  key: string; venue: string; sym: string; side: "LONG" | "SHORT";
  leverage: number | null; isolated?: boolean; entry: number; mark: number | null; uPnl: number; valueUsd: number;
  liq: number | null; liqReported: boolean; // liqReported=false → venue doesn't publish it (Orderly)
  copySym: string | null;                    // Orderly coin when copyable, else null
};

const COLS = "124px 90px 64px 52px 1fr 1fr 96px 80px 112px";

export function PositionsPanel({
  rows, gatePass, onCopy, onDraft, hlFailed, hasOrderly, failedDexes = [] }: {
  rows: PosRow[]; gatePass: boolean;
  onCopy: (r: PosRow) => void; onDraft: (r: PosRow) => void;
  hlFailed: boolean; hasOrderly: boolean; failedDexes?: string[];
}) {
  const isMobile = useIsMobile();
  return (
    <div className="nx-obsidian nx-fade-in" style={card}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
      <div style={{ ...label, marginBottom: 10 }}>◆ OPEN POSITIONS · LIVE</div>
      {rows.length === 0 ? (
        <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED }}>
          No open positions{hlFailed ? " found. Hyperliquid positions couldn't be read right now" : ""}.
        </div>
      ) : isMobile ? (
        <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: 2 }}>
          {rows.map((r) => {
            const dist = r.liqReported ? liqDistancePct(r.side, r.mark, r.liq) : null;
            const distColor = dist == null ? FAINT : dist < 10 ? NEG : dist < 25 ? WARN : FOG;
            return (
              <div key={r.key} style={{ padding: "10px 0", fontFamily: MONO, fontSize: 11, borderBottom: `1px solid ${SURFACE}` }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
                  <span style={{ color: BRIGHT, fontSize: 12, fontWeight: 700 }}>{r.sym}</span>
                  <span style={{ color: r.side === "LONG" ? POS : NEG }}>
                    {r.side}{r.leverage ? ` ${r.leverage}x` : ""}
                  </span>
                  <span style={{ color: MUTED, fontSize: 10 }}>{r.venue}</span>
                  <span style={{ color: r.uPnl >= 0 ? POS : NEG, marginLeft: "auto", fontWeight: 700 }}>{signed(r.uPnl)}</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginBottom: 8 }}>
                  <div>
                    <div style={{ ...label, fontSize: 8 }}>ENTRY</div>
                    <div style={{ color: FOG, marginTop: 2 }}>{px(r.entry)}</div>
                  </div>
                  <div>
                    <div style={{ ...label, fontSize: 8 }}>MARK</div>
                    <div style={{ color: FOG, marginTop: 2 }}>{px(r.mark)}</div>
                  </div>
                  <div>
                    <div style={{ ...label, fontSize: 8 }}>LIQ DIST</div>
                    <div style={{ color: distColor, marginTop: 2 }}>{dist == null ? "—" : `${dist.toFixed(1)}%`}</div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <button onClick={() => onDraft(r)} title="Draft a thesis from this position. Plan it yourself"
                    style={{ background: "none", border: `1px solid ${BORDER}`, borderRadius: 3, color: MUTED, fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "3px 8px", cursor: "pointer" }}>◆ Draft</button>
                  {gatePass && r.copySym ? (
                    <button onClick={() => onCopy(r)} className="nx-btn nx-btn-icon" title="Copy this position. The agent enters your direction, manages the exit, and the result goes on its record"
                      style={{ color: BONE, whiteSpace: "nowrap", padding: "3px 10px" }}>⚡ Copy</button>
                  ) : (
                    <span title={!gatePass ? "Copy locked. This wallet's record doesn't meet the copy rule yet" : "Not listed on Orderly. Nothing to copy into"}
                      style={{ color: MUTED, fontSize: 10, padding: "3px 6px", whiteSpace: "nowrap" }}>{!gatePass ? "🔒 Locked" : "not listed"}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 8, minWidth: 794, ...label, fontSize: 8, paddingBottom: 6, borderBottom: `1px solid ${BORDER}` }}>
            <span>VENUE</span><span>MARKET</span><span>SIDE</span><span>LEV</span>
            <span style={{ textAlign: "right" }}>ENTRY</span><span style={{ textAlign: "right" }}>MARK</span>
            <span style={{ textAlign: "right" }}>UPNL</span><span style={{ textAlign: "right" }}>LIQ DIST</span><span />
          </div>
          {rows.map((r) => {
            const dist = r.liqReported ? liqDistancePct(r.side, r.mark, r.liq) : null;
            const distColor = dist == null ? FAINT : dist < 10 ? NEG : dist < 25 ? WARN : FOG;
            return (
              <div key={r.key} style={{ display: "grid", gridTemplateColumns: COLS, gap: 8, minWidth: 794, alignItems: "center", padding: "7px 0", fontFamily: MONO, fontSize: 11, borderBottom: `1px solid ${SURFACE}` }}>
                <span style={{ color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={r.venue}>{r.venue}</span>
                <span style={{ color: BRIGHT }}>{r.sym}</span>
                <span style={{ color: r.side === "LONG" ? POS : NEG }}>{r.side === "LONG" ? <><LxArrowUp size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />LONG</> : <><LxArrowDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />SHORT</>}</span>
                <span style={{ color: r.leverage ? FOG : FAINT }} title={r.leverage ? (r.isolated ? "isolated margin" : "cross margin") : undefined}>
                  {r.leverage ? `${r.leverage}x` : "—"}{r.leverage && r.isolated ? <span style={{ color: MUTED, fontSize: 9 }}> ISO</span> : null}
                </span>
                <span style={{ color: FOG, textAlign: "right" }}>{px(r.entry)}</span>
                <span style={{ color: FOG, textAlign: "right" }}>{px(r.mark)}</span>
                <span style={{ color: r.uPnl >= 0 ? POS : NEG, textAlign: "right" }}>{signed(r.uPnl)}</span>
                <span style={{ color: distColor, textAlign: "right" }} title={r.liqReported ? (r.liq ? `liq ${px(r.liq)}` : "no liquidation price reported") : "venue doesn't publish it"}>
                  {dist == null ? "—" : `${dist.toFixed(1)}%`}
                </span>
                <span style={{ display: "flex", gap: 5, justifyContent: "flex-end" }}>
                  <button onClick={() => onDraft(r)} title="Draft a thesis from this position. Plan it yourself"
                    style={{ background: "none", border: `1px solid ${BORDER}`, borderRadius: 3, color: MUTED, fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "2px 7px", cursor: "pointer" }}>◆</button>
                  {gatePass && r.copySym ? (
                    <button onClick={() => onCopy(r)} className="nx-btn nx-btn-icon" title="Copy this position. The agent enters your direction, manages the exit, and the result goes on its record"
                      style={{ color: BONE, whiteSpace: "nowrap" }}>⚡ Copy</button>
                  ) : (
                    <span title={!gatePass ? "Copy locked. This wallet's record doesn't meet the copy rule yet" : "Not listed on Orderly. Nothing to copy into"}
                      style={{ color: MUTED, fontSize: 9, padding: "2px 4px", whiteSpace: "nowrap" }}>{!gatePass ? "🔒" : "not listed"}</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {/* A partial book must say so — never pass it off as every open position. */}
      {failedDexes.length > 0 && (
        <div style={{ fontFamily: MONO, fontSize: 10, color: WARN, marginTop: 10 }}>
          Couldn&apos;t read Hyperliquid positions on: {failedDexes.join(", ")}. This list may be incomplete.
        </div>
      )}
      {hasOrderly && (
        <div style={{ fontFamily: MONO, fontSize: 10, color: MUTED, marginTop: 10, lineHeight: 1.6 }}>
          Orderly doesn&apos;t publish an account&apos;s leverage or liquidation price publicly. Shown as —, never estimated.
          Liq distance is how far the mark must move against the position to reach the venue-reported liquidation price.
        </div>
      )}
    </div>
  );
}

// ── LIVE ORDERLY BOOK ─────────────────────────────────────────────────────────
// The wallet's live Orderly account, straight off Orderly's Public Info API:
// what it's worth right now, what it made or lost in the last day, and what's
// open. Main + sub accounts are added together, never mixed up. Never rendered
// when the wallet has no Orderly account (found:false → null).
export type OrderlyBookAccount = {
  account_id: string; account_type: string; broker_id: string;
  account_value: number; total_collateral_value: number; free_collateral: number;
  margin_ratio: number; total_unrealized_pnl: number; total_pnl_24_h: number;
};
export type OrderlyBookPosition = {
  account_id: string; account_type: string; symbol: string; coin: string;
  side: "LONG" | "SHORT"; position_qty: number; notional: number;
  average_open_price: number; mark_price: number; unrealized_pnl: number;
  est_liq_price: number; leverage: number; margin_mode: string | null;
};
export type OrderlyBook = {
  found: boolean; address: string; accounts: OrderlyBookAccount[];
  positions: OrderlyBookPosition[]; totalAccountValue: number; totalPnl24h: number;
  totalUnrealizedPnl: number; updatedAt: number;
};

const BOOK_COLS = "92px 62px 1fr 1fr 92px 92px";

export function LiveOrderlyBookPanel({ book, address }: { book: OrderlyBook; address: string }) {
  const isMobile = useIsMobile();
  if (!book.found) return null;
  // Margin ratio: the worst (highest) across accounts — 100% is liquidation.
  const margins = book.accounts.map((a) => a.margin_ratio).filter((m) => Number.isFinite(m) && m > 0);
  const margin = margins.length ? Math.max(...margins) : null;
  return (
    <div className="nx-obsidian nx-fade-in" style={card}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={label}>◆ LIVE ORDERLY BOOK</div>
        <a
          href={`https://orderly-dashboard.orderly.network/explorer?q=${address}`}
          target="_blank" rel="noopener noreferrer"
          className="nx-btn nx-tap"
          style={{ display: "inline-block", textDecoration: "none", padding: "6px 12px", fontSize: 12 }}
        >
          Verify on Orderly <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
        </a>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 12 }}>
        {[
          { l: "WORTH NOW", v: usd(book.totalAccountValue), c: BRIGHT },
          { l: "LAST 24H", v: signed(book.totalPnl24h), c: book.totalPnl24h >= 0 ? POS : NEG },
          { l: "OPEN NOW", v: book.totalUnrealizedPnl ? signed(book.totalUnrealizedPnl) : "—", c: book.totalUnrealizedPnl === 0 ? FAINT : book.totalUnrealizedPnl > 0 ? POS : NEG },
          { l: "MARGIN RATIO", v: margin == null ? "—" : `${(margin * 100).toFixed(0)}%`, c: margin == null ? FAINT : margin >= 0.9 ? NEG : margin >= 0.6 ? WARN : FOG },
        ].map((s) => (
          <div key={s.l}>
            <div style={{ ...label, fontSize: 8, letterSpacing: "0.12em" }}>{s.l}</div>
            <div style={{ fontFamily: MONO, fontSize: 15, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: s.c, marginTop: 2 }}>{s.v}</div>
          </div>
        ))}
      </div>

      {/* Main + sub, broken out — the total above is the two added together. */}
      <div style={{ fontFamily: MONO, fontSize: 10.5, color: FOG, marginTop: 10 }}>
        {book.accounts.map((a) => (
          <span key={a.account_id} style={{ marginRight: 14 }}>
            <span style={{ color: MUTED }}>{a.account_type === "main" ? "Main" : "Sub"} · </span>
            {usd(a.account_value)}
          </span>
        ))}
      </div>

      {book.positions.length === 0 ? (
        <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED, marginTop: 12, borderTop: `1px solid ${BORDER}`, paddingTop: 10 }}>
          No open positions right now.
        </div>
      ) : isMobile ? (
        // Phones (<768px): each position stacks as a card, so nothing sits behind a sideways scroll.
        <div style={{ marginTop: 12, borderTop: `1px solid ${BORDER}`, paddingTop: 2 }}>
          {book.positions.map((p) => (
            <div key={`${p.account_id}:${p.symbol}`} style={{ padding: "10px 0", fontFamily: MONO, fontSize: 11, borderBottom: `1px solid ${SURFACE}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
                <span style={{ color: BRIGHT, fontSize: 12 }}>{p.coin}</span>
                <span style={{ color: p.side === "LONG" ? POS : NEG }}>{p.side}{p.leverage ? ` ${p.leverage}x` : ""}</span>
                <span style={{ color: p.unrealized_pnl >= 0 ? POS : NEG, marginLeft: "auto" }}>{signed(p.unrealized_pnl)}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                {[["ENTRY", px(p.average_open_price)], ["MARK", px(p.mark_price)], ["LIQ PRICE", p.est_liq_price > 0 ? px(p.est_liq_price) : "—"]].map(([l, v]) => (
                  <div key={l} style={{ minWidth: 0 }}>
                    <div style={{ ...label, fontSize: 8 }}>{l}</div>
                    <div style={{ color: FOG, marginTop: 2, overflowWrap: "anywhere" }}>{v}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ marginTop: 12, borderTop: `1px solid ${BORDER}`, paddingTop: 10, overflowX: "auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: BOOK_COLS, gap: 8, minWidth: 560, ...label, fontSize: 8, paddingBottom: 6, borderBottom: `1px solid ${BORDER}` }}>
            <span>MARKET</span><span>SIDE</span>
            <span style={{ textAlign: "right" }}>ENTRY</span><span style={{ textAlign: "right" }}>MARK</span>
            <span style={{ textAlign: "right" }}>OPEN P&amp;L</span><span style={{ textAlign: "right" }}>LIQ PRICE</span>
          </div>
          {book.positions.map((p) => (
            <div key={`${p.account_id}:${p.symbol}`} style={{ display: "grid", gridTemplateColumns: BOOK_COLS, gap: 8, minWidth: 560, alignItems: "center", padding: "7px 0", fontFamily: MONO, fontSize: 11, borderBottom: `1px solid ${SURFACE}` }}>
              <span style={{ color: BRIGHT }}>{p.coin}</span>
              <span style={{ color: p.side === "LONG" ? POS : NEG }}>{p.side === "LONG" ? <><LxArrowUp size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />LONG</> : <><LxArrowDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />SHORT</>}</span>
              <span style={{ color: FOG, textAlign: "right" }}>{px(p.average_open_price)}</span>
              <span style={{ color: FOG, textAlign: "right" }}>{px(p.mark_price)}</span>
              <span style={{ color: p.unrealized_pnl >= 0 ? POS : NEG, textAlign: "right" }}>{signed(p.unrealized_pnl)}</span>
              <span style={{ color: FOG, textAlign: "right" }} title={p.leverage ? `${p.leverage}x ${p.margin_mode ?? ""}`.trim() : undefined}>
                {p.est_liq_price > 0 ? px(p.est_liq_price) : "—"}
              </span>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontFamily: MONO, fontSize: 10, color: MUTED, marginTop: 10, lineHeight: 1.6 }}>
        Live from Orderly&apos;s public API — values move with the market. Margin ratio is the highest across accounts; 100% is liquidation.
      </div>
    </div>
  );
}
