// THE HERO TABLE (borst 2026-12-06, the Lab synthesis pass): the Lab's one home for open paper runs. A dumb renderer of
// `hero` on GET /intel/table (v2; rules app/lib/heroTable.mjs): five columns, every cell a finished string, rows already in
// order. This file sorts nothing, filters nothing and computes no number (test-pinned by heroTableRender.test.mjs); "Show
// all" only reveals rows the server already sent, in its order. Tapping a row opens the Inspector (the coin drawer) with
// that read pinned first: openMarket(coin, axis). Tone `watch` = a coin input past its stated line (amber), else ink.
// Phone: each row is two lines (asset / engine + stage, then the read + the paper cell), no sideways scroll.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { C, MONO, UI, SIGNAL } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { pressKey } from "@/utils/a11y";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { readLastCopy, writeLastCopy } from "@/lib/lastCopy.mjs";
import { wireWhen } from "@/lib/wire.mjs";
import { useIsMobile } from "./useIsMobile";
import { wireCard, wireLabel, WIRE_TYPE } from "./TheWire";
import { CoinLogo } from "@/components/CoinLogo";

const TABLE_URL = "https://og.nexustradinglabs.com/intel/table";
const LAST_KEY = "nx_hero_last_v1";
const REFRESH_MS = 60_000;

export type HeroRow = {
  key: string; coin: string; axis: string | null; asset: string; engine: string | null;
  read: string; stage: string; paper: string; action: string; tone: "ink" | "watch";
  confluence?: string; // a finished string from lab-api (heroConfluence.mjs); absent = no line
};
export type Hero = { columns: string[]; rows: HeroRow[]; first: number; total: number; note: string };
type Body = { hero?: Hero; unread?: string[]; builtAt?: number };

const heroOk = (b: Body) => !!b?.hero && Array.isArray(b.hero.rows) && b.hero.rows.length > 0;

export function HeroTable() {
  const isMobile = useIsMobile();
  const [body, setBody] = useState<Body | null>(() => readLastCopy(LAST_KEY, { valid: heroOk }) as Body | null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(TABLE_URL)
      .then((b: Body | null) => {
        if (!alive) return;
        if (b && heroOk(b)) { setBody(b); setFailed(false); writeLastCopy(LAST_KEY, b, { valid: heroOk }); } else setFailed(true);
      })
      .catch(() => { if (alive) setFailed(true); });
    load();
    const iv = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  const hero = body?.hero;
  const rows = hero ? (all ? hero.rows : hero.rows.slice(0, hero.first)) : [];
  const hidden = hero ? hero.rows.length - rows.length : 0;

  return (
    <section aria-label="Open paper runs and every market" style={{ ...wireCard, padding: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, padding: "12px 12px 8px", flexWrap: "wrap" }}>
        <span style={wireLabel}>Runs and markets{hero ? ` · ${hero.total}` : ""}</span>
        {body?.builtAt && <span style={{ fontFamily: MONO, fontSize: WIRE_TYPE.label, color: C.text.muted }}>Read {wireWhen(body.builtAt, Date.now())}{wireWhen(body.builtAt, Date.now()) === "now" ? "" : " ago"}</span>}
      </div>
      {!hero && !failed && <div style={{ padding: "8px 12px 14px", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.muted }}>Reading every market…</div>}
      {!hero && failed && <div style={{ padding: "8px 12px 14px", fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog }}>Couldn’t read the table right now. Try again in a moment.</div>}
      {hero && (
        <div role="table" aria-label="Runs and markets">
          {!isMobile && (
            <div role="row" style={{ display: "grid", gridTemplateColumns: GRID, gap: 12, padding: "6px 12px", borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}` }}>
              {hero.columns.map((c) => <span key={c} role="columnheader" style={{ ...wireLabel, whiteSpace: "normal" }}>{c}</span>)}
            </div>
          )}
          {rows.map((r) => <Row key={r.key} r={r} isMobile={isMobile} />)}
          {hidden > 0 && (
            <button type="button" className="nx-text-action" onClick={() => setAll(true)}
              style={{ display: "block", width: "100%", minHeight: 44, background: "none", border: "none", borderTop: `1px solid ${C.border}`, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog }}>
              Show all {hero.rows.length}
            </button>
          )}
          {all && hero.rows.length > hero.first && (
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

const GRID = "minmax(120px, 1.1fr) minmax(0, 2.4fr) minmax(90px, 0.9fr) minmax(120px, 1.1fr) 72px";

function Row({ r, isMobile }: { r: HeroRow; isMobile: boolean }) {
  const open = () => openMarket(r.coin, r.axis);
  const readColor = r.tone === "watch" ? SIGNAL.watch : C.text.bright;
  const asset = (
    <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
      <CoinLogo coin={r.coin} size={18} />
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontFamily: UI, fontSize: WIRE_TYPE.title, fontWeight: 600, color: C.text.bright }}>{r.asset}</span>
        {r.engine && <span style={{ display: "block", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.35 }}>{r.engine}</span>}
      </span>
    </span>
  );
  const common = {
    role: "row", tabIndex: 0, onClick: open, onKeyDown: pressKey(open),
    "aria-label": `${r.asset}${r.engine ? ` · ${r.engine}` : ""}: ${r.read}. ${r.stage}. ${r.paper}. ${r.action}`,
  } as const;
  if (isMobile) {
    return (
      <div {...common} style={{ padding: "12px 12px", borderTop: `1px solid ${C.border}`, cursor: "pointer", minHeight: 44 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          {asset}
          <span style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, textAlign: "right", flexShrink: 0 }}>{r.stage}</span>
        </div>
        <div style={{ marginTop: 6, fontFamily: UI, fontSize: WIRE_TYPE.body, color: readColor, lineHeight: 1.45, textWrap: "pretty" } as React.CSSProperties}>{r.read}</div>
        {r.confluence && <div style={{ marginTop: 4, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}>{r.confluence}</div>}
        <div style={{ marginTop: 4, display: "flex", justifyContent: "space-between", gap: 10, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}>
          <span>{r.paper}</span><span style={{ color: C.text.bright }}>{r.action} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></span>
        </div>
      </div>
    );
  }
  return (
    <div {...common} style={{ display: "grid", gridTemplateColumns: GRID, gap: 12, alignItems: "center", padding: "10px 12px", borderTop: `1px solid ${C.border}`, cursor: "pointer" }}>
      <span role="cell">{asset}</span>
      <span role="cell" style={{ fontFamily: UI, fontSize: WIRE_TYPE.body, color: readColor, lineHeight: 1.45, textWrap: "pretty" } as React.CSSProperties}>{r.read}{r.confluence && <span style={{ display: "block", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, marginTop: 2 }}>{r.confluence}</span>}</span>
      <span role="cell" style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}>{r.stage}</span>
      <span role="cell" style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}>{r.paper}</span>
      <span role="cell" style={{ fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600, color: C.text.bright, textAlign: "right" }}>{r.action} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></span>
    </div>
  );
}

export default HeroTable;
