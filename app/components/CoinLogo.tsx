// A coin's logo (borst 2026-12-04): Orderly's public coin logos, the ones the market tape and the PAPER OPEN chips
// already load, so the coin panel's header and the market table's Coin column match them. A coin with no logo (an index
// perp, a new listing) hides the image instead of showing a torn glyph, and keeps
// its slot (taking it out slid the names beside it left after they had drawn); the ticker beside it carries the name.
export const coinLogoUrl = (coin: string) => `https://oss.orderly.network/static/symbol_logo/${String(coin || "").toUpperCase()}.png`;

export function CoinLogo({ coin, size = 16, style }: { coin: string; size?: number; style?: React.CSSProperties }) {
  return (
    <img src={coinLogoUrl(coin)} alt="" aria-hidden="true" width={size} height={size} loading="lazy"
      style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, verticalAlign: "middle", ...style }}
      onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }} />
  );
}

export default CoinLogo;
