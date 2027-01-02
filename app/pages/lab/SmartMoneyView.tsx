// Smart Money (Phase 1) — graded top Hyperliquid traders + a live signal feed of
// their opens/closes, with one-click ⚡ TRADE → directive (the agent then manages
// the exit and grades the result on-chain). Data comes from lab-api /smart/*
// (server-side HL indexing, KV-cached). Discovery + context — NOT "front-run the
// whale": copy is directional (their symbol + side), executed on Nexus/Orderly.
import { Bolt } from "@/components/Bolt";
import { readStoredSession } from "@/lib/agentSession.mjs";
import { ArrowDown as LxArrowDown, ArrowRight as LxArrowRight, ArrowUp as LxArrowUp, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { L as C, LAB_SIGNAL as SIGNAL, SURFACE, sideColor } from "@/config/theme";
import { SideWords } from "@/components/SideWords";
import { CoinLink } from "@/components/CoinLink";
import { useEffect, useState, useCallback, useMemo, useRef, Fragment } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { useAccount } from "@orderly.network/hooks";
import { useIsMobile } from "./useIsMobile";
import { agentCardStyle, agentLabelStyle, navBtnStyle } from "./styles";
import { deployDirectiveFromThesis } from "@/utils/agentPrefill";
import { SharePoster, type PosterData } from "./SharePoster";
import { TraderDetail } from "./TraderDetail";
import type { XrayTrack } from "@/components/TrackedRecordCard";
import { bareTicker } from "@/utils/utils";
import { pressKey, useEscapeKey } from "@/utils/a11y";
import { feedRows, FEED_MIN_USD } from "@/lib/smartFeed.mjs";
import { pollWhileVisible } from "@/lib/visiblePoll.mjs";
import { consensusFromBoard, CONSENSUS_RATIO } from "@/lib/smartConsensus.mjs";
import { countedWallets, MAKER_LINE, MAKERS_UNREAD_LINE } from "@/lib/smartMakers.mjs";
import { scoredWalletConsensus, consensusText, NO_CONSENSUS_LINE } from "@/lib/smartMoneyConsensus.mjs";
import { edgeGate } from "@/lib/xrayGrade.mjs";
import { Details } from "@/components/ReadCard";
import { walletStage, scoreMark, buildingLine, recordFacts, moneyRows, sortWallets, stripCounts, stripSegments, lastMoves, walletLists, NONE_SCORED_LINE, STAGE_WORD, SCORE_LINE, STRIP_LINE, TIER_BARS } from "@/lib/smartLayout.mjs";
import Fold from "@/pages/proof/Fold";
import { resolvePerpSymbol, coinLabel } from "@/lib/ticker.mjs";
import { useLiveRows } from "@/hooks/useLivePrices";
import { handOffCall } from "@/lib/callHandoff";
import { openBracket } from "@/lib/marketDrawerEvent.mjs";
import { bracketOffer } from "@/lib/bracketHandoff.mjs";

const SHEEN: React.CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };
const MERC_CARD: React.CSSProperties = { ...agentCardStyle, background: undefined, border: undefined, borderRadius: 18, boxShadow: undefined };

// A side wears its colour (borst 2026-12-28, docs/brand.md rule 5): long green, short red, on the word only; the pill's rim stays neutral.
const SIDE_PILL: React.CSSProperties = { fontFamily: "var(--nx-font-mono)", letterSpacing: "0.04em", border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "1px 6px", flexShrink: 0, whiteSpace: "nowrap" };

interface SmConsensus { sym: string; side: "LONG" | "SHORT"; count: number; netUsd: number; refPrice: number; against: number; tracked: number; }

const AGENT_API = "https://og.nexustradinglabs.com";

interface SmPosition { coin: string; sym: string | null; tradeable: boolean; side: "LONG" | "SHORT"; szUsd: number; entry: number; lev: number | null; uPnl: number; }
interface SmTrader { source: "orderly" | "hl"; address: string; accountId?: string; pnl: number; pnlLabel: string; roi?: number | null; accountValue?: number; maker?: number; positions: SmPosition[]; }
// Compact graded Tracked Record per wallet (from /smart/xray/tracked) — turns the
// board from a raw-single-number leaderboard into a graded-consistency one.
interface TrackChip { operatorScore: number | null; tier: { tier: string; title: string; glyph: string } | null; scored: boolean; netRealized: number; daysTracked: number; trend: "UP" | "DOWN" | "FLAT"; points: number; gradedWindows?: number; winWindows?: number; lossWindows?: number; gapNet?: number; netWatched?: number; maxDrawdown?: number; }
// Graded "tracked signal" — a wallet crossing an Operator-tier boundary.
interface XrayEvent { wallet: string; kind: "TIER_UP" | "TIER_DOWN"; fromTier: string | null; toTier: string | null; operatorScore: number | null; netRealized: number; ts: number; }

const WATCH_KEY = "nexus_sm_watchlist";
const loadWatch = (): string[] => { try { return JSON.parse(localStorage.getItem(WATCH_KEY) || "[]"); } catch { return []; } };
interface SmEvent { source?: "orderly" | "hl"; addr: string; coin: string; sym: string; side: "LONG" | "SHORT"; type: "OPEN" | "CLOSE"; price: number; szUsd: number; closedPnl: number | null; ts: number; }

// ── THE SHOVEL LINE ───────────────────────────────────────────────────────────
// "Whale moved $5m" is noise — it names no one and implies nothing. The sentence that is
// actually worth reading names WHO, HOW MANY, and WHAT THEY INDEPENDENTLY DID: "6 wallets
// with $1M+ realized opened LONG SOL in the last 41m". Derived entirely from data we already
// own — the OPEN feed crossed with each wallet's graded realized PnL — so it costs no new
// indexing. The credential is the floor ALL the clustered wallets clear, never the best one
// (an average would flatter). Returns null unless ≥2 independent wallets agree: silence beats
// a manufactured signal.
export function sharpCluster(
  events: { addr: string; sym: string; side: "LONG" | "SHORT"; type: "OPEN" | "CLOSE"; szUsd: number; ts: number }[],
  pnlByWallet: Record<string, number>,
  now = Date.now(),
  windowMs = 2 * 3600 * 1000,
): { sym: string; side: "LONG" | "SHORT"; wallets: number; szUsd: number; credential: string | null; minutes: number } | null {
  const recent = (events || []).filter((e) => e.type === "OPEN" && now - e.ts <= windowMs && now - e.ts >= 0);
  const groups = new Map<string, { sym: string; side: "LONG" | "SHORT"; addrs: Set<string>; szUsd: number; oldest: number }>();
  for (const e of recent) {
    if (!e.sym || (e.side !== "LONG" && e.side !== "SHORT")) continue;
    const k = `${e.sym}|${e.side}`;
    const g = groups.get(k) || { sym: e.sym, side: e.side, addrs: new Set<string>(), szUsd: 0, oldest: e.ts };
    g.addrs.add(String(e.addr || "").toLowerCase());
    g.szUsd += Number(e.szUsd) || 0;
    g.oldest = Math.min(g.oldest, e.ts);
    groups.set(k, g);
  }
  let best: { sym: string; side: "LONG" | "SHORT"; addrs: Set<string>; szUsd: number; oldest: number } | null = null;
  for (const g of groups.values()) {
    if (g.addrs.size < 2) continue;
    if (!best || g.addrs.size > best.addrs.size || (g.addrs.size === best.addrs.size && g.szUsd > best.szUsd)) best = g;
  }
  if (!best) return null;
  const pnls = [...best.addrs].map((a) => pnlByWallet[a] ?? 0);
  const minPnl = pnls.length ? Math.min(...pnls) : 0;
  const credential = minPnl >= 1e6 ? "$1M+ realized" : minPnl >= 1e5 ? "$100K+ realized" : minPnl >= 1e4 ? "$10K+ realized" : null;
  return {
    sym: best.sym, side: best.side, wallets: best.addrs.size, szUsd: best.szUsd, credential,
    minutes: Math.max(1, Math.round((now - best.oldest) / 60000)),
  };
}

const TRACKED = "#ededf0"; // watchlist/tracked accent. Bone, NOT blue (blue is teaching copy only)
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const usd = (n: number | null | undefined) => {
  // Coerce first: several callers pass fields straight off external (HL / Orderly)
  // payloads, where a missing value would make `.toFixed` throw and crash the view —
  // the same class as the trader-profile crash. NaN/undefined → $0, never a throw.
  const v = Number(n) || 0;
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}K` : `${a.toFixed(0)}`;
  return `${v < 0 ? "-" : ""}$${s}`;
};
// A PRICE, not a size — a $2,000 entry must read "$2,000", never "$2K" (usd() abbreviates
// like a size, which read as gibberish next to the position size). Full number with commas,
// magnitude-aware decimals for sub-$1 coins. NaN/≤0 → "" so the caller can drop it cleanly.
const priceUsd = (n: number | null | undefined) => {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "";
  return v >= 1000 ? `$${Math.round(v).toLocaleString()}` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(4)}`;
};
const ago = (ts: number) => {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${(m / 60).toFixed(0)}h` : `${(m / 1440).toFixed(0)}d`;
};

// ── Copy confirm (Grok) — copying a wallet inherits its GRADED, WATCHED record (net over
// days tracked, green-day rate), never its flattering lifetime PnL. A single-leader copy
// pauses here so the trader sees exactly what track record they're about to ride. Lifetime
// stays off the button. Fail-soft: an un-graded leader says so honestly (grading starts now).
function CopyConfirm({ leader, source, sym, side, onConfirm, onCancel }: {
  leader: string; source?: "orderly" | "hl"; sym: string; side: "LONG" | "SHORT"; onConfirm: () => void; onCancel: () => void;
}) {
  useEscapeKey(onCancel);
  const [track, setTrack] = useState<XrayTrack | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let off = false;
    fetch(`${AGENT_API}/smart/xray/history?address=${leader}`).then((r) => r.json())
      .then((x) => { if (!off) setTrack(x && x.track ? x.track : null); })
      .catch(() => { /* no record. Honest empty state */ })
      .finally(() => { if (!off) setLoading(false); });
    return () => { off = true; };
  }, [leader]);
  // The coin's SHARP split — the SAME /smart/consensus field the Funding Edge ticket lens shows
  // ({side, long, short}), so the confirm cites 4L/1S, not Quick Call's bare "5" (Grok). Context.
  const [smart, setSmart] = useState<{ side: "LONG" | "SHORT"; count: number; long: number; short: number } | null>(null);
  useEffect(() => {
    let off = false;
    const bare = sym.replace(/^PERP_/, "").replace(/_USDC$/, "").toUpperCase();
    fetch(`${AGENT_API}/smart/consensus`).then((r) => r.json())
      .then((d) => { const s = d?.consensus?.[bare]; if (!off) setSmart(s && (s.side === "LONG" || s.side === "SHORT") ? { side: s.side, count: s.count ?? 0, long: s.long ?? 0, short: s.short ?? 0 } : null); })
      .catch(() => { /* no read. The line just hides */ });
    return () => { off = true; };
  }, [sym]);
  const graded = !!track && !track.building && (track.daysTracked ?? 0) > 0;
  const net = track?.netRealized ?? 0;
  // Every COPY goes through edgeGate (app/lib/xrayGrade.mjs, the X-Ray's own rule): a watched record of 20+ graded days,
  // net positive, or the X-Ray's 30-day trade grade. This dialog reads the watched record; a Hyperliquid wallet's 30-day
  // trade grade lives on its X-Ray, which runs the same gate with both. Fixed 2026-11-21: this copy used to skip it.
  type Gate = { pass: boolean; evidence: { source: string; label: string }[]; reasons: string[] };
  const gate: Gate | null = loading ? null : (edgeGate({ watched: track && !track.building ? track : null }) as Gate);
  return (
    <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }} style={{ position: "fixed", inset: 0, zIndex: 9100, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(2px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="nx-fade-in" role="dialog" aria-modal="true" aria-label="Copy this move" style={{ width: "min(420px, 96vw)", background: SURFACE.raised, border: "1px solid #33333a", borderRadius: 18, padding: 18 }}>
        <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, letterSpacing: "0.1em", color: "#a1a1aa", textTransform: "uppercase", marginBottom: 8 }}>Copy this move</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: smart ? 6 : 14 }}>
          <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 18, fontWeight: 700, color: "#ededf0" }}>{coinLabel(sym)}</span>
          <span style={{ ...SIDE_PILL, color: sideColor(side), fontSize: 12, fontWeight: 700 }}>{side === "LONG" ? <><LxArrowUp size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />LONG</> : <><LxArrowDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />SHORT</>}</span>
          <span style={{ marginLeft: "auto", fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>{short(leader)}</span>
        </div>
        {/* The sharp split — the SAME field the Funding Edge ticket shows (4L/1S), not the Quick
            Call's bare count. Plain context: the sharp positioning on this coin, no conviction word. */}
        {smart && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 14, fontFamily: "var(--nx-font-mono)", fontSize: 10.5 }}>
            <span style={{ fontSize: 9, letterSpacing: "0.1em", color: "#a1a1aa", textTransform: "uppercase" }}>Smart money</span>
            <b style={{ color: "#a1a1aa" }}><SideWords text={`${smart.long}L/${smart.short}S`} /></b>
            <span style={{ color: sideColor(smart.side) }}>{smart.side}</span>
            {smart.side !== side && <span style={{ color: "#a1a1aa" }}>· you’re copying the other way</span>}
          </div>
        )}
        {/* The GRADED, WATCHED record — the number that can't be faked, not lifetime PnL. */}
        <div style={{ border: "1px solid #232327", borderRadius: 12, padding: "10px 12px", marginBottom: 14, background: "#121417" }}>
          <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, letterSpacing: "0.1em", color: "#a1a1aa", textTransform: "uppercase", marginBottom: 6 }}>What you’re tracking</div>
          {loading ? (
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa" }}>reading public record…</div>
          ) : graded ? (
            <>
              <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#a1a1aa", lineHeight: 1.6 }}>
                <b style={{ color: net >= 0 ? "#3ecf8e" : "#f7525f", fontSize: 14 }}>{net >= 0 ? "+" : ""}{usd(net)}</b> since first read · {track!.daysTracked}d tracked{track!.winWindowRate != null ? <> · <b style={{ color: "#ededf0" }}>{track!.winWindowRate}%</b> green days</> : null}
              </div>
              <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", marginTop: 5, lineHeight: 1.5 }}>This is the window you’ve been watching, not lifetime.</div>
            </>
          ) : (
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", lineHeight: 1.55 }}>No watched record yet. The result of this copy is recorded from here.</div>
          )}
        </div>
        {/* The copy gate: what clears it, or why it's locked, in the X-Ray's own words. */}
        {gate && (
          <div style={{ border: `1px solid ${gate.pass ? "#33333a" : "#232327"}`, borderRadius: 12, padding: "10px 12px", marginBottom: 14 }}>
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, letterSpacing: "0.1em", color: "#a1a1aa", textTransform: "uppercase", marginBottom: 6 }}>Copy gate</div>
            {gate.pass
              ? gate.evidence.map((e, i) => <div key={i} style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#ededf0", lineHeight: 1.5 }}>Clears: {e.label}</div>)
              : (
                <>
                  {gate.reasons.map((r, i) => <div key={i} style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", lineHeight: 1.5 }}>Locked: {r}</div>)}
                  <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11, color: "#a1a1aa", lineHeight: 1.5, marginTop: 6 }}>
                    {source === "hl" ? "Its X-Ray reads its last 30 days of trades too, and may unlock the copy. " : ""}
                    <a href={`/analyze?address=${leader}`} style={{ color: "#ededf0" }}>Open its X-Ray</a>
                  </div>
                </>
              )}
          </div>
        )}
        <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11, color: "#a1a1aa", lineHeight: 1.5, marginBottom: 14 }}>The agent enters your direction and manages the exit, on paper first. You set the levels next. Not financial advice.</div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onCancel} style={{ flex: 1, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: "#a1a1aa", background: "none", border: "1px solid #232327", borderRadius: 999, padding: "9px 0", cursor: "pointer" }}>Cancel</button>
          <button className="nx-pill-silver" onClick={() => { if (gate?.pass) onConfirm(); }} disabled={!gate?.pass}
            title={gate?.pass ? undefined : "Locked by the copy gate. See why above."}
            style={{ flex: 2, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 600, color: C.text.bright, padding: "9px 0", cursor: gate?.pass ? "pointer" : "not-allowed", opacity: gate?.pass ? 1 : 0.5 }}>
            {gate?.pass && <Bolt />}<SideWords text={gate ? (gate.pass ? `Copy ${side} ${sym}` : "Copy locked") : "Reading the record…"} />
          </button>
        </div>
      </div>
    </div>
  );
}

// Colour = stage only, on the ink ladder (visual pass 2026-11-21): bone → fog → muted → faint. No money colours.
type Stage = "CONSISTENT" | "POSITIVE" | "TRACKED" | "GAPS" | "UNTIERED" | "FLAT" | "BUILDING";
type StripCounts = { total: number; orderly: number; hl: number; byStage: Record<Stage, number> };
const STAGE_INK: Record<Stage, { text: string; border: string; dot: string }> = {
  CONSISTENT: { text: "#ededf0", border: "#ededf0", dot: "#ededf0" },
  POSITIVE: { text: "#a1a1aa", border: "#33333a", dot: "#a1a1aa" },
  TRACKED: { text: "#a1a1aa", border: "#232327", dot: "#71717a" },
  GAPS: { text: C.text.fog, border: C.border, dot: C.text.faint },
  UNTIERED: { text: "#a1a1aa", border: "#232327", dot: "#52525b" },
  FLAT: { text: C.text.fog, border: C.border, dot: C.text.faint },
  BUILDING: { text: "#a1a1aa", border: "#232327", dot: "#52525b" },
};

// The top strip: how many wallets are on the board (by venue) and one mark per wallet coloured by its stage, then
// the counts. A count, never a verdict on copying them.
// The bar's tones: muted, one per stage, from the theme (the Flow Map's breakdown bar uses the same 6px / 2px-gap build).
const STAGE_TONE: Record<Stage, { color: string; opacity: number }> = {
  CONSISTENT: { color: C.text.bright, opacity: 0.8 },
  POSITIVE: { color: C.text.fog, opacity: 1 },
  TRACKED: { color: C.text.muted, opacity: 1 },
  GAPS: { color: C.text.fog, opacity: 0.35 },
  UNTIERED: { color: C.borderStrong, opacity: 1 },
  FLAT: { color: C.text.muted, opacity: 0.45 },
  BUILDING: { color: C.text.faint, opacity: 1 },
};

const STAR_LINE = "Star ★ a wallet for a note when its Orderly positions open or close (bell; phone under Wallets in alerts).";

function WalletStrip({ counts }: { counts: StripCounts }) {
  const isMobile = useIsMobile();
  const [tiers, setTiers] = useState<boolean | null>(null); // null = the device default: closed on a phone
  const showTiers = tiers ?? !isMobile;
  const order: Stage[] = ["CONSISTENT", "POSITIVE", "TRACKED", "GAPS", "UNTIERED", "FLAT", "BUILDING"];
  const segments = stripSegments(counts) as { stage: Stage; word: string; count: number; pct: number }[];
  return (
    <section aria-label="The wallets on the board" style={{ borderTop: "1px solid #232327", borderBottom: "1px solid #232327", padding: "6px 0 8px", marginBottom: 8, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: "#a1a1aa", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><b style={{ color: "#ededf0", fontWeight: 600 }}>{counts.total} wallets</b> · Orderly {counts.orderly} · HL {counts.hl}</span>
        <button type="button" onClick={() => setTiers(!showTiers)} aria-expanded={showTiers}
          style={{ marginLeft: "auto", background: "none", border: "none", padding: "0 2px", minHeight: 28, cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa", whiteSpace: "nowrap" }}>
          Tiers {showTiers ? "▴" : "▾"}
        </button>
      </div>
      <div role="img" aria-label={segments.map((g) => `${g.count} ${g.word}`).join(", ")} style={{ display: "flex", gap: 2, height: 6, width: "100%", maxWidth: 520 }}>
        {segments.map((g) => <span key={g.stage} title={`${g.word}: ${g.count}`} style={{ flex: `${g.count} 1 0`, minWidth: 3, height: "100%", borderRadius: 999, background: STAGE_TONE[g.stage].color, opacity: STAGE_TONE[g.stage].opacity }} />)}
      </div>
      {showTiers && <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>
        {order.map((st) => (
          <span key={st} style={{ display: "inline-flex", alignItems: "center", gap: 5, color: counts.byStage[st] ? STAGE_INK[st].text : C.text.fog }}>
            <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: STAGE_TONE[st].color, opacity: counts.byStage[st] ? STAGE_TONE[st].opacity : 0.35 }} />
            {STAGE_WORD[st]} {counts.byStage[st]}
          </span>
        ))}
      </div>}
    </section>
  );
}

export function SmartMoneyView({ myPositions = [] }: { myPositions?: { symbol?: string; position_qty?: number | string }[] }) {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [board, setBoard] = useState<SmTrader[] | null>(null);
  const [counted, setCounted] = useState<SmTrader[] | null>(null); // the wallets that vote: no market makers. null = not known
  const [events, setEvents] = useState<SmEvent[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState(false); // the first board/events read has actually finished (answered, failed or aborted)
  const [poster, setPoster] = useState<PosterData | null>(null);
  const [detail, setDetail] = useState<{ source: "orderly" | "hl"; address: string; accountId?: string } | null>(null);
  const [pendingCopy, setPendingCopy] = useState<{ sym: string; side: "LONG" | "SHORT"; refPrice: number; lev: number | null; leader: string; source?: "orderly" | "hl" } | null>(null);
  // Wallets still building a record (unscored) sit behind a tap, like Still testing on /proof.
  const [showBuilding, setShowBuilding] = useState(false);
  const [watch, setWatch] = useState<string[]>(loadWatch);
  const [watchOnly, setWatchOnly] = useState(false);
  // Progressive disclosure — lead with the signal (consensus + a short feed/board),
  // expand for the full depth. Kills the "long scroll of raw data" without hiding it.
  const [feedAll, setFeedAll] = useState(false);
  // Moves under FEED_MIN_USD ($15 closes, $23 opens) fold behind a toggle (app/lib/smartFeed.mjs).
  const [feedSmall, setFeedSmall] = useState(false);
  const [boardAll, setBoardAll] = useState(false);
  const [about, setAbout] = useState(false);
  // Phones: a wallet's open positions sit behind a tap, so several wallets fit on one screen.
  const [openPos, setOpenPos] = useState<Record<string, boolean>>({});
  const [trackMap, setTrackMap] = useState<Record<string, TrackChip>>({});
  const [trackedSignals, setTrackedSignals] = useState<XrayEvent[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address?.toLowerCase() ?? null;
  const seenRef = useRef<Set<string> | null>(null); // alert dedup across polls

  // Persist watchlist locally + best-effort to the server (cross-device). The server write rides the 24h trading
  // session this device already holds (auth v2 PR 4b-3; the agent signs one a day). None held = local-only: we
  // never prompt for a signature just to star a wallet, and never send the permanent one.
  const persistWatch = useCallback((next: string[]) => {
    try { localStorage.setItem(WATCH_KEY, JSON.stringify(next)); } catch { /* private */ }
    if (!wallet) return;
    let session: object | null = null;
    try { session = readStoredSession(localStorage, wallet, Date.now()); } catch { session = null; }
    if (!session) return; // no session on this device → local-only (no forced prompt)
    fetch(`${AGENT_API}/smart/watchlist`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ walletAddress: wallet, session, watch: next }) }).catch(() => {});
  }, [wallet]);

  const toggleWatch = (addr: string) => {
    setWatch((w) => { const next = w.includes(addr) ? w.filter((x) => x !== addr) : [...w, addr]; persistWatch(next); return next; });
  };

  // Pull the server watchlist once on connect and union it with local (cross-device).
  useEffect(() => {
    if (!wallet) return;
    fetch(`${AGENT_API}/smart/watchlist/${wallet}`).then((r) => r.json()).then((d) => {
      if (!Array.isArray(d?.watch)) return;
      setWatch((local) => { const merged = [...new Set([...local, ...d.watch])]; try { localStorage.setItem(WATCH_KEY, JSON.stringify(merged)); } catch { /* ignore */ } return merged; });
    }).catch(() => {});
  }, [wallet]);

  // Batch-load the graded Tracked Record for every wallet on the board + watchlist
  // (KV-only server read; only wallets with ≥2 accrued snapshots come back).
  useEffect(() => {
    const addrs = [...new Set([...(board || []).map((t) => t.address.toLowerCase()), ...watch.map((w) => w.toLowerCase())])].slice(0, 60);
    if (!addrs.length) return;
    let cancel = false;
    fetch(`${AGENT_API}/smart/xray/tracked?addresses=${addrs.join(",")}`)
      .then((r) => r.json())
      .then((x) => { if (!cancel && x && x.tracked) setTrackMap(x.tracked); })
      .catch(() => {});
    return () => { cancel = true; };
  }, [board, watch]);

  // Graded "tracked signals" — wallets that just earned/lost an Operator tier.
  useEffect(() => {
    let cancel = false;
    fetch(`${AGENT_API}/smart/xray/events`)
      .then((r) => r.json())
      .then((x) => { if (!cancel && x && Array.isArray(x.events)) setTrackedSignals(x.events.slice(0, 6)); })
      .catch(() => {});
    return () => { cancel = true; };
  }, []);

  // THE SHOVEL LINE — the excerpt's sentence, from data we already hold (see sharpCluster).
  const feed = useMemo(() => feedRows(events, { showSmall: feedSmall, all: feedAll }), [events, feedSmall, feedAll]);
  const usdMin = `$${FEED_MIN_USD.toLocaleString()}`;
  const shovel = useMemo(() => {
    const pnlBy: Record<string, number> = {};
    const makers = new Set<string>();
    for (const t of board || []) { const a = String(t.address || "").toLowerCase(); pnlBy[a] = Number(t.pnl) || 0; if (t.maker) makers.add(a); }
    return sharpCluster((events || []).filter((e) => !makers.has(String(e.addr || "").toLowerCase())), pnlBy);
  }, [events, board]);

  // Smart-money CONSENSUS — coins where ≥2 tracked traders hold the same side.
  // The highest-conviction signal: not one whale, but agreement. Derived free
  // from the board data we already have.
  // Coins where tracked traders actually agree: the leading side needs CONSENSUS_RATIO × the other side's traders
  // (app/lib/smartConsensus.mjs, tested). Near splits ("10 short · 8 long") come back apart, named in one line.
  const consensusRead = useMemo(() => consensusFromBoard(counted ?? []), [counted]);
  const scoredConsensus = useMemo(() => scoredWalletConsensus(counted, trackMap), [counted, trackMap]);
  const consensus: SmConsensus[] = consensusRead.rows;

  // Net smart-money bias per coin (all board positions, both sources) → the side
  // with more $ behind it. Powers "You vs Smart Money".
  const smartBias = useMemo(() => {
    const m = new Map<string, { longUsd: number; shortUsd: number; traders: number }>();
    if (!counted) return m;
    for (const t of counted) for (const p of t.positions) {
      if (!p.sym) continue;
      const e = m.get(p.sym) || { longUsd: 0, shortUsd: 0, traders: 0 };
      if (p.side === "LONG") e.longUsd += p.szUsd; else e.shortUsd += p.szUsd;
      e.traders += 1;
      m.set(p.sym, e);
    }
    return m;
  }, [counted]);

  // #1 You vs Smart Money — your live positions vs the net smart bias per coin.
  const alignment = useMemo(() => {
    const out: { coin: string; yourSide: "LONG" | "SHORT"; smartSide: "LONG" | "SHORT"; aligned: boolean; traders: number }[] = [];
    for (const p of (myPositions || [])) {
      const qty = parseFloat(String(p.position_qty ?? 0));
      if (!p.symbol || Math.abs(qty) < 1e-9) continue;
      const coin = bareTicker(p.symbol);
      const bias = smartBias.get(coin);
      if (!bias || (bias.longUsd === 0 && bias.shortUsd === 0)) continue;
      const smartSide: "LONG" | "SHORT" = bias.longUsd >= bias.shortUsd ? "LONG" : "SHORT";
      const yourSide: "LONG" | "SHORT" = qty > 0 ? "LONG" : "SHORT";
      out.push({ coin, yourSide, smartSide, aligned: yourSide === smartSide, traders: bias.traders });
    }
    return out;
  }, [myPositions, smartBias]);

  // address → accountId (board traders carry it) so any address in the feed can
  // open the same unified trader detail.
  const accountIdByAddr = useMemo(() => {
    const m = new Map<string, { source: "orderly" | "hl"; accountId?: string }>();
    if (board) for (const t of board) m.set(t.address, { source: t.source, accountId: t.accountId });
    return m;
  }, [board]);
  const openDetail = (address: string, source?: "orderly" | "hl", accountId?: string) => {
    const meta = accountIdByAddr.get(address);
    setDetail({ source: source || meta?.source || "hl", address, accountId: accountId || meta?.accountId });
  };

  // #3 Turn a smart-money move into a reasoned thesis (prefill the Thesis Engine).
  // A board → the Thesis Engine as a link (callLink.mjs, borst 2026-12-05): the exact listed market, this board's side as
  // a SUGGESTION (outlined there; the trader's tap commits it and builds the 1.2× H4 ATR bracket from live price), and
  // its numbers as facts for the "Started from" line. It used to write our sentence into the note and flat 3% / 6% levels.
  const liveRows = useLiveRows();
  const openThesis = (sym: string, side: "LONG" | "SHORT", source: "smart-open", facts: Record<string, string | number>) => {
    handOffCall(resolvePerpSymbol(sym, Object.keys(liveRows || {})), side, navigate, source, { chosen: false, facts });
  };

  // ── First paint has a DEADLINE ────────────────────────────────────────────────
  // A hung scout fetch used to leave this tab on "indexing Hyperliquid…" forever — the same bug
  // class as the board's /signals stall, and the lesson there was that a promise which never
  // settles never runs your .finally. So there are TWO guards: an independent watchdog clears
  // `loading` at the deadline no matter what the promises do, and the fetches are abort-capped
  // so they can't hang unbounded. Result: the tab always resolves to a ranked list or an honest
  // empty state within ~2s. The abort cap is looser than the paint deadline so a slow-but-valid
  // refresh (45s poll, board already on screen) can still land.
  const load = useCallback(async () => {
    const ctl = new AbortController();
    const paintDeadline = setTimeout(() => setLoading(false), 2000);
    const abortCap = setTimeout(() => ctl.abort(), 8000);
    try {
      const [b, e] = await Promise.all([
        fetch(`${AGENT_API}/smart/board`, { signal: ctl.signal }).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/smart/events`, { signal: ctl.signal }).then((r) => r.json()).catch(() => null),
      ]);
      if (b?.traders) { setBoard(b.traders); setCounted(countedWallets(b) as SmTrader[] | null); }
      if (e?.events) setEvents(e.events);
      if (!b?.traders && !e?.events) setError("Couldn't reach the Smart Money feed. Try again shortly.");
      else setError(null);
    } catch {
      setError("Couldn't reach the Smart Money feed. Try again shortly.");
    } finally { clearTimeout(paintDeadline); clearTimeout(abortCap); setLoading(false); setSettled(true); }
  }, []);
  const retryLoad = useCallback(() => { setError(null); setLoading(true); load(); }, [load]);

  useEffect(() => {
    load();
    return pollWhileVisible(load, 45000); // near-real-time via poll (Phase 2 = stream)
  }, [load]);

  // Watchlist alert — toast when a NEW feed event comes from a watched wallet.
  // First load seeds the seen-set so we don't alert the whole backlog.
  useEffect(() => {
    if (!events) return;
    const watchSet = new Set(watch);
    if (seenRef.current === null) { seenRef.current = new Set(events.map((e) => `${e.addr}|${e.sym}|${e.type}|${e.ts}`)); return; }
    for (const e of events) {
      const k = `${e.addr}|${e.sym}|${e.type}|${e.ts}`;
      if (seenRef.current.has(k)) continue;
      seenRef.current.add(k);
      if (watchSet.has(e.addr)) { setToast(`★ ${short(e.addr)} ${e.type === "OPEN" ? "opened" : "closed"} ${e.sym} ${e.side}`); setTimeout(() => setToast(null), 6000); }
    }
  }, [events, watch]);

  // ⚡ Copy a move → directive draft (agent manages exit + grades on-chain). `sym`
  // is the Orderly-copyable coin (already gated tradeable). Default stop 3% /
  // target 6% off the observed price; user reviews + edits in the arm panel.
  const doCopy = (sym: string, side: "LONG" | "SHORT", refPrice: number, lev?: number | null, leader?: string) => {
    const p = refPrice > 0 ? refPrice : 0;
    const isLong = side === "LONG";
    deployDirectiveFromThesis({
      symbol: sym, direction: side, entryPrice: p,
      stopLoss: p > 0 ? (isLong ? p * 0.97 : p * 1.03) : 0,
      takeProfit1: p > 0 ? (isLong ? p * 1.06 : p * 0.94) : 0,
      leverage: lev && lev > 0 ? Math.min(20, Math.round(lev)) : undefined,
      // Provenance → the closed trade is graded back to this leader ("copies of
      // 0x… returned Y"). Only when there's a single leader (not consensus).
      source: leader && /^0x[a-f0-9]{40}$/i.test(leader) ? leader : undefined,
    }, navigate);
  };

  // A single-leader copy pauses on a confirm that shows the leader's GRADED WATCHED record
  // (Grok) — you see what track record you're inheriting, never their lifetime green. A
  // consensus copy (no single wallet) has no watched record to show, so it deploys directly.
  const copy = (sym: string, side: "LONG" | "SHORT", refPrice: number, lev?: number | null, leader?: string, source?: "orderly" | "hl") => {
    if (leader && /^0x[a-f0-9]{40}$/i.test(leader)) { setPendingCopy({ sym, side, refPrice, lev: lev ?? null, leader, source }); return; }
    doCopy(sym, side, refPrice, lev, leader);
  };

  const tradeBtn = (onClick: () => void, fullWidth?: boolean) => (
    <button onClick={onClick} title="Copy this move. The agent enters your direction and manages the exit, on paper first."
      style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#ededf0", background: "none", border: "1px solid #33333a", borderRadius: 999, padding: fullWidth ? "6px 8px" : "3px 8px", cursor: "pointer", flex: fullWidth ? 1 : "initial", textAlign: "center", whiteSpace: "nowrap" }}>
      <Bolt />Trade
    </button>
  );

  const thesisBtn = (onClick: () => void) => (
    <button type="button" onClick={onClick} title="Draft a call in the Thesis Engine: this side outlined, you pick it; settled from public price"
      style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa", background: "none", border: "1px solid #232327", borderRadius: 999, padding: "3px 8px", cursor: "pointer", flexShrink: 0, whiteSpace: "nowrap" }}>
      Draft a call
    </button>
  );

  // ↗ Share a smart-money signal as a branded card (the viral loop on our most
  // alive surface). Consensus cards carry the trader count.
  const shareBtn = (d: PosterData) => (
    <button onClick={() => setPoster(d)} title="Share this signal"
      style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa", background: "none", border: "1px solid #232327", borderRadius: 999, padding: "3px 8px", cursor: "pointer", flexShrink: 0, whiteSpace: "nowrap" }}>
      <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /> share
    </button>
  );

  return (
    <div>
      {/* The overlays go to <body>: the Lab tab's fade-in wrapper keeps a transform, which pins a fixed overlay to the
          (tall) tab instead of the screen, so the copy gate opened off-screen (found 2026-11-21). */}
      {typeof document !== "undefined" && createPortal(<>
      {poster && <SharePoster data={poster} onClose={() => setPoster(null)} />}
      {detail && <TraderDetail source={detail.source} address={detail.address} accountId={detail.accountId} myAddress={wallet ?? undefined} onClose={() => setDetail(null)} />}
      {pendingCopy && (
        <CopyConfirm leader={pendingCopy.leader} source={pendingCopy.source} sym={pendingCopy.sym} side={pendingCopy.side}
          onCancel={() => setPendingCopy(null)}
          onConfirm={() => { const c = pendingCopy; setPendingCopy(null); doCopy(c.sym, c.side, c.refPrice, c.lev, c.leader); }} />
      )}
      {toast && (
        <div className="nx-fade-in" style={{ position: "fixed", bottom: "calc(20px + var(--nx-nav-offset, 0px))", left: 20, zIndex: 8000, background: SURFACE.raised, border: "1px solid #33333a", borderLeft: `3px solid ${TRACKED}`, borderRadius: 18, padding: "10px 14px", fontFamily: "var(--nx-font-mono)", fontSize: 11, color: TRACKED, boxShadow: "0 8px 30px rgba(0,0,0,0.5)" }}>
          <SideWords text={toast} />
        </div>
      )}
      </>, document.body)}
      {/* The strip (visual pass 2026-11-21): the wallets on the board, one mark each by stage. One source: the board + its records. */}
      {board && board.length > 0 && <WalletStrip counts={stripCounts(board, trackMap) as StripCounts} />}

      {/* Scored-wallet consensus strip */}
      {/* Records read and nothing qualifies = said. No records yet = nothing (unread is not empty). */}
      {board && board.length > 0 && Object.keys(trackMap).length > 0 && (
        <div className="nx-sm-consensus" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "nowrap", overflowX: "auto", scrollbarWidth: "none", whiteSpace: "nowrap", marginBottom: 8 }}>
          <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase", color: "#a1a1aa", flexShrink: 0 }} title="Scored consensus">
            Consensus
          </span>
          {scoredConsensus.length === 0 && <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11, color: C.text.fog }}>{counted ? NO_CONSENSUS_LINE : "unread right now"}</span>}
          {scoredConsensus.map((item) => (
            <button
              key={item.coin}
              type="button"
              onClick={() => openBracket(item.coin)}
              style={{
                fontFamily: "var(--nx-font-ui)",
                fontSize: 11,
                letterSpacing: "0.02em",
                color: C.text.bright,
                background: C.surface,
                border: "1px solid #232327",
                borderRadius: 999,
                padding: "3px 8px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                lineHeight: 1.4,
                flexShrink: 0,
              }}
              title={`Open ${item.coin} bracket ticket`}
            >
              <span style={{ fontWeight: 600 }}>{item.coin}</span>
              <span style={{ color: "#a1a1aa" }}>·</span>
              <SideWords text={consensusText(item)} />
            </button>
          ))}
        </div>
      )}

      {/* Bounded by the abort cap above (8s) — this line can no longer stand forever. It holds past the 2s paint deadline until the
          first read has really settled, so a slow board never flashes "No wallets yet". */}
      {(loading || !settled) && !board && !events && (
        <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 12, padding: 24, textAlign: "center" }}>Reading Hyperliquid wallets. Ranked wallets appear here once the first read finishes.</div>
      )}
      {/* Resolved with nothing to show → an honest empty state with a way to try again, never a
          standing index line. Surfaces the reach error when there was one. */}
      {settled && !loading && !board?.length && !events?.length && (
        <div style={{ ...agentCardStyle, textAlign: "center", padding: "22px 18px" }}>
          <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#a1a1aa", letterSpacing: "0.04em" }}>No wallets yet.</div>
          <div style={{ fontFamily: "var(--nx-font-ui, sans-serif)", fontSize: 11.5, color: "#a1a1aa", marginTop: 6, lineHeight: 1.55 }}>
            {error || "The scout hasn't returned a ranked wallet set for this window."}
          </div>
          <button onClick={retryLoad} style={{ ...navBtnStyle, marginTop: 12, color: "#ededf0", borderColor: "#33333a", background: "#181b20", padding: "8px 16px", fontSize: 10 }}>RETRY</button>
        </div>
      )}

      {/* ── #1 YOU vs SMART MONEY — your positions vs the crowd ── */}
      {alignment.length > 0 && (
        <div style={{ ...agentCardStyle, marginBottom: 12 }}>
          <div style={agentLabelStyle}>◎ YOU vs SMART MONEY <span style={{ color: "#a1a1aa" }}>— your open positions vs where the smart money sits</span></div>
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
            {alignment.map((a) => (
              <div key={a.coin} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 8px", borderRadius: 12, border: "1px solid #232327", background: "#121417", flexWrap: "wrap" }}>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#ededf0", width: 56, flexShrink: 0 }}>{a.coin}</span>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa", flexShrink: 0 }}>you <span style={{ color: sideColor(a.yourSide) }}>{a.yourSide}</span></span>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa", flexShrink: 0 }}>smart money <span style={{ color: sideColor(a.smartSide) }}>{a.smartSide}</span> <span style={{ color: "#a1a1aa" }}>({a.traders})</span></span>
                <span style={{ marginLeft: "auto", fontFamily: "var(--nx-font-mono)", fontSize: 10, fontWeight: 700, color: a.aligned ? "#ededf0" : SIGNAL.watch, flexShrink: 0 }}>
                  {a.aligned ? "✓ ALIGNED" : "⚠ FIGHTING THE CROWD"}
                </span>
              </div>
            ))}
          </div>
          <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", marginTop: 8 }}>
            Context, not a signal. Smart money is often early AND often wrong. Know which side you’re on.
          </div>
        </div>
      )}

      {/* ── THE WALLETS (visual pass 2026-11-21, rules app/lib/smartLayout.mjs): stage first, then how long each has been
          watched; the score never alone (its facts beside it, a dot against the stated 40 / 65 bars); building records on a tap. ── */}
      {board && board.length > 0 && (() => {
        const sorted = sortWallets(board, trackMap) as SmTrader[];
        const base = watchOnly ? sorted.filter((t) => watch.includes(t.address)) : sorted;
        const stageOf = (t: SmTrader) => walletStage(trackMap[t.address.toLowerCase()]) as Stage;
        const { shown: ready, folded: building, noneScored } = walletLists(base, trackMap) as { shown: SmTrader[]; folded: SmTrader[]; noneScored: boolean };
        const moves = lastMoves(events) as Record<string, { type: string; side: "LONG" | "SHORT"; sym: string; ts: number }>;
        const walletCard = (t: SmTrader) => {
          const starred = watch.includes(t.address);
          const tk = trackMap[t.address.toLowerCase()];
          const stage = stageOf(t);
          const mark = scoreMark(tk) as { pos: number; score: number; ticks: number[] } | null;
          const facts = recordFacts(tk) as { key: string; text: string }[];
          const money = moneyRows(tk) as { key: string; label: string; value: string; money: number | null; note: string | null }[];
          const mv = moves[t.address.toLowerCase()];
          const explorer = t.source === "hl" ? `/analyze?address=${t.address}` : `https://orderly-dashboard.orderly.network/address/${t.address}`;
          const lev = (p: SmPosition) => (p.lev ? ` ${p.lev}x` : "");
          const entry = (p: SmPosition) => (p.entry > 0 ? `$${p.entry.toLocaleString(undefined, { maximumFractionDigits: p.entry < 10 ? 4 : 2 })}` : "—");
          // Visual pass (borst 2026-11-26): one card a wallet. First view = who, its stage, its realized P&L, its open
          // positions as coin · side · size with Trade. The record's detail (the score with its facts and bars, or the
          // "building a record" count), the last move, account size, entries and uPnL sit behind Details.
          return (
              <div key={t.address} className="nx-sm-wallet" style={{ border: "1px solid #232327", borderRadius: 18, background: "#050608", padding: isMobile ? "8px 12px" : "12px 14px", display: "flex", flexDirection: "column", gap: isMobile ? 6 : 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span role="button" tabIndex={0} onClick={() => openDetail(t.address, t.source, t.accountId)} onKeyDown={pressKey(() => openDetail(t.address, t.source, t.accountId))} title="View trader detail" style={{ fontFamily: "var(--nx-font-mono)", fontSize: 13, color: "#ededf0", flexShrink: 0, cursor: "pointer", textDecoration: "underline", textDecorationColor: "#33333a" }}>{short(t.address)}</span>
                  <span className="nx-sm-badges" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                    <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, letterSpacing: "0.05em", color: "#a1a1aa", border: "1px solid #232327", borderRadius: 999, padding: "1px 5px", flexShrink: 0 }}>{t.source === "orderly" ? "ORDERLY" : "HL"}</span>
                    <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", padding: "2px 6px", borderRadius: 999, border: `1px solid ${STAGE_INK[stage].border}`, color: STAGE_INK[stage].text, flexShrink: 0 }}>{tk?.tier?.glyph ? `${tk.tier.glyph} ` : ""}{STAGE_WORD[stage]}</span>
                    {t.maker ? <span title={MAKER_LINE} style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11, color: C.text.fog, whiteSpace: "nowrap" }}>{t.maker} markets, not counted</span> : null}
                  </span>
                  <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
                    <button onClick={() => toggleWatch(t.address)} aria-label={starred ? "Unwatch" : "Watch"} title={starred ? "Unwatch: no more move notes" : "Watch: a note when their Orderly positions open or close"}
                      style={{ background: "none", border: "none", cursor: "pointer", padding: "4px 6px", minWidth: 28, minHeight: 28, fontSize: 12, color: starred ? TRACKED : "#a1a1aa", lineHeight: 1 }}>
                      {starred ? "★" : "☆"}
                    </button>
                    <a href={explorer} target="_blank" rel="noopener noreferrer" aria-label={t.source === "hl" ? "Open its X-Ray" : "Open in the Orderly explorer"} title={t.source === "hl" ? "x-ray" : "explorer"}
                      style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11, color: "#a1a1aa", textDecoration: "none", padding: "4px 6px", minHeight: 28, display: "inline-flex", alignItems: "center" }}><LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></a>
                  </span>
                </div>
                {/* Realized P&L, the venue's own board number (money). */}
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 20, fontWeight: 500, fontVariantNumeric: "tabular-nums", color: t.pnl >= 0 ? "#3ecf8e" : "#f7525f" }}>{usd(t.pnl)}</span>
                  <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9.5, letterSpacing: "0.12em", color: "#a1a1aa", textTransform: "uppercase" }}>{t.pnlLabel}</span>
                  {t.roi != null && <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", fontVariantNumeric: "tabular-nums" }}>{(t.roi * 100).toFixed(0)}% ROI</span>}
                  {isMobile && t.positions.length > 0 && (
                    <button type="button" onClick={() => setOpenPos((o) => ({ ...o, [t.address]: !o[t.address] }))} aria-expanded={!!openPos[t.address]}
                      style={{ marginLeft: "auto", alignSelf: "center", background: "none", border: "1px solid #232327", borderRadius: 999, minHeight: 32, padding: "0 10px", color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}>
                      {t.positions.length} open {openPos[t.address] ? "▴" : "▾"}
                    </button>
                  )}
                </div>
                {/* Open positions: coin · side · size · Trade. */}
                {t.positions.length > 0 ? (
                  (!isMobile || openPos[t.address]) && <div style={{ display: "flex", flexDirection: "column" }}>
                    {t.positions.slice(0, 5).map((p, j) => {
                      const b = bracketOffer(p.coin);
                      return (
                        <div key={j} style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "stretch" : "center", gap: isMobile ? 6 : 10, padding: "7px 0", borderTop: "1px solid #232327" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flex: "1 1 0", minWidth: 0 }}>
                            <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 13, color: "#f4f4f5", fontWeight: 600, flexShrink: 0 }}>{p.coin}</span>
                            <span style={{ ...SIDE_PILL, color: sideColor(p.side), fontSize: 11, fontWeight: 600, flexShrink: 0 }}>{p.side === "LONG" ? <><LxArrowUp size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />LONG</> : <><LxArrowDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} />SHORT</>}{lev(p)}</span>
                            <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#a1a1aa", marginLeft: "auto", flexShrink: 0, textAlign: "right" }}>{usd(p.szUsd)}</span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0, width: isMobile ? "100%" : "auto" }}>
                            {b ? (
                              <button type="button" aria-label={b.aria} onClick={() => openBracket(b.coin)}
                                style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11, color: "#a1a1aa", background: "none", border: "1px solid #232327", borderRadius: 999, padding: isMobile ? "6px 8px" : "2px 6px", cursor: "pointer", flex: isMobile ? 1 : "initial", textAlign: "center", whiteSpace: "nowrap" }}>
                                {b.label}
                              </button>
                            ) : null}
                            {p.tradeable && p.sym
                              ? tradeBtn(() => copy(p.sym as string, p.side, p.entry, p.lev, t.address, t.source), isMobile)
                              : <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", whiteSpace: "nowrap", flex: isMobile ? 1 : "initial", textAlign: "center" }}>HL-only</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa" }}>No open positions.</div>
                )}
                <Details>
                  {/* The score, never alone: a dot on its rail, the two stated bars as ticks, and what it's made of. */}
                  {mark ? (
                    <div title={`${SCORE_LINE} Score = 0.5 × green-day share + 0.3 × how much realized flow stuck + 0.2 × drawdown control, shrunk while the record is short.`}
                      style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 220px) minmax(0, 1fr)", gap: isMobile ? 4 : 14, alignItems: "center" }}>
                      <span style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ position: "relative", display: "block", height: 12 }}>
                          <span style={{ position: "absolute", left: 0, right: 0, top: 5, height: 2, borderRadius: 999, background: "#232327" }} />
                          {mark.ticks.map((x) => <span key={x} style={{ position: "absolute", left: `${x}%`, top: 0, bottom: 0, width: 2, marginLeft: -1, background: "#71717a" }} />)}
                          <span style={{ position: "absolute", top: "50%", left: `${mark.pos}%`, width: 9, height: 9, margin: "-4.5px 0 0 -4.5px", borderRadius: "50%", background: STAGE_INK[stage].dot, boxShadow: "0 0 0 2px #050608" }} />
                        </span>
                        <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>score {mark.score} · bars {TIER_BARS.POSITIVE.score} / {TIER_BARS.CONSISTENT.score}</span>
                      </span>
                      <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", lineHeight: 1.6 }}>
                        {facts.map((f, i) => <span key={f.key}>{i ? " · " : ""}{f.text}</span>)}
                      </span>
                    </div>
                  ) : (
                    <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa" }}>
                      {tk ? `Building a record · ${buildingLine(tk)}` : "No daily record yet: the daily sweep starts it"}
                    </div>
                  )}
                  {/* The money, split by where it was booked: only watched days count toward a tier. */}
                  {mark && money.length > 0 && (
                    <div style={{ display: "grid", gridTemplateColumns: "max-content max-content minmax(0, 1fr)", columnGap: 10, rowGap: 3, alignItems: "baseline", fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>
                      {money.map((m) => (
                        <Fragment key={m.key}>
                          <span style={{ color: C.text.fog }}>{m.label}</span>
                          <span style={{ color: m.money == null || m.money === 0 ? C.text.fog : m.money > 0 ? C.pos : C.neg, textAlign: "right" }}>{m.value}</span>
                          <span style={{ color: C.text.fog }}>{m.note}</span>
                        </Fragment>
                      ))}
                    </div>
                  )}
                  {(mv || (t.accountValue != null && t.accountValue > 0)) && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa" }}>
                      {mv && <span title="Its newest move in the live feed">last move: {mv.type === "OPEN" ? "opened" : "closed"} <span style={{ color: sideColor(mv.side) }}>{mv.side}</span> {mv.sym} · {ago(mv.ts)}</span>}
                      {t.accountValue != null && t.accountValue > 0 && <span>{usd(t.accountValue)} account</span>}
                    </div>
                  )}
                  {t.positions.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      {t.positions.slice(0, 5).map((p, j) => (
                        <div key={j} style={{ display: "flex", flexWrap: "wrap", gap: 10, fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa" }}>
                          <span style={{ color: "#f4f4f5", minWidth: 56 }}>{p.coin}</span>
                          <span>entry {entry(p)}</span>
                          <span>uPnL <span style={{ color: p.uPnl >= 0 ? "#3ecf8e" : "#f7525f" }}>{p.uPnl >= 0 ? "+" : ""}{usd(p.uPnl)}</span></span>
                        </div>
                      ))}
                    </div>
                  )}
                </Details>
              </div>
          );
        };
        return (
        <div className="nx-obsidian" style={{ ...MERC_CARD, marginBottom: 12 }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={agentLabelStyle}>WALLETS <span style={{ color: C.text.fog }}>by stage</span></div>
            <button type="button" onClick={() => setAbout((v) => !v)} aria-expanded={about} aria-label="About these wallets"
              style={{ width: 24, height: 24, borderRadius: 999, border: "1px solid #33333a", background: "none", color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 12, cursor: "pointer", padding: 0, flexShrink: 0 }}>?</button>
            <button onClick={() => setWatchOnly((v) => !v)} disabled={watch.length === 0} aria-pressed={watchOnly} className={watchOnly ? "nx-pill-silver" : "nx-pill-dark"}
              title={watch.length === 0 ? "Star traders below to build a watchlist" : "Show only your watchlist"}
              style={{ marginLeft: "auto", fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: watchOnly ? 600 : 500, color: watchOnly ? TRACKED : C.text.fog, minHeight: 30, padding: "0 11px", cursor: watch.length === 0 ? "default" : "pointer", opacity: watch.length === 0 ? 0.5 : 1 }}>
              ★ Watchlist{watch.length > 0 ? ` (${watch.length})` : ""}
            </button>
          </div>
          {about && (
            <div role="note" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.fog, marginTop: 8, lineHeight: 1.5 }}>
              Top traders on Orderly and Hyperliquid from public on-chain data, ordered by stage, then days watched. Context, not signals. {STRIP_LINE} {STAR_LINE}
            </div>
          )}
          {watchOnly && base.length === 0 && (
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", padding: "16px 0", textAlign: "center" }}>No watched traders in the current board. {STAR_LINE}</div>
          )}
          {noneScored && <div style={{ marginTop: 10, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: "#a1a1aa", lineHeight: 1.5 }}>{NONE_SCORED_LINE}</div>}
          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
            {ready.slice(0, boardAll ? 999 : 6).map(walletCard)}
          </div>
          {ready.length > 6 && (
            <button onClick={() => setBoardAll((v) => !v)} className="nx-pill-dark"
              style={{ marginTop: 10, width: "100%", fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 500, color: C.text.fog, minHeight: 36, padding: "0 12px" }}>
              {boardAll ? "▲ show top 6" : `▼ show ${ready.length - 6} more`}
            </button>
          )}
          {building.length > 0 && (
            <>
              <button onClick={() => setShowBuilding((v) => !v)} aria-expanded={showBuilding}
                style={{ marginTop: 8, width: "100%", textAlign: "left", background: "none", border: "none", borderTop: "1px solid #232327", padding: "11px 2px", minHeight: 44, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, cursor: "pointer" }}>
                {showBuilding ? `Hide the ${building.length} still building a record −` : `Show the ${building.length} still building a record +`}
              </button>
              {showBuilding && <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{building.map(walletCard)}</div>}
            </>
          )}
          <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", marginTop: 10, lineHeight: 1.5 }}>
            Orderly traders (public settlement indexer) copy natively; Hyperliquid traders copy directionally on Nexus. Every single-wallet copy goes through the X-Ray’s copy gate. Not financial advice.
          </div>
        </div>
        );
      })()}

      {/* ── THE SHOVEL LINE — who did what, in one sentence you can act on ── */}
      {shovel && (
        <div className="nx-obsidian-card" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "12px 14px", marginBottom: 14, borderLeft: `3px solid ${C.borderStrong}` }}>
          <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, lineHeight: 1.5, color: "#a1a1aa", flex: 1, minWidth: 220 }}>
            <b style={{ color: "#f4f4f5" }}>{shovel.wallets} wallets</b>
            {shovel.credential && <> with <b style={{ color: "#f4f4f5" }}>{shovel.credential}</b></>}
            {" "}independently opened{" "}
            <b style={{ color: C.text.bright }}><SideWords text={shovel.side} /> {coinLabel(shovel.sym)}</b>
            {" "}in the last {shovel.minutes}m
            {shovel.szUsd > 0 && <span style={{ color: "#a1a1aa" }}>. ${Math.round(shovel.szUsd).toLocaleString()} of size</span>}.
          </span>
          <button
            className="nx-pill-silver"
            title={`Ask Nexus about the ${shovel.sym} cluster`}
            onClick={() => window.dispatchEvent(new CustomEvent("nexus:assistant-ask", { detail: { prompt: `${shovel.wallets} tracked smart-money wallets${shovel.credential ? ` (each ${shovel.credential})` : ""} independently opened ${shovel.side} ${shovel.sym} in the last ${shovel.minutes} minutes. Is this a real cluster or coincidence, what's likely driving it, and does it fit my edge? Be honest if it's thin.` } }))}
            style={{ flexShrink: 0, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 600, color: "#ededf0", minHeight: isMobile ? 44 : 38, padding: "0 14px" }}
          >Ask Nexus <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>
        </div>
      )}

      {/* ── WHERE TRACKED TRADERS AGREE — one line (borst 2026-12-11, PR A of the Lab synthesis audit). It used to be a
          hero card with its own Ask / Share / Draft / <Bolt />Trade per coin, a second copy of the coin panel's actions and of
          the old Crowd board. Now each coin is a tap into its panel (call, trade, every lens); the fused
          board has ONE home under Market boards. The 2× rule (smartConsensus.mjs) is unchanged. */}
      {board && !counted && <div style={{ ...agentCardStyle, marginBottom: 12, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: "#a1a1aa" }}>{MAKERS_UNREAD_LINE}</div>}
      {(consensus.length > 0 || consensusRead.splits.length > 0) && (
        <div style={{ ...agentCardStyle, marginBottom: 12 }}>
          <div style={agentLabelStyle}>WHERE TRACKED TRADERS AGREE</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", marginTop: 8, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: "#a1a1aa", lineHeight: 1.5 }}>
            {consensus.length === 0
              ? <span>No coin has clear agreement right now.</span>
              : consensus.map((c) => (
                <span key={`${c.sym}${c.side}`} title={`${c.count} of the ${c.tracked} tracked traders hold ${c.side}; ${c.against} hold the other side`}>
                  <span style={{ fontFamily: "var(--nx-font-mono)", color: "#ededf0" }}><CoinLink coin={c.sym} /></span>{" "}
                  <SideWords text={`${c.count} ${c.side === "LONG" ? "long" : "short"} · ${c.against} ${c.side === "LONG" ? "short" : "long"}`} />
                </span>
              ))}
          </div>
          {consensusRead.splits.length > 0 && (
            <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa", marginTop: 8, lineHeight: 1.5 }}>
              <span style={{ color: "#a1a1aa" }}>Split, not listed: </span>
              <SideWords text={consensusRead.splits.slice(0, 4).map((x) => `${x.sym} ${x.short} short · ${x.long} long`).join(", ")} />
              {consensusRead.splits.length > 4 ? ` +${consensusRead.splits.length - 4} more` : ""}
            </div>
          )}
          <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: "#a1a1aa", marginTop: 8, lineHeight: 1.5 }}>
            Listed when one side has {CONSENSUS_RATIO}× the other side’s traders. {MAKER_LINE} Agreement across independent traders: context, not a strategy. Tap a coin for its panel.{" "}
            <Link to="/lab?lens=crowd" style={{ color: "#ededf0" }}>Every market, biggest fee first</Link>
          </div>
        </div>
      )}

      {/* ── LIVE SIGNAL FEED ── */}
      {events && events.length > 0 && (
        <div style={{ ...agentCardStyle, marginBottom: 12 }}>
          <div style={{ ...agentLabelStyle, display: "flex", alignItems: "center", gap: 8 }}>
            LIVE SIGNAL FEED
            <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, letterSpacing: 0, textTransform: "none", color: "#a1a1aa" }}>opens and closes · <Bolt />copies</span>
          </div>
          <div style={{ marginTop: 10, display: "flex", flexDirection: "column" }}>
            {feed.rows.map((e, i) => {
              const watched = watch.includes(e.addr);
              const isOpen = e.type === "OPEN";
              return (
              <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "9px 6px", paddingLeft: watched ? 8 : 6, borderBottom: "1px solid #232327", background: watched ? "#ededf008" : "transparent", borderLeft: watched ? `2px solid ${TRACKED}` : "2px solid transparent" }}>
                {/* event dot — a fresh OPEN glows in the side's color, a CLOSE is muted */}
                <span title={isOpen ? "Opened a position" : "Closed a position"} style={{ marginTop: 5, width: 7, height: 7, borderRadius: "50%", flexShrink: 0, background: isOpen ? sideColor(e.side) : "#3f3f46", boxShadow: "none" }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* primary line — reads like a sentence: who · action · side · market */}
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap", fontFamily: "var(--nx-font-mono)" }}>
                    {watched && <span style={{ color: TRACKED, fontSize: 10 }}>★</span>}
                    <span role="button" tabIndex={0} onClick={() => openDetail(e.addr, e.source)} onKeyDown={pressKey(() => openDetail(e.addr, e.source))} title="View trader detail" style={{ fontSize: 11, color: watched ? TRACKED : "#a1a1aa", cursor: "pointer", textDecoration: "underline", textDecorationColor: "#33333a" }}>{short(e.addr)}</span>
                    <span style={{ fontSize: 11, color: isOpen ? "#d4d4d8" : "#a1a1aa" }}>{isOpen ? "opened" : "closed"}</span>
                    <span style={{ ...SIDE_PILL, color: sideColor(e.side), fontSize: 10, fontWeight: 700 }}>{e.side}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: "#ededf0" }}>{coinLabel(e.sym)}</span>
                  </div>
                  {/* meta line — size · price · realized pnl (on close) · source · age */}
                  <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa", marginTop: 3 }}>
                    <span style={{ color: "#a1a1aa" }}>{usd(e.szUsd)} size</span>
                    {priceUsd(e.price) ? <span style={{ color: "#a1a1aa" }}>@ {priceUsd(e.price)} {isOpen ? "entry" : "price"}</span> : null}
                    {e.closedPnl != null && <span style={{ color: e.closedPnl >= 0 ? "#3ecf8e" : "#f7525f", fontWeight: 700 }}>{e.closedPnl >= 0 ? "+" : ""}{usd(e.closedPnl)}</span>}
                    <span style={{ color: "#3f3f46" }}>·</span>
                    <span title={e.source === "orderly" ? "Orderly (native)" : "Hyperliquid"} style={{ color: "#a1a1aa" }}>{e.source === "orderly" ? "Orderly" : "Hyperliquid"}</span>
                    <span style={{ color: "#3f3f46" }}>·</span>
                    <span>{ago(e.ts)} ago</span>
                  </div>
                  {/* actions — only a fresh OPEN is copyable. On a phone they sit under the text so the sentence
                      keeps the full width (beside it, an open stacked into five lines). */}
                  {isOpen && isMobile && (
                    <span style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    {shareBtn({ kind: "smart", symbol: e.sym, direction: e.side, szUsd: e.szUsd, trader: short(e.addr), source: e.source })}
                    {thesisBtn(() => openThesis(e.sym, e.side, "smart-open", { w: short(e.addr) }))}
                    {tradeBtn(() => copy(e.sym, e.side, e.price, null, e.addr, e.source))}
                    </span>
                  )}
                </div>
                {isOpen && !isMobile && (
                  <span style={{ display: "flex", gap: 6, flexShrink: 0, marginTop: 1 }}>
                    {shareBtn({ kind: "smart", symbol: e.sym, direction: e.side, szUsd: e.szUsd, trader: short(e.addr), source: e.source })}
                    {thesisBtn(() => openThesis(e.sym, e.side, "smart-open", { w: short(e.addr) }))}
                    {tradeBtn(() => copy(e.sym, e.side, e.price, null, e.addr, e.source))}
                  </span>
                )}
              </div>
              );
            })}
          </div>
          {feed.rows.length === 0 && (
            <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: "#a1a1aa", padding: "8px 6px" }}>No move of {usdMin}+ in the feed right now.</div>
          )}
          {(feed.more > 0 || feedAll) && (
            <button onClick={() => setFeedAll((v) => !v)}
              style={{ marginTop: 8, width: "100%", background: "none", border: "1px solid #232327", borderRadius: 999, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "6px 0", cursor: "pointer" }}>
              {feedAll ? "▲ show less" : `▼ show ${feed.more} more`}
            </button>
          )}
          {(feed.small > 0 || feedSmall) && (
            <button onClick={() => setFeedSmall((v) => !v)}
              style={{ marginTop: 6, width: "100%", background: "none", border: "none", color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "4px 0", cursor: "pointer" }}>
              {feedSmall ? `hide moves under ${usdMin}` : `${feed.small} ${feed.small === 1 ? "move" : "moves"} under ${usdMin} hidden · show`}
            </button>
          )}
        </div>
      )}

      {/* ── More: the stretched-funding scan and the tier changes (secondary lists, one tap away) ── */}
      <div style={{ borderBottom: "1px solid #232327", marginTop: 4 }}>
        <Fold title="More" note="Wallets crossing a tier bar. Stretched funding across every market lives on Market boards.">
          {/* The stretched-funding scan moved to ONE home (borst 2026-12-11): Every market, and per coin the
              coin panel. A link, not a third copy. */}
          <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa", lineHeight: 1.5, marginBottom: 12 }}>
            Stretched funding across every market: <Link to="/lab?lens=crowd" style={{ color: "#ededf0" }}>Every market, by fee</Link>
          </div>

      {/* ── Tier changes (low-noise, ~daily) ── */}
      {trackedSignals.length > 0 && (
        <div style={{ ...agentCardStyle, marginBottom: 12 }}>
          <div style={agentLabelStyle}>TIER CHANGES <span style={{ color: "#a1a1aa" }}>— a wallet crossing a stated bar on its realized-P&L record. Copying them is not measured.</span></div>
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
            {trackedSignals.map((s, i) => {
              const up = s.kind === "TIER_UP";
              return (
                <div role="button" tabIndex={0} key={i} onClick={() => openDetail(s.wallet, "orderly")} onKeyDown={pressKey(() => openDetail(s.wallet, "orderly"))} title="Open the wallet's Tracked Record"
                  style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", cursor: "pointer", padding: "5px 0", borderTop: i ? "1px solid #232327" : "none" }}>
                  <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: up ? "#ededf0" : "#a1a1aa", width: 16, flexShrink: 0 }}>{up ? "▲" : "▽"}</span>
                  <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#ededf0", flexShrink: 0, textDecoration: "underline", textDecorationColor: "#33333a" }}>{short(s.wallet)}</span>
                  <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa" }}>
                    {up ? "earned" : "dropped to"} {s.toTier ? s.toTier : "no tier"}
                    {s.operatorScore != null && up ? <span style={{ color: "#a1a1aa" }}> · score {s.operatorScore}</span> : null}
                  </span>
                  <span style={{ marginLeft: "auto", fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa", flexShrink: 0 }}>{ago(s.ts)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

        </Fold>
      </div>
    </div>
  );
}
