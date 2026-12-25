// A coin's logo (borst 2026-12-04): Orderly's public coin logos, the ones the market tape and the PAPER OPEN chips
// already load, so the coin panel's header and the market table's Coin column match them. Some tickers have no logo there
// (SAMSUNG, QQQ, TSLA, MU): they wear their first letter in the same circle (borst 2026-12-25), never a torn glyph and never a
// gap. The circle is the same size either way, so nothing beside it moves when a logo loads or fails.
import { useState } from "react";
import { C, MONO } from "@/config/theme";

export const coinLogoUrl = (coin: string) => `https://oss.orderly.network/static/symbol_logo/${String(coin || "").toUpperCase()}.png`;

// Coins whose logo already failed on this page: drawn as a letter at once the next time, without asking again.
const MISSING = new Set<string>();

export function CoinLogo({ coin, size = 16, style }: { coin: string; size?: number; style?: React.CSSProperties }) {
  const [failed, setFailed] = useState<string | null>(null);
  const box: React.CSSProperties = { width: size, height: size, borderRadius: "50%", flexShrink: 0, verticalAlign: "middle", ...style };
  if (failed === coin || MISSING.has(coin)) {
    return (
      <span aria-hidden="true" style={{ ...box, display: "inline-flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box", border: `1px solid ${C.borderStrong}`, background: "rgba(255,255,255,0.05)", color: C.text.fog, fontFamily: MONO, fontSize: Math.max(8, Math.round(size * 0.55)), fontWeight: 600, lineHeight: 1 }}>
        {(/[A-Za-z]/.exec(coin || "")?.[0] ?? "?").toUpperCase()}
      </span>
    );
  }
  return (
    <img src={coinLogoUrl(coin)} alt="" aria-hidden="true" width={size} height={size} loading="lazy" style={box}
      onError={() => { if (navigator.onLine !== false) MISSING.add(coin); setFailed(coin); }} />
  );
}

export default CoinLogo;
