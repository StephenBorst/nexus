// The coin panel's "Open interest by venue" (borst 2026-12-24): three books side by side, never added up. Every string is
// finished in app/lib/oiVenues.mjs. Ink only: open interest is not money made or lost. The block keeps one height while
// reading, read and unread, so nothing under it moves.
import { C, MONO, UI, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { oiVenuesUrl, oiVenuesOk, OI_VENUES_EVERY_MS } from "@/lib/feedSources.mjs";
import { oiVenueView, OI_VENUE_COINS } from "@/lib/oiVenues.mjs";

export function OiVenues({ coin }: { coin: string }) {
  const covered = OI_VENUE_COINS.includes(coin);
  const { data } = useFeed(covered ? oiVenuesUrl(coin) : null, { everyMs: OI_VENUES_EVERY_MS, valid: oiVenuesOk });
  const now = useNow(60_000);
  if (!covered) return null;
  const v = oiVenueView(data, now);
  return (
    <section aria-label={`${coin} open interest by venue`} style={{ borderBottom: `1px solid ${C.border}`, padding: "14px 0 12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontFamily: MONO, fontSize: 11 }}>
        <span style={{ letterSpacing: "0.08em", textTransform: "uppercase", color: C.text.bright, fontWeight: 600, whiteSpace: "nowrap" }}>Open interest by venue</span>
        <span style={{ color: C.text.fog, whiteSpace: "nowrap" }}>24h Δ</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 10 }}>
        {v.cells.map((c) => (
          <div key={c.id} style={{ minWidth: 0, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            <div style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}>{c.name}</div>
            <div style={{ fontFamily: MONO, fontSize: 15, color: C.text.bright, marginTop: 3 }}>{c.usd}</div>
            <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, marginTop: 2 }}>
              {c.change}{c.age && <span style={{ color: SIGNAL.watch }}> · {c.age}</span>}
            </div>
          </div>
        ))}
      </div>
      <div style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, minHeight: 18, color: C.text.muted, marginTop: 8 }}>{v.note}</div>
    </section>
  );
}
