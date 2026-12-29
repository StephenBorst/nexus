// Public "Wallet X-Ray" — paste any wallet, get its perp record. No login, no
// wallet connect. Acquisition wedge: grade a trader who's never touched our DEX.
//
// TWO SOURCES, DELIBERATELY DIFFERENT DEPTH:
//  • Hyperliquid — public /info `userFillsByTime` (paged forward from genesis via
//    @/utils/hyperliquid) returns a per-FILL tape, counted in closed positions (hlPositions.mjs), so we can render the full
//    <AnalyticsView> (hold time, timing, streaks, per-trade P&L). The raw
//    `userFills` endpoint caps at ~2,000 recent fills — grading only that slice
//    mislabels whales, so we page and disclose when the tape is still partial.
//    The `portfolio` endpoint splits allTime vs perpAllTime PnL: the HL leaderboard
//    ranks TOTAL PnL, so a wallet can show $445M there with $0 from perps
//    (vault/spot). An empty perp tape + non-perp record gets an explicit message,
//    not the misleading "no trading history".
//  • Orderly (incl. OUR venue) — the public dashboard indexer is keyed by
//    account_id and only exposes per-SYMBOL aggregates; /trades is hash-encoded
//    and /events_v2 is empty. So Orderly gets a venue/market breakdown, NOT the
//    per-trade analytics. Don't "upgrade" it to AnalyticsView — the data isn't there.
//
// ⚠️ This page deliberately uses NO Orderly private hooks — only public APIs and
// our own worker proxy. Keep it that way (see the SWR-key-collision incident).
import { ArrowRight as LxArrowRight, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { AnalyticsView } from "@/pages/lab/AnalyticsView";
import { TrackedRecordCard, type XrayTrack } from "@/components/TrackedRecordCard";
import { SectionHeader } from "@/pages/lab/components";
// The header, one copy with the HTML frame the page's Function writes before the app boots (xraySnapshot.mjs).
import { XRAY_EYEBROW, XRAY_TITLE, XRAY_NOTE } from "@/lib/xraySnapshot.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import type { ProcessedTrade } from "@/pages/lab/types";
import { deployDirectiveFromThesis } from "@/utils/agentPrefill";
import { THESIS_DRAFT_KEY } from "@/config/assistantTools";
import { fetchHLTape, fetchHLPortfolio, fetchHLPositions, fetchBtcDays, HL_FILLS_MAX, type BtcDay, type HLFill, type HLPosition } from "@/utils/hyperliquid";
import {
  sinceFirstRead, xraySummary, closedInWindow, watchedWindow, hlCoinToOrderly, closedWord, closedText, countNote,
} from "@/lib/xrayGrade.mjs";
import { luckView } from "@/lib/xrayLuck.mjs";
import { LuckCard } from "./LuckCard";
import { XrayHome, XrayCompare, type CompareSide } from "./XrayExtras";
import { parseWalletInput, pushRecent, readRecent, RECENT_KEY, walletLabel } from "@/lib/xrayInput.mjs";
import { resolveEnsName, primaryEnsName } from "./ens";
import { WindowGradeCard, EdgeGateCard, PositionsPanel, LiveOrderlyBookPanel, type OrderlyBook, type WindowKey, type WindowGrade, type WatchedWin, type DecayCell, type Gate, type PosRow, WINDOW_KEYS, ShareXrayButton } from "./XrayPanels";
import { SideWords } from "@/components/SideWords";

// Shared design tokens — same set the Arena uses, so the two pages read as one system.
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const AGENT_API = "https://og.nexustradinglabs.com";
const ORDERLY_API = "https://api-evm.orderly.org";
const BONE = "#ededf0";
const POS = "#3ecf8e", NEG = "#f7525f";
const FOG = "#a1a1aa", MUTED = "#71717a", FAINT = "#52525b", BRIGHT = "#f4f4f5";
const BORDER = "#232327";

const label: CSSProperties = { fontFamily: MONO, fontSize: 9, letterSpacing: "0.18em", textTransform: "uppercase", color: FOG };
const sheen: CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };
const pillOff: CSSProperties = { background: "none", border: `1px solid ${BORDER}` };

// Board-style section head — mono eyebrow + a hairline rule, mirrors the Arena board.
function SubHead({ title, note }: { title: string; note?: string }) {
  return (
    <>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.22em", color: FOG }}>{title}</div>
        {note && <div style={{ fontFamily: MONO, fontSize: 9.5, color: MUTED }}>{note}</div>}
      </div>
      <div style={{ height: 1, background: BORDER, margin: "10px 0 14px" }} />
    </>
  );
}

type XraySymbol = {
  sym: string; realized: number; unrealized: number;
  open: boolean; side: "LONG" | "SHORT" | null; szUsd: number; entry: number;
};
type XrayVenue = {
  brokerId: string; accountId: string; isNexus: boolean;
  realized: number; unrealized: number; markets: number; marketsCapped?: boolean; wins: number; losses: number;
  profitableMarketsPct: number; openPositions: number; bySymbol: XraySymbol[];
};
type XrayResult = {
  address: string; venues: XrayVenue[];
  totalRealized: number; totalUnrealized: number; markets: number; brokersChecked: number;
  brokersFailed?: string[]; marketsCapped?: boolean;
};

const usd = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}K` : a.toFixed(2);
  return `${n < 0 ? "-" : ""}$${s}`;
};
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
// "Jul 3" (or "Jul 3 2025" when not this year) — where a partial tape becomes complete.
const sinceLabel = (ts: number | null | undefined) => {
  if (!ts || !Number.isFinite(ts)) return "—";
  const d = new Date(ts);
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
};

// Shared with the Lab's Smart Money watchlist, ON PURPOSE — starring a wallet
// here makes it show up (and alert) over there. Same key, one list.
const WATCH_KEY = "nexus_sm_watchlist";
const loadWatch = (): string[] => { try { return JSON.parse(localStorage.getItem(WATCH_KEY) || "[]"); } catch { return []; } };

// Orderly-network record for a wallet, across every broker we probe (ours first).
async function fetchOrderlyXray(address: string): Promise<XrayResult> {
  const res = await fetch(`${AGENT_API}/smart/xray?address=${encodeURIComponent(address)}`);
  if (!res.ok) throw new Error(`Orderly x-ray ${res.status}`);
  return res.json();
}

// Live Orderly account: what it's worth now, last-24h PnL, open positions.
// Fail-soft — a wallet with no Orderly account (or a failed read) is null, never a page error.
async function fetchOrderlyBook(address: string): Promise<OrderlyBook | null> {
  const res = await fetch(`${AGENT_API}/smart/orderly-account?address=${encodeURIComponent(address)}`);
  if (!res.ok) throw new Error(`Orderly account ${res.status}`);
  return res.json();
}

// Public mark prices for every Orderly perp (PERP_<COIN>_USDC → mark). Doubles as the
// LISTED set: a Hyperliquid position is only copyable if its market exists here.
async function fetchOrderlyMarks(): Promise<Record<string, number>> {
  const res = await fetch(`${ORDERLY_API}/v1/public/futures`);
  if (!res.ok) throw new Error(`Orderly futures ${res.status}`);
  const d = await res.json();
  const out: Record<string, number> = {};
  for (const r of (d?.data?.rows ?? []) as Array<{ symbol: string; mark_price?: number | string }>) {
    const m = parseFloat(String(r.mark_price ?? ""));
    if (r.symbol && Number.isFinite(m) && m > 0) out[r.symbol] = m;
  }
  return out;
}

type SeriesPt = { t: number; realized: number };

const isAddress = (s: string) => /^0x[a-fA-F0-9]{40}$/.test(s.trim());

export default function AnalyzePage() {
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get("address") ?? "");
  // Only a well-formed address is ever run; a broken ?address= link says so instead of a blank page.
  const [address, setAddress] = useState<string | null>(isAddress(params.get("address") ?? "") ? params.get("address") : null);
  const [fills, setFills] = useState<HLFill[] | null>(null);
  const [orderly, setOrderly] = useState<XrayResult | null>(null);
  const [orderlyBook, setOrderlyBook] = useState<OrderlyBook | null>(null); // live Orderly account (value, 24h PnL, open book)
  const [track, setTrack] = useState<XrayTrack | null>(null); // the graded, WATCHED record (settlement deltas over time)
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    const a = params.get("address");
    return a && !isAddress(a) ? "That link’s wallet address isn’t a valid 0x… address." : null;
  });
  const [partialTape, setPartialTape] = useState(false); // we hold HL's 10k serving cap — older history isn't public
  const [tape, setTape] = useState<{ fills: number; oldestTs: number | null; source: "stored" | "direct"; seededAt: number | null } | null>(null);
  const [watch, setWatch] = useState<string[]>(loadWatch);
  const [hlPos, setHlPos] = useState<HLPosition[]>([]);
  const [hlPosFailed, setHlPosFailed] = useState(false);
  const [hlDexFailed, setHlDexFailed] = useState<string[]>([]);
  const [series, setSeries] = useState<SeriesPt[] | null>(null); // watched Orderly record, daily points
  // "Is it luck?": Hyperliquid's own profit history + Bitcoin's daily prices. undefined = still reading, null = couldn't be read.
  const [perpPoints, setPerpPoints] = useState<Array<[number, string]> | null | undefined>(undefined);
  const [btcDays, setBtcDays] = useState<BtcDay[] | null | undefined>(undefined);
  const [marks, setMarks] = useState<Record<string, number> | null>(null);
  const [win, setWin] = useState<WindowKey | null>(null);        // null = use the default (30D, or ALL fallback)
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  // ENS (2026-11-21): a name in the box resolves to an address first; the page always grades the ADDRESS.
  const [ensName, setEnsName] = useState<string | null>(params.get("name"));
  const [resolving, setResolving] = useState(false);
  // Compare (2026-11-21): ?vs=0x… puts a second wallet beside this one on the same grade.
  const [vs, setVs] = useState<string | null>(isAddress(params.get("vs") ?? "") ? params.get("vs") : null);
  const [vsName, setVsName] = useState<string | null>(params.get("vsName"));
  const [compareOpen, setCompareOpen] = useState(false);
  const [vsInput, setVsInput] = useState("");
  const [vsError, setVsError] = useState<string | null>(null);
  // Each run gets an id; a slower earlier run never writes over a later wallet's results (it used to).
  const runRef = useRef(0);
  const nameRef = useRef<string | null>(params.get("name")); // the ENS name the current wallet came from, if any
  const navigate = useNavigate();

  const toggleWatch = (addr: string) => {
    setWatch((prev) => {
      const next = prev.includes(addr) ? prev.filter((a) => a !== addr) : [...prev, addr];
      try { localStorage.setItem(WATCH_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  // ⚡ Copy an OPEN position into an agent directive. Same bridge Smart Money uses,
  // so the agent honors the direction verbatim and manages the exit. Default stop
  // 3% / target 6% off the observed entry — the user reviews + edits before arming.
  type CopySrc = { sym: string; side: "LONG" | "SHORT" | null; entry: number; szUsd: number };
  const copyPosition = (s: CopySrc, from: string) => {
    const p = s.entry > 0 ? s.entry : 0;
    const isLong = s.side === "LONG";
    deployDirectiveFromThesis({
      symbol: s.sym,
      direction: s.side === "SHORT" ? "SHORT" : "LONG",
      entryPrice: p,
      stopLoss: p > 0 ? (isLong ? p * 0.97 : p * 1.03) : 0,
      takeProfit1: p > 0 ? (isLong ? p * 1.06 : p * 0.94) : 0,
      source: `XRAY ${short(from)}`,
    }, navigate);
  };

  // ◆ Draft a thesis from the position instead — plan it yourself before automating.
  const draftThesis = (s: CopySrc, from: string) => {
    const p = s.entry > 0 ? s.entry : 0;
    const isLong = s.side === "LONG";
    try {
      localStorage.setItem(THESIS_DRAFT_KEY, JSON.stringify({
        symbol: s.sym,
        direction: s.side,
        entryPrice: p || undefined,
        stopLoss: p > 0 ? Number((isLong ? p * 0.97 : p * 1.03).toFixed(6)) : undefined,
        takeProfit1: p > 0 ? Number((isLong ? p * 1.06 : p * 0.94).toFixed(6)) : undefined,
        notes: `${short(from)} holds ${s.side} ${s.sym} (${usd(s.szUsd)} open). Seen via Wallet X-Ray.`,
      }));
    } catch { /* ignore */ }
    navigate("/lab?tab=thesis");
  };

  // Three sources in parallel — one failing must never hide the others, so this uses
  // allSettled and only surfaces an error when NEITHER venue returned anything.
  const run = useCallback(async (addr: string) => {
    if (!isAddress(addr)) { setError("Enter a valid 0x… wallet address"); return; }
    const id = ++runRef.current;
    const live = () => id === runRef.current;
    setLoading(true); setError(null); setFills(null); setOrderly(null); setOrderlyBook(null); setTrack(null); setPartialTape(false); setTape(null); setHlDexFailed([]);
    setHlPos([]); setHlPosFailed(false); setSeries(null); setWin(null); setLoadedAt(Date.now());
    setPerpPoints(undefined); setBtcDays(undefined);
    fetchBtcDays().then((d) => { if (live()) setBtcDays(d); }).catch(() => { if (live()) setBtcDays(null); });
    const [hl, ord, pf, ob] = await Promise.allSettled([fetchHLTape(addr), fetchOrderlyXray(addr), fetchHLPortfolio(addr), fetchOrderlyBook(addr)]);
    // Live positions + marks are context, never a blocker — fail-soft, off the critical path.
    if (!live()) return;
    fetchHLPositions(addr)
      .then((r) => { if (live()) { setHlPos(r.positions); setHlDexFailed(r.failedDexes); } })
      .catch(() => { if (live()) setHlPosFailed(true); });
    fetchOrderlyMarks().then((m) => { if (live()) setMarks(m); }).catch(() => { if (live()) setMarks({}); });

    const got = hl.status === "fulfilled" ? hl.value.fills : [];
    setFills(got);
    setPerpPoints(pf.status === "fulfilled" ? pf.value.perpPoints : null);
    setPartialTape(hl.status === "fulfilled" && hl.value.truncated);
    setTape(hl.status === "fulfilled"
      ? { fills: got.length, oldestTs: hl.value.oldestTs, source: hl.value.source, seededAt: hl.value.seededAt }
      : null);
    const ox = ord.status === "fulfilled" ? ord.value : null;
    setOrderly(ox);
    // Live book: only when Orderly actually has the account — found:false (or a
    // failed read) leaves the panel off, never an error state.
    const book = ob.status === "fulfilled" ? ob.value : null;
    setOrderlyBook(book && book.found ? book : null);

    // The graded WATCHED record — realized-PnL deltas over the days we've tracked this
    // wallet. It's the HEADLINE (Grok): lifetime totals flatter; the watched number is the
    // grade. Self-seeds on read; fail-soft (leaves the lifetime verdict as the only number).
    fetch(`${AGENT_API}/smart/xray/history?address=${encodeURIComponent(addr)}`)
      .then((r) => r.json()).then((x) => {
        if (!live()) return;
        if (x && x.track) setTrack(x.track as XrayTrack);
        if (x && Array.isArray(x.series)) setSeries(x.series as SeriesPt[]);
      })
      .catch(() => { /* no tracked record — lifetime verdict stands */ });

    const hasHL = xraySummary({ fills: got }).grades !== null;
    const hasOrderly = (!!ox && ox.venues.length > 0) || !!book?.found;
    if (hasHL || hasOrderly) {
      // Remember it on this device (the empty page's "Your recent X-rays").
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(readRecent(localStorage.getItem(RECENT_KEY)), { address: addr, name: nameRef.current || undefined, at: Date.now() }))); } catch { /* storage off */ }
    }
    if (!hasHL && !hasOrderly) {
      const portfolio = pf.status === "fulfilled" ? pf.value : null;
      if (hl.status === "rejected" && ord.status === "rejected") {
        setError("Couldn't reach Hyperliquid or Orderly. Try again.");
      } else if (portfolio && portfolio.allTime !== 0 && portfolio.perpAllTime === 0) {
        // Leaderboard-whale case: a real Hyperliquid record, but none of it is perps
        // (vault/spot) — winners AND underwater vault records alike. Say so explicitly
        // instead of the misleading dead-end message.
        setError(
          `No perp tape on this wallet. Hyperliquid shows ${usd(portfolio.allTime)} all-time PnL, all of it non-perp (vault or spot). Nothing to read.`,
        );
      } else if (portfolio && portfolio.perpAllTime !== 0) {
        // Realized perp PnL exists, so fills must exist too — the fills read failed.
        setError(
          `Hyperliquid shows ${usd(portfolio.perpAllTime)} perp PnL on this wallet, but no fills came back. Try again.`,
        );
      } else if (pf.status === "rejected") {
        // The portfolio read itself failed — don't fall through to the old dead-end
        // message when we simply couldn't verify the record.
        setError("Couldn't verify the full Hyperliquid record right now. Try again.");
      } else {
        setError("No perp trading history found for this wallet on Hyperliquid or the Orderly network.");
      }
    }
    setLoading(false);
  }, []);

  // Auto-run from a shared ?address= link.
  useEffect(() => { if (address && isAddress(address)) run(address); }, [address, run]);

  // Back / forward: the URL is the source of truth for which wallet (and which compare) is on screen.
  const urlAddress = params.get("address");
  const urlVs = params.get("vs");
  useEffect(() => {
    const a = urlAddress && isAddress(urlAddress) ? urlAddress : null;
    if ((a ?? "").toLowerCase() !== (address ?? "").toLowerCase()) {
      nameRef.current = params.get("name");
      setEnsName(params.get("name"));
      setInput(params.get("name") || a || "");
      setAddress(a);
      if (!a) { runRef.current++; setFills(null); setOrderly(null); setOrderlyBook(null); setTrack(null); setLoading(false); }
    }
    const v = urlVs && isAddress(urlVs) ? urlVs : null;
    if ((v ?? "") !== (vs ?? "")) { setVs(v); setVsName(params.get("vsName")); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlAddress, urlVs]);

  // The address's primary ENS name, when it has one that resolves back to it (display only).
  useEffect(() => {
    if (!address || !isAddress(address) || nameRef.current) return;
    let off = false;
    setEnsName(null);
    primaryEnsName(address).then((n) => { if (!off && n) setEnsName(n); });
    return () => { off = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  // Resolve whatever the box holds to an address: a 0x address as is, an ENS name on mainnet.
  const toAddress = async (raw: string): Promise<{ address: string; name?: string } | { error: string }> => {
    const p = parseWalletInput(raw) as { kind: string; address?: string; name?: string; reason?: string };
    if (p.kind === "address") return { address: p.address! };
    if (p.kind === "name") {
      const r = await resolveEnsName(p.name!);
      return "address" in r ? { address: r.address, name: p.name } : { error: r.error };
    }
    return { error: p.kind === "empty" ? "Paste a 0x… address or an ENS name." : p.reason! };
  };

  // Go to a wallet: the URL carries the resolved address (+ the name it came from), so a shared link grades the same
  // wallet even if the name later points elsewhere. Re-submitting the same wallet re-reads it.
  const goTo = (addr: string, name?: string, keepVs = false) => {
    setInput(name || addr);
    setEnsName(name ?? null);
    nameRef.current = name ?? null;
    const next: Record<string, string> = { address: addr };
    if (name) next.name = name;
    if (keepVs && vs) { next.vs = vs; if (vsName) next.vsName = vsName; } else { setVs(null); setVsName(null); setCompareOpen(false); }
    setParams(next);
    if (address && addr.toLowerCase() === address.toLowerCase()) run(addr); else setAddress(addr);
  };

  // A ?name= link with no address (⌘K "vitalik.eth"): resolve it once, then run.
  useEffect(() => {
    const n = params.get("name");
    if (address || !n) return;
    setResolving(true);
    toAddress(n).then((r) => { setResolving(false); if ("address" in r) goTo(r.address, r.name); else setError(r.error); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (resolving) return;
    setError(null);
    setResolving(true);
    const r = await toAddress(input);
    setResolving(false);
    if ("error" in r) { setError(r.error); return; }
    goTo(r.address, r.name);
  };

  const submitVs = async () => {
    if (!address) return;
    setVsError(null);
    const r = await toAddress(vsInput);
    if ("error" in r) { setVsError(r.error); return; }
    if (r.address.toLowerCase() === address.toLowerCase()) { setVsError("That’s the same wallet."); return; }
    setVs(r.address); setVsName(r.name ?? null); setCompareOpen(false); setVsInput("");
    const next: Record<string, string> = { address, vs: r.address };
    if (ensName && params.get("name")) next.name = ensName;
    if (r.name) next.vsName = r.name;
    setParams(next);
  };
  const closeCompare = () => {
    setVs(null); setVsName(null);
    const next: Record<string, string> = { address: address ?? "" };
    if (params.get("name")) next.name = params.get("name")!;
    setParams(next);
  };

  // ── Time-window grades + the copy gate ─────────────────────────────────────
  // Windows end at loadedAt (the moment the tape was read), so tabs don't drift.
  // One read (xraySummary), the same one the share card, the compare table and Ask Nexus use: closed positions, windows, the copy gate.
  const sum = useMemo(
    () => xraySummary({ fills: fills ?? [], completeFrom: partialTape ? tape?.oldestTs ?? null : null, track, now: loadedAt }),
    [fills, partialTape, tape, track, loadedAt],
  );
  const grades = sum.grades as Record<WindowKey, WindowGrade> | null;
  const hasTape = grades !== null;
  const totalPnl = sum.lifetime ?? 0; // lifetime HL realized, the verdict's context line
  const dflt = sum.defaultWindow as { key: WindowKey; fellBack: boolean };
  const activeWin: WindowKey = win ?? dflt.key;
  const partialKeys = sum.partialWindows as WindowKey[];
  const watchedWins = useMemo(() => {
    if (!series || series.length < 2) return null;
    const out = {} as Record<WindowKey, WatchedWin>;
    for (const k of WINDOW_KEYS) out[k] = watchedWindow(series, k, loadedAt) as WatchedWin;
    return out;
  }, [series, loadedAt]);
  // Days opened on are counted only when the whole tape is here: a failed or cut-short one would undercount them.
  const luck = useMemo(() => luckView({
    points: perpPoints, btc: btcDays, openDays: tape && !partialTape ? sum.openDays : null, onOrderly: !!orderly && orderly.venues.length > 0,
  }), [perpPoints, btcDays, tape, partialTape, sum, orderly]);
  const decay = sum.decay as DecayCell[] | null;
  // The gate reads 30D whatever tab is showing — "is the edge alive NOW" decides copy.
  const gate = sum.gate as Gate;
  const windowClosed = useMemo(() => closedInWindow(sum.positions, activeWin, loadedAt) as ProcessedTrade[], [sum, activeWin, loadedAt]);
  const activeGrade = grades ? grades[activeWin] : null;

  // Every open position, both venues, one table. Hyperliquid numbers are venue-reported;
  // Orderly's indexer has no leverage/liq → those stay null ("—"), never estimated.
    // Every open position, both venues, one table. When live Orderly book is available,
  // positions read from Orderly's live account API (real-time mark + uPnL) so numbers match.
  // Falls back to indexer snapshot if live book hasn't loaded or failed.
  const posRows: PosRow[] = useMemo(() => {
    const rows: PosRow[] = hlPos.map((p) => {
      const oc = hlCoinToOrderly(p.coin);
      return {
        key: `hl:${p.coin}`, venue: p.dex ? `Hyperliquid · ${p.dex}` : "Hyperliquid", sym: p.coin, side: p.side,
        leverage: p.leverage, isolated: p.leverageType === "isolated", entry: p.entry, mark: p.mark, uPnl: p.unrealizedPnl, valueUsd: p.valueUsd,
        liq: p.liquidationPx, liqReported: true,
        copySym: oc && marks && marks[`PERP_${oc}_USDC`] ? oc : null,
      };
    });
    if (orderlyBook?.found && orderlyBook.positions.length > 0) {
      for (const p of orderlyBook.positions) {
        rows.push({
          key: `or:${p.account_id}:${p.coin}`,
          venue: p.account_type === "sub" ? "Orderly · Sub" : "Orderly · Main",
          sym: p.coin,
          side: p.side,
          leverage: p.leverage || null,
          entry: p.average_open_price,
          mark: p.mark_price || (marks?.[p.symbol] ?? null),
          uPnl: p.unrealized_pnl,
          valueUsd: Math.abs(p.notional),
          liq: p.est_liq_price > 0 ? p.est_liq_price : null,
          liqReported: p.est_liq_price > 0,
          copySym: p.coin,
        });
      }
    } else {
      for (const v of orderly?.venues ?? []) {
        for (const s of v.bySymbol) {
          if (!s.open || !s.side) continue;
          rows.push({
            key: `or:${v.brokerId}:${s.sym}`, venue: `Orderly · ${v.brokerId}`, sym: s.sym, side: s.side,
            leverage: null, entry: s.entry, mark: marks?.[ `PERP_${s.sym}_USDC`] ?? null, uPnl: s.unrealized, valueUsd: s.szUsd,
            liq: null, liqReported: false, copySym: s.sym,
          });
        }
      }
    }
    return rows.sort((a, b) => b.valueUsd - a.valueUsd);
  }, [hlPos, orderlyBook, orderly, marks]);
  const topCopy = gate.pass ? posRows.find((r) => r.copySym) ?? null : null;
  const copyRow = (r: PosRow) => {
    if (!gate.pass || !r.copySym || !address) return; // belt + braces: never copy past a locked gate
    copyPosition({ sym: r.copySym, side: r.side, entry: r.entry, szUsd: r.valueUsd }, address);
  };
  const draftRow = (r: PosRow) => {
    if (!address) return;
    draftThesis({ sym: r.copySym ?? hlCoinToOrderly(r.sym) ?? r.sym, side: r.side, entry: r.entry, szUsd: r.valueUsd }, address);
  };

  const isMobile = useIsMobile();

  // Wallet A for the compare table: the same numbers this page already shows.
  const sideA: CompareSide = useMemo(() => ({
    grades: grades as Record<string, unknown> | null,
    track: track && !track.building ? track : null,
    gate,
    hlLifetime: sum.lifetime,
    orderlyRealized: orderly && orderly.venues.length ? orderly.totalRealized : null,
    openPositions: hlPosFailed ? null : posRows.length,
  }), [grades, track, gate, sum, orderly, hlPosFailed, posRows]);
  const aLabel = address ? walletLabel({ address, name: ensName ?? undefined }) : "";
  const hasResult = !loading && !!address && (hasTape || (orderly && orderly.venues.length > 0));

  return (
    <div className="nx-page" style={{ maxWidth: 1200, margin: "0 auto", padding: isMobile ? "20px 14px 72px" : "32px 24px calc(var(--nx-safe-bottom, 0px) + 96px)", color: BRIGHT }}>
      {address && (
        <button
          type="button"
          onClick={() => navigate("/analyze")}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: "6px 0", marginBottom: 10, minHeight: 32, cursor: "pointer", fontFamily: UI, fontSize: 13, color: FOG }}
        >
          ← All wallets
        </button>
      )}
      <SectionHeader
        eyebrow={XRAY_EYEBROW}
        title={XRAY_TITLE}
        note={XRAY_NOTE}
      />

      {/* Only before a wallet is picked: dropping it when a result landed pulled the whole page up. */}
      {!address && (
        <p style={{ fontFamily: UI, fontSize: 13.5, color: FOG, maxWidth: 760, lineHeight: 1.65, margin: "0 0 22px" }}>
          Paste any wallet. We read its perp record from <b style={{ color: BRIGHT }}>Hyperliquid</b> and
          from the <b style={{ color: BRIGHT }}>Orderly network</b> — including Nexus — straight off
          public data. No login. Then put your own calls here, settled against the public tape.
        </p>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 24 }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
          placeholder="0x… address or name.eth"
          spellCheck={false}
          style={{
            flex: "1 1 360px", boxSizing: "border-box", background: "#08080a",
            border: `1px solid ${parseWalletInput(input).kind === "address" || parseWalletInput(input).kind === "name" ? BONE : BORDER}`,
            borderRadius: 12, padding: "10px 12px", color: BRIGHT, fontFamily: MONO, fontSize: 12, outline: "none",
          }}
        />
        <button
          onClick={submit}
          disabled={loading || resolving}
          className="nx-btn nx-btn-primary nx-tap"
          style={{ padding: "10px 20px" }}
        >
          {resolving ? "Looking up…" : loading ? "Analyzing…" : "Analyze"}
        </button>
      </div>

      {error && (
        <div className={address ? "nx-xray-empty" : undefined} style={{ fontFamily: MONO, fontSize: 12, color: NEG, marginBottom: 16 }}>{error}</div>
      )}

      {/* A name resolves to an address: say which one, so the reader sees exactly which wallet is graded. */}
      {address && ensName && params.get("name") && (
        <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED, margin: "-14px 0 16px", overflowWrap: "anywhere" }}>{ensName} → {address} · resolved on Ethereum</div>
      )}

      {/* Nothing pasted yet: recent, starred, the wallets Smart Money watches, and what an X-Ray reads. */}
      {!address && !loading && !resolving && <XrayHome onPick={(a, n) => goTo(a, n)} />}

      {/* Compare: a second wallet on the same grade. */}
      {hasResult && vs && (
        <XrayCompare a={sideA} aLabel={aLabel} b={vs} bLabel={walletLabel({ address: vs, name: vsName ?? undefined })} onClose={closeCompare} onOpen={(b) => goTo(b, vsName ?? undefined)} />
      )}
      {hasResult && !vs && (
        compareOpen ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "-8px 0 20px" }}>
            <input value={vsInput} onChange={(e) => setVsInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submitVs(); }}
              placeholder="Second wallet: 0x… or name.eth" spellCheck={false}
              style={{ flex: "1 1 280px", boxSizing: "border-box", background: "#08080a", border: `1px solid ${BORDER}`, borderRadius: 12, padding: "9px 12px", color: BRIGHT, fontFamily: MONO, fontSize: 12, outline: "none" }} />
            <button type="button" onClick={submitVs} className="nx-btn nx-tap" style={{ padding: "9px 16px" }}>Compare <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>
            <button type="button" onClick={() => { setCompareOpen(false); setVsError(null); }} style={{ background: "none", border: "none", color: MUTED, fontFamily: UI, fontSize: 12.5, cursor: "pointer", minHeight: 36 }}>Cancel</button>
            {vsError && <div style={{ flexBasis: "100%", fontFamily: MONO, fontSize: 11.5, color: NEG }}>{vsError}</div>}
          </div>
        ) : (
          <button type="button" onClick={() => setCompareOpen(true)}
            style={{ display: "block", margin: "-10px 0 18px", background: "none", border: "none", padding: "6px 0", minHeight: 32, cursor: "pointer", fontFamily: UI, fontSize: 13, color: FOG }}>
            Compare with another wallet +
          </button>
        )
      )}

      {loading && (
        <div style={{ fontFamily: MONO, fontSize: 12, color: FOG }}>$ ./xray.sh --wallet {address?.slice(0, 8)}… <span style={{ color: BONE }}>reading hyperliquid + orderly…</span></div>
      )}

      {/* ── X-RAY VERDICT ── one-glance authoritative read that synthesizes BOTH
          sources (Hyperliquid tape + Orderly indexer) the moment results land, so a
          pasted wallet gives an immediate verdict instead of a wall of tables. */}
      {!loading && address && (hasTape || (orderly && orderly.venues.length > 0)) && (() => {
        const hlPnl = totalPnl;
        const orRealized = orderly ? orderly.totalRealized : 0;
        const combined = hlPnl + orRealized;
        const markets = orderly?.markets ?? 0;
        const openNow = posRows.length;
        const profitablePct = orderly && orderly.venues.length
          ? Math.round(orderly.venues.reduce((a, v) => a + v.profitableMarketsPct, 0) / orderly.venues.length) : null;
        const good = combined >= 0;
        const flat = sinceFirstRead(combined).tone === "flat";
        const lifetimeText = flat ? "$0" : `${good ? "+" : ""}${usd(combined)}`;
        // The WATCHED grade is the headline (Grok): realized-PnL over the days we've tracked
        // this wallet. Lifetime flatters; the watched number is what can't be faked. When we
        // have a real tracked window it leads and colors the whole verdict; lifetime demotes.
        const hasWatched = !!track && !track.building && typeof track.netRealized === "number" && (track.daysTracked ?? 0) > 0;
        const wNet = track?.netRealized ?? 0;
        const wv = sinceFirstRead(wNet);
        const wFlat = wv.tone === "flat"; // $0 is ink, never money green or red
        const wColor = wFlat ? BRIGHT : wv.tone === "pos" ? POS : NEG;
        const srcs = [hasTape ? "Hyperliquid" : null, orderly && orderly.venues.length ? "Orderly" : null].filter(Boolean).join(" + ");
        const stats = ([
          grades ? { l: "CLOSED POSITIONS · HL", v: grades.ALL.closed.toLocaleString("en-US"), c: BRIGHT } : null,
          markets ? { l: "MARKETS", v: orderly?.marketsCapped ? `${markets}+` : String(markets), c: BRIGHT } : null,
          profitablePct != null ? { l: "PROFITABLE MKTS", v: `${profitablePct}%`, c: BRIGHT } : null,
          { l: "OPEN NOW", v: String(openNow), c: openNow ? BRIGHT : FAINT },
        ].filter(Boolean)) as { l: string; v: string; c: string }[];
        return (
          <div className="nx-obsidian nx-fade-in" style={{ borderLeft: `3px solid ${(hasWatched ? wFlat : flat) ? MUTED : hasWatched ? wColor : good ? POS : NEG}`, padding: "18px 20px", marginBottom: 22 }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
              <div style={label}>X-RAY READ · {ensName ? `${ensName} · ` : ""}{short(address)}</div>
              <ShareXrayButton address={address} isMobile={isMobile} />
            </div>
            {hasWatched ? (
              // Watched grade leads; lifetime is a demoted context line beneath it (Grok).
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap" }}>
                  <span style={{ fontFamily: UI, fontSize: 24, fontWeight: 700, color: wColor, letterSpacing: "-0.01em" }}>{wv.label}</span>
                  <span style={{ fontFamily: MONO, fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: wColor }}>{wFlat ? "$0" : `${wNet > 0 ? "+" : ""}${usd(wNet)}`}</span>
                  <span style={{ fontFamily: MONO, fontSize: 10, color: MUTED }}>{track!.daysTracked}d tracked{track!.winWindowRate != null ? ` · ${track!.winWindowRate}% green days` : ""}</span>
                </div>
                <span style={{ fontFamily: MONO, fontSize: 10, color: MUTED }}>lifetime {lifetimeText} realized · {srcs} · all-time, context only</span>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap", marginBottom: 16 }}>
                <span style={{ fontFamily: UI, fontSize: 24, fontWeight: 700, color: flat ? BRIGHT : good ? POS : NEG, letterSpacing: "-0.01em" }}>{flat ? "Flat, $0 realized" : good ? "Net profitable" : "Underwater"}</span>
                <span style={{ fontFamily: MONO, fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: flat ? BRIGHT : good ? POS : NEG }}>{flat ? "" : usd(combined)}</span>
                <span style={{ fontFamily: MONO, fontSize: 10, color: MUTED }}>
                  {partialTape
                    ? tape?.source === "stored"
                      ? `partial tape · ${tape.fills.toLocaleString()} fills collected · complete from ${sinceLabel(tape.oldestTs)} · `
                      : `partial tape · ${(tape?.fills ?? HL_FILLS_MAX).toLocaleString()} most recent fills (all Hyperliquid serves) · complete from ${sinceLabel(tape?.oldestTs)} · `
                    : "all-time realized · "}{srcs}
                  {orderly?.marketsCapped ? " · Orderly markets capped at 100/venue" : ""}
                </span>
              </div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: 12 }}>
              {stats.map((s) => (
                <div key={s.l}>
                  <div style={{ ...label, fontSize: 8, letterSpacing: "0.12em" }}>{s.l}</div>
                  <div style={{ fontFamily: MONO, fontSize: 16, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: s.c, marginTop: 2 }}>{s.v}</div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* ── THE GRADE BY WINDOW → the gated CTA → live positions ─────────────────
          The window grade answers "is this edge still alive"; the CTA sits right
          under it and only opens when the 30D record clears the bar (xrayGrade.mjs). */}
      {!loading && address && (hasTape || (orderly && orderly.venues.length > 0)) && (
        <>
          <LuckCard view={luck} isMobile={isMobile} />
          <WindowGradeCard
            hasTape={hasTape}
            grades={grades}
            active={activeWin}
            onPick={setWin}
            fellBack={dflt.fellBack && win == null}
            partialKeys={partialKeys}
            watched={watchedWins}
            decay={decay}
            note={countNote(sum)}
          />
          <EdgeGateCard gate={gate}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {gate.pass && topCopy && (
                <button onClick={() => copyRow(topCopy)} className="nx-btn nx-btn-primary nx-tap"
                  title="Load this position into your agent as a directive. You review and arm it. Nothing executes from here."
                  style={{ padding: "10px 18px" }}>
                  ⚡ Copy <SideWords text={topCopy.side.toLowerCase()} /> {topCopy.copySym} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
                </button>
              )}
              {gate.pass && !topCopy && (
                <span style={{ fontFamily: MONO, fontSize: 11, color: MUTED }}>No open position to copy. Watch it to catch the next one.</span>
              )}
              <button
                onClick={() => toggleWatch(address)}
                aria-pressed={watch.includes(address)}
                className={watch.includes(address) ? "nx-pill-silver nx-tap" : "nx-tap"}
                title={watch.includes(address) ? "Remove from your Smart Money watchlist" : "Track this wallet in Smart Money. Its record keeps accruing."}
                style={{ ...(watch.includes(address) ? null : pillOff), borderRadius: 12, cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "9px 14px", color: watch.includes(address) ? BRIGHT : FOG }}
              >
                {watch.includes(address) ? "★ Watching" : "☆ Watch"}
              </button>
            </div>
          </EdgeGateCard>
          <PositionsPanel
            rows={posRows}
            gatePass={gate.pass}
            onCopy={copyRow}
            onDraft={draftRow}
            hlFailed={hlPosFailed}
            failedDexes={hlDexFailed}
            hasOrderly={posRows.some((r) => !r.liqReported)}
          />
        </>
      )}

      {/* ── LIVE ORDERLY BOOK — the wallet's live account, read just now ───────
          Shows only when Orderly has the account. A wallet with no live book
          (or a failed read) simply doesn't get the panel. */}
      {!loading && address && orderlyBook && orderlyBook.found && (
        <LiveOrderlyBookPanel book={orderlyBook} address={address} />
      )}

      {hasTape && (
        <div className="nx-fade-in">
          <div style={{ fontFamily: MONO, fontSize: 11, color: FOG, marginBottom: 10 }}>
            <span style={{ color: BONE }}>{closedText(activeGrade ?? { closed: 0 })}</span> · {activeWin} · source: Hyperliquid · {address?.slice(0, 6)}…{address?.slice(-4)}
            {/* Only when THIS window reaches past what Hyperliquid serves — a 30D view that the
                10k tape fully covers is complete, and saying "partial" there would be wrong. */}
            {partialKeys.includes(activeWin) && (
              <span style={{ color: MUTED }}>
                {tape?.source === "stored"
                  ? ` · partial tape — complete from ${sinceLabel(tape.oldestTs)} (${tape.fills.toLocaleString()} fills collected; older history is past what Hyperliquid serves)`
                  : ` · partial tape — Hyperliquid serves only the ${HL_FILLS_MAX.toLocaleString()} most recent fills (${(tape?.fills ?? 0).toLocaleString()} held · complete from ${sinceLabel(tape?.oldestTs)})`}
              </span>
            )}
            {/* The stored tape keeps growing past HL's window from the day it was first seeded. */}
            {tape?.source === "stored" && tape.seededAt && (
              <span style={{ color: MUTED }}> · tape collected since {sinceLabel(tape.seededAt)}</span>
            )}
          </div>
          {/* Same grading code, fills filtered to the window. Below the window's minimum
              there's no analytics grade to show — the tab reads ACCRUING above. */}
          {activeGrade && activeGrade.status === "GRADED" ? (
            <AnalyticsView unit="position" orders={windowClosed} totalPnl={activeGrade.net} winRate={activeGrade.winRate ?? 0} collateral={0} />
          ) : (
            <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED, padding: "14px 16px", border: `1px dashed ${BORDER}`, borderRadius: 18 }}>
              Full analytics unlock once {activeWin} has {closedWord(activeGrade?.min ?? 20)} ({activeGrade?.closed ?? 0} so far). Try a wider window.
            </div>
          )}
          <div className="nx-obsidian" style={{ marginTop: 24, padding: "16px 18px", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
            <div style={{ fontFamily: UI, fontSize: 13, color: BRIGHT }}>Build your own public record.</div>
            <a href="/lab" className="nx-btn nx-btn-primary" style={{ textDecoration: "none", display: "inline-block", padding: "10px 20px" }}>Open the Lab <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a>
          </div>
        </div>
      )}

      {/* ── ORDERLY NETWORK RECORD ─────────────────────────────────────────────
          Per-market aggregates from the public dashboard indexer, resolved by a
          DERIVED account_id per broker (see worker /smart/xray). Deliberately not
          fed into <AnalyticsView>: there's no per-trade tape behind it. */}
      {orderly && orderly.venues.length > 0 && (
        <div className="nx-fade-in" style={{ marginTop: hasTape ? 34 : 8 }}>
          <SubHead title="ORDERLY NETWORK RECORD" note="PUBLIC INDEXER" />
          <p style={{ fontFamily: UI, fontSize: 12.5, color: MUTED, lineHeight: 1.6, margin: "0 0 16px", maxWidth: 680 }}>
            Settled on-chain, read from Orderly&apos;s public indexer — found on{" "}
            <b style={{ color: BRIGHT }}>{orderly.venues.length}</b> of {orderly.brokersChecked} venues probed
            {orderly.brokersFailed && orderly.brokersFailed.length > 0 && (
              <> · <b style={{ color: BRIGHT }}>{orderly.brokersFailed.length}</b> failed to read ({orderly.brokersFailed.join(", ")})</>
            )}
            {orderly.marketsCapped && (
              <> · per-venue market list capped at 100. Totals may understate.</>
            )}.
            These are per-market totals; Orderly doesn&apos;t publish a per-trade tape, so the
            hold-time and timing analytics above stay Hyperliquid-only.
          </p>

          {/* The accruing, self-grading record over time (Consistency Score + copy record) */}
          {address && <TrackedRecordCard address={address} />}

          {orderly.venues.map((v) => (
            <div key={v.brokerId} className="nx-obsidian" style={{ borderLeft: v.isNexus ? `3px solid ${BONE}` : undefined, padding: "14px 16px", marginBottom: 12 }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                <span style={{ fontFamily: MONO, fontSize: 13, color: BRIGHT, fontWeight: 700, letterSpacing: "0.04em" }}>{v.brokerId}</span>
                {v.isNexus && (
                  <span style={{ fontFamily: MONO, fontSize: 8, letterSpacing: "0.1em", color: "#050608", background: BONE, borderRadius: 999, padding: "2px 6px", fontWeight: 700 }}>THIS IS NEXUS</span>
                )}
                <span title={v.accountId} style={{ fontFamily: MONO, fontSize: 9, color: MUTED, marginLeft: "auto" }}>
                  acct {v.accountId.slice(0, 10)}…{v.accountId.slice(-6)}
                </span>
                <button
                  onClick={() => toggleWatch(orderly.address)}
                  aria-pressed={watch.includes(orderly.address)}
                  className={watch.includes(orderly.address) ? "nx-pill-silver" : undefined}
                  title={watch.includes(orderly.address) ? "Remove from your Smart Money watchlist" : "Track this wallet in Smart Money"}
                  style={{ ...(watch.includes(orderly.address) ? null : pillOff), borderRadius: 999, cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "3px 8px", color: watch.includes(orderly.address) ? BRIGHT : FOG }}
                >
                  {watch.includes(orderly.address) ? "★ Watching" : "☆ Watch"}
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 10, marginBottom: 12 }}>
                {[
                  { l: "REALIZED", v: usd(v.realized), c: v.realized >= 0 ? POS : NEG },
                  { l: "UNREALIZED", v: v.unrealized ? usd(v.unrealized) : "—", c: v.unrealized === 0 ? FAINT : v.unrealized > 0 ? POS : NEG },
                  { l: "MARKETS", v: v.marketsCapped ? `${v.markets}+` : String(v.markets), c: BRIGHT },
                  { l: "PROFITABLE MKTS", v: `${v.profitableMarketsPct}%`, c: BRIGHT },
                  { l: "OPEN NOW", v: String(v.openPositions), c: v.openPositions ? BRIGHT : FAINT },
                ].map(({ l, v: val, c }) => (
                  <div key={l}>
                    <div style={{ ...label, fontSize: 8, letterSpacing: "0.12em" }}>{l}</div>
                    <div style={{ fontFamily: MONO, fontSize: 15, color: c, fontWeight: 600, fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{val}</div>
                  </div>
                ))}
              </div>

              {/* Columns total ~474px of minWidth — wider than a phone card, so the
                  container SCROLLS instead of clipping the right-hand columns off. */}
              <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: 8, overflowX: "auto" }}>
                {v.bySymbol.slice(0, 12).map((s) => (
                  <div key={s.sym} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0", fontFamily: MONO, fontSize: 11, minWidth: 474 }}>
                    <span style={{ color: BRIGHT, flex: "1 1 70px", minWidth: 70 }}>{s.sym}</span>
                    <span style={{ color: s.realized >= 0 ? POS : NEG, flex: "1 1 90px", minWidth: 90, textAlign: "right" }}>{usd(s.realized)}</span>
                    <span style={{ color: MUTED, flex: "1 1 120px", minWidth: 120, textAlign: "right" }}>
                      {s.open && s.side ? <><span style={{ color: s.side === "LONG" ? POS : NEG }} title={s.side}>{s.side === "LONG" ? "↑" : "↓"}</span>{` ${usd(s.szUsd)} open`}</> : ""}
                    </span>
                    <span style={{ color: s.open ? (s.unrealized >= 0 ? POS : NEG) : FAINT, flex: "1 1 90px", minWidth: 90, textAlign: "right" }}>
                      {s.open && s.unrealized ? `${s.unrealized >= 0 ? "+" : ""}${usd(s.unrealized)}` : ""}
                    </span>
                    {/* Actions only on LIVE positions — a closed market has nothing to copy. */}
                    <span style={{ display: "flex", gap: 5, flexShrink: 0, minWidth: 104, justifyContent: "flex-end" }}>
                      {s.open && s.side && (
                        <>
                          <button className="nx-tap" onClick={() => draftThesis(s, orderly.address)} title="Draft a thesis from this position"
                            style={{ background: "none", border: `1px solid ${BORDER}`, borderRadius: 999, color: MUTED, fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "2px 7px", cursor: "pointer" }}>◆</button>
                          {/* Gated: never one-tap copy a wallet whose grade hasn't cleared the bar. */}
                          {gate.pass ? (
                            <button onClick={() => { if (gate.pass) copyPosition(s, orderly.address); }} className="nx-btn nx-btn-icon nx-tap" title="Copy this position. The agent enters your direction, manages the exit and the result goes on its record."
                              style={{ color: BONE, whiteSpace: "nowrap" }}>⚡ Copy</button>
                          ) : (
                            <span title="Copy locked. This wallet's record doesn't meet the copy rule yet." style={{ color: MUTED, fontSize: 9, padding: "2px 4px" }}>🔒</span>
                          )}
                        </>
                      )}
                    </span>
                  </div>
                ))}
                {v.bySymbol.length > 12 && (
                  <div style={{ fontFamily: MONO, fontSize: 10, color: MUTED, paddingTop: 6 }}>+{v.bySymbol.length - 12} more markets</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Cross-verify on Orderly — the trustless bridge. Shows for any valid address
          (even with no Hyperliquid history), deep-linking the wallet into Orderly's
          official explorer (trades, deposits/withdrawals, liquidations, PnL). */}
      {address && isAddress(address) && !loading && (
        <div className="nx-obsidian" style={{ marginTop: hasTape ? 24 : 28, padding: "16px 18px" }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.22em", color: FOG, marginBottom: 10 }}>CROSS-VERIFY ON ORDERLY</div>
          <p style={{ fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.6, margin: "0 0 14px", maxWidth: 640 }}>
            Nexus runs on <b style={{ color: BRIGHT }}>Orderly Network</b>&apos;s omnichain liquidity. Don&apos;t trust our
            numbers — independently verify this wallet&apos;s on-chain trading (executed trades, deposits &amp;
            withdrawals, liquidations, realized PnL) on Orderly&apos;s official explorer.
          </p>
          <a
            href={`https://orderly-dashboard.orderly.network/explorer?q=${address}`}
            target="_blank"
            rel="noopener noreferrer"
            className="nx-btn"
            style={{ display: "inline-block", textDecoration: "none", padding: "10px 18px" }}
          >
            Verify {address.slice(0, 6)}…{address.slice(-4)} on Orderly <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
          </a>
        </div>
      )}
    </div>
  );
}
