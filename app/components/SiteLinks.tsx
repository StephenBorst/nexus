import { SITE_LINKS } from "@/lib/siteLinks.mjs";

/** Support · Privacy · Orderly terms (siteLinks.mjs): one quiet row in the phone menu and in the desktop footer. */
export function SiteLinks({ place }: { place: "menu" | "footer" }) {
  const menu = place === "menu";
  return (
    <span className={menu ? "oui-flex oui-w-full" : "oui-flex oui-text-2xs oui-text-base-contrast-54"} style={{ gap: menu ? 4 : 10, whiteSpace: "nowrap" }}>
      {SITE_LINKS.map((l) => (
        <a key={l.id} href={l.href} {...(l.href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}
          className={menu ? "oui-px-3 hover:oui-bg-base-7" : undefined}
          style={menu ? { minHeight: 44, display: "inline-flex", alignItems: "center", fontSize: 13, color: "#a1a1aa", textDecoration: "none" } : undefined}>
          {l.label}
        </a>
      ))}
    </span>
  );
}
