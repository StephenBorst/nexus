// THE HERO TABLE (borst 2026-12-06, the Lab synthesis pass): the Lab's one home for open paper runs. A dumb renderer of
// `hero` on GET /intel/table (v2; rules app/lib/heroTable.mjs): five columns, every cell a finished string, rows already in
// order. This file sorts nothing, filters nothing and computes no number (test-pinned by heroTableRender.test.mjs); "Show
// all" only reveals rows the server already sent, in its order. Tapping a row opens the Inspector (the coin drawer) with
// that read pinned first: openMarket(coin, axis). Tone `watch` = a coin input past its stated line (amber), else ink.
// Phone: each row is two lines (asset / engine + style, then the read + the paper cell), no sideways scroll.
// "Bracket" (borst 2026-12-11, proposal #4) opens the same panel with the Bracket Ticket already open: one tap from a row
// to the house contract's levels and size. It stops the row's own tap (and Enter) so the two never both fire.
import { useState } from "react";
import { L as C, MONO, UI, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { useFeed, useFeedAge } from "@/hooks/useLabFeed";
import { TABLE_URL, TABLE_COPY } from "@/lib/feedSources.mjs";
import { pressKey } from "@/utils/a11y";
import { openMarket, openBracket } from "@/lib/marketDrawerEvent.mjs";
import { useIsMobile } from "./useIsMobile";
import { LAB_WIDE_PX, heroReadingMinHeight } from "@/lib/labReserve.mjs";
import { wireCard, wireLabel, WIRE_TYPE } from "./TheWire";
import { CoinLogo } from "@/components/CoinLogo";
import { SideWords } from "@/components/SideWords";

// The one saved table (Spine S2): the raw market table and the Inspector draw the same copy.
const LAST_KEY = TABLE_COPY;
const REFRESH_MS = 60_000;

export type HeroRow = {
  key: string; coin: string; axis: string | null; asset: string; engine: string | null;
  read: string; style: string; paper: string; action: string; tone: "ink" | "watch";
  confluence?: string; // a finished string from lab-api (heroConfluence.mjs); absent = no line
  paperShort?: string | null; // the paper cell minus what the read line already says
  cardLine?: string | null;   // a phone card's third line, finished by the server (style · paperShort)
};
// The Runs pills (borst 2026-12-11): each view = row INDEXES into rows, in the served order (heroTable.mjs heroViews).
// By coin (borst 2026-12-13): ONE row per market; `idx` = its member rows in hero.rows. Every cell is a finished string.
export type HeroGroup = {
  key: string; coin: string; asset: string; sub: string | null; reads: string; detail: string | null; style: string; paper: string;
  tone: "ink" | "watch"; n: number; axis: string | null; cardLine: string | null; idx: number[];
};
export type HeroView = { id: string; label: string; count: number; idx: number[]; empty: string; groupCount?: number; groups?: HeroGroup[] };
export type Hero = { columns: string[]; groupColumns?: string[]; rows: HeroRow[]; first: number; firstGroups?: number; total: number; note: string; views?: HeroView[]; defaultView?: string };
type Body = { hero?: Hero; unread?: string[]; builtAt?: number };

const heroOk = (b: Body) => !!b?.hero && Array.isArray(b.hero.rows) && b.hero.rows.length > 0;

export function HeroTable() {
  const isMobile = useIsMobile();
  const stacked = useIsMobile(LAB_WIDE_PX); // the Wire sits under this table, not beside it
  // One shared read (useFeed): the saved copy at once, nothing in a hidden tab, a refresh on return; its age always shown.
  const feed = useFeed<Body>(TABLE_URL, { everyMs: REFRESH_MS, copyKey: LAST_KEY, valid: heroOk });
  const body = feed.data ?? null;
  const failed = feed.data === null;
  const age = useFeedAge(feed.entry, REFRESH_MS);
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  // By coin | By read (borst 2026-12-13). By coin is the default; an older saved copy without groups stays By read.
  const [mode, setMode] = useState<"coin" | "read">("coin");
  const [openCoins, setOpenCoins] = useState<Record<string, boolean>>({});

  const hero = body?.hero;
  // The view the server built (Active by default when anything is open, else All); a copy from before views = every row.
  const views = hero?.views ?? null;
  const viewId = picked ?? hero?.defaultView ?? "all";
  const view = views ? (views.find((v) => v.id === viewId) ?? views[views.length - 1]) : null;
  const inView = hero ? (view ? view.idx.map((i) => hero.rows[i]) : hero.rows) : [];
  const rows = hero ? (all ? inView : inView.slice(0, hero.first)) : [];
  const hidden = hero ? inView.length - rows.length : 0;
  const grouped = !!hero && !!view && !!view.groups && !!hero.groupColumns && mode === "coin";
  const groups = grouped && view?.groups ? (all ? view.groups : view.groups.slice(0, hero?.firstGroups ?? 12)) : [];
  const hiddenGroups = grouped && view?.groups ? view.groups.length - groups.length : 0;
  const canGroup = !!hero && !!views && views.every((v) => !!v.groups) && !!hero.groupColumns;

  const headerCell = (c: string, i: number, cols: string[]) => (
    <span key={c} role="columnheader" style={{ ...wireLabel, whiteSpace: "normal", ...(i === cols.length - 1 ? { textAlign: "right" as const } : {}) }}>{c}</span>
  );

  return (
    <section aria-label="Open paper runs and every market" style={{ ...wireCard, padding: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, padding: "12px 12px 8px", flexWrap: "wrap" }}>
        <span style={wireLabel}>Runs and markets{hero ? ` · ${hero.total}` : ""}</span>
        {body && <span role="status" style={{ fontFamily: MONO, fontSize: WIRE_TYPE.label, color: age.state === "live" ? C.text.muted : age.state === "stale" ? SIGNAL.watch : C.text.fog }}>{age.text}</span>}
      </div>
      {/* while reading, a stacked screen holds the table’s room (labReserve.mjs), so the Wire below never jumps */}
      {!hero && !failed && <div style={{ padding: "8px 12px 14px", minHeight: heroReadingMinHeight(isMobile, stacked), boxSizing: "border-box", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.muted }}>Reading every market…</div>}
      {!hero && failed && <div style={{ padding: "8px 12px 14px", fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog }}>Couldn’t read the table right now. Try again in a moment.</div>}
      {hero && views && (
        <div style={{ display: "flex", gap: 8, padding: "0 12px 10px", alignItems: "center", flexWrap: "nowrap" }}>
          <div role="group" aria-label="Which markets to show" className="nx-chip-rail" style={{ flex: "1 1 auto", minWidth: 0, paddingRight: isMobile ? 18 : 0 }}>
            {views.map((v) => {
              const on = v.id === view?.id;
              return (
                <button key={v.id} type="button" aria-pressed={on} className={on ? "nx-pill-silver" : "nx-pill-dark"} onClick={() => { setPicked(v.id); setAll(false); }}
                  style={{ flexShrink: 0, minHeight: 32, padding: "0 12px", borderRadius: 9999, fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: on ? 600 : 500, color: on ? C.text.bright : C.text.fog }}>
                  {v.id === "all" ? (grouped ? `All ${v.groupCount}` : v.label) : `${v.label} ${grouped ? v.groupCount : v.count}`}
                </button>
              );
            })}
          </div>
          {canGroup && (
            <span role="group" aria-label="Group the rows" className="nx-seg">
              {([["coin", "By coin"], ["read", "By read"]] as const).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={mode === id} className="nx-seg-item" onClick={() => { setMode(id); setAll(false); }}
                  style={{ padding: "0 10px", fontSize: WIRE_TYPE.small }}>
                  {label}
                </button>
              ))}
            </span>
          )}
        </div>
      )}
      {hero && view && view.count === 0 && (
        <div role="status" style={{ padding: "10px 12px 14px", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog }}>{view.empty}</div>
      )}
      {hero && (
        <div role="table" aria-label="Runs and markets">
          {!isMobile && (
            <div role="row" style={{ display: "grid", gridTemplateColumns: GRID, gap: 12, padding: "6px 12px", borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}` }}>
              {grouped && hero.groupColumns ? hero.groupColumns.map(headerCell) : hero.columns.map(headerCell)}
            </div>
          )}
          {grouped
            ? groups.map((g) => (
              <GroupRow key={g.key} g={g} isMobile={isMobile} open={!!openCoins[g.key]} onToggle={() => setOpenCoins({ ...openCoins, [g.key]: !openCoins[g.key] })}
                members={g.idx.map((i) => hero.rows[i])} />
            ))
            : rows.map((r) => <Row key={r.key} r={r} isMobile={isMobile} />)}
          {(grouped ? hiddenGroups : hidden) > 0 && (
            <button type="button" className="nx-text-action" onClick={() => setAll(true)}
              style={{ display: "block", width: "100%", minHeight: 44, background: "none", border: "none", borderTop: `1px solid ${C.border}`, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog }}>
              Show all {grouped && view?.groups ? view.groups.length : inView.length}
            </button>
          )}
          {all && (grouped && view?.groups ? view.groups.length > (hero.firstGroups ?? 12) : inView.length > hero.first) && (
            <button type="button" className="nx-text-action" onClick={() => setAll(false)}
              style={{ display: "block", width: "100%", minHeight: 44, background: "none", border: "none", borderTop: `1px solid ${C.border}`, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog }}>
              Show fewer
            </button>
          )}
          <div style={{ padding: "10px 12px 12px", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted, lineHeight: 1.5 }}>
            {hero.note}{body?.unread && body.unread.length ? ` Unread just now: ${body.unread.join(", ")}.` : ""}
          </div>
        </div>
      )}
    </section>
  );
}

// Desktop columns (1440×900 pass, borst 2026-12-11 PR C): the action column is as wide as its one button (it held 150 px
// for a 70 px button), the paper cell gets the room so "Open · last close here +1.55R" sits on one line.
const GRID = "minmax(140px, 1.15fr) minmax(0, 2.1fr) minmax(84px, 0.7fr) minmax(170px, 1.35fr) auto";

const bracketBtn: React.CSSProperties = {
  minHeight: 32, padding: "4px 12px", borderRadius: 999, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600,
  background: "transparent", color: C.text.bright, border: `1px solid ${C.borderStrong}`, flexShrink: 0,
};

function BracketButton({ r }: { r: { coin: string; axis: string | null } }) {
  return (
    <button type="button" aria-label={`Open a bracket ticket on ${r.coin}`} style={bracketBtn}
      onClick={(e) => { e.stopPropagation(); openBracket(r.coin, r.axis); }}
      onKeyDown={(e) => e.stopPropagation()}>
      Bracket
    </button>
  );
}

// One market, one row (borst 2026-12-13). Several reads on the coin: a tap opens them underneath (each still opens its own
// panel); one read or none: a tap opens the coin's panel. Every string comes finished from the server.
function GroupRow({ g, isMobile, open, onToggle, members }: { g: HeroGroup; isMobile: boolean; open: boolean; onToggle: () => void; members: HeroRow[] }) {
  const many = g.n > 1;
  const act = () => (many ? onToggle() : openMarket(g.coin, g.axis));
  const readColor = g.tone === "watch" ? SIGNAL.watch : C.text.bright;
  const common = {
    role: "row", tabIndex: 0, onClick: act, onKeyDown: pressKey(act),
    "aria-expanded": many ? open : undefined,
    "aria-label": `${g.asset}${g.sub ? ` · ${g.sub}` : ""}: ${g.reads}. ${g.style}. ${g.paper}. ${many ? (open ? "Hides its reads" : "Shows its reads") : "Opens its panel"}`,
  } as const;
  const chevron = many ? <span aria-hidden style={{ fontSize: WIRE_TYPE.small, color: C.text.fog, width: 14, textAlign: "center", flexShrink: 0 }}>{open ? "▾" : "▸"}</span> : null;
  const asset = (
    <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
      <CoinLogo coin={g.coin} size={18} />
      <span style={{ minWidth: 0, overflow: "hidden" }}>
        <span style={{ display: "block", fontFamily: UI, fontSize: WIRE_TYPE.title, fontWeight: 600, color: C.text.bright }}>{g.asset}</span>
        {g.sub && <span title={g.sub} style={{ display: "block", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.35, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><SideWords text={g.sub} /></span>}
      </span>
    </span>
  );
  const body = open && many ? (
    <div style={{ marginLeft: isMobile ? 8 : 20, borderLeft: `2px solid ${C.borderStrong}`, background: "rgba(255, 255, 255, 0.02)" }}>
      {members.map((r) => <Row key={r.key} r={r} isMobile={isMobile} />)}
      <button type="button" className="nx-text-action" onClick={() => openMarket(g.coin)}
        style={{ display: "block", width: "100%", minHeight: 40, textAlign: "left", padding: "0 12px", background: "none", border: "none", borderTop: `1px solid ${C.border}`, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog }}>
        Open {g.coin} panel →
      </button>
    </div>
  ) : null;
  if (isMobile) {
    return (
      <div>
        <div {...common} style={{ padding: "10px 12px", borderTop: `1px solid ${C.border}`, cursor: "pointer", minHeight: 44 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              {chevron}
              <CoinLogo coin={g.coin} size={18} />
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: UI, fontSize: WIRE_TYPE.title, fontWeight: 600, color: C.text.bright }}>
                {g.asset}{g.sub && <span style={{ fontWeight: 400, fontSize: WIRE_TYPE.small, color: C.text.fog }}> · <SideWords text={g.sub} /></span>}
              </span>
            </span>
            <BracketButton r={g} />
          </div>
          <div style={{ marginTop: 4, fontFamily: UI, fontSize: WIRE_TYPE.body, color: readColor, lineHeight: 1.4 }}><SideWords text={g.reads} /></div>
          {g.detail && <div style={{ marginTop: 2, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: SIGNAL.watch }}><SideWords text={g.detail} /></div>}
          {g.cardLine && <div style={{ marginTop: 2, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><SideWords text={g.cardLine} /></div>}
        </div>
        {body}
      </div>
    );
  }
  return (
    <div>
      <div {...common} style={{ display: "grid", gridTemplateColumns: GRID, gap: 12, alignItems: "center", padding: "8px 12px", borderTop: `1px solid ${C.border}`, cursor: "pointer" }}>
        <span role="cell" style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>{chevron}{asset}</span>
        <span role="cell" style={{ fontFamily: UI, fontSize: WIRE_TYPE.body, color: readColor, lineHeight: 1.45 }}>
          <SideWords text={g.reads} />{g.detail && <span style={{ display: "block", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: SIGNAL.watch, marginTop: 2 }}><SideWords text={g.detail} /></span>}
        </span>
        <span role="cell" style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><SideWords text={g.style} /></span>
        <span role="cell" style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><SideWords text={g.paper} /></span>
        <span role="cell" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10 }}><BracketButton r={g} /></span>
      </div>
      {body}
    </div>
  );
}

function Row({ r, isMobile }: { r: HeroRow; isMobile: boolean }) {
  const open = () => openMarket(r.coin, r.axis);
  const readColor = r.tone === "watch" ? SIGNAL.watch : C.text.bright;
  const asset = (
    <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
      <CoinLogo coin={r.coin} size={18} />
      <span style={{ minWidth: 0, overflow: "hidden" }}>
        <span style={{ display: "block", fontFamily: UI, fontSize: WIRE_TYPE.title, fontWeight: 600, color: C.text.bright }}>{r.asset}</span>
        {r.engine && <span title={r.engine} style={{ display: "block", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.35, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><SideWords text={r.engine} /></span>}
      </span>
    </span>
  );
  const common = {
    role: "row", tabIndex: 0, onClick: open, onKeyDown: pressKey(open),
    "aria-label": `${r.asset}${r.engine ? ` · ${r.engine}` : ""}: ${r.read}. ${r.style}. ${r.paper}. ${r.action}: opens its panel`,
  } as const;
  if (isMobile) {
    // A phone card says each fact once (borst 2026-12-11): the coin + its read's name, Bracket on the right; the read
    // line; then the style and what the paper cell adds beyond the read line. A tap anywhere opens the drawer.
    return (
      <div {...common} style={{ padding: "10px 12px", borderTop: `1px solid ${C.border}`, cursor: "pointer", minHeight: 44 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <CoinLogo coin={r.coin} size={18} />
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: UI, fontSize: WIRE_TYPE.title, fontWeight: 600, color: C.text.bright }}>
              {r.asset}{r.engine && <span style={{ fontWeight: 400, fontSize: WIRE_TYPE.small, color: C.text.fog }}> · <SideWords text={r.engine} /></span>}
            </span>
          </span>
          <BracketButton r={r} />
        </div>
        <div style={{ marginTop: 4, fontFamily: UI, fontSize: WIRE_TYPE.body, color: readColor, lineHeight: 1.4, textWrap: "pretty" } as React.CSSProperties}><SideWords text={r.read} /></div>
        {r.confluence && <div style={{ marginTop: 2, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><SideWords text={r.confluence} /></div>}
        {r.cardLine && <div style={{ marginTop: 2, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><SideWords text={r.cardLine} /></div>}
      </div>
    );
  }
  return (
    <div {...common} style={{ display: "grid", gridTemplateColumns: GRID, gap: 12, alignItems: "center", padding: "8px 12px", borderTop: `1px solid ${C.border}`, cursor: "pointer" }}>
      <span role="cell" style={{ minWidth: 0 }}>{asset}</span>
      <span role="cell" style={{ fontFamily: UI, fontSize: WIRE_TYPE.body, color: readColor, lineHeight: 1.45, textWrap: "pretty" } as React.CSSProperties}><SideWords text={r.read} />{r.confluence && <span style={{ display: "block", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, marginTop: 2 }}><SideWords text={r.confluence} /></span>}</span>
      <span role="cell" style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><SideWords text={r.style} /></span>
      <span role="cell" style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><SideWords text={r.paper} /></span>
      <span role="cell" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600, color: C.text.bright }}>
        <BracketButton r={r} />
      </span>
    </div>
  );
}

export default HeroTable;
