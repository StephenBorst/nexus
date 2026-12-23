// The market drawer: every lens on one coin, in one panel, opened from anywhere with openMarket("ETH")
// (app/lib/marketDrawerEvent.mjs). One request to GET /intel/market/:coin (lab-api routes-market.mjs composes the
// boards server-side). Phone: a bottom sheet. Desktop: a right-hand panel. Inputs, not a verdict (house rule).
// The body is MarketPanel (2026-11-20, terminal desktop layout): the same coin view docks beside the market table on a
// wide Lab home (MarketDock.tsx), where openMarket() fills the dock instead of opening this overlay.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useOverlayLock } from "@/hooks/useOverlayLock";
import { NewsWire } from "@/pages/lab/NewsWire";
import { CoinCrowd } from "@/components/CoinCrowd";
import { CoinPaperRuns, CoinPaperStrip, CoinPaperHistory } from "@/components/CoinPaperRuns";
import { postCallLabel } from "@/lib/coinCrowd.mjs";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { PriceAlertsBox } from "@/components/PriceAlertsBox";
import { useNavigate } from "react-router-dom";
import { C, MONO, UI, RADIUS, SIGNAL } from "@/config/theme";
import { useEscapeKey } from "@/utils/a11y";
import { handOffCall } from "@/lib/callHandoff";
import { useRegime } from "@/pages/lab/RegimeLine";
import { regimeFacts } from "@/lib/callLink.mjs";
import { MARKET_EVENT, takePendingMarket, takePendingRead, clearPendingMarket, pinnedRead, BRACKET_EVENT, takePendingTicket, takePendingTicketSide } from "@/lib/marketDrawerEvent.mjs";
import { BracketTicket } from "@/components/BracketTicket";
import { InspectorSections } from "@/components/InspectorSections";
import { MARKET_READ_FOOTER, marketCoin } from "@/lib/marketRead.mjs";
import { wireWhen } from "@/lib/wire.mjs";
import { useAccount } from "@orderly.network/hooks";
import { useLabWallet } from "@/hooks/useLabAuth";
import { useLiveRows, liveMark, liveChange24h } from "@/hooks/useLivePrices";
import { CoinLogo } from "@/components/CoinLogo";
import { savedCoins, watchCoin, pushSupported } from "@/lib/pushAlerts";
import { readWatch, toggleWatchCoin } from "@/lib/watchStore";
import { WATCH_EVENT, WATCH_MAX } from "@/lib/watchlist.mjs";
import { resolvePerpSymbol } from "@/lib/ticker.mjs";

const AGENT_API = "https://og.nexustradinglabs.com";
type Lens = { id: string; label: string; line: string; detail?: string; graded?: string; tone: "plain" | "faint" | "watch" };
type Market = { coin: string; price: number | null; change24hPct: number | null; lenses: Lens[]; unread?: string[]; builtAt?: number; facts?: { fundAnnual?: number | null } };

function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < 768);
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 768);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return narrow;
}

const SHEEN: React.CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };

const fmtPrice = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n >= 1 ? 2 : 4, maximumFractionDigits: n >= 1 ? 2 : 6 })}`;

export default function MarketDrawer() {
  const narrow = useNarrow();
  const [coin, setCoin] = useState<string>("");
  // The read whose Hero Table row was tapped (borst 2026-12-06): the Inspector pins it first on the coin.
  const [read, setRead] = useState<string | null>(null);
  const close = useCallback(() => { setCoin(""); setRead(null); }, []);
  useEscapeKey(close, !!coin);
  useOverlayLock(!!coin);

  useEffect(() => {
    const fromLink = marketCoin(new URLSearchParams(window.location.search).get("market"));
    const pendingRead = takePendingRead();
    const pending = takePendingMarket() || fromLink;
    if (pending) { setCoin(pending); setRead(pendingRead); }
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail;
      const c = d?.coin;
      clearPendingMarket();
      if (typeof c === "string" && c) { setCoin(c); setRead(pinnedRead(d?.read)); }
    };
    window.addEventListener(MARKET_EVENT, on);
    // An alert tapped while the app is open arrives as an in-page navigation (pushTaps.ts) to ?market=ETH.
    const onNav = () => { const c = marketCoin(new URLSearchParams(window.location.search).get("market")); if (c) setCoin(c); };
    window.addEventListener("popstate", onNav);
    return () => { window.removeEventListener(MARKET_EVENT, on); window.removeEventListener("popstate", onNav); };
  }, []);

  if (!coin) return null;
  const frame: React.CSSProperties = narrow
    ? { position: "fixed", left: 0, right: 0, bottom: 0, maxHeight: "86dvh", borderTopLeftRadius: 14, borderTopRightRadius: 14, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderTop: `1px solid ${C.borderStrong}`, borderRight: "none", borderBottom: "none", borderLeft: "none", zIndex: 99998 }
    : { position: "fixed", top: 0, right: 0, bottom: 0, width: 440, borderTopLeftRadius: 0, borderTopRightRadius: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderTop: "none", borderRight: "none", borderBottom: "none", borderLeft: `1px solid ${C.borderStrong}`, zIndex: 99998 };
  return (
    <>
      <div role="presentation" onClick={close} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 99998 }} />
      <MarketPanel coin={coin} read={read} onClose={close} frame={frame} modal />
    </>
  );
}

/**
 * Every lens on one coin, its news, alerts and actions. `modal` = the overlay drawer (closes on its own actions);
 * docked = beside the market table (no close button; the actions keep it on screen).
 */
const PANEL_CARD_ID = "coin-paper-runs-panel";

export function MarketPanel({ coin, read = null, onClose, frame, modal = false }: { coin: string; read?: string | null; onClose?: () => void; frame: React.CSSProperties; modal?: boolean }) {
  const navigate = useNavigate();
  const close = useCallback(() => { if (onClose) onClose(); }, [onClose]);
  const [data, setData] = useState<Market | null>(null);
  // One price for every Lab surface (borst 2026-12-04): the header reads the shared live mark (useLivePrices.ts, the tape's
  // and the market table's feed), else the board read's own copy.
  const live = useLiveRows();
  const headPrice = liveMark(live, coin) ?? data?.price ?? null;
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address ?? null;
  const labWallet = useLabWallet();
  const [watching, setWatching] = useState<string[]>(() => savedCoins());
  const [alertNote, setAlertNote] = useState("");
  const [alertBusy, setAlertBusy] = useState(false);
  const [watchList, setWatchList] = useState<string[]>(() => readWatch().coins); // ☆ Watch: this device, no wallet
  useEffect(() => {
    const on = () => setWatchList(readWatch().coins);
    window.addEventListener(WATCH_EVENT, on);
    return () => window.removeEventListener(WATCH_EVENT, on);
  }, []);
  const [pickSide, setPickSide] = useState(false); // "Post a call" asks the side here; the drawer never picks one
  // The Bracket Ticket (borst 2026-12-11, proposal #4): open on a Hero Table row's "Bracket" (a parked request for this
  // coin) or this panel's own button; it sits first in the scroll so it is on screen at once.
  const [ticket, setTicket] = useState(false);
  // A side the trader tapped before the ticket opened (a bracket link's pick=1); the ticket never picks one itself.
  const [ticketSide, setTicketSide] = useState<"LONG" | "SHORT" | null>(null);
  const [ticketKey, setTicketKey] = useState(0);
  const ticketOpen = useRef(false);
  useEffect(() => { ticketOpen.current = ticket; }, [ticket]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { const hit = takePendingTicket(coin); setTicket(hit); setTicketSide(hit ? takePendingTicketSide() : null); setTicketKey((k) => k + 1); }, [coin]);
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent).detail?.coin !== coin || !takePendingTicket(coin)) return;
      const side = takePendingTicketSide();
      // A ticket already open stays as it is (a run may be in flight); a closed one opens fresh with the tapped side.
      if (ticketOpen.current) return;
      setTicketSide(side); setTicketKey((k) => k + 1); setTicket(true);
    };
    window.addEventListener(BRACKET_EVENT, on);
    return () => window.removeEventListener(BRACKET_EVENT, on);
  }, [coin]);
  useEffect(() => { if (ticket && scrollRef.current) scrollRef.current.scrollTop = 0; }, [ticket]);
  // Open public calls on this coin (the callers section's own request, shared): "first" only when it reads 0.
  const [callers, setCallers] = useState<unknown>(null);
  useEffect(() => {
    let alive = true;
    setCallers(null);
    sharedJson(`${AGENT_API}/theses/symbol/${encodeURIComponent(coin)}`).then((j: unknown) => { if (alive) setCallers(j); }).catch(() => { if (alive) setCallers(null); });
    return () => { alive = false; };
  }, [coin]);


  useEffect(() => {
    if (!coin) return;
    let alive = true;
    setState("loading"); setData(null); setAlertNote(""); setPickSide(false);
    fetch(`${AGENT_API}/intel/market/${encodeURIComponent(coin)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Market) => { if (alive) { setData(d); setState("idle"); } })
      .catch(() => { if (alive) setState("error"); });
    return () => { alive = false; };
  }, [coin]);

  // Lens → call: the trader picks the side here (the drawer never does), the Thesis Engine builds the levels
  // from live price and Post is the next tap (marketCallDraft.mjs). The events cover a Thesis tab already open.
  // What the trader saw at the tap rides as facts ("Started from" only; the Thesis Engine re-reads every live number).
  const regimeNow = useRegime();
  const draftCall = (side: "LONG" | "SHORT") => {
    const fy = data?.facts?.fundAnnual;
    const facts = { fy: typeof fy === "number" && Number.isFinite(fy) ? Math.round(fy * 100) / 100 : null, ...regimeFacts(regimeNow) };
    if (handOffCall(resolvePerpSymbol(coin, Object.keys(live || {})), side, navigate, "market-drawer", { facts })) close();
  };
  const ask = () => {
    window.dispatchEvent(new CustomEvent("nexus:assistant-ask", { detail: { prompt: `Read ${coin} for me with get_market_read: each lens and what is measured behind it, no overall call. Then: what would change the picture, and how would a call on ${coin} be settled?` } }));
    close();
  };
  const ch = liveChange24h(live, coin) ?? data?.change24hPct;
  const watched = watching.includes(coin);
  const toggleAlert = async () => {
    if (!wallet) { setAlertNote("Connect a wallet to get alerts on this coin."); return; }
    setAlertBusy(true); setAlertNote("");
    const r = await watchCoin(wallet, labWallet, coin, !watched);
    setAlertBusy(false);
    if (r.ok) { setWatching(savedCoins()); setAlertNote(watched ? `No more alerts on ${coin}.` : `You’ll get a ping when ${coin}’s funding breaks its range, consensus forms or flips, a forecast swings 15+ pts, or it moves more in 4 hours than 9 in 10 of its own 4-hour moves.`); }
    else setAlertNote(r.error);
  };

  const btn: React.CSSProperties = { flex: 1, fontFamily: UI, fontSize: 13.5, fontWeight: 600, padding: "11px 10px", borderRadius: RADIUS.md, cursor: "pointer", border: `1px solid ${C.borderStrong}`, background: "transparent", color: C.text.bright };

  return (
      <section role={modal ? "dialog" : "region"} aria-modal={modal ? true : undefined} aria-label={`${coin} market`} className="nx-fade-in nx-obsidian"
        style={{ ...frame, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <span aria-hidden className="nx-sheen-panel" style={SHEEN} />
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "16px 18px 12px", borderBottom: `1px solid ${C.border}` }}>
          <CoinLogo coin={coin} size={22} style={{ alignSelf: "center" }} />
          <span style={{ fontFamily: UI, fontSize: 22, fontWeight: 700, color: C.text.bright }}>{coin}</span>
          {headPrice != null && <span style={{ fontFamily: MONO, fontSize: 14, color: C.text.fog, fontVariantNumeric: "tabular-nums" }}>{fmtPrice(headPrice)}</span>}
          {ch != null && <span style={{ fontFamily: MONO, fontSize: 13, color: ch >= 0 ? C.pos : C.neg, fontVariantNumeric: "tabular-nums" }}>{ch >= 0 ? "+" : "−"}{Math.abs(ch).toFixed(2)}%</span>}
          {modal && <button type="button" onClick={close} aria-label="Close" style={{ marginLeft: "auto", background: "none", border: "none", color: C.text.muted, fontSize: 22, cursor: "pointer", lineHeight: 1 }}>×</button>}
        </div>
        {/* The decision surface (borst 2026-11-29): price → paper strip → one action row → the paper card → the lenses.
            Strip + actions sit outside the scroll, so what the engines are doing on this coin is on screen on open. */}
        <div style={{ padding: "10px 18px 12px", borderBottom: `1px solid ${C.border}` }}>
          <CoinPaperStrip coin={coin} quiet target={PANEL_CARD_ID} style={{ marginBottom: 10 }} />
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="nx-pill-silver" style={{ ...btn, color: C.text.bright, borderRadius: 9999, background: undefined, border: undefined }} onClick={() => { close(); navigate(`/perp/${resolvePerpSymbol(coin, Object.keys(live || {}))}`); }}>Trade</button>
            <button type="button" style={{ ...btn, color: pickSide ? C.text.muted : C.text.bright }} aria-expanded={pickSide} onClick={() => setPickSide((v) => !v)}>{postCallLabel(callers)}</button>
            <button type="button" aria-pressed={watchList.includes(coin)} className={watchList.includes(coin) ? "nx-pill-silver" : undefined} title={watchList.includes(coin) ? `Stop watching ${coin}` : `Watch ${coin} on Lab home`}
              onClick={() => { const r = toggleWatchCoin(coin); if (r.full) setAlertNote(`You watch ${WATCH_MAX} coins already. Unwatch one first.`); }}
              style={{ ...btn, color: watchList.includes(coin) ? C.accent : C.text.fog, ...(watchList.includes(coin) ? { background: undefined, border: undefined } : { borderColor: C.borderStrong }) }}>
              {watchList.includes(coin) ? "★ Watching" : "☆ Watch"}
            </button>
          </div>
          <button type="button" aria-expanded={ticket} onClick={() => { setTicketSide(null); setTicket((v) => !v); }}
            style={{ ...btn, display: "block", width: "100%", marginTop: 8, color: ticket ? C.text.muted : C.text.bright }}>
            {ticket ? "Hide the bracket ticket" : "Bracket ticket · stop, target, size"}
          </button>
          {pickSide && (
            <div className="nx-fade-in" style={{ marginTop: 10 }}>
              <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, marginBottom: 8 }}>Your call on {coin}. Which way? Levels build from live price; you post it.</div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" style={btn} onClick={() => draftCall("LONG")}>↑ Long {coin}</button>
                <button type="button" style={btn} onClick={() => draftCall("SHORT")}>↓ Short {coin}</button>
              </div>
            </div>
          )}
        </div>
        <div ref={scrollRef} style={{ overflowY: "auto", padding: "6px 18px 10px", flex: 1 }}>
          {ticket && <BracketTicket coin={coin} key={ticketKey} symbol={resolvePerpSymbol(coin, Object.keys(live || {}))} read={read} initialSide={ticketSide} market={data} onClose={() => setTicket(false)} />}
          <CoinPaperRuns coin={coin} hideQuiet id={PANEL_CARD_ID} style={{ background: "transparent", border: "none", borderBottom: `1px solid ${C.border}`, borderRadius: 0, padding: "12px 0", marginBottom: 0 }} />
          {/* The Inspector (borst 2026-12-06): raw numbers, PRO presets, Advanced (collapsed), recent fills. Served lines. */}
          <details style={{ borderBottom: "1px solid " + C.border, padding: "12px 0" }}>
            <summary style={{ cursor: "pointer", listStyle: "none", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.bright, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 9, color: C.text.muted }}>▶</span> Paper History
              </div>
              <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}>Recent fills &amp; runs</span>
            </summary>
            <div style={{ paddingTop: 10 }}>
              <CoinPaperHistory coin={coin} />
            </div>
          </details>

          <details style={{ borderBottom: "1px solid " + C.border, padding: "12px 0" }}>
            <summary style={{ cursor: "pointer", listStyle: "none", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.bright, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 9, color: C.text.muted }}>▶</span> Tape &amp; Intel
              </div>
              <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}>Funding · Flow · Smart Money · Callers</span>
            </summary>
            <div style={{ paddingTop: 10 }}>
              {state === "loading" && <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.muted, padding: "18px 0" }}>Reading every board on {coin}…</div>}
              {state === "error" && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, padding: "18px 0" }}>Couldn’t read {coin} right now. Try again in a moment.</div>}
              <InspectorSections coin={coin} pinned={read} onLeave={close} />
              {data?.lenses.map((l) => (
                <div key={l.id} style={{ padding: "12px 0", borderBottom: "1px solid " + C.border }}>
                  <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.fog, marginBottom: 4 }}>{l.label}</div>
                  <div style={{ fontFamily: UI, fontSize: 14, lineHeight: 1.5, color: l.tone === "faint" ? C.text.muted : C.text.bright }}>{l.line}</div>
                  {l.detail && <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: SIGNAL.watch, marginTop: 3 }}>{l.detail}</div>}
                  {l.graded && <div style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.muted, marginTop: 4 }}>{l.graded}</div>}
                </div>
              ))}
              {data && (
                <div style={{ padding: "12px 0" }}>
                  <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.fog, marginBottom: 2 }}>Callers on {coin}</div>
                  <CoinCrowd coin={coin} />
                </div>
              )}
            </div>
          </details>

          <details style={{ borderBottom: "1px solid " + C.border, padding: "12px 0" }}>
            <summary style={{ cursor: "pointer", listStyle: "none", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.bright, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 9, color: C.text.muted }}>▶</span> News &amp; Alerts
              </div>
              <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}>Headlines &amp; triggers</span>
            </summary>
            <div style={{ paddingTop: 10 }}>
              {data && (
                <div style={{ padding: "8px 0 12px" }}>
                  <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.fog, marginBottom: 2 }}>News on {coin}</div>
                  <NewsWire coin={coin} limit={5} compact />
                </div>
              )}
              {data && <PriceAlertsBox coin={coin} price={data.price ?? null} wallet={wallet} labWallet={labWallet} />}
              {data && pushSupported() && (
                <div style={{ padding: "12px 0 0" }}>
                  <button type="button" disabled={alertBusy} onClick={toggleAlert} aria-pressed={watched} className={watched ? "nx-pill-silver" : undefined}
                    style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, padding: "8px 12px", borderRadius: RADIUS.md, cursor: alertBusy ? "default" : "pointer", color: watched ? C.accent : C.text.fog, ...(watched ? {} : { background: "transparent", border: "1px solid " + C.borderStrong }) }}>
                    {alertBusy ? "…" : watched ? "Alerts on · " + coin : "Alert me on " + coin}
                  </button>
                  {alertNote && <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginTop: 6, lineHeight: 1.5 }}>{alertNote}</div>}
                </div>
              )}
            </div>
          </details>

          {data && (
            <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, padding: "12px 0 4px", lineHeight: 1.5 }}>
              {MARKET_READ_FOOTER}{data.unread && data.unread.length ? ` Unread just now: ${data.unread.join(", ")}.` : ""}
              {typeof data.builtAt === "number" && <> Read {wireWhen(data.builtAt, Date.now())}{wireWhen(data.builtAt, Date.now()) === "now" ? "" : " ago"}.</>}
            </div>
          )}
          <button type="button" className="nx-text-action" onClick={ask}
            style={{ display: "block", margin: "4px 0 calc(8px + var(--nx-safe-bottom, 0px))", padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 13, color: C.text.fog }}>
            Ask Nexus about {coin} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
          </button>
        </div>
      </section>
  );
}
