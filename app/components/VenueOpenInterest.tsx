// "Open interest by venue" in the coin panel (borst 2026-12-24): Orderly, Hyperliquid and OKX side by side, each with its
// own 24h change in coins. Rules + every string: app/lib/venueOi.mjs. Ink only: a change in open bets is not money.
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { API } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { venueOiView, VENUES, VENUE_OI_COINS } from "@/lib/venueOi.mjs";
import { C, MONO, UI, SIGNAL } from "@/config/theme";

type Body = { coin: string; venues: Record<string, { at: number; coins: number; usd: number; changePct: number | null } | null>; unread: string[] };
const EVERY_MS = 5 * 60_000; // the recordings are hourly
const bodyOk = (b: Body) => !!b?.venues;
const small: React.CSSProperties = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.muted };
const cell: React.CSSProperties = { fontFamily: MONO, fontSize: 12.5, color: C.text.bright, textAlign: "right", fontVariantNumeric: "tabular-nums", padding: "4px 0 4px 12px", whiteSpace: "nowrap" };

/** Nothing for a coin the venues aren't recorded on. */
export function VenueOpenInterest({ coin }: { coin: string }) {
  const recorded = VENUE_OI_COINS.includes(coin);
  const { data, entry } = useFeed<Body>(recorded ? `${API}/intel/open-interest/${coin}` : null, { everyMs: EVERY_MS, valid: bodyOk });
  const now = useNow(60_000);
  if (!recorded) return null;
  const view = data === undefined ? null : venueOiView(data, now);
  return (
    <section style={{ padding: "12px 0", borderBottom: `1px solid ${C.border}` }} aria-label={`Open interest by venue on ${coin}`}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th scope="col" style={{ ...small, fontWeight: 400, textAlign: "left", padding: "0 0 4px" }}>Open interest by venue</th>
            <th scope="col" style={{ ...small, fontWeight: 400, textAlign: "right", padding: "0 0 4px 12px" }}>USD</th>
            <th scope="col" style={{ ...small, fontWeight: 400, textAlign: "right", padding: "0 0 4px 12px", whiteSpace: "nowrap" }}>24h</th>
          </tr>
        </thead>
        <tbody>
          {VENUES.map(([id, name], i) => {
            const r = view?.rows[i];
            return (
              <tr key={id}>
                <th scope="row" style={{ fontFamily: UI, fontSize: 13, fontWeight: 400, color: C.text.fog, textAlign: "left", padding: "4px 0" }}>
                  {name}{r?.age && <span style={{ fontFamily: MONO, fontSize: 11, color: SIGNAL.watch, marginLeft: 8, whiteSpace: "nowrap" }}>{r.age}</span>}
                </th>
                <td style={cell}>{r ? r.value : "…"}</td>
                <td style={cell}>{r ? r.change : "…"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {data === null
        ? <FeedAgeLine entry={entry} everyMs={EVERY_MS} unreadText="Couldn’t read open interest right now. It retries on its own." />
        : <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, marginTop: 4, lineHeight: 1.5 }}>{view ? view.note : "Reading…"}</div>}
    </section>
  );
}
