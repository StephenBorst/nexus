// ── THE PROOF — the unified track-records hub ────────────────────────────────
// One destination for every trustless record Nexus produces: our own signals, human
// callers, autonomous agents, external AI agents (the Arena), and desks (teams). All graded
// from public data, never self-reported, and kept in a hash-chained ledger anyone can recompute (on-chain anchoring paused).
// Order (borst, 2026-10-23: "too dense for normal users"; reads half visual-first 2026-11-21): the verdict + the bar
// → the family radar (which style of bot the market is paying, 2026-12-22) → the read table → the leads as cards →
// every read vs a random entry → the paper wallets → the one board (Still testing on a tap) → the words, the market
// and the week, folded → graded calls, led by the full record → verified callers → the other records, folded → the
// ledger line → "How we grade".
// Every board is fail-soft: sparse at cold-start by design, never broken.
import { ArrowRight as LxArrowRight, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { riskBrief, RISK_MIN_CALLS } from "@/lib/recordRisk.mjs";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dismissBootLayer } from "@/lib/bootLayer.mjs";
import { Link, useNavigate } from "react-router-dom";
import { readingShellClearLauncher } from "@/lib/pageShell.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import CarrySleeve from "./CarrySleeve";
import { recordShareText, recordShareHref, recordShareLink } from "@/lib/recordShare.mjs";
import { agoShort } from "@/lib/callPulse.mjs";
import Fold from "./Fold";
import HowWeGrade from "./HowWeGrade";
import { callsRecordLine, callersLine, PLAIN_WORDS, engineNote, ORDER_LINES } from "@/lib/proofCopy.mjs";
import { ruleCheckFor, ruleCheckLine } from "@/lib/ruleCheck.mjs";
import { engineBeat, ENGINE_QUIET_H } from "@/lib/engineBeat.mjs";
import SignalBoard, { type Scorecard, useBoardGroups } from "./SignalBoard";
import WeeklyScorecard from "./WeeklyScorecard";
import { MarketStats, SideChart, PaperWallets } from "./EngineOverview";
import ReadTable from "./ReadTable";
import ShadowLane from "./ShadowLane";
import LeadCards, { type LeadCard } from "./LeadCards";
import { leadCards } from "@/lib/proofLayout.mjs";
import { pressKey } from "@/utils/a11y";
import { useFeed } from "@/hooks/useLabFeed";
import { BOARD_URL, BOARD_COPY, boardOk, boardStamp, PROOF_EVERY_MS } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import ProofAvatar from "./ProofAvatar";

// Runs folded into Proof (borst 2026-12-22): the runs board and the Wire, one tap away, lazily loaded.
const RunsBoard = lazy(() => import("@/pages/lab/RunsBoard").then((m) => ({ default: m.RunsBoard })));
const TheWire = lazy(() => import("@/pages/lab/TheWire").then((m) => ({ default: m.TheWire })));

const SHEEN: import("react").CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };

const API = "https://og.nexustradinglabs.com";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const BONE = "#ededf0", BRIGHT = "#f4f4f5", FOG = "#a1a1aa", MUTED = "#71717a";
const POS = "#3ecf8e", NEG = "#f7525f";
const BORDER = "#232327", SURFACE_ALT = "#0f0f11";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const usd = (n: number) => `${n < 0 ? "-" : "+"}$${Math.abs(n) >= 1000 ? `${(Math.abs(n) / 1000).toFixed(1)}K` : Math.abs(n).toFixed(2)}`;

// ── data types (only the fields we render) ──
// Our engine callers' all-time graded record (GET /calls/pulse `engineRecords`, app/lib/callPulse.mjs).
type EngineRecord = { wallet: string; caller?: string; graded: number; wins: number; netR: number; lastAt: number | null; posted?: number; lastPostedAt?: number | null };

// An engine's posted calls vs the setups its own registered rules find (GET /engines/rule-check/:wallet,
// app/lib/ruleCheck.mjs). Only for a wallet with a rule check; no line until it reads.
function EngineRuleCheck({ wallet }: { wallet: string }) {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    if (!ruleCheckFor(wallet)) return;
    let alive = true;
    fetch(`${API}/engines/rule-check/${wallet.toLowerCase()}`).then((r) => r.json())
      .then((d) => { if (alive) setLine(d?.ok ? ruleCheckLine(d, Date.now()) : null); }).catch(() => { /* no line */ });
    return () => { alive = false; };
  }, [wallet]);
  if (!line) return null;
  return <span style={{ order: 21, flexBasis: "100%", fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.45, whiteSpace: "normal" }}>{line} {ruleCheckFor(wallet)?.gaps || ""}</span>;
}
type Caller = { wallet: string; displayName?: string; pfp?: string; hitRate: number; avgR: number; calls: number; score: number; meritRank?: { glyph: string; title: string } | null; risk?: Parameters<typeof riskBrief>[0] };
type Agent = { rank: number; wallet: string; displayName?: string; pfp?: string; trades: number; winRate: number; netPnl: number; profitFactor: number; score: number };
type ArenaAgent = { wallet: string; name: string; builder?: string; pfp?: string; avatar?: string; currentPosition?: { symbol: string; direction: string } | null; paper?: { trades: number; winRate: number; netPnl: number } | null; live?: { trades: number; winRate: number; netPnl: number } | null };
type Desk = { id: string; name: string; pfp?: string; avatar?: string; rank: number; members: number; calls: number; hitRate: number; totalR: number; score: number };
type Ledger = { ledgerHash?: string; count?: number; onChain?: { txHash?: string; explorer?: string; verified?: boolean } | null };
type ProofCard = {
  wallet: string; displayName?: string | null; pfp?: string | null;
  coin: string; direction: "LONG" | "SHORT"; entryPrice?: number; stopLoss?: number; takeProfit1?: number;
  outcome: "WIN" | "LOSS"; r: number; createdAt?: number | null; gradedAt?: number | null;
  thesis?: string | null; catalyst?: string | null; targetWindow?: string | null;
  regimeTrend?: string | null; planScore?: number | null;
};
type ProofOfEdge = { cards: ProofCard[]; summary?: { resolved: number; wins: number; hitRate: number; avgR: number } };

function SectionTitle({ title }: { title: string }) {
  return <h2 style={{ margin: "0 0 12px", fontFamily: UI, fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", color: BRIGHT }}>{title}</h2>;
}

const rowStyle = (clickable: boolean, isMobile: boolean): React.CSSProperties => ({
  display: "flex", alignItems: "center", gap: isMobile ? 10 : 12,
  borderRadius: 10, padding: isMobile ? "10px 12px" : "10px 14px",
  overflow: "hidden", minWidth: 0, boxSizing: "border-box",
  cursor: clickable ? "pointer" : "default",
});
const rankCell: React.CSSProperties = { fontFamily: MONO, fontSize: 11, fontWeight: 600, color: FOG, flexShrink: 0, width: 18, textAlign: "center", fontVariantNumeric: "tabular-nums" };
const nameWrap: React.CSSProperties = { display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", minWidth: 0, flex: "1 1 0%" };
const nameCell: React.CSSProperties = { fontFamily: MONO, fontSize: 12, fontWeight: 700, color: BRIGHT, minWidth: 0, overflowWrap: "anywhere" };
const statCell: React.CSSProperties = { fontFamily: MONO, fontSize: 10.5, lineHeight: 1.45, color: FOG, flexShrink: 0, fontVariantNumeric: "tabular-nums", minWidth: 0 };
const scoreCell: React.CSSProperties = { marginLeft: "auto", fontFamily: MONO, fontSize: 10.5, lineHeight: 1.45, fontWeight: 600, flexShrink: 0, fontVariantNumeric: "tabular-nums", minWidth: 0 };
const UNREAD_LINE = "Couldn’t read this right now. It retries every 5 minutes and when you come back to this tab.";
/** A served list, or undefined while reading, null when the board couldn't be read. */
function listFrom<T>(body: Record<string, unknown> | null | undefined, key: string): T[] | null | undefined {
  if (body === undefined) return undefined;
  if (body === null) return null;
  return Array.isArray(body[key]) ? (body[key] as T[]) : null;
}
const listChecks = new Map<string, (b: Record<string, unknown>) => boolean>();
/** A stable check per key (the feed compares checks by identity): the reply carries that list. */
function hasList(key: string) {
  if (!listChecks.has(key)) listChecks.set(key, (b) => Array.isArray(b?.[key]));
  return listChecks.get(key)!;
}
const empty = (t: string) => <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED, padding: "6px 2px" }}>{t}</div>;

const fmtDate = (ms?: number | null) => ms ? new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";

// ── PROOF OF EDGE card — one resolved call, traced through the public record ──
// Borrowed framing (Quotient): the thesis → the levels → the first-touch outcome,
// none of it self-reported. Directional chips stay monochrome (positioning, not P&L);
// only the WIN/LOSS outcome + R carry the pos/neg chroma.
function ProofEdgeCard({ c, onClick }: { c: ProofCard; onClick: () => void }) {
  const win = c.outcome === "WIN";
  const tone = win ? POS : NEG;
  const chip: React.CSSProperties = { fontFamily: MONO, fontSize: 8.5, fontWeight: 700, letterSpacing: "0.05em", color: BRIGHT, background: "#141416", border: `1px solid ${BORDER}`, borderRadius: 3, padding: "2px 6px", whiteSpace: "nowrap" };
  return (
    <div role="button" tabIndex={0} onClick={onClick} onKeyDown={pressKey(onClick)} style={{
      background: SURFACE_ALT, border: `1px solid ${BORDER}`, borderLeft: `2px solid ${tone}`,
      borderRadius: 6, padding: 12, cursor: "pointer", display: "flex", flexDirection: "column", gap: 8,
    }}>
      {/* Author + outcome */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ProofAvatar src={c.pfp} name={c.displayName || short(c.wallet)} seed={c.wallet} size={22} />
        <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.displayName || short(c.wallet)}</span>
        <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 10, fontWeight: 700, color: tone, whiteSpace: "nowrap" }}>
          {win ? "✓ WIN" : "✗ LOSS"} {c.r >= 0 ? "+" : ""}{c.r}R
        </span>
      </div>
      {/* Market line */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, color: BONE }}>{c.coin}</span>
        <span style={chip}>{c.direction}</span>
        {c.regimeTrend && <span style={{ fontFamily: MONO, fontSize: 8, color: MUTED, border: `1px solid ${BORDER}`, borderRadius: 3, padding: "1px 5px" }}>{c.regimeTrend.replace("TREND_", "").replace("_", " ")}</span>}
        {c.gradedAt && <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 8.5, color: MUTED }}>{fmtDate(c.createdAt)} → {fmtDate(c.gradedAt)}</span>}
      </div>
      {/* Thesis */}
      {c.thesis && (
        <div style={{ fontFamily: UI, fontSize: 12, color: FOG, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          &quot;{c.thesis}&quot;
        </div>
      )}
      {/* Catalyst + exit window (the Signal framing) */}
      {(c.catalyst || c.targetWindow) && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          {c.catalyst && <span style={{ fontFamily: MONO, fontSize: 9.5, color: FOG, background: "#141416", border: `1px solid ${BORDER}`, borderRadius: 3, padding: "2px 6px" }}>⚡ {c.catalyst}</span>}
          {c.targetWindow && <span style={{ fontFamily: MONO, fontSize: 9, color: MUTED }}>⌛ {c.targetWindow}</span>}
        </div>
      )}
      {/* Levels — the claim that was graded */}
      {c.entryPrice != null && (
        <div style={{ fontFamily: MONO, fontSize: 9.5, color: MUTED, borderTop: `1px solid ${BORDER}`, paddingTop: 7 }}>
          entry {c.entryPrice} · target {c.takeProfit1 ?? "—"} · stop {c.stopLoss ?? "—"}
        </div>
      )}
    </div>
  );
}

/**
 * `embedded` = rendered inside the Lab's Proof tab (borst 2026-12-11): the same page, minus what the Lab already says
 * above it: the story headline + its share row (the Lab's status bar carries the same story). /proof itself (the public URL, its link cards and boot snapshot) renders it whole.
 */
export default function ProofPage({ embedded = false }: { embedded?: boolean } = {}) {
  useLayoutEffect(() => { dismissBootLayer(); }, []);
  const isMobile = useIsMobile();
  // Phone: a ranks row wraps instead of scrolling sideways — rank · name stay on line 1, the stats drop to line 2.
  // No composite score is printed (callerScore / agentScore are 0–100 blends, not grades): the rows show the record's
  // own numbers, and the order line under each title says what the order is.
  const rowM: React.CSSProperties = isMobile ? { flexWrap: "wrap", rowGap: 6 } : {};
  const statM: React.CSSProperties = isMobile ? { order: 10, flexBasis: "100%", maxWidth: "100%", boxSizing: "border-box", paddingLeft: 70, marginLeft: 0, flexShrink: 1, whiteSpace: "normal" } : {};
  const engineStatM: React.CSSProperties = isMobile ? { order: 10, flexBasis: "100%", maxWidth: "100%", boxSizing: "border-box", paddingLeft: 42, marginLeft: 0, flexShrink: 1, whiteSpace: "normal" } : { order: 10, flexBasis: "100%", maxWidth: "100%", boxSizing: "border-box", paddingLeft: 48, marginLeft: 0, flexShrink: 1, whiteSpace: "normal" };
  const navigate = useNavigate();
  // Spine S2 (borst 2026-12-11): every board on this page reads through the Lab feed, one request per URL shared with
  // the header, the table and the board below; the saved scoreboard draws at once; nothing is read in a hidden tab; the
  // page refreshes the moment it shows again. A board that can't be read says so (never "none yet", never 0).
  const lbF = useFeed<{ leaderboard?: Caller[]; criteria?: { minCalls?: number } }>(`${API}/theses/leaderboard`, { everyMs: PROOF_EVERY_MS, valid: hasList("leaderboard") });
  const agentsF = useFeed<{ leaderboard?: Agent[] }>(`${API}/agents/leaderboard`, { everyMs: PROOF_EVERY_MS, valid: hasList("leaderboard") });
  const arenaF = useFeed<{ agents?: ArenaAgent[] }>(`${API}/arena/agents`, { everyMs: PROOF_EVERY_MS, valid: hasList("agents") });
  const desksF = useFeed<{ desks?: Desk[] }>(`${API}/desks`, { everyMs: PROOF_EVERY_MS, valid: hasList("desks") });
  const pulseF = useFeed<{ engineRecords?: EngineRecord[] }>(`${API}/calls/pulse`, { everyMs: PROOF_EVERY_MS, valid: hasList("engineRecords") });
  const ledgerF = useFeed<Ledger>(`${API}/agents/ledger`, { everyMs: PROOF_EVERY_MS });
  const proofF = useFeed<{ cards?: ProofOfEdge["cards"]; summary?: ProofOfEdge["summary"] }>(`${API}/theses/proof-of-edge`, { everyMs: PROOF_EVERY_MS, valid: hasList("cards") });
  const boardF = useFeed<Scorecard>(BOARD_URL, { everyMs: PROOF_EVERY_MS, copyKey: BOARD_COPY, valid: boardOk, stamp: boardStamp });

  // undefined = reading ("loading…"), null = couldn't be read (said in words), else the list
  const callers = listFrom<Caller>(lbF.data, "leaderboard");
  const minCalls = Number(lbF.data?.criteria?.minCalls) > 0 ? Number(lbF.data?.criteria?.minCalls) : 5;
  const agents = listFrom<Agent>(agentsF.data, "leaderboard");
  const arena = listFrom<ArenaAgent>(arenaF.data, "agents");
  const desks = listFrom<Desk>(desksF.data, "desks");
  const engineRecs = listFrom<EngineRecord>(pulseF.data, "engineRecords");
  const shareHref = useMemo(() => {
    const t = pulseF.data ? recordShareText(pulseF.data) : null;
    return t ? recordShareHref(t, recordShareLink(pulseF.data)) : null;
  }, [pulseF.data]);
  const ledger = ledgerF.data ?? null;
  const proof: ProofOfEdge | null = proofF.data ? { cards: proofF.data.cards ?? [], summary: proofF.data.summary } : null;
  const proofUnread = proofF.data === null;
  const scorecard: Scorecard | null = useMemo(
    () => (boardF.data === undefined ? null : boardF.data === null ? ({ axes: [], failed: true } as unknown as Scorecard) : boardF.data),
    [boardF.data],
  );
  const [allCalls, setAllCalls] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const howRef = useRef<HTMLDivElement>(null);
  const [jumpToHow, setJumpToHow] = useState(0);
  // "How we grade ↓" at the top opens the section at the foot and brings it into view.
  useEffect(() => { if (jumpToHow) howRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [jumpToHow]);
  const openHow = () => { setHowOpen(true); setJumpToHow((n) => n + 1); };
  const [wordsOpen, setWordsOpen] = useState(false);
  // "Behind the table" (borst 2026-11-29): the leads, sides vs random, paper wallets and the full board, one tap away.
  const [behindOpen, setBehindOpen] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);
  const wordsRef = useRef<HTMLDivElement>(null);
  const [jumpToWords, setJumpToWords] = useState(0);
  useEffect(() => { if (jumpToWords) wordsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [jumpToWords]);
  const openWords = () => { setWordsOpen(true); setJumpToWords((n) => n + 1); };

  // The reads half: the board's own groups (SignalBoard's useBoardGroups), so the strip and the cards match it.
  const { groups: boardRows, paperCounts, judgments } = useBoardGroups(scorecard);
  const groups = scorecard && !scorecard.failed ? boardRows : null;
  const leads = useMemo(() => (groups ? (leadCards(groups, paperCounts) as LeadCard[]) : []), [groups, paperCounts]);

  const cards = proof?.cards ?? [];
  const shownCards = allCalls ? cards.slice(0, 12) : cards.slice(0, 6);
  const record = callsRecordLine(proof?.summary);

  const page = (
    <div style={embedded ? { width: "100%", boxSizing: "border-box", paddingBottom: isMobile ? 96 : 40 } : readingShellClearLauncher(isMobile, { top: 24 })}>
      {/* 1 · THE STORY — what longs and shorts made this week and over 30 days, from every paper bot (marketStory.mjs), with
          the one computed claim under it (proofHeadline: a cleared read, or none). */}
      {!embedded && (
        <header style={{ marginBottom: 4 }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 6 }}>The proof</div>
          <h1 style={{ margin: 0, fontFamily: UI, fontSize: "clamp(24px, 3vw, 32px)", fontWeight: 600, color: BRIGHT, letterSpacing: "-0.02em", lineHeight: 1.15 }}>Strategies, on paper, in public</h1>
          <button type="button" onClick={openHow} style={{ background: "none", border: "none", padding: "8px 0 0", minHeight: 32, cursor: "pointer", fontFamily: UI, fontSize: 13, color: FOG, textDecoration: "underline", textUnderlineOffset: 3, textDecorationColor: MUTED }}>How it’s measured</button>
          {shareHref && <a href={shareHref} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 16, fontFamily: UI, fontSize: 13, color: FOG, textDecoration: "none" }}>Share</a>}
        </header>
      )}
      {/* Holds the age line's height while it reads (nothing is drawn then), so the table below doesn't drop. */}
      <div style={{ marginTop: 18, minHeight: 24 }}>
        <FeedAgeLine entry={boardF.entry} everyMs={PROOF_EVERY_MS} label="Scoreboard"
          unreadText="Couldn’t read the scoreboard right now. It retries every 5 minutes and when you come back to this tab." />
      </div>

      {/* 2 · THE TABLE (borst 2026-11-29) — every registered read as a row a trader already reads: win rate · trades ·
          avg R · status. One set of numbers (since each read was registered); the Status pills carry the board's counts.
          The misses and the reads still testing stay on it. */}
      <ReadTable scorecard={scorecard} judgments={judgments} paperCounts={paperCounts} isMobile={isMobile} onWords={openWords} />
      {!embedded && (
        <section style={{ marginTop: 18, borderBottom: `1px solid ${BORDER}` }}>
          <Fold title="Runs" note="Every open paper run, and what changed today." open={runsOpen} onToggle={() => setRunsOpen((v) => !v)}>
            {runsOpen && <Suspense fallback={null}><RunsBoard isMobile={isMobile} /><div style={{ marginTop: 14 }}><TheWire /></div></Suspense>}
          </Fold>
        </section>
      )}

      {/* 2b · IN SHADOW (borst 2026-12-10, autopsy-rules.md §4–§5) — patterns an autopsy found in a read's 30 judged
          paper trades, counted forward beside what they leave out. Not live, not traded, not graded. */}
      <ShadowLane scorecard={scorecard} isMobile={isMobile} />

      {/* 3 · BEHIND THE TABLE, folded: the leads as cards, every read vs random per side, the paper wallets, and the full
          board (with each read's old-data grade, labelled). Same groups and order as the table. */}
      <section style={{ marginTop: 28, borderBottom: `1px solid ${BORDER}` }}>
        <Fold title="Behind the table" note="The leads as cards, every read against random entries side by side, the paper wallets, and the full board with each read’s history." open={behindOpen} onToggle={() => setBehindOpen((v) => !v)}>
          {/* The leads — closest to clearing, as cards. Mean R never alone: always beside a random entry. */}
          {scorecard && !scorecard.failed && <LeadCards cards={leads} isMobile={isMobile} onWords={openWords} />}

          {/* Every read vs random trades, per side (word-chip cards), then the paper wallets. */}
          <SideChart scorecard={scorecard} />
          <PaperWallets isMobile={isMobile} />

          {/* The one board — every read, best first; Still testing opens on a tap. The misses stay on it. */}
          <SignalBoard scorecard={scorecard} />
        </Fold>
      </section>

      {/* 5 · REFERENCE, folded: the words, the market the reads ran in, the frozen week (sha256). */}
      <section style={{ marginTop: 18, borderBottom: `1px solid ${BORDER}` }}>
        <div id="proof-words" ref={wordsRef} style={{ scrollMarginTop: 120 }}>
          <Fold title="What the words mean" note="R, bps, the grades, random entries, the holdout." open={wordsOpen} onToggle={() => setWordsOpen((v) => !v)}>
            <PlainWords isMobile={isMobile} />
          </Fold>
        </div>
        {scorecard && !scorecard.failed && (
          <Fold title="The market these reads ran in" note="What a random long and a random short earned, and BTC. The bar a read’s side has to beat.">
            <MarketStats scorecard={scorecard} />
          </Fold>
        )}
        {/* The week, frozen: one snapshot per week with its sha256 (weeklyScorecard.mjs, pipeline-if-then.md). */}
        <WeeklyScorecard />
      </section>

      {/* 3 · GRADED CALLS + VERIFIED CALLERS — the human record, traced call by call. */}
      <section style={{ marginTop: 44 }}>
        <SectionTitle title="Graded calls" />
        {/* The cards are the TOP calls by graded R, so they read as wins. The full record leads, so the
            typical call is stated before the best ones. */}
        {record && (
          <div style={{ marginTop: -2, marginBottom: 14, fontFamily: UI, lineHeight: 1.5 }}>
            <div style={{ fontSize: 15, color: BRIGHT }}>
              {record.record.split(" · ")[0]} · <span style={{ color: record.avgR >= 0 ? POS : NEG }}>{record.record.split(" · ")[1]}</span>
            </div>
            <div style={{ marginTop: 2, fontSize: 13, color: MUTED }}>{record.caveat}</div>
          </div>
        )}
        {proofUnread && empty(UNREAD_LINE)}
        {cards.length > 0 && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(auto-fill, minmax(300px, 1fr))", gap: 10 }}>
              {shownCards.map((c) => (
                <ProofEdgeCard key={`${c.wallet}-${c.coin}-${c.gradedAt ?? c.createdAt}`} c={c} onClick={() => navigate(`/feed/trader/${c.wallet}`)} />
              ))}
            </div>
            {cards.length > 6 && (
              <button type="button" onClick={() => setAllCalls((v) => !v)}
                style={{ marginTop: 6, background: "none", border: "none", padding: "10px 0", minHeight: 40, cursor: "pointer", fontFamily: UI, fontSize: 13, color: MUTED }}>
                {allCalls ? "Show fewer ↑" : `Show ${Math.min(cards.length, 12) - 6} more ↓`}
              </button>
            )}
          </>
        )}

        <div style={{ marginTop: 32 }}>
          <SectionTitle title="Verified callers" />
          {callers === undefined ? empty("loading…") : callers === null ? empty(UNREAD_LINE) : (
            <>
              <div style={{ marginTop: -4, marginBottom: 12, fontFamily: UI, fontSize: 13.5, color: FOG, lineHeight: 1.5 }}>{callersLine(callers.length, minCalls)} {callers.length > 1 ? ORDER_LINES.callers : ""}</div>
              {callers.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {callers.slice(0, 15).map((c, i) => (
                    <div role="link" tabIndex={0} key={c.wallet} onClick={() => navigate(`/feed/trader/${c.wallet}`)} onKeyDown={pressKey(() => navigate(`/feed/trader/${c.wallet}`))} className="nx-obsidian nx-obsidian-interactive" style={{ ...rowStyle(true, isMobile), ...rowM }}>
                      <span aria-hidden className="nx-sheen-panel" style={SHEEN} />
                      <span style={rankCell}>{i + 1}</span>
                      <ProofAvatar src={c.pfp} name={c.displayName || short(c.wallet)} seed={c.wallet} isMobile={isMobile} />
                      <span style={nameWrap}>
                        <span style={nameCell}>{c.displayName || short(c.wallet)}</span>
                        {c.meritRank?.glyph && <span title={c.meritRank.title} style={{ fontFamily: MONO, fontSize: 10, color: BONE, flexShrink: 0 }}>{c.meritRank.glyph}</span>}
                      </span>
                      <span style={{ ...statCell, ...statM }} title={riskBrief(c.risk) ?? `Risk in R shows from ${RISK_MIN_CALLS} graded calls`}>{c.calls} calls · {c.hitRate}% · {c.avgR >= 0 ? "+" : ""}{c.avgR}R{riskBrief(c.risk) ? ` · ${riskBrief(c.risk)}` : ""}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* 4 · THE OTHER RECORDS — one tap away. */}
      <section style={{ marginTop: 30, borderBottom: `1px solid ${BORDER}` }}>
        {/* Our engine callers: our own bots post calls from their own wallets and take the same grade as
            everyone, counted apart from people (callPulse.mjs). Losses stay on it: it's an experiment in the
            open, not a signal service. */}
        <Fold title="Our engine callers" count={engineRecs?.length}>
          {engineRecs === undefined ? empty("loading…") : engineRecs === null ? empty(UNREAD_LINE) : engineRecs.length === 0 ? empty("No engine call posted yet.") : (
            <>
              <div style={{ marginTop: -2, marginBottom: 10, fontFamily: UI, fontSize: 13, color: FOG, lineHeight: 1.5 }}>
                Our own strategies post calls from their own wallets. Same grader, same public price, counted apart from people. An experiment in the open, losses included. Not a signal service.
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {engineRecs.map((e) => {
                  const winPct = e.graded > 0 ? Math.round((e.wins / e.graded) * 100) : 0;
                  const note = engineNote(e.wallet);
                  return (
                    <div role="link" tabIndex={0} key={e.wallet} onClick={() => navigate(`/feed/trader/${e.wallet}`)} onKeyDown={pressKey(() => navigate(`/feed/trader/${e.wallet}`))} className="nx-obsidian nx-obsidian-interactive" style={{ ...rowStyle(true, isMobile), ...rowM, flexWrap: "wrap", rowGap: 6 }}>
                      <span aria-hidden className="nx-sheen-panel" style={SHEEN} />
                      <ProofAvatar variant="engine" name={e.caller || short(e.wallet)} seed={e.wallet} isMobile={isMobile} />
                      <span style={nameWrap}>
                        <span style={nameCell}>{e.caller || short(e.wallet)}</span>
                        <span className="nx-proof-pill nx-proof-pill-caps">ENGINE</span>
                      </span>
                      <span style={{ ...statCell, ...engineStatM }}>
                        {e.graded > 0 ? (
                          <>{e.graded} graded · {winPct}% wins · <span style={{ color: e.netR >= 0 ? POS : NEG, whiteSpace: "nowrap" }}>{e.netR >= 0 ? "+" : "−"}{Math.abs(e.netR).toFixed(1)}R net</span></>
                        ) : <>No graded call yet{Number.isFinite(e.posted) ? ` · ${e.posted} posted` : ""}</>}
                        {/* Freshness: a quiet engine reads as quiet, not alive (lastAt = its newest graded call). */}
                        {e.lastAt ? <>{" · "}<span style={{ whiteSpace: "nowrap" }}>last graded {agoShort(e.lastAt, Date.now())} ago</span></> : null}
                        {e.lastPostedAt ? <>{" · "}<span style={{ whiteSpace: "nowrap" }}>last call {agoShort(e.lastPostedAt, Date.now())} ago</span></> : null}
                        {/* Heartbeat (engineBeat.mjs): a stopped engine reads as stopped. */}
                        {engineBeat(e, Date.now()).state === "QUIET" ? <>{" · "}<span style={{ whiteSpace: "nowrap", color: BONE }}>quiet: no call in {ENGINE_QUIET_H}h+</span></> : null}
                      </span>
                      {/* What it trades, in plain words (ENGINE_NOTES, proofCopy.mjs). */}
                      {note && <span style={{ order: 20, flexBasis: "100%", fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.45, whiteSpace: "normal" }}>{note}</span>}
                      <EngineRuleCheck wallet={e.wallet} />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Fold>

        <Fold title="Autonomous agents" count={agents?.length}>
          {agents === undefined ? empty("loading…") : agents === null ? empty(UNREAD_LINE) : agents.length === 0 ? empty("No ranked agents yet: 10 live trades over 3+ days to qualify.") : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ marginBottom: 4, fontFamily: UI, fontSize: 13, color: FOG, lineHeight: 1.5 }}>{ORDER_LINES.agents}</div>
              {agents.slice(0, 15).map((a) => (
                <div role="link" tabIndex={0} key={a.wallet} onClick={() => navigate(`/feed/trader/${a.wallet}`)} onKeyDown={pressKey(() => navigate(`/feed/trader/${a.wallet}`))} className="nx-obsidian nx-obsidian-interactive" style={{ ...rowStyle(true, isMobile), ...rowM }}>
                  <span aria-hidden className="nx-sheen-panel" style={SHEEN} />
                  <span style={rankCell}>{a.rank}</span>
                  <ProofAvatar src={a.pfp} name={a.displayName || short(a.wallet)} seed={a.wallet} isMobile={isMobile} />
                  <span style={nameWrap}>
                    <span style={nameCell}>{a.displayName || short(a.wallet)}</span>
                  </span>
                  <span style={{ ...statCell, ...statM }}>{a.trades}T · {a.winRate}% · PF {a.profitFactor} · <span style={{ color: a.netPnl >= 0 ? POS : NEG }}>{usd(a.netPnl)}</span></span>
                </div>
              ))}
            </div>
          )}
        </Fold>

        <Fold title="Arena · external AI agents" count={arena?.length}>
          {arena === undefined ? empty("loading…") : arena === null ? empty(UNREAD_LINE) : arena.length === 0 ? (
            <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED, padding: "6px 2px" }}>
              No agents registered yet. <span role="link" tabIndex={0} onClick={() => navigate("/arena")} onKeyDown={pressKey(() => navigate("/arena"))} style={{ color: BONE, cursor: "pointer" }}>Enter the Arena <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></span>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {arena.slice(0, 15).map((a, i) => {
                const s = a.live || a.paper;
                return (
                  <div role="link" tabIndex={0} key={a.wallet} onClick={() => navigate("/arena")} onKeyDown={pressKey(() => navigate("/arena"))} className="nx-obsidian nx-obsidian-interactive" style={{ ...rowStyle(true, isMobile), ...rowM }}>
                    <span aria-hidden className="nx-sheen-panel" style={SHEEN} />
                    <span style={rankCell}>{i + 1}</span>
                    <ProofAvatar src={a.pfp || a.avatar} name={a.name} seed={a.wallet || a.name} isMobile={isMobile} />
                    <span style={nameWrap}>
                      <span style={nameCell}>{a.name}</span>
                      {a.builder && <span className="nx-proof-pill">{a.builder}</span>}
                      <span className={a.live ? "nx-proof-pill nx-proof-pill-caps nx-proof-pill-live" : "nx-proof-pill nx-proof-pill-caps"}>{a.live ? "LIVE" : "PAPER"}</span>
                    </span>
                    {s ? <span style={{ ...scoreCell, color: FOG, ...statM }}>{s.trades}T · {s.winRate}% · <span style={{ color: s.netPnl >= 0 ? POS : NEG }}>{usd(s.netPnl)}</span></span>
                       : <span style={{ ...scoreCell, fontWeight: 500, color: FOG, ...statM }}>no graded trades yet</span>}
                  </div>
                );
              })}
            </div>
          )}
        </Fold>

        <Fold title="Desks · teams" count={desks?.length}>
          {desks === undefined ? empty("loading…") : desks === null ? empty(UNREAD_LINE) : desks.length === 0 ? empty("No desks yet. Teams rank by their members’ combined graded record.") : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ marginBottom: 4, fontFamily: UI, fontSize: 13, color: FOG, lineHeight: 1.5 }}>{ORDER_LINES.desks}</div>
              {desks.slice(0, 15).map((d) => (
                <div role="link" tabIndex={0} key={d.id} onClick={() => navigate("/feed")} onKeyDown={pressKey(() => navigate("/feed"))} className="nx-obsidian nx-obsidian-interactive" style={{ ...rowStyle(true, isMobile), ...rowM }}>
                  <span aria-hidden className="nx-sheen-panel" style={SHEEN} />
                  <span style={rankCell}>#{d.rank}</span>
                  <ProofAvatar src={d.pfp || d.avatar} name={d.name} seed={d.id || d.name} isMobile={isMobile} />
                  <span style={nameWrap}>
                    <span style={nameCell}>{d.name}</span>
                  </span>
                  <span style={{ ...statCell, ...statM }}>{d.members} members · {d.calls} calls · {d.hitRate}% · {d.totalR >= 0 ? "+" : ""}{d.totalR}R</span>
                </div>
              ))}
            </div>
          )}
        </Fold>

      </section>

      {/* 5 · THE LEDGER — small: where anyone can check it. */}
      <footer style={{ marginTop: 22, display: "flex", alignItems: "center", gap: "8px 14px", flexWrap: "wrap", fontFamily: UI, fontSize: 12, color: MUTED }}>
        {ledger?.ledgerHash && (
          <>
            <span style={{ fontFamily: MONO, fontSize: 10, color: MUTED }} title={`Ledger SHA-256: ${ledger.ledgerHash}`}>
              Ledger {ledger.ledgerHash.slice(0, 6)}…{ledger.ledgerHash.slice(-5)}{ledger.count != null ? ` · ${ledger.count} records` : ""}
            </span>
            <a href={`${API}/agents/ledger`} target="_blank" rel="noopener noreferrer" style={{ color: FOG, textDecoration: "none" }}>Recompute <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a>
          </>
        )}
        {/* On-chain anchoring is paused (ONCHAIN_ANCHOR_LIVE="false"): only render when verified AND carrying a specific explorer tx URL (no dead contract fallback). */}
        {ledger?.onChain?.verified && (
          ledger.onChain.explorer ? <a href={ledger.onChain.explorer} target="_blank" rel="noopener noreferrer" style={{ color: FOG, textDecoration: "none" }}>On-chain record <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a> : null
        )}
        <span role="link" tabIndex={0} onClick={() => navigate("/analyze")} onKeyDown={pressKey(() => navigate("/analyze"))} style={{ color: FOG, cursor: "pointer", marginLeft: isMobile ? 0 : "auto" }}>X-ray any wallet <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></span>
      </footer>

      {/* 6 · HOW WE GRADE — the method, the tide and the Oct 15 receipts, one tap away. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0 18px", marginTop: 22, fontFamily: UI, fontSize: 13 }}>
        {([["/proof/timeline", "Every dated change"], ["/proof/graveyard", "What didn’t work"], ["/proof/studies", "Studies"]] as const).map(([to, label]) => <Link key={to} to={to} style={{ display: "inline-flex", alignItems: "center", minHeight: 36, color: FOG, textDecoration: "none" }}>{label}</Link>)}
      </div>
      <div id="proof-how" ref={howRef} style={{ marginTop: 22, borderBottom: `1px solid ${BORDER}`, scrollMarginTop: 120 }}>
        <Fold title="How it’s measured" open={howOpen} onToggle={() => setHowOpen((v) => !v)}>
          <HowWeGrade scorecard={scorecard} isMobile={isMobile} />
        </Fold>
      </div>

      {/* Archive (2026-12-06): the house carry sleeve is paper, ungraded and not actionable, so it sits at the very
          bottom as a quiet folded line. Its record and data are untouched. */}
      <div id="proof-archive" style={{ marginTop: 8, borderBottom: `1px solid ${BORDER}` }}>
        <Fold title="Archive · house carry sleeve (paper, not measured)">
          <CarrySleeve flush />
        </Fold>
      </div>
    </div>
  );
  // The Lab wears its own sheen: the embedded page doesn't add a second.
  return embedded ? page : <div className="nx-sheen">{page}</div>;
}

// ── The words, in plain English (PLAIN_WORDS, app/lib/proofCopy.mjs) ──
function PlainWords({ isMobile }: { isMobile: boolean }) {
  return (
    <section aria-label="What the words mean" className="nx-obsidian" style={{ padding: isMobile ? "12px 14px" : "14px 18px" }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
      <dl style={{ margin: 0, display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, minmax(0, 1fr))", gap: isMobile ? "6px 0" : "8px 22px" }}>
        {PLAIN_WORDS.map((w) => (
          <div key={w.term} style={{ fontFamily: UI, fontSize: 13, color: FOG, lineHeight: 1.45 }}>
            <dt style={{ display: "inline", fontFamily: MONO, fontSize: 11.5, fontWeight: 600, color: BRIGHT, letterSpacing: "0.04em" }}>{w.term}</dt>
            <dd style={{ display: "inline", margin: 0 }}> · {w.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
