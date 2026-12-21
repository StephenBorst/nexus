import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { C, SIGNAL, LINE } from "@/config/theme";
import type { TabId } from "./types";
import { CountUp } from "./components";
import { SimCreditsBadge } from "./SimCreditsBadge";

// ── The Lab's header: title, account read, and the tab bar ─────────────────────
// One title row (what this page is + account status), the connected account's numbers, then
// one flat row of tabs. Colour follows docs/brand.md: the bone brand mark marks the active
// tab only, green/red appear on money alone (P&L), counts and rates stay monochrome.

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui)";

export type LabTab = { id: TabId; label: string; short: string };

type SyncState = { connected: boolean; authOk: boolean; syncing: boolean; synced: boolean; onSign: () => void };

function openPalette() {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }));
}

// The copilot's launcher is hidden on /lab (launcherRules.mjs); this opens its panel instead.
function openAssistant() {
  window.dispatchEvent(new CustomEvent("nexus:assistant-open"));
}

// Where the Lab record lives right now, in words. A dot alone never said which state it was.
function SyncStatus({ connected, authOk, syncing, synced, onSign, isMobile }: SyncState & { isMobile: boolean }) {
  if (!connected) return null;
  if (!authOk) {
    return (
      <button type="button" onClick={onSign}
        title="Sign a message (no funds move) so your calls and notes save to your record. Once a day."
        style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 600, color: SIGNAL.watch, background: SIGNAL.watchBg, border: `1px solid ${LINE.watch}`, borderRadius: 6, padding: "0 10px", height: isMobile ? 36 : 28, cursor: "pointer", whiteSpace: "nowrap" }}>
        Sign to sync
      </button>
    );
  }
  const label = syncing ? "Saving" : synced ? "Synced" : "Local only";
  return (
    <span title={synced ? "Your calls and notes are saved to your record." : "Saved on this device; syncs on the next save."}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: MONO, fontSize: 11, color: C.text.muted, whiteSpace: "nowrap" }}>
      <span aria-hidden style={{ width: 6, height: 6, borderRadius: 3, background: syncing ? C.text.muted : synced ? C.text.fog : C.text.disabled }} />
      {label}
    </span>
  );
}

/**
 * `tabs` (desktop only, borst 2026-12-11 PR C, the 1440×900 pass): the mode tabs ride the title's row instead of a row of
 * their own, bottom-aligned so the active underline still sits on the header's rule. A phone keeps them on their own row.
 */
export function LabTitleBar({ isMobile, sync, tabs }: { isMobile: boolean; sync: SyncState; tabs?: ReactNode }) {
  const inline = !isMobile && !!tabs;
  return (
    <div style={{ display: "flex", alignItems: inline ? "stretch" : "center", justifyContent: "space-between", gap: 12, height: inline ? 58 : undefined, padding: isMobile ? "14px 14px 10px" : inline ? "0 20px" : "18px 20px 12px", width: "100%", overflowX: "clip", overflowWrap: "anywhere" }}>
      <div style={{ display: "flex", alignItems: inline ? "stretch" : "center", gap: 0, minWidth: 0, flex: inline ? "1 1 auto" : undefined }}>
        {/* Obsidian-mercury lockup (2026-12-20): the UI face, tracked uppercase by CSS (the DOM text stays "The Lab"), centred in a fixed 58 px
            row so it floats above the header's rule; a hairline divides it from the tabs, which are docked to the rule on desktop. */}
        <div style={{ display: "flex", alignItems: "center", minWidth: 0 }}>
          <h1 style={{ margin: 0, flexShrink: 0, fontFamily: UI, fontSize: isMobile ? 15 : 17, fontWeight: 700, letterSpacing: "0.18em", textTransform: "uppercase", color: C.text.bright, lineHeight: 1.2 }}>
            The Lab
          </h1>
        </div>
        {inline && <span aria-hidden="true" style={{ alignSelf: "center", flexShrink: 0, width: 1, height: 24, margin: "0 24px", background: "rgba(255,255,255,0.14)" }} />}
        {inline && <div style={{ minWidth: 0, flex: "0 1 auto", display: "flex", alignItems: "flex-end" }}>{tabs}</div>}
      </div>
      {/* Phone (QA 2026-12-15): the actions wrap onto a second line, right-aligned, instead of clipping "Ask" off the edge or
          crowding "The board" into "Sign to sync"; every one is at least 36 px tall. Desktop keeps one row. */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", flexWrap: isMobile ? "wrap" : "nowrap", gap: isMobile ? "8px 12px" : 10, flex: isMobile ? "0 1 auto" : undefined, minWidth: 0, flexShrink: isMobile ? 1 : 0, alignSelf: inline ? "center" : undefined }}>
        {!isMobile && <SimCreditsBadge />}
        {/* The public caller board, always one tap away (the empty "your caller record" banner is gone, 2026-12-06). */}
        <Link to="/feed?view=ranks" title="The public caller board" className="nx-text-action" style={{ display: "inline-flex", alignItems: "center", minHeight: isMobile ? 36 : undefined, fontFamily: UI, fontSize: 12, color: C.text.muted, textDecoration: "none", whiteSpace: "nowrap" }}>The board ↗</Link>
        <SyncStatus {...sync} isMobile={isMobile} />
        <button type="button" onClick={openAssistant} aria-label="Ask Nexus" title="Ask Nexus"
          style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 6, height: isMobile ? 36 : 28, padding: "0 12px", cursor: "pointer", whiteSpace: "nowrap" }}>
          Ask ◆
        </button>
        {!isMobile && (
          <button type="button" onClick={openPalette} aria-label="Open command palette" title="Command palette"
            style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 6, height: 28, padding: "0 9px", cursor: "pointer" }}>
            ⌘K
          </button>
        )}
      </div>
    </div>
  );
}

type StatRow = { label: string; num: number | null; fmt: (v: number) => string; money?: boolean };

// The connected account in six numbers. Only money (realized, unrealized) takes a colour.
export function LabStats({ isMobile, stats, aside }: { isMobile: boolean; stats: StatRow[]; aside?: ReactNode }) {
  // `aside` (the "sign once to show" note) sits right-aligned on this row on desktop, under the numbers on a phone.
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: isMobile ? "0 8px" : "10px 24px", padding: isMobile ? "4px 14px 14px" : "12px 20px" }}>
    <div style={{
      display: "grid", gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : `repeat(${stats.length}, minmax(0, max-content))`,
      columnGap: isMobile ? 8 : 32, rowGap: 12, flex: isMobile ? "1 1 100%" : "0 1 auto", minWidth: 0,
    }}>
      {stats.map(({ label, num, fmt, money }) => {
        const color = num == null ? C.text.muted : money ? (num >= 0 ? C.pos : C.neg) : C.text.bright;
        return (
          <div key={label} style={{ minWidth: 0 }}>
            <div style={{ fontFamily: UI, fontSize: isMobile ? 15 : 17, fontWeight: 600, color, letterSpacing: "-0.01em", fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
              {num == null ? "—" : <CountUp value={num} format={fmt} />}
            </div>
            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted, marginTop: 3, whiteSpace: "nowrap" }}>{label}</div>
          </div>
        );
      })}
    </div>
    {aside && <div style={{ marginLeft: isMobile ? 0 : "auto", marginTop: isMobile ? 4 : 0, minWidth: 0 }}>{aside}</div>}
    </div>
  );
}

// Tabs, in declaration order (the array is the loop's order). Desktop: one flat row of
// underline tabs. Phone: one row of pills that scrolls sideways, the active one kept in
// view. "More" opens the rest and "Less" puts them back.
/**
 * One tab row. The Lab draws two (borst 2026-12-06): the modes (Runs · Shelf · Tools) and, in Tools, the tool switcher
 * (`secondary`: smaller, under the modes). Labels come from app/lib/labModes.mjs.
 */
export function LabTabs({ isMobile, tabs, activeTab, onSelect, canCondense, condensed, onToggleMore, ariaLabel = "Lab sections", secondary = false, inline = false }: {
  isMobile: boolean; tabs: LabTab[]; activeTab: TabId; onSelect: (t: TabId) => void;
  canCondense: boolean; condensed: boolean; onToggleMore: (showAll: boolean) => void; ariaLabel?: string; secondary?: boolean;
  /** inside LabTitleBar's row (desktop): the row's own 20 px inset is the title bar's */
  inline?: boolean;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!isMobile) return;
    const el = rowRef.current?.querySelector<HTMLElement>(`[data-tab="${activeTab}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [activeTab, isMobile, tabs.length]);

  const moreLabel = condensed ? "More" : "Less";
  const moreTitle = condensed ? "Show all Lab tools" : "Show fewer tabs";

  if (isMobile) {
    const pill = (active: boolean) => ({
      flexShrink: 0, height: 34, padding: "0 13px", borderRadius: 17, cursor: "pointer", whiteSpace: "nowrap" as const,
      fontFamily: UI, fontSize: 13, fontWeight: active ? 600 : 500,
      color: active ? C.text.bright : C.text.muted,
      // the active pill's fill, rim and lower-edge flare come from .nx-pill-silver (app/styles/index.css)
      background: active ? undefined : "transparent",
      border: active ? undefined : `1px solid ${C.border}`,
    });
    return (
      <div ref={rowRef} role="tablist" aria-label={ariaLabel} className="nx-noscrollbar"
        style={{ display: "flex", gap: 6, overflowX: "auto", padding: secondary ? "0 14px 10px" : "0 14px 12px", scrollbarWidth: "none" }}>
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button key={t.id} data-tab={t.id} role="tab" aria-selected={active} className={active ? "nx-pill-silver" : undefined} onClick={() => onSelect(t.id)} style={pill(active)}>
              {secondary ? t.short : t.label}
            </button>
          );
        })}
        {canCondense && (
          <button type="button" onClick={() => onToggleMore(condensed)} title={moreTitle} style={{ ...pill(false), color: C.text.fog }}>
            {moreLabel} {condensed ? "+" : "−"}
          </button>
        )}
      </div>
    );
  }

  // Primary tabs: a 59 px box (the row sits 1 px over the header's rule), label centred, the active mark is the chrome bar drawn by
  // .nx-labtab (app/styles/index.css). Secondary tabs step down: smaller, fog not bone, a 1 px underline, on a darker strip.
  const tabStyle = (active: boolean) => ({
    background: "none", border: "none", cursor: "pointer", whiteSpace: "nowrap" as const,
    borderBottom: secondary ? `1px solid ${active ? C.text.fog : "transparent"}` : "none",
    color: secondary ? (active ? C.text.fog : C.text.muted) : (active ? C.text.bright : C.text.muted),
    fontFamily: UI, fontSize: secondary ? 12 : 15.5, fontWeight: active ? 600 : 500,
    ...(secondary ? { padding: "5px 0 8px" } : { display: "inline-flex", alignItems: "center", height: 59, padding: "0 2px 4px" }),
    transition: "color 140ms ease",
  });

  return (
    // Each tab used to hang 1px below the row (marginBottom −1) so the active underline sat on the
    // header's border. With overflowX auto, CSS makes overflowY auto too, and that 1px overhang drew
    // a tiny vertical scroller at the row's right edge. Now the ROW sits 1px over the border and
    // clips vertically; tabs stay inside it. Sideways scroll stays for narrow windows, bar hidden.
    <div role="tablist" aria-label={ariaLabel} className="nx-noscrollbar"
      style={{ display: "flex", alignItems: "flex-end", gap: secondary ? 16 : 28, padding: inline ? 0 : "0 20px", marginBottom: -1, overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none", ...(secondary ? { borderTop: `1px solid ${C.border}`, background: "rgba(0,0,0,0.22)" } : {}) }}>
      {tabs.map((t) => {
        const active = activeTab === t.id;
        return (
          <button key={t.id} role="tab" aria-selected={active} className={secondary ? undefined : "nx-labtab"} onClick={() => onSelect(t.id)} style={{ ...tabStyle(active), flexShrink: 0 }}
            onMouseEnter={(e) => { if (!active) e.currentTarget.style.color = C.text.fog; }}
            onMouseLeave={(e) => { if (!active) e.currentTarget.style.color = C.text.muted; }}>
            {t.label}
          </button>
        );
      })}
      {canCondense && (
        <button type="button" onClick={() => onToggleMore(condensed)} title={moreTitle}
          style={{ ...tabStyle(false), flexShrink: 0, color: C.text.fog }}>
          {moreLabel} {condensed ? "+" : "−"}
        </button>
      )}
    </div>
  );
}
