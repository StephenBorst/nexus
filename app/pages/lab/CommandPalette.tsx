// ⌘K command palette for The Lab — jump to any tab or global surface without
// hunting the tab bar. Opens on Cmd/Ctrl+K (or "/"), fuzzy-filters, arrow-key
// navigable, Enter to run. Pure client, no deps. The single biggest "premium
// terminal" signal — and it fits the keyboard-first identity.
import { SURFACE } from "@/config/theme";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { TabId } from "./types";
import { pressKey } from "@/utils/a11y";
import { terminalCommands, tradePath } from "@/lib/terminalCommand.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { resolvePerpSymbol } from "@/lib/ticker.mjs";
import { useLiveRows } from "@/hooks/useLivePrices";

const SHEEN: import("react").CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };

export interface Command {
  id: string;
  label: string;
  hint?: string;      // right-aligned context (e.g. "tab", "page")
  keywords?: string;  // extra fuzzy-match terms
  run: () => void;
}

// Lightweight subsequence fuzzy match — every char of the query appears in order.
function fuzzy(query: string, text: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase(), t = text.toLowerCase();
  let i = 0;
  for (let j = 0; j < t.length && i < q.length; j++) if (t[j] === q[i]) i++;
  return i === q.length;
}

export function CommandPalette({ onSelectTab }: { onSelectTab: (t: TabId) => void }) {
  // The listed markets, so "Trade NATGAS" opens PERP_NATGAS_USDC_mythos, not a dead plain symbol (2026-12-05).
  const liveRows = useLiveRows();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();

  const commands = useMemo<Command[]>(() => {
    const tab = (id: TabId, label: string, keywords?: string): Command => ({
      id: `tab:${id}`, label, hint: "tab", keywords, run: () => onSelectTab(id),
    });
    return [
      tab("boards", "Boards", "market intel scan funding oi movers table"),
      tab("smart", "Smart Money", "top traders hyperliquid whales copy signal mispriced funding edge fade crowd overpaying gaps"),
      { id: "nav:conviction", label: "Every market, by fee", hint: "board", keywords: "crowd fee crowd vs top wallets positioning divergent stretched funding conviction scanner crowded fade smart money callers where to look", run: () => navigate("/lab?lens=crowd") },
      tab("thesis", "Call", "post a call thesis engine plan position size r:r"),
      tab("agent", "Trading Agent", "autonomous automate agent"),
      tab("copies", "Copy Trades", "follow mirror"),
      tab("tradelog", "Trading Log", "journal calendar history"),
      tab("holders", "Holders Room", "nexus token gated"),
      tab("analytics", "Analytics", "stats performance"),
      { id: "nav:feed", label: "Open Feed", hint: "page", keywords: "social calls callers", run: () => navigate("/feed") },
      { id: "nav:arena", label: "Open Arena", hint: "page", keywords: "ai agents arena compete register machine", run: () => navigate("/arena") },
      { id: "nav:proof", label: "Open Proof", hint: "page", keywords: "track records leaderboards callers agents desks ledger verify", run: () => navigate("/proof") },
      { id: "nav:analyze", label: "Open Wallet X-Ray", hint: "page", keywords: "analyze wallet record hyperliquid orderly xray", run: () => navigate("/analyze") },
      { id: "nav:messages", label: "Open Messages", hint: "page", keywords: "dm xmtp inbox", run: () => navigate("/messages") },
      { id: "nav:portfolio", label: "Open Portfolio", hint: "page", keywords: "balance positions", run: () => navigate("/portfolio") },
      { id: "nav:markets", label: "Open Markets", hint: "page", keywords: "list all perps", run: () => navigate("/markets") },
    ];
  }, [navigate, onSelectTab]);

  // The command line (terminalCommand.mjs): a coin, an address, "news", "wire". A known coin leads; any other
  // ticker-shaped word comes after the menu's own matches.
  const results = useMemo(() => {
    type Intent = { kind: string; coin?: string; address?: string; name?: string };
    const act = (i: Intent) => () => {
      if (i.kind === "market" && i.coin) openMarket(i.coin);
      else if (i.kind === "trade" && i.coin) navigate(tradePath(resolvePerpSymbol(i.coin, Object.keys(liveRows || {}))));
      else if (i.kind === "xray" && i.address) navigate(`/analyze?address=${i.address}`);
      else if (i.kind === "xray" && i.name) navigate(`/analyze?name=${encodeURIComponent(i.name)}`);
      else if (i.kind === "news") { navigate("/lab?lens=news"); window.scrollTo({ top: 0 }); }
      else if (i.kind === "wire") { onSelectTab("proof"); window.scrollTo({ top: 0 }); }
    };
    const { lead, tail } = terminalCommands(query) as { lead: Array<{ id: string; label: string; hint: string; intent: Intent }>; tail: Array<{ id: string; label: string; hint: string; intent: Intent }> };
    const toCmd = (c: { id: string; label: string; hint: string; intent: Intent }): Command => ({ id: c.id, label: c.label, hint: c.hint, run: act(c.intent) });
    const menu = commands.filter((c) => fuzzy(query, c.label) || (c.keywords ? fuzzy(query, c.keywords) : false));
    return [...lead.map(toCmd), ...menu, ...tail.map(toCmd)];
  }, [commands, query, navigate, onSelectTab]);

  // Global hotkey: Cmd/Ctrl+K toggles. Ignore when typing in an input/textarea so
  // "/" doesn't hijack the thesis editor etc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !typing && !open) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Reset + focus on open.
  useEffect(() => {
    if (open) { setQuery(""); setActive(0); setTimeout(() => inputRef.current?.focus(), 20); }
  }, [open]);

  useEffect(() => { setActive(0); }, [query]);

  if (!open) return null;

  const runAt = (i: number) => {
    const cmd = results[i];
    if (!cmd) return;
    setOpen(false);
    cmd.run();
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); runAt(active); }
  };

  return (
    <div
      role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
      style={{
        position: "fixed", inset: 0, zIndex: 9000,
        background: "rgba(0,0,0,0.55)", backdropFilter: "blur(2px)",
        display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: "12vh",
      }}
    >
      <div
        className="nx-fade-in nx-obsidian"
        role="dialog" aria-modal="true"
        aria-label="Command palette"
        style={{
          width: "min(560px, calc(100vw - 16px))", maxWidth: "calc(100vw - 16px)",
          boxShadow: "0 24px 60px rgba(0,0,0,0.6)", overflow: "hidden", overflowX: "clip",
        }}
      >
        <span aria-hidden className="nx-sheen-panel" style={SHEEN} />
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 14px", borderBottom: "1px solid #232327" }}>
          <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 13 }}>&#8250;</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onListKey}
            aria-label="Jump to"
            placeholder="A coin, a wallet, or a page…"
            style={{
              flex: 1, background: "none", border: "none", outline: "none",
              color: "#f4f4f5", fontFamily: "var(--nx-font-mono)", fontSize: 14,
            }}
          />
          {/* A real button — it LOOKED clickable but was a decorative span, so the
              on-screen affordance did nothing (the Esc key always worked). */}
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close command palette"
            title="Close (Esc)"
            style={{
              fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa",
              background: "none", border: "1px solid #232327", borderRadius: 9999,
              padding: "4px 8px", minHeight: 32, minWidth: 32, cursor: "pointer", flexShrink: 0,
              display: "inline-flex", alignItems: "center", justifyContent: "center",
              transition: "color 170ms var(--nx-ease), border-color 170ms var(--nx-ease)",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "#a1a1aa"; e.currentTarget.style.borderColor = "#33333a"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "#a1a1aa"; e.currentTarget.style.borderColor = "#232327"; }}
          >
            Esc
          </button>
        </div>
        <div role="listbox" aria-label="Commands" style={{ maxHeight: 340, overflowY: "auto", padding: 6 }}>
          {results.length === 0 ? (
            <div style={{ padding: "18px 12px", textAlign: "center", color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 12 }}>
              no matches
            </div>
          ) : (
            results.map((c, i) => (
              <div
                key={c.id}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onClick={() => runAt(i)}
                onKeyDown={pressKey(() => runAt(i))}
                style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
                  padding: "9px 10px", minHeight: 36, borderRadius: 10, cursor: "pointer",
                  background: i === active ? SURFACE.hairline : "transparent",
                  border: `1px solid ${i === active ? "#33333a" : "transparent"}`,
                }}
              >
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 13, color: i === active ? "#f4f4f5" : "#a1a1aa", overflowWrap: "anywhere" }}>{c.label}</span>
                {c.hint && <span style={{ flexShrink: 0, fontFamily: "var(--nx-font-mono)", fontSize: 9, letterSpacing: "0.1em", color: "#a1a1aa", textTransform: "uppercase" }}>{c.hint}</span>}
              </div>
            ))
          )}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", rowGap: 4, columnGap: 12, padding: "8px 14px", borderTop: "1px solid #232327", fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa" }}>
          <span>&#8593;&#8595; navigate</span>
          <span>&#8629; select</span>
          <span style={{ marginLeft: "auto" }}>&#8984;K / &nbsp;/&nbsp; toggle</span>
        </div>
      </div>
    </div>
  );
}
