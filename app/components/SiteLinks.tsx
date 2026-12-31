import { SITE_LINKS } from "@/lib/siteLinks.mjs";

/** Support · Privacy · Terms · Licenses (siteLinks.mjs): one quiet row in the phone menu and in the desktop footer. */
/** The attribution the Apache 2.0 licence of Simple's chart library asks for, with its link. */
export function ChartCredit({ place }: { place: "menu" | "footer" }) {
  return (
    <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className={place === "menu" ? "nx-lwc-credit oui-px-3" : "nx-lwc-credit nx-lwc-credit-foot"}>
      TradingView Lightweight Charts™ · Apache 2.0
    </a>
  );
}

export function SiteLinks({ place }: { place: "menu" | "footer" }) {
  const menu = place === "menu";
  return (
    <span className={menu ? "nx-site-links oui-flex oui-w-full" : "oui-flex oui-text-2xs oui-text-base-contrast-54"} style={{ gap: menu ? 2 : 10, whiteSpace: "nowrap", flexWrap: menu ? "nowrap" : undefined }}>
      {SITE_LINKS.map((l) => (
        <a key={l.id} href={l.href} {...(l.href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}
          className={menu ? "oui-px-2 hover:oui-bg-base-7" : undefined}
          style={menu ? { minHeight: 44, display: "inline-flex", alignItems: "center", fontSize: 13, color: "#a1a1aa", textDecoration: "none" } : undefined}>
          {l.label}
        </a>
      ))}
      {!menu && <ChartCredit place="footer" />}
    </span>
  );
}
