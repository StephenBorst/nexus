// The ticket on Simple (borst 2026-12-23, PR 2): side, market or limit, size, leverage, one folded TP / SL row, one button.
// Two taps place an order (one if Order confirmation is off in Pro). Every number, word and refusal: app/lib/simpleTicket.mjs.
import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  useAccount, useAccountInfo, useCollateral, useHoldingStream, useLocalStorage, useMarginModeBySymbol, usePositions, useRwaSymbolsInfoStore, useSymbolLeverageMap, useWsStatus,
} from "@orderly.network/hooks";
import { useCanTrade } from "@orderly.network/react-app";
import { MarginMode } from "@orderly.network/types";
import { AuthGuard } from "@orderly.network/ui-connector";
import { C, MONO, SIGNAL, UI } from "@/config/theme";
import { Button, Chevron } from "@/components/ui";
import { useReportLines, type OnLines } from "@/hooks/useChartLines";
import { useBestPrices } from "@/hooks/useBestPrices";
import { setTradeMode } from "@/hooks/useTradeMode";
import type { Plan, SimpleOrders } from "@/hooks/useSimpleOrders";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { openDeposit, preloadDeposit } from "@/utils/openDeposit";
import { draftLines } from "@/lib/chartLines.mjs";
import { LINKED_DEVICE } from "@/lib/simpleTrade.mjs";
import { accountFresh, feedTicks } from "@/lib/priceFeedWatch.mjs";
import {
  cleanNumber, collateralRead, confirmLabel, CONFIRM_KEY, CONFIRM_TTL_MS, DEFAULT_SLIPPAGE_PCT, midPrice, needsConfirm, sameOrder, simpleTicket, SIZE_PCTS, SL_PCTS, SLIPPAGE_KEY, slippagePct, tapResult, TP_PCTS, waitingFor,
} from "@/lib/simpleTicket.mjs";
import { decimalsOf, inputPrice } from "@/lib/tickPrice.mjs";
import { clipDisabled, readLeverage, readOneTap, readSizeMode, saveLeverage, saveOneTap, saveSizeMode, USD_CLIPS } from "@/lib/quickTicket.mjs";
import { TONE } from "./tone";

// From 1024px the ticket is a card as tall as the chart, so it carries more rows. A phone and a tablet keep the short list.
const WIDE = "(min-width: 1024px)";
const watchWide = (cb: () => void) => { const m = window.matchMedia(WIDE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
const useWide = () => useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches, () => false);

type Side = "LONG" | "SHORT";
type OrderType = "MARKET" | "LIMIT";
const SIDES: Array<{ id: Side; label: string; tone: string }> = [{ id: "LONG", label: "Long", tone: "up" }, { id: "SHORT", label: "Short", tone: "down" }];
const TYPES: Array<{ id: OrderType; label: string }> = [{ id: "MARKET", label: "Market" }, { id: "LIMIT", label: "Limit" }];
// the stored text as it is: the rules read it, broken values included
const asStored = { parseJSON: (<T,>(v: string | null) => v as T) };

// Done / Enter closes the keyboard; so does tapping any of the ticket's own buttons.
const doneOnEnter = (e: { key: string; currentTarget: HTMLInputElement }) => { if (e.key === "Enter") e.currentTarget.blur(); };
function letGo(e: { target: EventTarget; currentTarget: HTMLElement }) {
  const field = document.activeElement;
  if (field instanceof HTMLInputElement && e.currentTarget.contains(field) && (e.target as Element).closest("button")) field.blur();
}

function Field({ label, value, onChange, right, unit = "$" }: { label: string; unit?: string | null; value: string; onChange: (v: string) => void; right?: ReactNode }) {
  const id = useId();
  return (
    <div className="nx-ticket-field">
      <label htmlFor={id} style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog }}>{label}</label>
      {unit && <span aria-hidden="true" style={{ fontFamily: MONO, fontSize: 16, color: C.text.fog }}>{unit}</span>}
      <input id={id} type="text" inputMode="decimal" enterKeyHint="done" onKeyDown={doneOnEnter} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="0" value={value}
        onChange={(e) => onChange(e.target.value)} style={{ fontFamily: MONO, color: C.text.bright }} />
      {right}
    </div>
  );
}

export type StagedHandoff = { key: string; src: string; label: string; side: Side | null; tpPct: number; slPct: number };

export function SimpleTicket({ symbol, mark, priceAt, infos, orders, unlisted, funding, clock = null, handoff = null, initialSide = null, onClearHandoff, onLines }: {
  symbol: string; mark: number | null; priceAt: number | null; infos: Record<string, object> | null; orders: SimpleOrders; unlisted: boolean; funding: { rate: number; periodH: number } | null; clock?: { rate: string; periodH: number | null; left: string | null } | null; handoff?: StagedHandoff | null; initialSide?: Side | null; onClearHandoff?: () => void; onLines: OnLines;
}) {
  const wide = useWide();
  // a link that names no side opens with neither picked: on Long it would have been picked for them (borst 2027-01-01)
  const [side, setSide] = useState<Side | null>(() => (handoff ? handoff.side : initialSide ?? "LONG"));
  const [type, setType] = useState<OrderType>("MARKET");
  const [sizeText, setSize] = useState("");
  const [pct, setPct] = useState<number | null>(null);
  const [sizeMode, setSizeMode] = useState(readSizeMode);
  const [oneTap, setOneTap] = useState(readOneTap);
  const savedLev = readLeverage(symbol);
  const [priceText, setPrice] = useState("");
  const [levText, setLev] = useState<string | null>(null); // null = the account's own
  const [levOpen, setLevOpen] = useState(false); // typing: the box keeps the typed text, or a 25 typed after a clamped 100 reads 10025 and stays at the max
  const [exits, setExits] = useState(() => Boolean(handoff));
  const [tpText, setTp] = useState("");
  const [slText, setSl] = useState("");
  const [tpPct, setTpPct] = useState<number | null>(() => handoff?.tpPct ?? null); // a tapped exit follows the price; typing in the box takes over from it
  const [slPct, setSlPct] = useState<number | null>(() => handoff?.slPct ?? null);
  const [seenHandoff, setSeenHandoff] = useState<string | null>(() => handoff?.key ?? null);
  const [armed, setArmed] = useState<{ plan: Plan; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 2_000); return () => window.clearInterval(id); }, []);
  useEffect(() => {
    const k = handoff?.key ?? null;
    if (k === seenHandoff) return;
    setSeenHandoff(k);
    if (!handoff) return;
    setArmed(null);
    setSide(handoff.side);
    setExits(true);
    setTp("");
    setSl("");
    setTpPct(handoff.tpPct);
    setSlPct(handoff.slPct);
  }, [handoff, seenHandoff]);

  const canTrade = useCanTrade();
  const isMobile = useIsMobile();
  const account = useAccount().state;
  const linkedPhone = account.status === LINKED_DEVICE; // its key trades, but there is no wallet here to deposit from
  const ws = String(useWsStatus());
  const { totalCollateral, freeCollateral } = useCollateral();
  const holdings = useHoldingStream();
  const positions = usePositions();
  const accountInfo = useAccountInfo().data;
  const rwaMarkets = useRwaSymbolsInfoStore();
  const { marginMode, isLoading: modeLoading, error: modeError } = useMarginModeBySymbol(symbol, MarginMode.CROSS);
  const { getSymbolLeverage, isLoading: levLoading, error: levError } = useSymbolLeverageMap();
  const currentLeverage = getSymbolLeverage(symbol, MarginMode.CROSS) ?? null;
  const [confirmRaw] = useLocalStorage<string>(CONFIRM_KEY, "true", asStored);
  const [slipRaw] = useLocalStorage<string>(SLIPPAGE_KEY, String(DEFAULT_SLIPPAGE_PCT), asStored);

  const balanceRead = canTrade && !holdings.isLoading && !!holdings.data && collateralRead(totalCollateral, holdings.usdc?.holding);

  // With a position open here the account's own leverage stands: a remembered one must never move it on its own.
  const openHere = canTrade && ((positions as unknown as Array<{ symbol?: string; position_qty?: number; pending_long_qty?: number; pending_short_qty?: number }> | null) ?? []).some((p) => p?.symbol === symbol && [p.position_qty, p.pending_long_qty, p.pending_short_qty].some((q) => Number(q) > 0 || Number(q) < 0));
  const restoredLev = openHere ? null : savedLev;

  const t = simpleTicket({
    preview: !canTrade && !account.validating, tpPct: exits ? tpPct : null, slPct: exits ? slPct : null, armed: armed?.plan ?? null, free: balanceRead ? freeCollateral : null,
    symbol, side, type, sizeText, pct, priceText, tpText: exits ? tpText : "", slText: exits ? slText : "", leverageText: levText ?? restoredLev, leveragesRead: canTrade && !levLoading && !levError, currentLeverage, marginMode, mark, infos,
    accountInfo, rwaMarkets, unlisted, canDeposit: !linkedPhone, collateral: canTrade && !holdings.isLoading ? Number(totalCollateral) : null, positions: canTrade ? (positions as object[] | null) : null, slippage: slippagePct(slipRaw), funding, clock,
    waiting: canTrade ? waitingFor({
      priceAt, connected: ws === "connected", accountLive: accountFresh(now, feedTicks.privateAt()), heard: feedTicks.privateAt() > 0, holdingsRead: balanceRead, positionsRead: !!positions, marginRead: !modeLoading && !modeError, now,
    }) : null,
  });
  const plan = t.plan as Plan | null;
  // The Deposit window's code is fetched while the button is read, so the tap opens it at once.
  useEffect(() => { if (t.deposit) preloadDeposit(); }, [t.deposit]);
  useReportLines(draftLines(t.draft, mark), onLines);

  // the confirm step lets go by itself: after a few seconds, or the moment the order is no longer the one it named
  useEffect(() => {
    if (!armed) return;
    const id = window.setTimeout(() => setArmed(null), Math.max(0, armed.at + CONFIRM_TTL_MS - Date.now()));
    return () => window.clearTimeout(id);
  }, [armed]);
  const asking = armed && sameOrder(armed.plan, plan) ? armed : null;
  const lapsed = !!armed && !asking;
  useEffect(() => { if (lapsed) setArmed(null); }, [lapsed]);

  const levId = useId();
  const priceDp = t.tick ? decimalsOf(t.tick) : 8;
  const { clearLine } = orders;
  const edit = (fn: () => void) => { setArmed(null); clearLine(); fn(); };
  const pickType = (next: OrderType) => edit(() => { setType(next); if (next === "LIMIT" && type !== next) setPrice(inputPrice(mark, t.tick)); });
  const mid = midPrice({ best: useBestPrices(symbol, type === "LIMIT")(), side: side ?? "LONG", mark, tick: t.tick, now });
  // With Pro's order confirmation off, one tap already sends: the toggle says so.
  const confirmOff = !needsConfirm(confirmRaw), fast = oneTap || confirmOff;
  const go = async (button: HTMLElement) => {
    if (t.pro) { setTradeMode("pro", false); return; }
    if (t.deposit) { openDeposit(isMobile); return; }
    if (!plan || orders.placing) return;
    const tap = tapResult({ confirm: !fast, armedAt: asking?.at ?? null, now: Date.now() });
    if (tap === "ignore") return;
    if (tap === "arm") { clearLine(); setArmed({ plan, at: Date.now() }); button.scrollIntoView({ block: "nearest", behavior: "smooth" }); return; }
    const send = asking?.plan ?? plan;
    setArmed(null);
    saveLeverage(symbol, send.leverage);
    if (await orders.place(send, t.tick)) { setSize(""); setPct(null); setTp(""); setSl(""); setTpPct(null); setSlPct(null); setLev(null); }
  };

  const quiet = { margin: 0, fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: C.text.fog } as const;
  const legLine = (v: { text: string; tone: string } | null) => v && <span aria-label="Profit or loss there, after fees" style={{ fontFamily: MONO, fontSize: 12.5, whiteSpace: "nowrap", color: TONE[v.tone] }}>{v.text}</span>;
  const chips = (name: string, sign: string, list: readonly number[], on: number | null, set: (p: number) => void, above: boolean | null, priced: boolean) => (
    <div role="group" aria-label={`${name} shortcuts`} className="nx-ticket-chips">
      {list.map((p) => (
        <button key={p} type="button" className="nx-hit" aria-pressed={p === on} aria-label={`${name} ${p}% ${above == null ? "from" : above ? "above" : "below"} your entry price`} onClick={() => edit(() => set(p))}
          style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: p === on ? C.text.bright : C.text.fog }}>{sign}{p}%</button>
      ))}
      {priced && <span style={{ ...quiet, marginLeft: "auto" }}>after fees</span>}
    </div>
  );
  return (
    <section aria-label={`Trade ${t.coin}`} className="nx-ticket" onClickCapture={letGo}>
      {handoff && (
        <div role="status" className="nx-obsidian" style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 10px 6px 12px", borderRadius: 10, fontFamily: UI, fontSize: 11.5, color: C.text.fog, minWidth: 0 }}>
          <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            Staged from <strong style={{ color: C.text.bright, fontWeight: 600 }}>{handoff.label}</strong>
          </span>
          <button type="button" onClick={() => edit(() => { setExits(false); setTpPct(null); setSlPct(null); setTp(""); setSl(""); onClearHandoff?.(); })}
            className="nx-hit" style={{ flexShrink: 0, background: "none", border: "none", padding: "2px 4px", minHeight: 28, cursor: "pointer", fontFamily: UI, fontSize: 12, fontWeight: 600, color: C.text.fog }}>
            Clear
          </button>
        </div>
      )}
      <div className="nx-ticket-row nx-ticket-top">
        <div role="group" aria-label="Side" className="nx-ticket-sides">
          {SIDES.map((s) => (
            <button key={s.id} type="button" aria-pressed={s.id === side} onClick={() => edit(() => setSide(s.id))}
              style={{ fontFamily: UI, fontSize: 14.5, fontWeight: 600, color: s.id === side ? TONE[s.tone] : C.text.fog }}>{s.label}</button>
          ))}
        </div>
        <div role="group" aria-label="Order type" className="nx-ticket-pills">
          {TYPES.map((x) => (
            <button key={x.id} type="button" className="nx-hit" aria-pressed={x.id === type} onClick={() => pickType(x.id)}
              style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: x.id === type ? C.text.bright : C.text.fog }}>{x.label}</button>
          ))}
        </div>
      </div>
      <div className="nx-ticket-row nx-ticket-lev">
        <div className="nx-ticket-field">
          <span className="nx-ticket-levname" style={{ fontFamily: UI, color: C.text.fog }}>
            <label htmlFor={levId} style={{ fontSize: 12.5 }}>Leverage</label>{" "}
            <span id={`${levId}-range`} aria-label={t.leverageBox.range ? `${t.coin} takes ${t.leverageBox.range}` : undefined} style={{ fontSize: 11.5 }}>{t.leverageBox.maxText}</span>
          </span>
          <input id={levId} type="text" inputMode="numeric" enterKeyHint="done" onKeyDown={doneOnEnter} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="—" value={levOpen ? levText ?? t.leverageBox.shown : t.leverageBox.shown} aria-describedby={`${levId}-range`}
            onClick={(e) => e.currentTarget.select()} onFocus={(e) => { if (levText != null) setLev(t.leverageBox.shown); setLevOpen(true); e.currentTarget.select(); }} onChange={(e) => { const v = cleanNumber(e.target.value, 1).slice(0, 5); edit(() => setLev(v)); }}
            onBlur={() => { setLevOpen(false); if (t.leverage == null) setLev(null); else if (levText != null) saveLeverage(symbol, t.leverage); }} style={{ fontFamily: MONO, color: C.text.bright }} />
          <span aria-hidden="true" style={{ fontFamily: MONO, fontSize: 14, color: C.text.fog }}>×</span>
        </div>
        <div role="group" aria-label="Leverage shortcuts" className="nx-ticket-pcts">
          {t.choices.map((l) => (
            <button key={l} type="button" className="nx-hit" aria-pressed={l === t.leverage} onClick={() => edit(() => { setLev(String(l)); saveLeverage(symbol, l); })}
              style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: l === t.leverage ? C.text.bright : C.text.fog }}>{l}×</button>
          ))}
        </div>
      </div>
      {t.leverageBox.note && <p role="status" style={quiet}>{t.leverageBox.note}</p>}
      {t.leverageNote && <p role="status" style={quiet}>{t.leverageNote}</p>}

      {type === "LIMIT" && (
        <Field label="Price" value={priceText} onChange={(v) => edit(() => setPrice(cleanNumber(v, priceDp)))}
          right={<button type="button" className="nx-hit nx-ticket-link" onClick={() => edit(() => setPrice(mid.text))} style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: C.text.fog }}>{mid.label}</button>} />
      )}
      <Field label="Size (USD)" unit={null} value={t.sizeShown ?? sizeText} onChange={(v) => edit(() => { setPct(null); setSize(cleanNumber(v, 2)); })}
        right={<>
          <span style={{ fontFamily: MONO, fontSize: 12, whiteSpace: "nowrap", color: C.text.fog }}>{wide ? t.qtyText ? `≈ ${t.qtyText}` : t.maxText ?? `≈ 0.000 ${t.coin}` : t.qtyText ?? t.maxText}</span>
          <span role="group" aria-label="Size shortcuts in" className="nx-ticket-mode">
            {(["pct", "usd"] as const).map((m) => (
              <button key={m} type="button" className="nx-hit" aria-pressed={m === sizeMode} aria-label={m === "pct" ? "Percent of maximum" : "Dollar amounts"}
                onClick={() => edit(() => { if (pct != null) setSize(t.sizeShown ?? ""); setPct(null); setSizeMode(m); saveSizeMode(m); })}
                style={{ fontFamily: UI, color: m === sizeMode ? C.text.bright : C.text.fog }}>{m === "pct" ? "%" : "$"}</button>
            ))}
          </span>
        </>} />
      <div role="group" aria-label={sizeMode === "usd" ? "Size in dollars" : "Size as a share of your maximum"} className="nx-ticket-pcts">
        {sizeMode === "usd" ? USD_CLIPS.map((c) => (
          <button key={c} type="button" className="nx-hit" aria-pressed={pct == null && sizeText === String(c)} disabled={clipDisabled(c, t.maxUsd)} onClick={() => edit(() => { setPct(null); setSize(String(c)); })}
            style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: pct == null && sizeText === String(c) ? C.text.bright : C.text.fog }}>${c}</button>
        )) : SIZE_PCTS.map((p) => (
          <button key={p} type="button" className="nx-hit" aria-pressed={p === pct} disabled={!t.maxText} onClick={() => edit(() => { setSize(""); setPct(p); })}
            style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: p === pct ? C.text.bright : C.text.fog }}>{p === 100 ? "Max" : `${p}%`}</button>
        ))}
      </div>

      <div className="nx-ticket-foldrow">
      <button type="button" className="nx-ticket-fold" aria-expanded={exits} onClick={() => edit(() => setExits(!exits))} style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.fog }}>
        {exits ? "Remove TP / SL" : "Add TP / SL"}<Chevron open={exits} />
      </button>
      <button type="button" className="nx-hit nx-ticket-onetap" aria-pressed={fast} disabled={confirmOff} title={confirmOff ? "Order confirmation is off in Pro, so one tap already sends" : oneTap ? "1-tap is on: the button sends the order at once" : "1-tap is off"}
        onClick={() => edit(() => { setOneTap(!oneTap); saveOneTap(!oneTap); })} style={{ fontFamily: UI, color: fast ? C.text.bright : C.text.fog }}>
        1-tap {fast ? "on" : "off"}
      </button>
      </div>
      {exits && (
        <div className="nx-ticket-exits">
          <Field label="Take profit" value={t.tpShown ?? tpText} onChange={(v) => edit(() => { setTpPct(null); setTp(cleanNumber(v, priceDp)); })} right={legLine(t.tp)} />
          {chips("Take profit", "+", TP_PCTS, tpPct, setTpPct, side && side === "LONG", !!t.tp)}
          <Field label="Stop loss" value={t.slShown ?? slText} onChange={(v) => edit(() => { setSlPct(null); setSl(cleanNumber(v, priceDp)); })} right={legLine(t.sl)} />
          {chips("Stop loss", "−", SL_PCTS, slPct, setSlPct, side && side === "SHORT", !!t.sl)}
        </div>
      )}

      {/* what happened takes these rows' place, right above the button just tapped: under it a phone's bottom bar covers it */}
      {orders.line
        ? <p role={orders.line.tone === "alarm" ? "alert" : "status"} className={orders.line.tone === "alarm" ? "nx-ticket-alarm" : "nx-ticket-said"}
          style={{ ...quiet, fontSize: 13, textAlign: "center", color: orders.line.tone === "alarm" ? SIGNAL.watch : C.text.bright }}>{orders.line.text}</p>
        : !wide ? t.compact.length > 0 && (
          <div className="nx-ticket-said">
            <dl className="nx-ticket-facts" style={quiet}>
              {t.compact.map((f) => <div key={f.label}><dt>{f.label}</dt><dd style={{ fontFamily: MONO, color: f.value === "—" ? C.text.fog : C.text.bright }}>{f.value}</dd></div>)}
            </dl>
            <p style={{ ...quiet, textAlign: "center" }}>{t.note}</p>
          </div>
        ) : (
          <div className="nx-ticket-said nx-ticket-preview">
            <dl aria-label="Order preview" className="nx-ticket-facts" style={quiet}>
              {t.facts.map((f) => <div key={f.label} className={f.wide ? "nx-wide" : undefined}><dt>{f.label}</dt><dd style={{ fontFamily: MONO, color: f.value === "—" ? C.text.fog : C.text.bright }}>{f.value}{f.then && <span style={{ color: C.text.fog }}> · {f.then}</span>}</dd></div>)}
            </dl>
            {t.note && <p style={{ ...quiet, textAlign: "center" }}>{t.note}</p>}
          </div>
        )}
      <AuthGuard buttonProps={{ className: "nx-btn-primary nx-ticket-auth", fullWidth: true }}>
        <Button variant="primary" size="lg" full disabled={orders.placing || !(t.ready || t.pro || t.deposit)} onClick={(e) => { void go(e.currentTarget); }} className="nx-ticket-cta" style={{ minHeight: 48, ...(asking && { color: TONE[asking.plan.side === "LONG" ? "up" : "down"] }) }}>
          {orders.placing ? "Placing…" : asking ? confirmLabel(asking.plan) : t.label}
        </Button>
      </AuthGuard>
      <p className="nx-ticket-how" style={{ ...quiet, textAlign: "center" }}>{t.how}</p>
      {wide && (<>
        {/* desktop: the spacer that docks the account rows to the chart card's bottom edge (index.css) */}
        <div aria-hidden className="nx-ticket-spacer" />
        <dl aria-label={canTrade ? "Account" : "Contract"} className="nx-ticket-summary" style={quiet}>
          {t.summary.map((f) => <div key={f.label}><dt>{f.label}</dt><dd style={{ fontFamily: MONO, color: f.value === "—" ? C.text.fog : C.text.bright }}>{f.value}</dd></div>)}
        </dl>
      </>)}
    </section>
  );
}
