// ── THE BOARD — every market, one read ───────────────────────────────────────
// One line per market: funding (fade side), OI drift, the trend, the other reads in
// their own words, and the mechanical PLAY. It's the "Market Cipher"
// packaging lesson (one legible screen) done on OUR verifiable inputs instead of a
// stack of unverifiable oscillators.
//
// ⚠️ Honesty by construction (the engine work proved there is no house directional
// alpha): every column is a PUBLIC FACT (funding/OI/trend/consensus), and "THE PLAY"
// is the MECHANICAL read — what the rules say — NOT a confidence or a promise. It gets
// GRADED after the fact like every call. No fabricated edge, no fake score.
//
// 2026-11-28 (Lab pass): no count of the other reads (it printed "3 of 4" and ranked by it, with a sort and a
// highlight for 3+, and wrote a line saying the other reads confirmed the play into a drafted call), no tape-mood tag. The other reads are
// listed in words (boardWords.mjs otherReadsLine), your own record on the side is a count (sideRecordLine).
//
// Sits between the Briefing (the narrative read) and Market Intel (the deep detail):
// Briefing = "what matters now", Board = "scan the whole book", Intel = "go deep".
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { CoinLink } from "@/components/CoinLink";
import { SideWords } from "@/components/SideWords";
import { fundingWords, otherReadsLine, sideRecordLine, trendWords } from "@/lib/boardWords.mjs";
import { Link, useSearchParams } from "react-router-dom";
import { L as C, MONO, UI, RADIUS, LAB_SIGNAL as SIGNAL, sideColor } from "@/config/theme";
import { cleanEventSlug } from "@/config/displayLabels";
import { SectionHeader } from "./components";
import { useIsMobile } from "./useIsMobile";
import { useFadeFamilyGrade } from "./useFadeFamilyGrade";
import { fadeFamilyLine } from "@/lib/fadeGrade.mjs";
import { hasOiDelta, boardGridCols, OI_FLOOR_PCT } from "@/lib/briefingBoard.mjs";
import { FADE_FUNDING_FLOOR_PCT_YR, type MarketSignal } from "./briefing";
import { annualFundingPct, finiteOrNull } from "@/lib/funding.mjs";
import type { TabId } from "./types";
import { R_CONTRACT } from "@/lib/rContract.mjs";
import { frozenLevelsFor } from "@/lib/frozenDraft";
import { bareTicker } from "@/utils/utils";
import { xShareHref } from "@/lib/xShare.mjs";

const AGENT_API = "https://og.nexustradinglabs.com";
const FUTURES = "https://api-evm.orderly.org/v1/public/futures";
const CROWDED = 0.0004;   // |funding|/8h at/above which the crowd is extended (fade band)
// The board's /signals call gates the whole table's spinner, so a hung connection (no
// response, no reset — seen on a cold guest-context load while curl to the same URL
// returns rows) would strand it on "loading the board…" forever. Cap it: abort after
// SIGNALS_TIMEOUT_MS so the promise REJECTS instead of pending, and the caller fails

// soft to last-good. No explicit return-type annotation → it infers Promise<any>
// from r.json(), so callers keep reading j?.signals exactly as before.
// ⚠️ The cap must outlast a COLD /signals (~15s observed). It used to be 2s and resolved
// the table to [] — so a slow first load rendered "no rows this tick" (a false empty) and
// the abort threw the real answer away. A timeout/failure is NOT an empty tick: it shows
// "loading…"/"retrying…" and retries fast; "no rows this tick" only when a response
// actually came back empty.
const SIGNALS_TIMEOUT_MS = 20000;
const SIGNALS_RETRY_MS = 5000;
// Bounded: 3 quick tries (5s, then 10s apart), then a real error with a Retry button.
// The 30s background refresh still tries quietly, so the board fills in on its own when
// /signals comes back. Before this it retried every 5s forever behind a spinner.
const SIGNALS_MAX_QUICK_TRIES = 3;
// A first load that hasn't answered by now gets a "still waiting" note (cold /signals ≈15s).
const SIGNALS_SLOW_MS = 8000;
async function fetchJsonTimeout(url: string, ms: number) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

type Consensus = Record<string, { side: "LONG" | "SHORT" | "SPLIT"; lean: number; participants: number }>;
type Dir = "LONG" | "SHORT";
interface Row {
  sym: string;
  price: number | null;
  change24h: number | null;
  funding: number | null;                // /8h decimal. null = no readable rate (never NaN)
  oiChange: number;                      // % (from signals)
  trend: "TREND_UP" | "TREND_DOWN" | "CHOP" | null;
  trendMove: number | null;
  trendOi: number | null;
  consensus: { side: "LONG" | "SHORT" | "SPLIT"; participants: number } | null;
  play: { klass: "FADE" | "WATCH" | null; dir: Dir | null; label: string; strong: boolean };
  fundingAnnual: number | null;          // funding ×1095. The ticket's %/yr language. null = no rate
  // Four other PUBLIC reads, each shown in its own words (callers, smart money, catalysts, forecasters). Never
  // counted or added up: none is graded on the scoreboard.
  lens: { callers: Dir | null; smart: Dir | null; catalyst: Dir | null; forecast: Dir | null };
  score: number;
  mine: string | null;                                      // your own record on the play's side, as a count
  record: { net: number; n: number; wr: number } | null;   // your graded record on THIS market
}

// Catalyst board → per-coin directional lean (dominant impact side across its events).
function catalystLeans(catalysts: { impacts?: { coin?: string; direction?: string }[] }[]): Record<string, Dir> {
  const tally: Record<string, { L: number; S: number }> = {};
  for (const c of catalysts || []) for (const im of c.impacts || []) {
    const coin = String(im.coin || "").toUpperCase(); if (!coin) continue;
    const t = tally[coin] || (tally[coin] = { L: 0, S: 0 });
    if (im.direction === "LONG") t.L++; else if (im.direction === "SHORT") t.S++;
  }
  const out: Record<string, Dir> = {};
  for (const [coin, t] of Object.entries(tally)) { if (t.L > t.S) out[coin] = "LONG"; else if (t.S > t.L) out[coin] = "SHORT"; }
  return out;
}
// Forecast board → per-coin lean (dominant near-money forecast direction; UP = LONG).
// Tradable-only (markPrice present) so it matches the our-markets-only Forecast lens.
function forecastLeans(markets: { coin?: string; forecastLean?: string; markPrice?: number | null }[]): Record<string, Dir> {
  const tally: Record<string, { L: number; S: number }> = {};
  for (const m of markets || []) {
    if (m.markPrice == null) continue;
    const coin = String(m.coin || "").toUpperCase(); if (!coin || !m.forecastLean) continue;
    const t = tally[coin] || (tally[coin] = { L: 0, S: 0 });
    if (m.forecastLean === "UP") t.L++; else if (m.forecastLean === "DOWN") t.S++;
  }
  const out: Record<string, Dir> = {};
  for (const [coin, t] of Object.entries(tally)) { if (t.L > t.S) out[coin] = "LONG"; else if (t.S > t.L) out[coin] = "SHORT"; }
  return out;
}

const tk = (s: string) => bareTicker(s);
const pct = (n: number, d = 2) => `${n >= 0 ? "+" : ""}${n.toFixed(d)}%`;
const fmtPrice = (n: number) => (n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 5 : n < 100 ? 3 : 2 }));

// The mechanical play for one market — mirrors the agent's own rule priority
// (crowded-funding fade > OI/trend), never invents a signal. STRONG
// plays (fade/trend) render bright; below them, a
// faint LEAN tier shows which way the crowd/tape tilts so a calm market still reads
// as information, not a wall of "no read" — but a lean is explicitly NOT a setup.
// THE PLAY = the ONE verdict object (Grok): FADE SHORT / FADE LONG / WATCH. No "leans."
// The fade side is the funding sign; FADE only when funding is STRETCHED vs its own range
// (the server verdict the ticket + share card use). Falls back to the old crowded-funding
// read only if the server verdict is absent (older /signals payloads).
function derivePlay(s: MarketSignal): Row["play"] {
  const dir: Dir | null = s.fade_dir === "SHORT" || s.fade_dir === "LONG" ? s.fade_dir : null;
  // Magnitude floor (Grok): a stretch on a trivial band isn't a crowded fade — it needs an
  // economically large annualized cost too. A stretched-but-small server FADE reads WATCH here.
  // ×1095 lives in app/lib/funding.mjs. An unreadable rate is null, and null can never clear
  // the floor — so a market whose funding we could not read is never called a FADE on it.
  const annual = finiteOrNull(s.funding_annual_pct ?? annualFundingPct(s.funding_rate_8h));
  const bigEnough = annual != null && Math.abs(annual) >= FADE_FUNDING_FLOOR_PCT_YR;
  if (s.verdict === "FADE" && dir && bigEnough) return { klass: "FADE", dir, label: `FADE ${dir}`, strong: true };
  if (s.verdict === "FADE" && dir) return { klass: "WATCH", dir, label: "WATCH", strong: false };  // stretched but not economically large
  if (s.verdict === "WATCH") return { klass: "WATCH", dir, label: "WATCH", strong: false };
  if (s.verdict === "NONE") return { klass: null, dir: null, label: "—", strong: false };
  // legacy fallback (no server verdict): crowded funding = a fade, else no read.
  if (Math.abs(s.funding_rate_8h) >= CROWDED) { const d: Dir = s.funding_rate_8h > 0 ? "SHORT" : "LONG"; return { klass: "FADE", dir: d, label: `FADE ${d}`, strong: true }; }
  return { klass: null, dir: null, label: "—", strong: false };
}

// ── One coercion, at the boundary where the payload becomes a Row ───────────
// A rate we cannot read becomes null here, never NaN. NaN is the dangerous shape: it
// renders as the literal string "NaN%/yr", it makes `score` NaN, and inside a sort
// comparator it returns false for every comparison — which corrupts the ORDER of the
// whole table, not just the place of one row. null is checkable; NaN propagates.
// The guard is finiteOrNull from app/lib/funding.mjs — the same one annualFundingPct uses,
// imported rather than re-copied so "is there a readable rate" can't mean two things.
// The board's one funding label. "—" is the same no-data glyph price and OI change use,
// so an unreadable rate looks like every other absent value instead of a broken render.
const fundLabel = (v: number | null, unit: string) =>
  v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}${unit}`;

// Default order: a FADE first, then WATCH, then the rest, each by how stretched funding is. No count of the other
// reads moves a row (they're ungraded).
function scoreOf(play: Row["play"], funding: number | null): number {
  const base = play.klass === "FADE" ? 300 : play.klass === "WATCH" ? 100 : 0;
  // `?? 0` keeps score FINITE when the rate is missing — a NaN score would break the
  // actionable comparator the same way a NaN funding breaks the funding one.
  return base + Math.min(99, Math.abs(funding ?? 0) * 100000);
}

// ── Your own record (the user's closed trades): per market, and on the play's side as a count (sideRecordLine).
// It states the record, never that you'll win because of it.
type Trade = { symbol: string; direction: Dir; pnl: number };

// Your realized record per market (bare ticker) — the most granular personal lens,
// and the one that fires for ANY symbol you've actually traded, even without a
// directional side edge. "Should I take this BTC play? I'm +$26 net on BTC."
function symbolRecords(trades: Trade[]): Record<string, { net: number; n: number; wins: number }> {
  const m: Record<string, { net: number; n: number; wins: number }> = {};
  for (const t of trades) {
    const k = tk(t.symbol);
    const cur = m[k] || (m[k] = { net: 0, n: 0, wins: 0 });
    cur.net += t.pnl; cur.n += 1; if (t.pnl > 0) cur.wins += 1;
  }
  return m;
}
type SortMode = "actionable" | "funding" | "movers" | "mine";

export function DecisionBoard({ onSelectTab, trades, wallet: _wallet, theses, positions, hideHeader = false }: {
  onSelectTab?: (tab: TabId) => void;
  hideHeader?: boolean;      // inside a fold row (Lab home): the row carries the title; the live status stays
  trades?: Trade[];          // the user's closed trades: your record per market and on the play's side
  wallet?: string | null;
  theses?: { symbol?: string; direction?: string; gradedOutcome?: string; status?: string }[]; // your active calls (PLAN leg)
  positions?: { symbol?: string; direction?: "LONG" | "SHORT" }[];                              // your open positions (EXECUTE leg)
}) {
  const isMobile = useIsMobile();
  const [howOpen, setHowOpen] = useState(false); // the "How this works" panel under the meta bar
  // THE PLAY's FADE is a rule the scoreboard doesn't grade; say so, with its closest relative's live grade.
  const fadeLine = fadeFamilyLine(useFadeFamilyGrade());
  const [signals, setSignals] = useState<MarketSignal[] | null>(null);
  const [signalsFailed, setSignalsFailed] = useState(false); // last /signals attempt errored/timed out (≠ an empty tick)
  const [signalsFails, setSignalsFails] = useState(0);       // consecutive failed attempts since the last success
  const [signalsSlow, setSignalsSlow] = useState(false);     // first load is taking longer than SIGNALS_SLOW_MS
  const retrySignalsRef = useRef<() => void>(() => {});
  const [tape, setTape] = useState<Record<string, { price: number; change: number }>>({});
  const [consensus, setConsensus] = useState<Consensus | null>(null);
  const [smart, setSmart] = useState<Record<string, Dir>>({});       // smart-money lean per coin
  const [catalyst, setCatalyst] = useState<Record<string, Dir>>({}); // catalyst lean per coin
  const [forecast, setForecast] = useState<Record<string, Dir>>({}); // forecaster lean per coin
  const [sort, setSort] = useState<SortMode>("actionable");
  const [draftingSym, setDraftingSym] = useState<string | null>(null); // the row whose PLAY→draft is fetching levels
  // ── Deep link: /lab?guest=1&coin=SOL (or &play=SOL) ───────────────────────────
  // A shared verdict card lands here. Scroll that row into view and mark it, so the reader sees
  // the row the card was about — and its → still drafts. Fail-soft: an unknown coin is ignored.
  // Accept both `coin=` (THE BOARD's own share param) and `play=` (the funding-lens share param)
  // so any shared board link focuses the row here, on the surface people actually see first.
  const [searchParams] = useSearchParams();
  const deepCoin = (searchParams.get("coin") || searchParams.get("play") || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrolledFor = useRef<string | null>(null);

  const records = useMemo(() => symbolRecords(trades ?? []), [trades]);
  const hasLens = Object.keys(records).length > 0 || (trades?.length ?? 0) >= 5;

  // ── THE RETURN LEG: your loop state per market ────────────────────────────────
  // The Board is the OBSERVE surface; overlay where YOU already are in the loop on each
  // market — a live call (PLAN) and/or an open position (EXECUTE) — so observe → plan →
  // execute → prove reads in one place (the graded `record` below already shows PROVE).
  const liveCallBy = useMemo(() => {
    const m: Record<string, Dir> = {};
    for (const t of theses ?? []) {
      if (!t.symbol || (t.direction !== "LONG" && t.direction !== "SHORT")) continue;
      if (t.gradedOutcome === "WIN" || t.gradedOutcome === "LOSS") continue;               // resolved → no longer live
      if (t.status === "HIT_TP" || t.status === "STOPPED_OUT" || t.status === "INVALIDATED") continue;
      m[tk(String(t.symbol)).toUpperCase()] = t.direction;
    }
    return m;
  }, [theses]);
  const inPosBy = useMemo(() => {
    const m: Record<string, Dir> = {};
    for (const p of positions ?? []) if (p.symbol && (p.direction === "LONG" || p.direction === "SHORT")) m[tk(String(p.symbol)).toUpperCase()] = p.direction;
    return m;
  }, [positions]);
  const hasLoop = Object.keys(liveCallBy).length > 0 || Object.keys(inPosBy).length > 0;

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let inflight = false;
    let fails = 0;
    const slowTimer = setTimeout(() => { if (alive) setSignalsSlow(true); }, SIGNALS_SLOW_MS);
    const loadSignals = () => {
      // /signals gates the table — timeout-capped. Success (even an empty array) is the
      // only thing that sets rows; a failure keeps last-good and retries quickly instead of
      // pretending the tick was empty.
      if (inflight) return; // a slow fetch is still running. Don't stack a second one
      inflight = true;
      clearTimeout(retry);
      fetchJsonTimeout(`${AGENT_API}/signals`, SIGNALS_TIMEOUT_MS)
        .then((j) => {
          if (!alive) return;
          setSignals(Array.isArray(j?.signals) ? j.signals : []);
          setSignalsFailed(false);
          fails = 0; setSignalsFails(0);
          clearTimeout(slowTimer); setSignalsSlow(false);
        })
        .catch(() => {
          if (!alive) return;
          setSignalsFailed(true);
          fails += 1; setSignalsFails(fails);
          // Quick retries with backoff, then stop and let the user (or the 30s refresh) retry.
          if (fails < SIGNALS_MAX_QUICK_TRIES) retry = setTimeout(loadSignals, SIGNALS_RETRY_MS * fails);
        })
        .finally(() => { inflight = false; });
    };
    const load = () => {
      loadSignals();
      sharedJson(`${AGENT_API}/theses/consensus`).then((j) => { if (alive) setConsensus(j?.consensus ?? null); }).catch(() => { /* no crowd lean */ });
      // Three more INDEPENDENT lenses to fuse into the read — smart money, catalysts,
      // forecasters. Each fail-soft (an absent lens just shows "·", never blocks the board).
      sharedJson(`${AGENT_API}/smart/consensus`).then((j) => {
        if (!alive) return;
        const m: Record<string, Dir> = {};
        for (const [k, v] of Object.entries((j?.consensus ?? {}) as Record<string, { side?: string }>)) {
          if (v && (v.side === "LONG" || v.side === "SHORT")) m[k.toUpperCase()] = v.side;
        }
        setSmart(m);
      }).catch(() => { /* smart lens dim */ });
      fetch(`${AGENT_API}/intel/catalysts-board`).then((r) => r.json()).then((j) => { if (alive) setCatalyst(catalystLeans(j?.catalysts ?? [])); }).catch(() => { /* catalyst lens dim */ });
      fetch(`${AGENT_API}/intel/forecasts`).then((r) => r.json()).then((j) => { if (alive) setForecast(forecastLeans(j?.markets ?? [])); }).catch(() => { /* forecast lens dim */ });
      fetch(FUTURES).then((r) => r.json()).then((j) => {
        if (!alive) return;
        const rows = j?.data?.rows ?? [];
        const map: Record<string, { price: number; change: number }> = {};
        for (const m of rows) {
          const price = Number(m.mark_price ?? m.index_price ?? 0);
          const open = Number(m["24h_open"] ?? 0);
          map[tk(m.symbol)] = { price, change: open ? ((price - open) / open) * 100 : 0 };
        }
        setTape(map);
      }).catch(() => { /* price column just shows — */ });
    };
    retrySignalsRef.current = () => { fails = 0; setSignalsFails(0); setSignalsFailed(false); loadSignals(); };
    load();
    const iv = setInterval(load, 30000);
    return () => { alive = false; clearTimeout(retry); clearTimeout(slowTimer); clearInterval(iv); };
  }, []);

  const rows: Row[] = useMemo(() => {
    if (!signals) return [];
    const out = signals.map((s) => {
      const play = derivePlay(s);
      const t = tape[s.symbol] || null;
      const c = consensus?.[s.symbol];
      const coin = String(s.symbol).toUpperCase();
      const lens: Row["lens"] = {
        callers: c && c.side !== "SPLIT" ? c.side : null,
        smart: smart[coin] ?? null,
        catalyst: catalyst[coin] ?? null,
        forecast: forecast[coin] ?? null,
      };
      return {
        sym: s.symbol,
        price: t?.price ?? null,
        change24h: t?.change ?? null,
        funding: finiteOrNull(s.funding_rate_8h),
        // ×1095 from app/lib/funding.mjs. Prefer the server's own annualized figure; fall back
        // to computing it; null if neither is readable.
        fundingAnnual: finiteOrNull(s.funding_annual_pct ?? annualFundingPct(s.funding_rate_8h)),
        oiChange: s.oi_change_pct,
        trend: s.trend ?? null,
        trendMove: s.trend_move_pct ?? null,
        trendOi: s.trend_oi_pct ?? null,
        consensus: c ? { side: c.side, participants: c.participants } : null,
        play,
        lens,
        score: scoreOf(play, s.funding_rate_8h),
        mine: play.strong && play.dir ? sideRecordLine(trades ?? [], play.dir) : null,
        record: (() => { const rec = records[s.symbol]; return rec && rec.n >= 2 ? { net: rec.net, n: rec.n, wr: Math.round((rec.wins / rec.n) * 100) } : null; })(),
      } as Row;
    });
    // "mine" = markets you have a record on first (most trades first), then the rest.
    const mineRank = (r: Row) => (r.record ? -r.record.n : 1);
    const cmp: Record<SortMode, (a: Row, b: Row) => number> = {
      actionable: (a, b) => b.score - a.score,
      funding: (a, b) => Math.abs(b.funding ?? 0) - Math.abs(a.funding ?? 0), // no rate ⇒ |0| ⇒ last
      movers: (a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0),
      mine: (a, b) => (mineRank(a) - mineRank(b)) || (b.score - a.score),
    };
    return out.sort(cmp[sort]);
  }, [signals, tape, consensus, smart, catalyst, forecast, sort, records, trades]);

  // Bring the deep-linked row into view once the board has rows (once per coin).
  useEffect(() => {
    if (!deepCoin || !rows.length || scrolledFor.current === deepCoin) return;
    const el = rowRefs.current[deepCoin];
    if (!el) return;
    scrolledFor.current = deepCoin;
    try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch { el.scrollIntoView(); }
  }, [deepCoin, rows]);

  // OBSERVE → PLAN handoff: a clean read is a thesis waiting to be written. Draft the
  // play into the Thesis Engine (same contract the Mispriced board + copilot use).
  const draftPlay = async (r: Row) => {
    if (!r.play.dir || draftingSym) return;
    const dir = r.play.dir;
    const crowd = dir === "SHORT" ? "long" : "short";
    // No "N reads confirm this" in the drafted call: the other reads are ungraded, and a published call is permanent.
    // why = the board verdict + funding (the same object the ticket shows).
    // No readable rate ⇒ drop the funding clause entirely. A graded thesis records what was
    // actually observed; "funding —%/yr" in a permanent record is worse than not saying it.
    const fundWhy = r.fundingAnnual != null ? ` · funding ${fundLabel(r.fundingAnnual, "%/yr")}` : "";
    const why = `${r.play.label}${fundWhy}, crowd offside ${crowd}`;
    // Fill the FROZEN object from the SAME shared helper the Catalyst card uses (mark + 1.2× H4
    // ATR-14 stop + 1.5R + 7d, levels from rContract.mjs) so the fade lands one tap from the row
    // as a complete graded thesis — no second schema, no hunting the engine. If the candles can't
    // fill it (thin history), fall back to an entry-only prefill and let the engine BUILD the stop.
    setDraftingSym(r.sym);
    let lv = null as Awaited<ReturnType<typeof frozenLevelsFor>>;
    try { lv = await frozenLevelsFor(`PERP_${r.sym}_USDC`, dir); } catch { /* fall back below */ }
    const draft = lv
      ? {
          symbol: r.sym, direction: dir,
          entryPrice: String(lv.entryPrice), stopLoss: String(lv.stopLoss), takeProfit1: String(lv.takeProfit1),
          targetWindow: `${lv.holdDays}d`,
          catalyst: cleanEventSlug(why),
          notes: `${r.play.label}. The crowd is stretched ${crowd}. Frozen: entry at mark, stop ${R_CONTRACT.atrMult}× H4 ATR(14), TP +${lv.riskReward}R, ${lv.holdDays}-day time-stop. Settled first-touch vs the tape.`,
        }
      : {
          symbol: r.sym, direction: dir,
          // Prefill the entry from the live mark so the read arrives one field closer to armed —
          // the engine's BUILD sets the frozen stop from live volatility, the trader sets target.
          entryPrice: r.price != null ? String(r.price) : "",
          catalyst: cleanEventSlug(why),
          notes: `${r.play.label}. The crowd is stretched ${crowd}. BUILD sets a 1.2× H4 ATR stop from live volatility; set your target, then it settles first-touch vs the tape.`,
        };
    try { window.localStorage.setItem("nexus_thesis_draft", JSON.stringify(draft)); } catch { /* private mode */ }
    try {
      window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "thesis" } }));
      window.dispatchEvent(new CustomEvent("nexus:thesis-draft"));
    } catch { /* non-browser */ }
    setDraftingSym(null);
    onSelectTab?.("thesis");
  };

  // Empty/failed load renders a real "no rows this tick" state inline (below) — the board
  // never VANISHES (was `return null`, which left a guest on the manifesto with nothing) and
  // never HANGS. Its identity/header stays; the row area carries the honest empty message.

  // Your live call / position marks wear their side: long green, short red (docs/brand.md rule 5, borst 2026-12-28).
  const dirColor = (d: Dir | null) => sideColor(d, C.text.faint);
  const sortBtn = (mode: SortMode, label: string) => (
    <button onClick={() => setSort(mode)} aria-pressed={sort === mode} className={sort === mode ? "nx-pill-silver" : undefined} style={{
      ...(sort === mode ? {} : { background: "none", border: `1px solid ${C.border}` }),
      color: sort === mode ? C.text.bright : C.text.muted, fontFamily: UI, fontSize: 12.5, fontWeight: sort === mode ? 600 : 500,
      height: isMobile ? 34 : 30, padding: "0 12px", borderRadius: 15, cursor: "pointer", whiteSpace: "nowrap" as const,
      flexShrink: 0,
    }}>{label}</button>
  );
  // Extracted so the same SHARE control sits in the desktop inline row AND the mobile header
  // row (no marginLeft:auto on mobile — it lives in a space-between flex there).
  // SHARE emits the ROW'S VERDICT, not a generic board card. It points at the per-coin card that
  // already exists (/share/read/:coin → /og/read/:coin.png) — which renders the canonical
  // readVerdict, so the card can never disagree with the board, and no second card is invented.
  // That card's link lands on the guest Lab with this row in view (?guest=1&coin=). The shared
  // target is the top real FADE, else the top row of the current sort.
  const shareRow = rows.find((r) => r.play.klass === "FADE") || rows[0] || null;
  const shareBtn = (
    <button
      onClick={() => {
        if (!shareRow) return;
        const v = shareRow.play.klass === "FADE" && shareRow.play.dir ? `FADE ${shareRow.play.dir}`
          : shareRow.play.klass === "WATCH" ? "WATCH" : "NO READ";
        // Same rule as the drafted thesis: a public card never states a rate we couldn't read.
        const fund = shareRow.fundingAnnual != null ? ` · funding ${fundLabel(shareRow.fundingAnnual, "%/yr")}` : "";
        const text = `${shareRow.sym} · ${v}${fund}. A positioning read from public funding, not measured yet.`;
        const url = `https://og.nexustradinglabs.com/share/read/${encodeURIComponent(shareRow.sym)}`;
        window.open(xShareHref(text, url), "_blank", "noopener");
      }}
      title={shareRow ? `Share the ${shareRow.sym} read as a card on X` : "Share the live read on X"}
      className="nx-press"
      disabled={!shareRow}
      style={{
        marginLeft: isMobile ? 0 : "auto", background: "none", border: `1px solid ${C.border}`, color: C.text.muted,
        fontFamily: UI, fontSize: 12.5, fontWeight: 500, height: isMobile ? 30 : 30, padding: "0 12px", borderRadius: 15,
        cursor: shareRow ? "pointer" : "default", opacity: shareRow ? 1 : 0.5, flexShrink: 0, whiteSpace: "nowrap",
      }}
    >{shareRow ? `Share ${shareRow.sym} ↗` : "Share ↗"}</button>
  );

  // OI Δ drops out when no row has a move the cell would show (a column of dashes); it stays whenever any row has one.
  const showOi = hasOiDelta(rows);
  const cols = boardGridCols(showOi);
  const cell: React.CSSProperties = { fontFamily: MONO, fontSize: 11, display: "flex", alignItems: "center", minWidth: 0 };
  const head: React.CSSProperties = { fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", textTransform: "uppercase", color: C.text.muted, display: "flex", alignItems: "center" };
  // Numeric columns: right-aligned, tabular figures (the header cell takes the same alignment).
  const numCell: React.CSSProperties = { justifyContent: "flex-end", textAlign: "right", fontVariantNumeric: "tabular-nums" };
  // An actionable play (FADE) is a bordered pill; WATCH stays plain muted text so the rows that matter scan first.
  const fadePill: React.CSSProperties = { display: "inline-block", color: C.text.bright, border: `1px solid ${C.text.fog}`, borderRadius: 999, padding: "1px 9px", fontSize: isMobile ? 12 : 11.5, fontWeight: 700, letterSpacing: "0.03em", whiteSpace: "nowrap", lineHeight: 1.5 };
  // Tighter grid on phones — less column gap + row padding so the dense table doesn't
  // waste vertical space (the two-line PLAY cell already adds height).
  const gridGap = isMobile ? 6 : 10;
  const rowPad = isMobile ? "6px 8px" : "9px 10px";
  const headPad = isMobile ? "0 8px 6px" : "0 10px 8px";

  // The board's one-line status (the count, and how many are a FADE): the header note, or the meta bar when the Lab row carries the title.
  const fadeN = rows.filter((r) => r.play.klass === "FADE").length;
  const noteText = `${signals ? (rows.length ? `${rows.length} markets` : "no rows this tick") : signalsFails >= SIGNALS_MAX_QUICK_TRIES ? "unavailable" : signalsFailed ? "retrying…" : "loading…"}${signals && fadeN > 0 ? ` · ${fadeN} FADE` : ""}`;

  return (
    <div style={{ marginBottom: 28 }}>
      {!hideHeader && <SectionHeader eyebrow="THE BOARD" title="Every market, one read" note={<span>{noteText}</span>} />}

      {/* One meta bar above the sort pills: the count, the Scoreboard link and a toggle. The rule, the "not graded" line and its
          closest relative's live grade sit behind the toggle (they were a four-line block that repeated the grade the lead item
          already carries), so nothing is dropped and the table starts higher. */}
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "4px 14px", fontFamily: MONO, fontSize: 11, color: C.text.muted, marginBottom: howOpen ? 8 : 12 }}>
        <span>
          {hideHeader && <>{noteText}<span aria-hidden="true"> · </span></>}
          <Link to="/proof" style={{ color: C.text.fog, textDecoration: "underline", textUnderlineOffset: 2, whiteSpace: "nowrap" }}>Scoreboard <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>
        </span>
        <button type="button" aria-expanded={howOpen} onClick={() => setHowOpen((v) => !v)} className="nx-text-action"
          style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: C.text.fog, background: "none", border: "none", padding: "4px 0", cursor: "pointer", whiteSpace: "nowrap" }}>{howOpen ? "Hide how this works" : "How this works"}</button>
      </div>
      {howOpen && (
        <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.55, color: C.text.muted, marginBottom: 14, maxWidth: 820 }}>
          <b style={{ color: C.text.bright }}>FADE</b> only when the crowd is <b style={{ color: C.text.bright }}>stretched</b> vs its own funding range. Public facts, never advice.
          <div style={{ marginTop: 4 }}>
            <span style={{ color: SIGNAL.watch }}>Not measured yet.</span>
            {fadeLine ? ` ${fadeLine}` : ""}
          </div>
          {!isMobile && (
            <div style={{ fontSize: 12, color: C.text.muted, marginTop: 4 }}>
              Other reads: callers, smart money, catalysts and forecasts, each in its own words. None is measured, so they are listed, never counted.
              {hasLoop && <> · ● your live call · ▸ your open position</>}
            </div>
          )}
        </div>
      )}

      {/* Sort controls. Desktop = one inline row. Mobile = SORT + SHARE on a header line, then
          the chips in an equal-width repeat(3,1fr) grid so they're congruent and WRAP instead of
          running off the right edge (the tab-row pattern). Share the LIVE read as a branded card
          that unfurls on X (the flywheel). */}
      {isMobile ? (
        <div style={{ marginBottom: 10 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontFamily: MONO, fontSize: 10, color: C.text.muted, letterSpacing: "0.14em" }}>SORT</span>
            {shareBtn}
          </div>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", scrollbarWidth: "none" }} className="nx-noscrollbar">
            {hasLens && sortBtn("mine", "◆ Mine")}
            {sortBtn("actionable", "Actionable")}
            {sortBtn("funding", "Funding")}
            {sortBtn("movers", "Movers")}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 6, marginBottom: 12, alignItems: "center" }}>
          <span style={{ fontFamily: MONO, fontSize: 10, color: C.text.muted, alignSelf: "center", letterSpacing: "0.14em", marginRight: 4 }}>SORT</span>
          {hasLens && sortBtn("mine", "◆ Mine")}
          {sortBtn("actionable", "Actionable")}
          {sortBtn("funding", "Funding")}
          {sortBtn("movers", "Movers")}
          {shareBtn}
        </div>
      )}

      {!signals ? (
        signalsFails >= SIGNALS_MAX_QUICK_TRIES ? (
          <div role="alert" style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "16px 4px", fontFamily: UI, fontSize: 13, color: C.text.fog }}>
            <span>Market data didn’t load after {SIGNALS_MAX_QUICK_TRIES} tries. It keeps trying every 30s in the background.</span>
            <button type="button" onClick={() => retrySignalsRef.current()} className="nx-text-action"
              style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.bright }}>
              Retry now
            </button>
          </div>
        ) : (
          <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, padding: "18px 4px" }}>
            {signalsFailed ? `Market data didn’t come back. Retrying (${signalsFails} of ${SIGNALS_MAX_QUICK_TRIES})…`
              : signalsSlow ? "Still waiting on market data. The first load can take up to 20 seconds…"
              : "Loading the board…"}
          </div>
        )
      ) : rows.length === 0 ? (
        // Real empty state (never vanish): /signals RESPONDED with no rows — a live-but-quiet
        // tick, not a slow load (that stays "loading…" above). Refreshes on the 30s interval.
        <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted, padding: "18px 4px" }}>no rows this tick. The read refreshes every 30s.</div>
      ) : isMobile ? (
        // Mobile — the 720px table hid THE PLAY behind a side-swipe. Instead, one 2-line card per
        // row so the DECISION is the first paint: line 1 = market · funding/yr · the play · → ;
        // line 2 = trend · the other reads · your record. No side-scroll; the → is pinned right so it's never
        // clipped. Desktop keeps the full verifiable table (the `else` branch below, unchanged).
        <div style={{ display: "flex", flexDirection: "column" }}>
          {rows.map((r) => {
            const fundHot = r.funding != null && Math.abs(r.funding) >= CROWDED;
            const busy = draftingSym === r.sym;
            const deepHit = !!deepCoin && r.sym === deepCoin;   // arrived from a shared verdict card
            // Plain words on a phone (app/lib/boardWords.mjs): who pays the funding, the other reads in words, the
            // trend's window. The desktop table keeps the compact columns.
            const tw = trendWords(r.trend, r.trendMove);
            const trendEl = <span style={{ color: tw.tone === "pos" ? C.pos : tw.tone === "neg" ? C.neg : C.text.faint }}>{tw.text}</span>;
            const dot = <span style={{ color: C.text.muted }}>·</span>;
            return (
              <div key={r.sym} ref={(el: HTMLDivElement | null) => { rowRefs.current[r.sym] = el; }}
                style={{ display: "flex", flexDirection: "column", gap: 4, padding: "10px 8px 10px 11px", borderBottom: `1px solid ${C.surfaceAlt}`, borderLeft: deepHit ? `3px solid ${C.accent}` : "3px solid transparent", background: deepHit ? `${C.accent}1c` : undefined }}>
                {/* Line 1 — the decision. The market/funding/play group flexes + wraps; → pinned right. */}
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontFamily: MONO }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: C.text.bright, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <CoinLink coin={r.sym} />
                      {liveCallBy[r.sym] && <span title={`Your live call: ${liveCallBy[r.sym].toLowerCase()}`} style={{ fontSize: 8, color: dirColor(liveCallBy[r.sym]) }}>●</span>}
                      {inPosBy[r.sym] && <span title={`You're ${inPosBy[r.sym].toLowerCase()} here`} style={{ fontSize: 9, color: dirColor(inPosBy[r.sym]) }}>▸</span>}
                    </span>
                    {dot}
                    <span style={{ fontSize: 11, color: fundHot ? SIGNAL.watch : C.text.muted, whiteSpace: "nowrap" }}>{fundingWords(r.fundingAnnual)}</span>
                    {dot}
                    {r.play.klass === "FADE"
                      ? <span style={{ ...fadePill, color: sideColor(r.play.dir, C.accent) }}>{r.play.label}</span>
                      : r.play.klass === "WATCH"
                      ? <span style={{ fontSize: 12, fontWeight: 600, color: C.text.muted, letterSpacing: "0.05em" }}>WATCH</span>
                      : <span style={{ fontSize: 12, color: C.text.muted }}>—</span>}
                  </div>
                  {r.play.strong && r.play.dir && (
                    <button onClick={() => draftPlay(r)} disabled={!!draftingSym}
                      title="Draft this fade as a public call. Mark · 1.2× H4 ATR stop · 1.5R · 7d"
                      style={{ flexShrink: 0, background: "#181b20", border: `1px solid ${C.border}`, color: C.accent, fontFamily: "var(--nx-font-ui)", fontSize: 13, width: 34, height: 30, borderRadius: RADIUS.sm, cursor: draftingSym ? "default" : "pointer", lineHeight: 1, opacity: draftingSym && !busy ? 0.4 : 1 }}>
                      {busy ? "…" : "→"}
                    </button>
                  )}
                </div>
                {/* Line 2 — trend, then the other reads in their own words, then your record on the side. */}
                <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontFamily: MONO, fontSize: 11 }}>
                  {trendEl}
                  {otherReadsLine(r.lens) && <>{dot}<span title="Other reads, not measured: listed, never counted" style={{ color: C.text.muted }}><SideWords text={otherReadsLine(r.lens)} /></span></>}
                  {r.mine && <>{dot}<span style={{ color: C.text.fog, fontSize: 10 }}><SideWords text={r.mine} /></span></>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <div style={{ minWidth: 720 }}>
            {/* header row */}
            <div style={{ display: "grid", gridTemplateColumns: cols, gap: gridGap, padding: headPad, borderBottom: `1px solid ${C.border}` }}>
              <div style={head}>Market</div>
              <div style={{ ...head, ...numCell }}>Last / 24h</div>
              <div style={{ ...head, ...numCell }}>Funding /yr</div>
              {showOi && <div style={{ ...head, ...numCell }}>OI Δ</div>}
              <div style={head}>Trend</div>
              <div style={head}>Other reads</div>
              <div style={head}>The play</div>
              <div style={head} />
            </div>
            {rows.map((r) => {
              const fundHot = r.funding != null && Math.abs(r.funding) >= CROWDED;
              const pc = C.accent; // the row a shared card landed on, in bone
              const deepHit = !!deepCoin && r.sym === deepCoin;   // arrived from a shared verdict card
              return (
                <div key={r.sym} ref={(el: HTMLDivElement | null) => { rowRefs.current[r.sym] = el; }}
                  style={{ display: "grid", gridTemplateColumns: cols, gap: gridGap, padding: rowPad, borderBottom: `1px solid ${C.surfaceAlt}`, alignItems: "center", borderLeft: deepHit ? `3px solid ${pc}` : "3px solid transparent", background: deepHit ? `${pc}1c` : undefined }}>
                  {/* Market + YOUR loop state: ● live call (plan) · ◆ in position (execute) */}
                  <div style={{ ...cell, fontSize: 13, fontWeight: 700, color: C.text.bright, gap: 5 }}>
                    <span><CoinLink coin={r.sym} /></span>
                    {liveCallBy[r.sym] && <span title={`Your live call here: ${liveCallBy[r.sym].toLowerCase()}. A plan already staked`} style={{ fontSize: 8, color: dirColor(liveCallBy[r.sym]), lineHeight: 1 }}>●</span>}
                    {inPosBy[r.sym] && <span title={`You're in a ${inPosBy[r.sym].toLowerCase()} position here. Executing`} style={{ fontSize: 9, color: dirColor(inPosBy[r.sym]), lineHeight: 1 }}>▸</span>}
                  </div>
                  {/* Last / 24h */}
                  <div style={{ ...cell, ...numCell, flexDirection: "column", alignItems: "flex-end", gap: 1 }}>
                    <span style={{ color: C.text.bright, fontSize: 11 }}>{r.price != null ? `$${fmtPrice(r.price)}` : "—"}</span>
                    {r.change24h != null && <span style={{ fontSize: 9, color: r.change24h >= 0 ? C.pos : C.neg }}>{pct(r.change24h)}</span>}
                  </div>
                  {/* Funding — annualized (%/yr) to match the ticket + share card; amber when the crowd is hot */}
                  <div style={{ ...cell, ...numCell }}>
                    <span style={{ color: fundHot ? SIGNAL.watch : C.text.muted }}>{fundLabel(r.fundingAnnual, "%")}</span>
                  </div>
                  {/* OI change — hidden when ~0 (a dead 0.0% column looked fake); "—" until it moves */}
                  {showOi && <div style={{ ...cell, ...numCell, color: Math.abs(r.oiChange) >= 3 ? C.text.bright : C.text.faint }}>{!(Math.abs(r.oiChange) >= OI_FLOOR_PCT) ? <span style={{ color: C.text.muted }}>—</span> : `${r.oiChange >= 0 ? "+" : ""}${r.oiChange.toFixed(1)}%`}</div>}
                  {/* Trend */}
                  <div style={{ ...cell, fontSize: 10 }}>
                    {r.trend === "TREND_UP" ? <span style={{ color: C.pos }}>↑ up{r.trendMove != null ? ` ${r.trendMove.toFixed(1)}%` : ""}</span>
                    : r.trend === "TREND_DOWN" ? <span style={{ color: C.neg }}>↓ dn{r.trendMove != null ? ` ${Math.abs(r.trendMove).toFixed(1)}%` : ""}</span>
                    : <span style={{ color: C.text.muted }}>chop</span>}
                  </div>
                  {/* OTHER READS — each lean in its own words (callers / smart money / catalysts / forecasts). Not graded,
                      so never counted (it used to print "2/4" and rank by it). */}
                  <div style={{ ...cell, gap: 6, flexWrap: "wrap", color: C.text.muted, fontSize: 10, lineHeight: 1.4 }}>
                    {otherReadsLine(r.lens) ? <SideWords text={otherReadsLine(r.lens)} /> : <span style={{ color: C.text.muted }}>—</span>}
                  </div>
                  {/* THE PLAY — the ONE verdict word (Grok): FADE SHORT / FADE LONG / WATCH — the
                      SAME object as the ticket + share card. FADE wears the side it names; when smart money is
                      offside the fade, name it (·SMART LONG) rather than pretend it's the play. */}
                  <div style={{ ...cell, flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                    {r.play.klass === "FADE"
                      ? <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
                          <span style={{ ...fadePill, color: sideColor(r.play.dir, C.accent) }}>{r.play.label}</span>
                          {r.lens.smart && r.play.dir && r.lens.smart !== r.play.dir && (
                            <span title="Smart money is positioned WITH the crowd, against the fade. Not a clean fade" style={{ fontSize: 9, color: SIGNAL.watch, fontWeight: 600 }}>· SMART <SideWords text={r.lens.smart} /></span>
                          )}
                        </span>
                      : r.play.klass === "WATCH"
                      ? <span style={{ color: C.text.muted, fontSize: 11, fontWeight: 600, letterSpacing: "0.06em" }}>WATCH</span>
                      : <span style={{ color: C.text.muted, fontSize: 11 }}>—</span>}
                    {r.mine ? (
                      <span style={{ fontSize: 8.5, letterSpacing: "0.02em", color: C.text.fog }}><SideWords text={r.mine} /></span>
                    ) : r.record ? (
                      <span style={{ fontSize: 8.5, letterSpacing: "0.02em", color: C.text.muted, display: "inline-flex", alignItems: "center", gap: 4 }}>
                        your record <b style={{ color: r.record.net >= 0 ? C.pos : C.neg }}>{r.record.net >= 0 ? "+" : "−"}${Math.abs(r.record.net) >= 1000 ? `${(Math.abs(r.record.net) / 1000).toFixed(1)}k` : Math.abs(r.record.net).toFixed(0)}</b>
                        <span style={{ color: C.text.muted }}>· {r.record.n}t · {r.record.wr}%</span>
                      </span>
                    ) : null}
                  </div>
                  {/* Action — draft the play as a thesis (real setups only) */}
                  <div style={{ ...cell, justifyContent: "flex-end" }}>
                    {r.play.strong && r.play.dir && (() => {
                      const busy = draftingSym === r.sym;
                      return (
                        <button onClick={() => draftPlay(r)} disabled={!!draftingSym}
                          title="Draft this fade as a public call. Mark · 1.2× H4 ATR stop · 1.5R · 7d" style={{
                          background: "#181b20", border: `1px solid ${C.border}`, color: C.accent, fontFamily: "var(--nx-font-ui)", fontSize: 12.5,
                          width: 26, height: 24, borderRadius: RADIUS.sm, cursor: draftingSym ? "default" : "pointer", lineHeight: 1,
                          opacity: draftingSym && !busy ? 0.4 : 1,
                        }}>{busy ? "…" : "→"}</button>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* No "the deep read is right below" pointer: the lenses sit directly under the Board
          with their own heading, and Smart Money is a tab. */}
    </div>
  );
}
