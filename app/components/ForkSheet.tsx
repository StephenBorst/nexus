// Run a strategy on paper, as it is or as your own fork (borst 2026-12-26): coins, size, exits, one button. Opens filled in with
// the original's own settings, so the first tap can be the last. The six exit numbers stay folded under "Fine-tune". Every
// rule and sentence comes from app/lib/forkConfig.mjs + forkExit.mjs. ×, Esc or a tap outside closes it.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { X as LxX } from "lucide-react";
import { C, MONO, UI, SIGNAL } from "@/config/theme";
import { useOverlayLock } from "@/hooks/useOverlayLock";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { useEscapeKey } from "@/utils/a11y";
import { openForkLink } from "@/utils/forkAgent";
import { DRY_RUN, DRY_RUN_DESC, DRY_RUN_LIMITS } from "@/lib/dryRun.mjs";
import { paperAndDryOnly } from "@/lib/liveArming.mjs";
import { EXIT_STYLES, FORK_SIZE_LIMITS, RUN_AS, defaultPicks, exitLine, fixedExits, forkAgentConfig, forkCoins, originalHold, picksProblem, strategyName, styleExit, styleOf } from "@/lib/forkConfig.mjs";
import { FORK_EXIT_LIMITS } from "@/lib/forkExit.mjs";
import { SideWords } from "@/components/SideWords";

type Exit = { stopAtr: number; targetR: number; halfAtR: number; beAtR: number; trailR: number };
export type ForkPicks = { coins: string[]; margin: number; leverage: number; exit: Exit; hold: number; mode: string };

const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;

// The words follow the picked mode: Assisted and Live are real money and never read as simulated.
const MODE_COPY: Record<string, { sub: string; help: string; cta: string; foot: string }> = {
  PAPER: { sub: "Risk-free paper copy you can tweak — no real money at risk.", help: "Simulated fills, with a record you can compare.", cta: "Copy to paper", foot: "Simulated trades, no real money." },
  [DRY_RUN]: { sub: "Live checks on real prices. No orders are sent.", help: `${DRY_RUN_DESC} ${DRY_RUN_LIMITS}`, cta: "Run dry run", foot: "No orders are sent, no real money." },
  ASSISTED: { sub: "Real money. The agent drafts each trade, you place it.", help: "Needs your Nexus order-only key. Nothing starts until you activate it on the Agent tab.", cta: "Run assisted", foot: "Real money: trades you place can lose it." },
  AUTONOMOUS: { sub: "Real money. The agent places orders on its own.", help: "Needs your Nexus order-only key, which can’t withdraw. Nothing starts until you confirm Go live on the Agent tab.", cta: "Run live", foot: "Real money: leveraged trades can lose it." },
};
const head: React.CSSProperties = { fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT, margin: 0 };
const note: React.CSSProperties = { fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: FOG, margin: 0 };

// A number typed freely; what isn't a number reaches the rules as NaN, so an empty box is said, never filled in for you.
function Num({ label, hint, value, step, limits, onChange }: { label: string; hint?: string; value: number; step: number; limits: readonly number[]; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (!Object.is(seen, value)) { setSeen(value); if (!Object.is(Number(text), value) && !Number.isNaN(value)) setText(String(value)); }
  return (
    <label style={{ display: "grid", alignContent: "start", gap: 4, minWidth: 0, fontFamily: UI, fontSize: 12, color: FOG }}>
      <span>{label}</span>
      <input type="number" inputMode="decimal" value={text} step={step} min={limits[0]} max={limits[1]} className="nx-recessed"
        onChange={(e) => { const n = e.target.value.trim() === "" ? NaN : Number(e.target.value); setText(e.target.value); setSeen(n); onChange(n); }}
        style={{ width: "100%", boxSizing: "border-box", minHeight: 44, padding: "0 12px", borderRadius: 10, border: `1px solid ${C.border}`, background: "var(--nx-inset, #121417)", color: BRIGHT, fontFamily: MONO, fontSize: 16, fontVariantNumeric: "tabular-nums" }} />
      {hint && <span style={{ fontSize: 11.5, lineHeight: 1.4, color: MUTED }}>{hint}</span>}
    </label>
  );
}

/** `initial` = the picks a fork already runs (the Agent tab); without it, the original's own. `record` = the original's record in one line. */
export default function ForkSheet({ read, initial = null, record = null, onClose }: { read: string; initial?: ForkPicks | null; record?: string | null; onClose: () => void }) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [p, setP] = useState<ForkPicks | null>(() => initial ?? (defaultPicks(read) as ForkPicks | null));
  const can = forkCoins(read) as { own: string[]; more: string[] } | null;
  const [moreCoins, setMoreCoins] = useState(() => !!can && !!p && p.coins.some((c) => can.more.includes(c)));
  const sheet = useRef<HTMLDivElement | null>(null);
  useEscapeKey(onClose);
  useOverlayLock(true);
  // focus goes into the sheet and back to the button that opened it
  useEffect(() => { const back = document.activeElement as HTMLElement | null; sheet.current?.focus({ preventScroll: true }); return () => back?.focus?.({ preventScroll: true }); }, []);

  const name = strategyName(read), ownExits = fixedExits(read);
  const set = (change: Partial<ForkPicks>) => setP((v) => (v ? { ...v, ...change } : v));
  const problem = picksProblem(read, p) as string | null;
  const built = p && !problem ? (forkAgentConfig(read, p) as { changed: boolean; config: object }) : null;
  const style = p && !ownExits ? styleOf(read, p.exit, p.hold) : "original", dry = p?.mode === DRY_RUN;
  const mode = p?.mode && MODE_COPY[p.mode] ? p.mode : "PAPER", words = MODE_COPY[mode], real = mode === "ASSISTED" || mode === "AUTONOMOUS";
  const blocked = real && !!built && paperAndDryOnly(built.config); // the server refuses these today
  // /proof (no `initial`) offers Paper, Assisted, Live; a draft or a running fork keeps Paper and Dry run.
  const runOptions = RUN_AS.filter((m) => (initial ? m.id === "PAPER" || m.id === DRY_RUN : m.id !== DRY_RUN));
  const start = () => { if (p && built && openForkLink(read, p, navigate)) onClose(); };
  const tweakInAsk = () => {
    const coins = p?.coins ?? [];
    const coinList = coins.length > 1 ? `${coins.slice(0, -1).join(", ")} and ${coins[coins.length - 1]}` : coins[0];
    const seed = `Run ${name}${coinList ? ` on ${coinList}` : ""}, ${initial ? "dry run" : "paper"}`;
    onClose();
    window.dispatchEvent(new CustomEvent("nexus:assistant-ask", { detail: { seed } }));
  };

  const coin = (c: string) => {
    if (!p) return null;
    const on = p.coins.includes(c);
    return (
      <button key={c} type="button" aria-pressed={on} className={on ? "nx-pill-silver" : "nx-pill-dark"} onClick={() => set({ coins: on ? p.coins.filter((x) => x !== c) : [...p.coins, c] })}
        style={{ minHeight: 36, padding: "0 12px", fontFamily: UI, fontSize: 12.5, fontWeight: on ? 600 : 400, color: on ? BRIGHT : MUTED }}>{c}</button>
    );
  };
  const exitNum = (k: keyof Exit, label: string, limits: readonly number[], step: number, hint?: string) => p && (
    <Num key={k} label={label} hint={hint} value={p.exit[k]} step={step} limits={limits} onChange={(n) => set({ exit: { ...p.exit, [k]: n } })} />
  );
  const L = FORK_EXIT_LIMITS;
  const frame: React.CSSProperties = isMobile
    ? { left: 0, right: 0, bottom: 0, maxHeight: "90dvh", borderRadius: "18px 18px 0 0", paddingBottom: "var(--nx-safe-bottom, 0px)" }
    : { left: "50%", top: "50%", width: "min(560px, calc(100vw - 48px))", maxHeight: "86vh", borderRadius: 18, transform: "translate(-50%, -50%)" };
  const pad = isMobile ? 16 : 20;

  // <body>: a fixed box inside a transformed parent (the Lab tab's fade-in) is pinned to that parent
  return createPortal(
    <>
      <div role="presentation" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 99998, background: "rgba(0,0,0,0.6)" }} />
      <div ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-label={mode === "PAPER" ? `Copy ${name} to paper — risk-free copy you can tweak` : `Set up ${name}: ${words.cta}`} className="nx-obsidian"
        style={{ position: "fixed", zIndex: 99998, display: "flex", flexDirection: "column", overflow: "hidden", boxSizing: "border-box", outline: "none", background: "var(--nx-raised, #181b20)", ...frame }}>
        <div style={{ flexShrink: 0, padding: `14px ${pad}px 12px`, display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ margin: 0, fontFamily: UI, fontSize: 20, fontWeight: 700, letterSpacing: "-0.01em", color: BRIGHT }}><SideWords text={name} /></h2>
            <p style={{ ...note, marginTop: 2 }}>{words.sub}</p>
            {record && <p style={{ ...note, fontSize: 11.5, color: MUTED, marginTop: 2 }}><SideWords text={record} /></p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="nx-hit" style={{ flexShrink: 0, width: 36, height: 36, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", color: FOG, cursor: "pointer" }}><LxX size={18} strokeWidth={2} aria-hidden="true" /></button>
        </div>

        {!p || !can ? <p style={{ ...note, padding: `0 ${pad}px 20px` }}>This strategy is stopped, so there is nothing to run on paper.</p> : (
          <>
            <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", borderTop: `1px solid ${C.border}`, padding: `16px ${pad}px 20px`, display: "grid", gap: 20, alignContent: "start" }}>
              <section aria-label="Coins" style={{ display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
                  <h3 style={head}>Coins</h3>
                  <button type="button" className="nx-text-action nx-hit" onClick={() => set({ coins: p.coins.length ? [] : can.own })} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: UI, fontSize: 12.5, color: FOG }}>{p.coins.length ? "Clear" : "All"}</button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {can.own.map(coin)}
                  {moreCoins ? can.more.map(coin) : can.more.length > 0 && (
                    <button type="button" className="nx-pill-dark" onClick={() => setMoreCoins(true)} style={{ minHeight: 36, padding: "0 12px", fontFamily: UI, fontSize: 12.5, color: FOG }}>+{can.more.length} more</button>
                  )}
                </div>
              </section>

              <section aria-label="Size" style={{ display: "grid", gap: 8 }}>
                <h3 style={head}>Size</h3>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <Num label="Margin a trade, $" value={p.margin} step={10} limits={FORK_SIZE_LIMITS.margin} onChange={(margin) => set({ margin })} />
                  <Num label="Leverage, ×" value={p.leverage} step={1} limits={FORK_SIZE_LIMITS.leverage} onChange={(leverage) => set({ leverage })} />
                </div>
              </section>

              {ownExits ? (
                <section aria-label="Exits" style={{ display: "grid", gap: 6 }}>
                  <h3 style={head}>Exits</h3>
                  <p style={note}>{exitLine(read, p)} This strategy keeps its own.</p>
                </section>
              ) : <section aria-label="Exits" style={{ display: "grid", gap: 10 }}>
                <h3 style={head}>Exits</h3>
                <div role="group" aria-label="Exit style" className="nx-seg" style={{ display: "flex" }}>
                  {EXIT_STYLES.filter((s) => s.id !== "custom" || style === "custom").map((s) => (
                    <button key={s.id} type="button" aria-pressed={style === s.id} className="nx-seg-item" onClick={() => { if (s.id !== "custom") set({ exit: styleExit(read, s.id) as Exit, hold: originalHold(read) }); }}
                      style={{ flex: "1 1 0", minWidth: 0, minHeight: 40, padding: "0 6px" }}>{s.label}</button>
                  ))}
                </div>
                {!problem && <p style={note}>{exitLine(read, p)}</p>}
                <details>
                  <summary style={{ cursor: "pointer", minHeight: 36, display: "list-item", lineHeight: "36px", fontFamily: UI, fontSize: 13, color: FOG }}>Fine-tune the exits</summary>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 6 }}>
                    {exitNum("stopAtr", "Stop, × 4h ATR", L.stopAtr, 0.1, "This distance is 1R")}
                    {exitNum("targetR", "Last target, R", L.targetR, 0.25)}
                    {exitNum("halfAtR", "Take half at, R", [0, L.halfAtR[1]], 0.25, "0 = keep it whole")}
                    {exitNum("beAtR", "Break-even at, R", [0, L.beAtR[1]], 0.25, "0 = off")}
                    {exitNum("trailR", "Trail behind by, R", [0, L.trailR[1]], 0.25, "0 = off")}
                    <Num label="Longest hold, hours" value={p.hold} step={1} limits={L.holdH} onChange={(hold) => set({ hold })} />
                  </div>
                </details>
              </section>}

              <section aria-label="Runs as" style={{ display: "grid", gap: 8 }}>
                <h3 style={head}>Runs as</h3>
                <div role="group" aria-label="Runs as" className="nx-seg" style={{ display: "flex" }}>
                  {runOptions.map((m) => (
                    <button key={m.id} type="button" aria-pressed={mode === m.id} className="nx-seg-item" onClick={() => set({ mode: m.id })} style={{ flex: "1 1 0", minWidth: 0, minHeight: 40, padding: "0 6px" }}>{m.label}</button>
                  ))}
                </div>
                <p style={note}>{words.help}</p>
              </section>
            </div>

            <div style={{ flexShrink: 0, borderTop: `1px solid ${C.border}`, padding: `12px ${pad}px 14px`, display: "grid", gap: 8 }}>
              <p role="status" style={{ ...note, fontSize: 12, color: problem || blocked ? SIGNAL.watch : FOG }}>
                {problem || (blocked ? "Not enabled for real money yet: the server will refuse to activate this one." : real ? "This loads your setup on the Agent tab. Nothing is switched on yet." : dry ? "It keeps a log of what it would have done, not a record." : ownExits ? "Your own paper agent, with its own trades." : built?.changed ? "Your paper copy keeps its own record. New exits have no history yet: that is what paper is for." : "Nothing changed: this runs a paper copy of the original, trade for trade.")}
              </p>
              <button type="button" disabled={!built} onClick={start} className="nx-pill-silver" style={{ minHeight: 46, width: "100%", fontFamily: UI, fontSize: 14.5, fontWeight: 600, color: built ? BRIGHT : MUTED, cursor: built ? "pointer" : "not-allowed" }}>
                {mode === "PAPER" && (built?.changed || ownExits) ? "Start my paper copy" : words.cta}
              </button>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <p style={{ ...note, fontSize: 11.5, color: MUTED, flex: 1, minWidth: 0 }}>{words.foot} One agent a wallet: this replaces what yours runs{real ? " once activated" : " now"}.</p>
                <button type="button" onClick={tweakInAsk} className="nx-pill-dark"
                  style={{ flexShrink: 0, minHeight: 36, padding: "0 12px", fontFamily: UI, fontSize: 12, fontWeight: 500, color: BRIGHT, cursor: "pointer", whiteSpace: "nowrap" }}>
                  Tweak in Nexus
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </>, document.body);
}
