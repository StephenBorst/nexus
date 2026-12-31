import { C, UI } from "@/config/theme";

// Nexus header for SDK-wrapper surfaces, matching the Portfolio treatment:
// eyebrow, plain title, one descriptive line saying what fills the page.
// Optional back link for subpages. No SDK internals are touched.
export default function NexusPageHeader({
  eyebrow,
  title,
  sub,
  backHref,
  backLabel,
}: {
  eyebrow: string;
  title: string;
  sub: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="nx-page-head" style={{ width: "100%", overflowX: "clip", overflowWrap: "anywhere", padding: "20px 20px 12px", boxSizing: "border-box" }}>
      {backHref && (
        <a
          href={backHref}
          style={{ display: "inline-flex", padding: "6px 0", marginBottom: 8, minHeight: 32, alignItems: "center", fontFamily: "var(--nx-font-ui)", fontSize: 13, color: C.text.fog, textDecoration: "none" }}
        >
          ← {backLabel ?? "Back"}
        </a>
      )}
      <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: C.text.fog, marginBottom: 6 }}>
        {eyebrow}
      </div>
      <h1 style={{ margin: 0, fontFamily: UI, fontSize: "clamp(26px, 3.2vw, 36px)", fontWeight: 600, color: C.text.bright, letterSpacing: "-0.02em", lineHeight: 1.15 }}>
        {title}
      </h1>
      <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, color: C.text.fog, lineHeight: 1.5, marginTop: 6 }}>
        {sub}
      </div>
    </div>
  );
}
