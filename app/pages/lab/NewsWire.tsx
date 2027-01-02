// NEWS (Lab home's first lens + Market Intel's NEWS tab, 2026-11-20): headlines read by OUR server (GET /intel/news, rules
// app/lib/newsWire.mjs), each tagged with the coins it names. A coin tag opens that coin's drawer; the coin row filters.
// No third party sees the reader. A feed that failed is named under the list, never shown as "no news". Headlines are
// inputs, never a direction: nothing here reads tone or adds stories up.
import { useEffect, useMemo, useState } from "react";
import { L as C, MONO, UI } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { pollWhileVisible } from "@/lib/visiblePoll.mjs";
import { newsAge, NEWS_CATEGORIES } from "@/lib/newsWire.mjs";
import { CoinLink } from "@/components/CoinLink";

const AGENT_API = "https://og.nexustradinglabs.com";
const REFRESH_MS = 5 * 60_000;
const CAT_WORDS: Record<string, string> = { ALL: "All", CRYPTO: "Crypto", MACRO: "Macro", DEFI: "DeFi", MARKETS: "Markets", GEOPOLITICS: "World" };

type Story = { id: string; title: string; summary: string; link: string; source: string; category: string; coins: string[]; publishedAt: number | null; firstSeenAt: number };
type Wire = { at: number; items: Story[]; sources: Array<{ id: string; name: string; ok: boolean }>; unread: string[] };

export function NewsWire({ coin = null, limit = 60, compact = false }: { coin?: string | null; limit?: number; compact?: boolean }) {
  const isMobile = useIsMobile();
  const [wire, setWire] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);
  const [cat, setCat] = useState("ALL");
  const [coinFilter, setCoinFilter] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const url = `${AGENT_API}/intel/news${coin ? `?coin=${encodeURIComponent(coin)}` : ""}`;
    const load = () => sharedJson(url)
      .then((j) => { if (!alive) return; if (Array.isArray(j?.items)) { setWire(j as Wire); setFailed(false); } else setFailed(true); })
      .catch(() => { if (alive) setFailed(true); });
    load();
    const stop = pollWhileVisible(() => { load(); setNow(Date.now()); }, REFRESH_MS);
    const stopClock = pollWhileVisible(() => setNow(Date.now()), 60_000);
    return () => { alive = false; stop(); stopClock(); };
  }, [coin]);

  // the coins in the news right now, most-named first: a tap filters the list to that coin
  const coinsInNews = useMemo(() => {
    const n = new Map<string, number>();
    for (const s of wire?.items ?? []) for (const c of s.coins ?? []) n.set(c, (n.get(c) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  }, [wire]);

  if (failed && !wire) return <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, padding: "8px 0" }}>News unavailable right now.</div>;
  if (!wire) return <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog, padding: "8px 0" }}>Reading the wire…</div>;

  const shown = wire.items
    .filter((s) => cat === "ALL" || s.category === cat)
    .filter((s) => !coinFilter || (s.coins ?? []).includes(coinFilter))
    .slice(0, limit);
  const read = wire.sources.filter((s) => s.ok).map((s) => s.name);
  const chip = (on: boolean): React.CSSProperties => ({
    flexShrink: 0, fontFamily: UI, fontSize: 12, fontWeight: on ? 600 : 500, minHeight: 30, padding: "0 11px",
    borderRadius: 9999, color: on ? C.text.bright : C.text.fog,
  });

  return (
    <div>
      {!coin && (
        <>
          <div role="group" aria-label="Topic" className="nx-chip-rail" style={{ paddingRight: isMobile ? 20 : 0 }}>
            {["ALL", ...NEWS_CATEGORIES].map((c) => {
              const on = cat === c;
              return (
                <button key={c} type="button" aria-pressed={on} className={on ? "nx-pill-silver" : "nx-pill-dark"} onClick={() => setCat(c)} style={chip(on)}>
                  {CAT_WORDS[c] ?? c}
                </button>
              );
            })}
          </div>
          {coinsInNews.length > 0 && (
            <div role="group" aria-label="Coins in the news" className="nx-chip-rail" style={{ marginTop: 6, paddingRight: isMobile ? 20 : 0 }}>
              <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: C.text.fog }}>IN THE NEWS</span>
              {coinsInNews.map(([c, n]) => {
                const on = coinFilter === c;
                return (
                  <button key={c} type="button" aria-pressed={on} className={on ? "nx-pill-silver" : "nx-pill-dark"} onClick={() => setCoinFilter(on ? null : c)} style={chip(on)}>
                    {c} {n}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      <div style={{ display: "flex", flexDirection: "column", marginTop: coin ? 0 : 10 }}>
        {shown.map((s) => (
          <article key={s.id} style={{ padding: "12px 0", borderTop: `1px solid ${C.border}` }}>
            <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap", fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", color: C.text.fog }}>
              <span style={{ color: C.text.fog, flexShrink: 0 }}>{s.source}</span>
              <span>{newsAge(s, now)}</span>
              {(s.coins ?? []).map((c) => (
                <span key={c} style={{ color: C.text.bright }}><CoinLink coin={c} /></span>
              ))}
            </div>
            {s.link ? (
              <a href={s.link} target="_blank" rel="noopener noreferrer nofollow" style={{ display: "block", textDecoration: "none", marginTop: 4, fontFamily: UI, fontSize: isMobile ? 15 : 14, fontWeight: 600, lineHeight: 1.35, color: C.text.bright }}>
                {s.title}
              </a>
            ) : (
              <div style={{ marginTop: 4, fontFamily: UI, fontSize: isMobile ? 15 : 14, fontWeight: 600, lineHeight: 1.35, color: C.text.bright }}>{s.title}</div>
            )}
            {s.summary && !isMobile && !compact && (
              <div style={{ marginTop: 4, fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog }}>{s.summary}</div>
            )}
          </article>
        ))}
        {shown.length === 0 && (
          <div style={{ padding: "12px 0", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: C.text.fog }}>
            {wire.items.length === 0 ? "No stories read yet." : coin ? `No story names ${coin} in the last 48 hours.` : "No story matches this filter."}
          </div>
        )}
      </div>

      {!compact && <div style={{ marginTop: 10, fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.fog }}>
        Read by our server from {read.length ? read.join(", ") : "no source right now"}. Headlines, not a call.
        {wire.unread.length > 0 && <> Unread: {wire.unread.join(", ")}.</>}
      </div>}
    </div>
  );
}

export default NewsWire;
