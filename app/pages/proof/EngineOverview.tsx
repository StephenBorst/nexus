// The market the strategies ran in (borst 2026-11-17; rules app/lib/engineOverview.mjs): what a random long and a random
// short earned, BTC's 30 days, and the regime day counts, from the scoreboard /proof already loaded. Display only.
import { C } from "@/config/theme";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { tideOf, btcRegime, fmtR } from "@/lib/engineOverview.mjs";
import type { Scorecard } from "./scorecardTypes";
import { SideWords } from "@/components/SideWords";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG; // small labels read at 4.5:1 or better on this canvas
const { pos: POS, neg: NEG } = C;
const tone = (v: number | null | undefined) => (v == null ? FOG : v > 0 ? POS : v < 0 ? NEG : FOG);
const day = (iso?: string | null) => { if (!iso) return ""; const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };

const stat = (big: React.ReactNode, cap: string) => (
  <div style={{ border: `1px solid ${C.border}`, borderRadius: 6, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
    <span style={{ fontFamily: MONO, fontSize: 22, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{big}</span>
    <span style={{ fontFamily: UI, fontSize: 12, color: MUTED, lineHeight: 1.4 }}><SideWords text={cap} /></span>
  </div>
);

export function MarketStats({ scorecard }: { scorecard: Scorecard | null }) {
  const isMobile = useIsMobile();
  if (!scorecard || scorecard.failed) return null;
  const tide = tideOf(scorecard);
  const btc = btcRegime(scorecard);
  const r30: number | null = btc?.ret30 ?? null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, minmax(0, 1fr))", gap: 10 }}>
      {tide && stat(<span style={{ color: tone(tide.short) }}>{fmtR(tide.short)}</span>, `a random short, per trade, since ${day(tide.from)}`)}
      {tide && stat(<span style={{ color: tone(tide.long) }}>{fmtR(tide.long)}</span>, `a random long, per trade, since ${day(tide.from)}`)}
      {btc && r30 != null && stat(<span style={{ color: tone(r30) }}>{r30 > 0 ? "+" : r30 < 0 ? "−" : ""}{Math.abs(r30).toFixed(1)}%</span>, `BTC over 30 days, to ${day(btc.day)}`)}
      {btc?.counts && stat(<span style={{ color: BRIGHT }}>{btc.counts.UP ?? 0} · {btc.counts.DOWN ?? 0} · {btc.counts.FLAT ?? 0}</span>, `up · down · flat days since ${day(btc.since)}`)}
    </div>
  );
}
